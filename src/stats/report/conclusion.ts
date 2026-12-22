// What a result means, in plain words: the answer first, with its direction, then how large
// it is, its 95% CI and P together; a line per question or data set. Every number is R's
// (read from the result). A result that isn't significant never says the groups are the
// same, only that the data don't show they differ, and how far apart they could truly be
// when the test gives it (its 95% CI). "Significant" is said beside the heading, not here.
import type { Dataset } from "../../lib/dataset";
import { andList, isSignificant, num as plainNum, plural, pText } from "../../lib/format";
import type { AnalysisParams, AnalysisResult, AnalysisType, Analyzed, ComparisonRow } from "../types";
import { factorNames, factorWords, rowName } from "../grouped/base";

type Params = Record<string, unknown> | undefined;
type Num = number | null | undefined;

/** A number in a sentence: its minus a true one. */
const num = (value: Num) => plainNum(value).replace(/^-/, "−");
const size = (value: Num) => num(Math.abs(value ?? NaN));
/** A share as a percentage; one under 100% never rounds to it. */
const percent = (share: Num) =>
  share == null ? "—" : share < 1 && num(share * 100) === "100" ? "more than 99.99%" : `${num(share * 100)}%`;
const ci = (lo: Num, hi: Num) => (lo == null || hi == null ? "" : `95% CI ${num(lo)} to ${num(hi)}`);
/** The 95% CI of a difference said by its size ("lower, by 5"): turned over with it. */
const sizeCi = (d: Num, lo: Num, hi: Num) => ((d ?? 0) < 0 && lo != null && hi != null ? ci(-hi, -lo) : ci(lo, hi));
/** "(the slope, 95% CI 1 to 3; P = 0.01)": what is measured and its CI, then P; what is missing left out. */
const inParens = (what: string, range: string, p: string) =>
  `(${[[what, range].filter(Boolean).join(", "), p].filter(Boolean).join("; ")})`;
const higher = (d: Num) => ((d ?? 0) > 0 ? "higher" : "lower");
/** Above 1, as a ratio: more frequent. */
const more = (ratio: number) => (ratio > 1 ? "more" : "less");

/** How far a difference could truly be, from its 95% CI, its signs said in words. */
function couldBe(lo: number, hi: number): string {
  if (lo === 0 || hi === 0) {
    if (!Number.isFinite(lo)) return "as low or lower";
    if (!Number.isFinite(hi)) return "as high or higher";
  }
  if (!Number.isFinite(lo)) return hi > 0 ? `up to ${num(hi)} higher` : `at least ${size(hi)} lower`;
  if (!Number.isFinite(hi)) return lo < 0 ? `up to ${size(lo)} lower` : `at least ${num(lo)} higher`;
  if (lo >= 0) return `anywhere from ${num(lo)} to ${num(hi)} higher`;
  if (hi <= 0) return `anywhere from ${size(hi)} to ${size(lo)} lower`;
  return `anywhere from ${size(lo)} lower to ${num(hi)} higher`;
}
const ciName = (lo: number, hi: number) => (Number.isFinite(lo) && Number.isFinite(hi) ? "95% CI" : "one-sided 95% CI");

/** What r means, said once after the correlations. */
const SCALE = "r runs from −1 to 1; 0 means no link.";
/** How many comparisons, rows… are named one by one; beyond, they are counted. */
const NAMED = 4;

export function conclusionOf(
  type: AnalysisType,
  params: AnalysisParams | undefined,
  result: AnalysisResult,
  analyzed: Analyzed | undefined,
  table: Dataset,
): string | undefined {
  const p = params as Params;
  const stat = (label: string) => result.stats.find((s) => s.label === label)?.value;
  const statStarting = (start: string) => result.stats.find((s) => s.label.startsWith(start));
  // A P value as written, one-tailed when the test was.
  const tailed = p?.tails === "less" || p?.tails === "greater";
  const P = (value: Num) => (tailed ? `one-tailed ${pText(value)}` : pText(value));
  const sig = (value: Num) => isSignificant(value);
  const [A, B] = result.groups.map((g) => g.name);
  const mean = (i: number) => num(result.groups[i]?.mean);

  switch (type) {
    case "compare-two-groups": {
      const pv = stat("P value");
      if (!A || !B) return undefined;
      const ranks = p?.gaussian === false;
      const over = p?.paired ? ` over the ${analyzed?.sets[0]?.n} pairs` : "";
      // What the data don't show: a one-tailed test looked one way only.
      const unseen = (average: string) =>
        `The data don't show that ${
          tailed
            ? `${A} ${ranks ? "tends to be" : "is"} ${p?.tails === "greater" ? "higher" : "lower"} than ${B}`
            : `${A} and ${B} differ`
        }${average}${over} (${P(pv)}).`;

      if (!ranks && (p?.paired ? p.ratio : p?.lognormal)) {
        const r = stat(p?.paired ? "Geometric mean ratio" : "Ratio of geometric means");
        const [lo, hi] = [stat("95% CI lower"), stat("95% CI upper")];
        const means = p?.paired
          ? ""
          : ` Their geometric means are ${num(stat(`Geometric mean (${A})`))} and ${num(stat(`Geometric mean (${B})`))}.`;
        return sig(pv)
          ? `${A} is ${higher((r ?? 1) - 1)} than ${B}${over}: ${num(r)} times as high ${inParens("", ci(lo, hi), P(pv))}.${means}`
          : `${unseen("")}${means} ${A} could truly be anywhere from ${num(lo)} to ${num(hi)} times ${B} (${tailed ? "one-sided " : ""}95% CI; 1 means equal).`;
      }

      const d = stat(ranks ? "Hodges-Lehmann difference" : p?.paired ? "Mean of differences" : "Mean difference");
      const [lo, hi] = ["lower", "upper"].map((end) => stat(`${ranks ? "Hodges-Lehmann " : ""}95% CI ${end}`));
      const average = ranks ? "" : " on average";
      const means = ranks || p?.paired ? "" : ` Their means are ${mean(0)} and ${mean(1)}.`;
      if (sig(pv))
        return (
          (ranks
            ? d
              ? `${A} tends to be ${higher(d)} than ${B}${over}, by about ${size(d)} `
              : `${A} and ${B} tend to differ${over} `
            : `${A} is ${higher(d)} than ${B}, by ${size(d)} on average${over} `) +
          `${inParens(ranks && d ? "Hodges-Lehmann estimate" : "", sizeCi(d, lo, hi), P(pv))}.${means}`
        );
      if (lo == null || hi == null) return `${unseen(average)}${means} That doesn't prove there is no difference.`;
      const range = `could truly be ${couldBe(lo, hi)}${p?.paired ? average : ""} (${ciName(lo, hi)}).`;
      return means
        ? `${unseen(average)}${means.slice(0, -1)}, but ${A} ${range}`
        : `${unseen(p?.paired ? "" : average)} ${A} ${range}`;
    }

    case "one-sample-t": {
      const value = Number(p?.hypotheticalValue ?? 0);
      const what = p?.lognormal ? "geometric mean" : "mean";
      return result.groups
        .map((g) => {
          const pv = stat(`${g.name} — P value`);
          const asked = tailed ? `is ${p?.tails === "greater" ? "higher" : "lower"} than` : "differs from";
          if (p?.gaussian === false) {
            const d = stat(`${g.name} — Hodges-Lehmann difference`);
            const range = ["lower", "upper"].map((end) => stat(`${g.name} — Hodges-Lehmann 95% CI ${end}`));
            if (sig(pv) && d)
              return `${g.name}: its values tend to be ${higher(d)} than ${num(value)}, by about ${size(d)} ${inParens("Hodges-Lehmann estimate", sizeCi(d, range[0], range[1]), P(pv))}.`;
            return `${g.name}: ${sig(pv) ? "" : "the data don't show that "}its values tend to ${tailed ? `be ${p?.tails === "greater" ? "higher" : "lower"} than` : "differ from"} ${num(value)} (${P(pv)}).`;
          }
          const at = p?.lognormal ? stat(`${g.name} — Geometric mean`) : g.mean;
          const prefix = `${g.name} — ${p?.lognormal ? "Geometric mean" : "Mean"} 95% CI`;
          const how = inParens("", ci(stat(`${prefix} lower`), stat(`${prefix} upper`)), P(pv));
          const apart = (at ?? value) === value ? "differs from" : `is ${higher((at ?? 0) - value)} than`;
          return sig(pv)
            ? `${g.name}: its ${what}, ${num(at)}, ${apart} ${num(value)} ${how}.`
            : `${g.name}: the data don't show that its ${what}, ${num(at)}, ${asked} ${num(value)} ${how}.`;
        })
        .join("\n");
    }

    case "anova":
    case "rm-anova":
    case "kruskal-wallis":
    case "friedman": {
      const pv = stat("P value");
      const ranks = type === "kruskal-wallis" || type === "friedman";
      const matched = type === "rm-anova" || type === "friedman" ? "matched " : "";
      const center = p?.lognormal ? "geometric mean" : "mean";
      const pairs = pairLines(result, p, ranks ? "ranks" : p?.lognormal ? "ratios" : "means");
      if (!sig(pv))
        return [
          `The data don't show that the ${ranks ? "" : `${center}s of the `}${result.groups.length} ${matched}groups differ (${P(pv)}). That doesn't prove they are ${ranks ? "alike" : "equal"}.`,
          ...(pairs?.some ? ["The comparisons still find a difference:", ...pairs.lines] : []),
        ].join("\n");
      const r2 = type === "anova" ? stat("R squared (eta squared)") : undefined;
      const share =
        r2 == null
          ? ""
          : ` Which group a value is in accounts for ${percent(r2)} of the variation (R²${p?.lognormal ? ", of the logarithms" : ""}).`;
      const unnamed = pairs && !pairs.some ? ", but the comparisons don't show which ones differ" : "";
      return [
        (ranks
          ? `The ${matched}groups don't all tend to have the same values (${P(pv)})`
          : `The ${matched}groups don't all have the same ${center} (${P(pv)})`) +
          `${unnamed}.${share}` +
          (pairs ? "" : " To know which ones differ, add a post-hoc test."),
        ...(pairs?.some ? pairs.lines : []),
      ].join("\n");
    }

    case "two-way-anova":
      return twoWay(result, table, p, P);

    case "multiple-t-tests": {
      const rows = stat("Rows compared") ?? 0;
      const differ = (result.comparisons ?? []).filter((c) => sig(c.p));
      const named = differ.map((c) =>
        p?.gaussian === false || !c.diff ? c.group1 : `${c.group1} (${A} ${higher(c.diff)})`,
      );
      const each =
        rows < 2
          ? ""
          : p?.correction === "none"
            ? ` Each row is tested on its own, without correction: with ${rows} rows, some can differ by chance.`
            : ` Each P value is corrected for testing ${rows} rows.`;
      return differ.length
        ? `${A} and ${B} differ in ${differ.length} of ${plural(rows, "row")}${differ.length <= NAMED ? `: ${andList(named)}` : ""}.${each}`
        : `The data don't show a difference between ${A} and ${B} in ${rows > 1 ? `any of the ${rows} rows` : "the row compared"}.${each}`;
    }

    case "correlation":
    case "correlation-matrix": {
      const coefficient = p?.method === "spearman" ? "Spearman r" : "r";
      const one = (x: string, y: string, r: Num, pv: Num, lo?: Num, hi?: Num) => {
        const at = `${coefficient} = ${num(r)}`;
        if (sig(pv))
          return `${y} tends to ${(r ?? 0) > 0 ? "rise" : "fall"} as ${x} rises ${inParens(at, ci(lo, hi), P(pv))}.`;
        return (
          `The data don't show that ${x} and ${y} are correlated ${inParens(at, "", P(pv))}. ` +
          (lo != null && hi != null
            ? `Their true correlation could be anywhere from ${num(lo)} to ${num(hi)} (95% CI).`
            : "That doesn't prove there is no link.")
        );
      };
      if (result.matrix) {
        const { r, p: ps, variables } = result.matrix;
        const pairs = variables.flatMap((x, i) =>
          variables.flatMap((y, j) => (j > i && ps[i][j] != null ? [{ x, y, r: r[i][j], p: ps[i][j] }] : [])),
        );
        if (!pairs.length) return undefined;
        if (pairs.length === 1) return `${one(pairs[0].x, pairs[0].y, pairs[0].r, pairs[0].p)}\n${SCALE}`;
        const yes = pairs.filter((c) => sig(c.p)).sort((a, b) => Math.abs(b.r ?? 0) - Math.abs(a.r ?? 0));
        const [top] = yes;
        const alone =
          " Each pair is tested on its own, without correction: with many pairs, some can come out by chance.";
        return top
          ? `${yes.length} of ${pairs.length} pairs of variables ${yes.length > 1 ? "are correlated, most strongly" : "is correlated:"} ${top.x} and ${top.y} ${inParens(`${coefficient} = ${num(top.r)}`, "", P(top.p))}.${alone}`
          : `The data don't show a correlation in any of the ${pairs.length} pairs of variables. That doesn't prove there is none.`;
      }
      if (result.correlations) {
        const x = table.sets[0]?.name ?? "X";
        const lines = result.correlations
          .filter((c) => c.r != null)
          .map((c) => one(x, c.variable, c.r, c.p, c.low, c.high));
        return [...lines, SCALE].join("\n");
      }
      return A && B
        ? `${one(A, B, stat(p?.method === "spearman" ? "Spearman r" : "Pearson r"), stat("P value"), stat("95% CI lower"), stat("95% CI upper"))}\n${SCALE}`
        : undefined;
    }

    case "linear-regression": {
      const one = (X: string, Y: string, slope: Num, lo: Num, hi: Num, pv: Num, r2: Num) => {
        if (sig(pv))
          return (
            `${Y} ${(slope ?? 0) > 0 ? "rises" : "falls"} with ${X}, by ${size(slope)} for each unit of ${X} ${inParens((slope ?? 0) > 0 ? "the slope" : "", sizeCi(slope, lo, hi), P(pv))}.` +
            (r2 == null || p?.forceOrigin ? "" : ` ${X} accounts for ${percent(r2)} of ${Y}'s variation (R²).`)
          );
        const range =
          lo == null || hi == null
            ? ""
            : lo < 0 && hi > 0
              ? ` For each unit of ${X}, ${Y} could truly do anything from fall by ${size(lo)} to rise by ${num(hi)} (95% CI of the slope).`
              : ` The slope could truly be anywhere from ${num(lo)} to ${num(hi)} (95% CI).`;
        return `The data don't show that ${Y} changes with ${X} (${P(pv)}).${range}`;
      };
      if (result.fit) {
        const rows = result.fit.rows;
        const at = (start: string) => rows.findIndex((r) => r.label.startsWith(start));
        return result.fit.sets
          .map((set, i) => {
            const [lo, hi] = rows[at("Slope") + 1]?.ranges?.[i] ?? [];
            const value = (start: string) => rows[at(start)]?.values?.[i];
            return one(table.sets[0]?.name ?? "X", set, value("Slope"), lo, hi, value("P value"), value("R squared"));
          })
          .join("\n");
      }
      if (!A || !B) return undefined;
      const [lo, hi] = [stat("Slope 95% CI lower"), stat("Slope 95% CI upper")];
      return one(A, B, stat("Slope"), lo, hi, stat("P value (slope ≠ 0)"), stat("R squared"));
    }

    case "nonlinear-regression": {
      const fit = result.fit;
      if (!fit) return undefined;
      const pv = stat("P value");
      if (pv !== undefined) {
        const [a, b] = fit.sets;
        const how = `(${P(pv)}, extra sum-of-squares F test)`;
        if (p?.compare === "all")
          return sig(pv)
            ? `${a} and ${b} follow different curves: one curve for both fits clearly worse ${how}.`
            : `The data don't show that ${a} and ${b} follow different curves ${how}: one curve may describe both.`;
        const midpoint = fit.rows.find((r) => /^(EC50|IC50)$/.test(r.label));
        const [x, y] = midpoint?.values ?? [];
        const their =
          midpoint && x != null && y != null ? `: their ${midpoint.label}s are ${num(x)} and ${num(y)}` : "";
        return sig(pv)
          ? their
            ? `${a} reaches half of its effect at a ${higher(x! - y!)} concentration than ${b}${their} ${how}.`
            : `${a} and ${b} reach half of their effect at different concentrations ${how}.`
          : `The data don't show that ${a} and ${b} reach half of their effect at different concentrations${their} ${how}.`;
      }
      return fit.sets
        .map((set, i) => curveSentence(set, i, p?.model as string, result, table.sets[0]?.name ?? "X"))
        .join("\n");
    }

    case "logistic-regression": {
      const [or, lo, hi, pv, x50] = [
        stat("Odds ratio (per unit of X)"),
        stat("Odds ratio 95% CI lower"),
        stat("Odds ratio 95% CI upper"),
        stat("P value (likelihood ratio test)"),
        stat("X at 50% probability"),
      ];
      const [X, Y] = [A ?? "X", B ?? "Y"];
      if (sig(pv))
        return (
          `${Y} becomes ${more(or ?? 1)} likely as ${X} rises: each unit multiplies its odds by ${num(or)} ${inParens("", ci(lo, hi), P(pv))}.` +
          (x50 == null ? "" : ` It is as likely as not when ${X} is ${num(x50)}.`)
        );
      return (
        `The data don't show that ${X} changes how likely ${Y} is (${P(pv)}).` +
        (lo == null || hi == null
          ? ""
          : ` Each unit of ${X} could truly multiply its odds by anywhere from ${num(lo)} to ${num(hi)} (95% CI; 1 means no change).`)
      );
    }

    case "area-under-curve":
      return (result.areas ?? []).map((a) => `The area under ${a.variable}'s curve is ${num(a.area)}.`).join("\n");

    case "multiple-regression": {
      const pv = stat("P value (model)");
      const Y = A ?? "Y";
      const terms = (result.coefficients ?? []).filter((c) => c.term !== "Intercept");
      const yes = terms.filter((c) => sig(c.p));
      const no = terms.filter((c) => !sig(c.p));
      // "rises with A (by 2 per unit; P = 0.01) and with B (…)".
      const moves = (verb: string, up: boolean) => {
        const list = yes.filter((c) => (c.estimate ?? 0) > 0 === up);
        return list.length
          ? [`${verb} ${andList(list.map((c) => `with ${c.term} (by ${size(c.estimate)} per unit; ${P(c.p)})`))}`]
          : [];
      };
      const held = terms.length > 1 ? "With the others held constant, " : "";
      const effects = `${Y} ${[...moves("rises", true), ...moves("falls", false)].join("; it ")}.`;
      if (!sig(pv))
        return (
          `The data don't show that the predictors, together, explain ${Y} (${P(pv)}).` +
          (yes.length
            ? ` Yet, with the others held constant, ${effects} Among several, one can come out by chance.`
            : "")
        );
      return [
        `Together, the predictors account for ${percent(stat("R squared"))} of ${Y}'s variation (R²; ${P(pv)}).`,
        ...(yes.length ? [held + effects] : []),
        ...(no.length
          ? [
              yes.length
                ? `The data don't show an effect of ${no.length > 1 ? "their" : "its"} own for ${andList(no.map((c) => `${c.term} (${P(c.p)})`))}.`
                : `${held || "But "}the data don't show an effect of its own for any predictor.`,
            ]
          : []),
      ].join("\n");
    }

    case "chi-square": {
      const first = analyzed?.sets[0]?.name ?? "";
      const pv = result.stats.find((s) => s.p)?.value;
      const risk = statStarting("Relative risk (");
      if (risk) {
        const [a, b] = table.titles
          .map((t, r) => ({ t, r }))
          .filter(({ r }) => table.columns.some((c) => c.byRow[r] != null))
          .map(({ t, r }) => t || `Row ${r + 1}`);
        const [lo, hi] = [stat("Relative risk 95% CI lower"), stat("Relative risk 95% CI upper")];
        const rr = risk.value;
        if (sig(pv)) {
          const said = `${first} is ${(statStarting("Difference of risks (")?.value ?? 0) > 0 ? "more" : "less"} frequent in ${a} than in ${b}`;
          // None in one of the rows: no ratio to give.
          return rr
            ? `${said}: ${num(rr)} times as frequent ${inParens("the relative risk", ci(lo, hi), P(pv))}.`
            : `${said} (${P(pv)}).`;
        }
        return (
          `The data don't show that ${first} is more or less frequent in ${a} than in ${b} (${P(pv)}). ` +
          (rr && lo != null && hi != null
            ? `It could truly be anywhere from ${num(lo)} to ${num(hi)} times as frequent (95% CI; 1 means equal).`
            : "That doesn't prove it is as frequent in both.")
        );
      }
      if (stat("Chi-square for trend") !== undefined)
        return sig(pv)
          ? `${first} tends to become ${result.trend === "falls" ? "less" : "more"} frequent from the first row to the last (${P(pv)}).`
          : `The data don't show that ${first} becomes more or less frequent from the first row to the last (${P(pv)}).`;
      return sig(pv)
        ? `The rows don't all split across the columns in the same way (${P(pv)}). The link's strength is ${num(stat("Cramér's V"))}, from 0 (none) to 1 (Cramér's V).`
        : `The data don't show that the rows split across the columns differently (${P(pv)}).`;
    }

    case "survival": {
      const pv = stat("P value");
      const groups = result.survivalGroups ?? [];
      const names = groups.map((g) => g.group);
      const medians = groups.length
        ? ` Median survival: ${groups.map((g) => `${g.group} ${g.median == null ? "not reached" : num(g.median)}`).join(", ")}.`
        : "";
      const pairs = pairLines(result, p, "ranks");
      const found = pairs?.some ? pairs.lines : [];
      const still = found.length && !sig(pv) ? ["The comparisons still find a difference:"] : [];
      if (result.subtitle?.includes("trend")) {
        const how = `in the table's order (test for trend, ${P(pv)})`;
        return [
          (sig(pv)
            ? `Survival tends to get ${result.trend === "falls" ? "shorter" : "longer"} from ${names[0]} to ${names.at(-1)}, ${how}.`
            : `The data don't show that survival gets longer or shorter from ${names[0]} to ${names.at(-1)}, ${how}.`) +
            medians,
          ...still,
          ...found,
        ].join("\n");
      }
      if (groups.length > 2)
        return [
          (sig(pv)
            ? `Survival isn't the same in all ${groups.length} groups (${P(pv)})${pairs && !pairs.some ? ", but the comparisons don't show which ones differ" : ""}.`
            : `The data don't show that survival differs among the ${groups.length} groups (${P(pv)}). That doesn't prove it is the same.`) +
            medians,
          ...still,
          ...found,
        ].join("\n");
      const [a, b] = names;
      const at = result.stats.findIndex((s) => s.label.startsWith("Hazard ratio (log-rank)"));
      const [hr, lo, hi] = [0, 1, 2].map((k) => (at < 0 ? undefined : result.stats[at + k]?.value));
      if (sig(pv))
        return (
          `Survival differs between ${a} and ${b} (${P(pv)}).${medians}` +
          (hr
            ? `\nThe event is ${more(hr)} frequent in ${a}: at any time, ${num(hr)} times as frequent as in ${b} ${inParens("log-rank hazard ratio", ci(lo, hi), "")}.`
            : "")
        );
      return (
        `The data don't show that survival differs between ${a} and ${b} (${P(pv)}).${medians} ` +
        (hr && lo != null && hi != null
          ? `At any time, the event could truly be anywhere from ${num(lo)} to ${num(hi)} times as frequent in ${a} as in ${b} (log-rank hazard ratio, 95% CI; 1 means equal).`
          : "That doesn't prove it is the same.")
      );
    }

    case "cox":
      return (result.hazardRatios ?? [])
        .map((h) => {
          const [g, ref] = h.comparison.split(" vs. ");
          if (h.ratio == null)
            return (
              `How much more frequent the event is in ${g} or in ${ref} can't be said: one's events all come before the other's.` +
              (result.hazardRatios!.length > 1
                ? ""
                : ` ${sig(stat("P value (likelihood ratio test)")) ? "Their survival differs" : "The data don't show that their survival differs"} (likelihood ratio test, ${P(stat("P value (likelihood ratio test)"))}).`)
            );
          if (sig(h.p))
            return `The event is ${more(h.ratio)} frequent in ${g} than in ${ref}: at any time, ${num(h.ratio)} times as frequent ${inParens("hazard ratio", ci(h.low, h.high), P(h.p))}.`;
          return (
            `The data don't show that the event is more or less frequent in ${g} than in ${ref} (${P(h.p)}).` +
            (h.low == null || h.high == null
              ? ""
              : ` At any time, it could truly be anywhere from ${num(h.low)} to ${num(h.high)} times as frequent (hazard ratio, 95% CI; 1 means equal).`)
          );
        })
        .join("\n");

    case "outliers": {
      const found = (result.outlierGroups ?? []).filter((g) => g.outliers > 0);
      const total = found.reduce((a, g) => a + g.outliers, 0);
      const values = stat("Total observations");
      if (!total) return `No outlier found among the ${values} values.`;
      const where =
        found.length > 1 ? `: ${found.map((g) => `${g.outliers} in ${g.group}`).join(", ")}` : `, in ${found[0].group}`;
      return `${total} of ${values} values ${total > 1 ? "are outliers" : "is an outlier"}${where}.`;
    }
  }
}

/** The post-hoc comparisons in lines, those that differ first: each named with its direction
 *  and size (means, or their ratios; ranks and survival say neither), up to four; none when
 *  the test made no comparison. `some`: whether any differs. */
function pairLines(
  result: AnalysisResult,
  p: Params,
  of: "means" | "ratios" | "ranks",
): { some: boolean; lines: string[] } | undefined {
  const pairs = (result.comparisons ?? []).filter((c) => c.group2);
  if (!pairs.length) return undefined;
  const differ = pairs.filter((c) => isSignificant(c.p));
  const same = pairs.filter((c) => !isSignificant(c.p));
  const control = p?.posthoc === "dunnett" && typeof p.control === "string" ? p.control : undefined;
  if (differ.length > NAMED)
    return {
      some: true,
      lines: [
        control
          ? `${differ.length} of ${pairs.length} groups differ from ${control}: see the comparisons below.`
          : `${differ.length} of ${pairs.length} pairs differ: see the comparisons below.`,
      ],
    };
  const said = ({ group1: a, group2: b, diff, low, high, p }: ComparisonRow) => {
    if (of === "ranks" || diff == null) return `${a} and ${b} differ (${pText(p)})`;
    return of === "ratios"
      ? `${a} is ${higher(diff - 1)} than ${b}: ${num(diff)} times as high ${inParens("", ci(low, high), pText(p))}.`
      : `${a} is ${higher(diff)} than ${b}, by ${size(diff)} ${inParens("", sizeCi(diff, low, high), pText(p))}.`;
  };
  const others = same.map((c) => (c.group1 === control ? c.group2 : c.group1));
  const rest = !same.length
    ? []
    : control && others.length <= NAMED
      ? [
          `The data don't show that ${others.length > 1 ? `${others.slice(0, -1).join(", ")} or ${others.at(-1)}` : others[0]} differs from ${control}.`,
        ]
      : [`The data don't show a difference in the other ${same.length > 1 ? `${same.length} pairs` : "pair"}.`];
  const lines = of === "ranks" ? [`${differ.map(said).join(", ")}.`] : differ.map(said);
  return { some: differ.length > 0, lines: [...lines, ...rest] };
}

/** What a fitted curve says of one data set, in plain words: what its parameters mean (the
 *  level it tends to, where it is halfway, how fast it doubles or halves…), each with its
 *  95% CI, then how much of the variation the curve accounts for. Every number R's. */
function curveSentence(set: string, i: number, model: string, result: AnalysisResult, xName: string): string {
  const fit = result.fit!;
  const rows = fit.rows;
  const row = (label: string) => rows.findIndex((r) => r.label === label);
  // A best-fit value of this data set and its 95% CI (the row after it), or a parameter of
  // it (named "Set — Term" when several were fitted): the value, then its CI apart.
  const best = (label: string): [string, string] => {
    const at = row(label);
    const range = rows[at + 1]?.ranges?.[i];
    return [num(rows[at]?.values?.[i]), range ? ci(range[0], range[1]) : ""];
  };
  const param = (term: string): [string, string] => {
    const c = result.coefficients?.find((k) => k.term === term || k.term === `${set} — ${term}`);
    return [num(c?.estimate), c ? ci(c.low, c.high) : ""];
  };
  const [Y, X] = [set, xName];
  const at0 = (term: string) =>
    result.coefficients?.find((k) => k.term === term || k.term === `${set} — ${term}`)?.estimate ?? 0;
  /** A time (a half-life, a doubling time) without its sign, which its sentence says in words. */
  const time = (label: string): [string, string] => {
    const at = row(label);
    const t = rows[at]?.values?.[i];
    const [lo, hi] = rows[at + 1]?.ranges?.[i] ?? [];
    return [size(t), sizeCi(t, lo, hi)];
  };
  const toward = at0("Y0") > at0("Plateau") ? "falls toward" : "rises toward";
  const logX = model.endsWith("logx");
  let what: string | undefined;
  switch (model) {
    case "michaelis-menten":
    case "hyperbola": {
      const [top, low] = model === "hyperbola" ? ["Bmax", "Kd"] : ["Vmax", "Km"];
      const [max, maxCi] = param(top);
      const [half, halfCi] = param(low);
      what =
        at0(low) > 0
          ? `${Y} ${at0(top) > 0 ? "rises toward a maximum" : "falls toward a minimum"} of ${max} ${inParens(`the ${top}`, maxCi, "")}, and reaches half of it when ${X} is ${half} ${inParens(`the ${low}`, halfCi, "")}.`
          : undefined;
      if (!what) return `The ${low} fitted, ${half}, is below 0, which means nothing: ${Y} doesn't follow this curve.`;
      break;
    }
    case "exponential-growth": {
      const [t, range] = time("Doubling time");
      const [doubles, name] = at0("K") > 0 ? ["doubles", "doubling time"] : ["halves", "half-life"];
      what = `${Y} ${doubles} every ${t} units of ${X} ${inParens(`its ${name}`, range, "")}.`;
      break;
    }
    case "logistic-growth":
    case "gompertz-growth": {
      const [max, maxCi] = param("YM");
      const [up, below] = [at0("K") > 0, at0("Y0") < at0("YM")];
      what = !up
        ? `${Y} ${below ? "falls" : "rises"} from ${param("Y0")[0]}, away from the curve's maximum of ${max} ${inParens("YM", maxCi, "")}: it doesn't grow with ${X}.`
        : !below
          ? `${Y} falls from ${param("Y0")[0]} toward ${max} ${inParens("YM", maxCi, "")}: it doesn't grow with ${X}.`
          : `${Y} grows from ${param("Y0")[0]} toward a maximum of ${max} ${inParens("YM", maxCi, "")}, in an S shape${model === "gompertz-growth" ? " whose steepest point comes early, at about 37% of the maximum" : ""}.`;
      break;
    }
    case "two-phase-decay": {
      const [fast, fastCi] = best("Half-life (fast)");
      const [slow, slowCi] = best("Half-life (slow)");
      what = `${Y} ${toward} a plateau of ${param("Plateau")[0]} in two phases: a fast one, ${param("PercentFast")[0]}% of the way, with a half-life of ${fast} units of ${X}${fastCi && ` (${fastCi})`}, and a slow one with a half-life of ${slow}${slowCi && ` (${slowCi})`}.`;
      break;
    }
    case "one-phase-decay": {
      const [t, range] = time("Half-life");
      what =
        at0("K") > 0
          ? `${Y} ${toward} a plateau of ${param("Plateau")[0]}, halving its distance to it every ${t} units of ${X} ${inParens("its half-life", range, "")}.`
          : `${Y} moves away from ${param("Plateau")[0]}, ever faster, doubling its distance to it every ${t} units of ${X}${range && ` (${range})`}: it doesn't tend to a plateau.`;
      break;
    }
    case "line": {
      const [slope, range] = param("Slope");
      what = `${Y} changes by ${slope} for each unit of ${X}${range && ` (${range})`}.`;
      break;
    }
    case "semilog-line": {
      const [slope, range] = param("Slope");
      what = `${Y} changes in proportion to the logarithm of ${X}: by ${slope} for each unit of ln(${X})${range && ` (${range})`}.`;
      break;
    }
    case "quadratic":
    case "cubic":
      what = `A ${model === "quadratic" ? "second" : "third"}-order polynomial describes how ${Y} changes with ${X} (its coefficients below).`;
      break;
    default: {
      // Dose-response: between two plateaus, halfway at the EC50 or IC50.
      const mid = row("IC50") >= 0 ? "IC50" : "EC50";
      const [at, range] = row(mid) >= 0 ? best(mid) : param(mid);
      // An ECF reported too: where the curve has come F % of the way.
      const other = rows.find((r) => /^(EC|IC)\d+$/.test(r.label) && r.label !== mid)?.label;
      const [otherAt, otherRange] = other ? best(other) : ["", ""];
      what =
        `${Y} runs between two plateaus, ${param("Bottom")[0]} and ${param("Top")[0]}, and is halfway between them ` +
        `${logX ? "at a concentration of" : `when ${X} is`} ${at} ${inParens(`the ${mid}`, range, "")}.` +
        (other
          ? ` It ${other.startsWith("IC") ? `has fallen ${other.slice(2)}% of the way` : `is ${other.slice(2)}% of the way from the first to the second`} at ${otherAt} ${inParens(`the ${other}`, otherRange, "")}.`
          : "");
    }
  }
  const r2 = rows[row("R squared")]?.values?.[i];
  const left = (result.curveOutliers ?? []).filter((o) => o.set === set).length;
  return (
    what +
    (r2 != null && r2 < 0
      ? ` The curve describes ${Y} worse than a flat line at its mean (R² = ${num(r2)}).`
      : ` The curve accounts for ${percent(r2)} of the variation in ${Y} (R²).`) +
    (left ? ` ROUT left out ${plural(left, "outlier")}.` : "")
  );
}

/** A two-way ANOVA in plain words, a line per question, each opening with what it is about:
 *  the groups' factor, the rows' factor (as the table names them), their interaction, then
 *  the comparisons. Means are R's, those the test compares. */
function twoWay(result: AnalysisResult, table: Dataset, p: Params, P: (v: number | null | undefined) => string) {
  const names = factorNames(table.factors);
  // A factor's words inside a sentence: its name, or "the groups", "the row".
  const groupsWord = table.factors?.groups ?? "the groups";
  const rowsWord = table.factors?.rows ?? "the row";
  const pOf = (key: string) => result.sources?.find((s) => s.key === key)?.p;
  // A factor's line, its means said when the test compares them (not ranks).
  const overall = (name: string, p: number | null | undefined, means: AnalysisResult["rowMeans"]) =>
    !isSignificant(p)
      ? `${name}: the data don't show an overall difference (${P(p)}).`
      : means && means.length <= 2 * NAMED
        ? `${name}: the means differ overall (${P(p)}): ${means.map((m) => `${m.name} ${num(m.mean)}`).join(", ")}.`
        : `${name}: the ${means ? "means" : "values"} differ overall (${P(p)}).`;

  const compared = (result.comparisons ?? []).filter((c) => c.cells && c.p != null);
  const pg = pOf("g");
  const [a, b, more] = result.groupMeans ?? [];
  const lines = [
    isSignificant(pg) && b && !more
      ? `${names.groups}: ${a.name}'s mean (${num(a.mean)}) is ${higher((a.mean ?? 0) - (b.mean ?? 0))} than ${b.name}'s (${num(b.mean)}) overall (${P(pg)}).`
      : overall(names.groups, pg, result.groupMeans),
    overall(names.rows, pOf("r"), result.rowMeans),
  ];

  const pi = pOf("i");
  if (pi !== undefined)
    lines.push(
      isSignificant(pi)
        ? `Interaction: the effect of ${groupsWord} depends on ${rowsWord} (${P(pi)}): ${compared.length ? "read the comparisons, not only the overall effects" : "the overall effects alone don't say it all"}.`
        : `Interaction: the data don't show that the effect of ${groupsWord} depends on ${rowsWord} (${P(pi)}).`,
    );

  if (compared.length) lines.push(comparedIn(compared, table, p, P));
  return lines.join("\n");
}

/** A two-way ANOVA's comparisons in a line: where its two groups (or rows) differ, each
 *  family named, when each family holds one comparison; else how many pairs differ. */
function comparedIn(compared: ComparisonRow[], table: Dataset, p: Params, P: (v: number | null | undefined) => string) {
  const byRow = p?.posthocTarget === "groups";
  // Each comparison's family: the row its groups are compared at, or the group its rows are.
  const family = (c: ComparisonRow) => (byRow ? rowName(table.titles, c.cells![0].row) : c.cells![0].group);
  const families = new Set(compared.map(family));
  const differ = compared.filter((c) => isSignificant(c.p));
  if (families.size !== compared.length) {
    const named =
      differ.length && differ.length <= 4 ? `: ${differ.map((c) => `${c.group1} vs. ${c.group2}`).join(", ")}` : "";
    return `Comparisons: ${differ.length} of ${compared.length} pairs differ${named}.`;
  }
  // One comparison per family: its two members, named as compared (a group, or a row).
  const [a, b] = byRow
    ? [compared[0].cells![0].group, compared[0].cells![1].group]
    : [rowName(table.titles, compared[0].cells![0].row), rowName(table.titles, compared[0].cells![1].row)];
  const at = (cs: ComparisonRow[]) => andList(cs.map((c) => `${family(c)} (${P(c.p)})`));
  const same = compared.filter((c) => !isSignificant(c.p));
  const words = factorWords(table.factors);
  const within = byRow ? `At each ${words.rows.one}` : `Within each ${words.groups.one}`;
  const where = byRow ? "at" : "in";
  return differ.length
    ? `${within}: ${a} and ${b} differ ${where} ${at(differ)}${same.length ? `, not ${where} ${at(same)}` : ""}.`
    : `${within}: the data don't show a difference between ${a} and ${b} ${where} any (${andList(same.map((c) => `${family(c)} ${P(c.p)}`))}).`;
}
