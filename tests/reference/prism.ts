/// <reference types="node" />
// Prism 10's own results on the same data: Helix must show the same numbers.
import { runAnalysis } from "../../src/stats";
import type { AnalysisParams } from "../../src/stats/types";
import { table } from "./tables";
import { statOf } from "./shared";

/** Prism 10's results on the same data (run by the user, 2026-11-12), each number as
 *  Prism shows it, to its last digit shown ("<1e-4": Prism's "<0.0001"). */
export async function prismDisagreements(): Promise<string[]> {
  const out: string[] = [];
  const same = (what: string, got: number | null | undefined, shown: number | string) => {
    if (typeof shown === "string") {
      if (got == null || !(got < 1e-4)) out.push(`Prism ${what}: Helix ${got}, Prism <0.0001`);
      return;
    }
    const decimals = (String(shown).split(".")[1] ?? "").length;
    if (got == null || Math.abs(got - shown) > 0.5 * 10 ** -decimals + 1e-12)
      out.push(`Prism ${what}: Helix ${got}, Prism ${shown}`);
  };
  // Four groups of unequal sizes and SDs (lot 1).
  // prettier-ignore
  const lot1 = table(["Title", "Control", "Low", "Mid", "High"], [
    ["", "12.1", "13.4", "15.8", "19.9"], ["", "11.4", "14.1", "16.9", "24.3"], ["", "13.0", "12.8", "14.7", "21.7"],
    ["", "12.6", "15.2", "17.4", "26.8"], ["", "10.9", "13.9", "16.1", "18.4"], ["", "11.8", "14.6", "15.3", "23.1"],
    ["", "12.6", "13.1", "18.2", ""], ["", "13.3", "", "16.6", ""],
  ]);
  const desc = await runAnalysis("descriptive-statistics", lot1);
  // prettier-ignore
  const shown = { q1: [11.50, 13.10, 15.43, 19.53], q3: [12.90, 14.60, 17.28, 24.93], cv: [6.687, 6.113, 6.953, 13.59], geoMean: [12.19, 13.85, 16.34, 22.19] };
  for (const [k, values] of Object.entries(shown))
    values.forEach((x, i) =>
      same(`${k} of group ${i + 1}`, "error" in desc ? null : desc.groups[i][k as keyof typeof shown], x),
    );
  const ps = (r: Awaited<ReturnType<typeof runAnalysis>>) =>
    "error" in r ? [] : (r.comparisons ?? []).map((c) => c.p);
  const pairs = (label: string, r: Awaited<ReturnType<typeof runAnalysis>>, prism: (number | string)[]) =>
    prism.forEach((x, i) => same(`${label}, pair ${i + 1}`, ps(r)[i], x));
  const tukey = await runAnalysis("anova", lot1, { posthoc: "tukey", equalSd: true });
  same("ANOVA F", statOf(tukey, "F"), 50.62);
  same("ANOVA R²", "error" in tukey ? null : tukey.stats.find((s) => s.label.startsWith("R squared"))?.value, 0.8586);
  pairs("Tukey", tukey, [0.2151, 0.0001, "<", 0.0277, "<", "<"]);
  pairs("Bonferroni", await runAnalysis("anova", lot1, { posthoc: "bonferroni", equalSd: true }), [
    0.3393,
    0.0001,
    "<",
    0.0347,
    "<",
    "<",
  ]);
  pairs("Dunnett's T3", await runAnalysis("anova", lot1, { posthoc: "t3", equalSd: false }), [
    0.0114,
    "<",
    0.0011,
    0.0018,
    0.0029,
    0.0183,
  ]);
  pairs("Games-Howell", await runAnalysis("anova", lot1, { posthoc: "games-howell", equalSd: false }), [
    0.01,
    "<",
    0.0012,
    0.0016,
    0.0029,
    0.0143,
  ]);
  pairs("Dunnett", await runAnalysis("anova", lot1, { posthoc: "dunnett", equalSd: true, control: "Control" }), [
    0.1402,
    "<",
    "<",
  ]);
  const kw = await runAnalysis("kruskal-wallis", lot1, { posthoc: "dunn" });
  same("Kruskal-Wallis H", "error" in kw ? null : kw.stats.find((s) => s.label.includes("H"))?.value, 25.42);
  pairs("Dunn", kw, [0.7237, 0.004, "<", 0.4926, 0.0108, 0.7274]);
  // Control vs. High: Student's and Welch's t tests (Prism's difference is High − Control).
  const pair = table(
    ["Title", "Control", "High"],
    lot1.rows.map((r) => [r[0] ?? "", r[1] ?? "", r[4] ?? ""]),
  );
  const two = (equalVariance: boolean) =>
    runAnalysis("compare-two-groups", pair, {
      paired: false,
      gaussian: true,
      equalVariance,
      tails: "two-sided",
    } as AnalysisParams);
  for (const [r, t, df, lo, hi, r2] of [
    [await two(true), 9.133, 12, 7.732, 12.58, 0.8742],
    [await two(false), 7.97, 5.544, 6.974, 13.33, 0.9197],
  ] as const) {
    same("t", Math.abs(statOf(r, "t") ?? NaN), t);
    same("t df", statOf(r, "df"), df);
    same("CI of the difference (upper)", -(statOf(r, "95% CI lower") ?? NaN), hi);
    same("CI of the difference (lower)", -(statOf(r, "95% CI upper") ?? NaN), lo);
    same("t R²", statOf(r, "R squared"), r2);
    same("F of the variances", statOf(r, "F (variance ratio)"), 13.85);
  }
  // Mann-Whitney: Prism's exact P although Control holds ties (12.6 twice).
  const mw = await runAnalysis("compare-two-groups", pair, {
    paired: false,
    gaussian: false,
    tails: "two-sided",
  } as AnalysisParams);
  same("Mann-Whitney P", statOf(mw, "P value"), 0.0007);
  same("Mann-Whitney U", statOf(mw, "Test statistic"), 0);
  same("Mann-Whitney sum of ranks (Control)", statOf(mw, "Sum of ranks (Control)"), 36);
  same("Mann-Whitney sum of ranks (High)", statOf(mw, "Sum of ranks (High)"), 69);
  same("Median difference", -(statOf(mw, "Median difference") ?? NaN), 10.05);
  same("Hodges-Lehmann", -(statOf(mw, "Hodges-Lehmann difference") ?? NaN), 10.2);
  // Eight subjects measured on Day 0 and Day 7 (lot 2): the paired t test (Prism's
  // difference is Day 7 − Day 0).
  // prettier-ignore
  const days = table(["Title", "Day 0", "Day 7"], [["", "10.2", "12.5"], ["", "9.8", "11.9"], ["", "11.5", "13.2"], ["", "10.9", "12.0"], ["", "8.7", "10.9"], ["", "12.1", "14.8"], ["", "10.4", "11.7"], ["", "9.5", "11.1"]]);
  const paired = await runAnalysis("compare-two-groups", days, {
    paired: true,
    gaussian: true,
    tails: "two-sided",
  } as AnalysisParams);
  same("paired t", Math.abs(statOf(paired, "t") ?? NaN), 9.788);
  same("paired df", statOf(paired, "df"), 7);
  same("paired mean of differences", -(statOf(paired, "Mean of differences") ?? NaN), 1.875);
  same("paired CI (lower)", -(statOf(paired, "95% CI upper") ?? NaN), 1.422);
  same("paired CI (upper)", -(statOf(paired, "95% CI lower") ?? NaN), 2.328);
  same("paired R²", statOf(paired, "R squared"), 0.9319);
  // ROUT on columns finds the very outliers Prism 10 finds on the same data, at Q = 1% and
  // 5% (run in Prism by the user, 2026-11-12): clean data, one or two outliers (masking),
  // a skewed column, ties, three values.
  // prettier-ignore
  const prismColumns: Record<string, number[]> = {
    A: [10.2, 9.8, 10.5, 9.6, 10.1, 10.4, 9.9, 10.3, 9.7, 10.0], B: [10.2, 9.8, 10.5, 9.6, 10.1, 10.4, 9.9, 10.3, 9.7, 16.5],
    C: [20.1, 19.6, 20.4, 19.8, 20.2, 19.9, 20.3, 20.0, 19.7, 20.5, 26.8, 27.4], D: [5.1, 4.8, 5.3, 4.9, 5.2, 5.0, 4.7, 6.1],
    E: [3.1, 3.3, 9.0], F: [1.2, 1.5, 1.1, 2.3, 1.8, 3.9, 1.4, 2.7, 1.6, 5.8, 1.3, 2.1, 1.9, 8.2, 1.7],
    G: [7, 7, 7, 7, 8, 7, 7, 8, 7, 12],
    H: [50.3, 48.9, 51.2, 49.5, 50.8, 49.1, 50.1, 51.6, 48.6, 50.4, 49.8, 50.9, 49.3, 50.6, 48.8, 51.1, 49.7, 50.2, 49.9, 53.9],
    I: [100, 102, 98, 101, 99, 103, 97, 100, 140, 60], J: [0.8, 1.1, 0.9, 1.0, 1.2, 0.7, 1.05, 0.95, 1.6],
  };
  const prismTable = table(
    ["Title", ...Object.keys(prismColumns)],
    Array.from({ length: 20 }, (_, r) => [
      "",
      ...Object.values(prismColumns).map((c) => (c[r] == null ? "" : String(c[r]))),
    ]),
  );
  const prismOutliers: Record<number, string> = {
    1: "B 16.5, C 26.8, C 27.4, F 5.8, F 8.2, G 8, G 8, G 12, I 140, I 60",
    5: "B 16.5, C 26.8, C 27.4, F 3.9, F 5.8, F 8.2, G 8, G 8, G 12, H 53.9, I 140, I 60",
  };
  for (const q of [1, 5]) {
    const r = await runAnalysis("outliers", prismTable, { q });
    const found =
      "error" in r
        ? r.error
        : (r.notes ?? "")
            .match(/[A-J] row \d+ \(value [\d.]+\)/g)
            ?.map((f) => f.replace(/ row \d+ \(value ([\d.]+)\)/, " $1"))
            .join(", ");
    if (found !== prismOutliers[q]) out.push(`ROUT at Q = ${q}%: ${found}; Prism: ${prismOutliers[q]}`);
  }
  // The same values as a grouped table's cells (one group, a column's values on each row, as
  // its replicates): each cell searched on its own finds them too, each named by its place.
  const width = Math.max(...Object.values(prismColumns).map((c) => c.length));
  const cells = table(
    ["Title", ...Array.from({ length: width }, (_, i) => `G:Y${i + 1}`)],
    Object.entries(prismColumns).map(([name, c]) => [
      name,
      ...Array.from({ length: width }, (_, i) => String(c[i] ?? "")),
    ]),
    { groups: 1, replicates: width },
  );
  for (const q of [1, 5]) {
    const r = await runAnalysis("outliers", cells, { q });
    const found =
      "error" in r
        ? r.error
        : (r.notes ?? "")
            .match(/G \([A-J]\), Y\d+ \(value [\d.]+\)/g)
            ?.map((f) => f.replace(/G \(([A-J])\), Y\d+ \(value ([\d.]+)\)/, "$1 $2"))
            .join(", ");
    if (found !== prismOutliers[q]) out.push(`ROUT on cells at Q = ${q}%: ${found}; Prism: ${prismOutliers[q]}`);
  }
  return out;
}
