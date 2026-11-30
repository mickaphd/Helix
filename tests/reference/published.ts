/// <reference types="node" />
// Results published in textbooks and papers: Helix must find them.
import { runAnalysis } from "../../src/stats";
import type { AnalysisParams } from "../../src/stats/types";
import { readTable, splitXY, xyPoints } from "../../src/lib/dataset";
import { table, survival3, malformation, freireich, shuttle } from "./tables";
import { R_GRUBBS } from "../../src/stats/column/rout";
import { evalNamedVector } from "../../src/stats/webr";
import { R_MAXIMUM_T } from "../../src/stats/column/anova";
import { statOf } from "./shared";

/** Published worked examples, to the digits printed: effect sizes (Lakens 2013), a relative
 *  risk (Agresti's aspirin table), a larger contingency table (Agresti's party affiliation),
 *  Wilcoxon's signed-rank test (Hollander & Wolfe, its exact P counted by hand), Friedman's
 *  test (Hollander & Wolfe's rounding first base), and the log-rank test for trend against
 *  its textbook formula, computed apart from R. */
export async function publishedDisagreements(): Promise<string[]> {
  const out: string[] = [];
  const same = (what: string, got: number | null | undefined, shown: number, decimals: number) => {
    if (got == null || Math.abs(got - shown) > 0.5 * 10 ** -decimals + 1e-12)
      out.push(`Published ${what}: Helix ${got}, published ${shown}`);
  };

  // Lakens (2013), Table 3: two movies rated by ten people. Between subjects: t(18) = 2.52,
  // difference 1.00 [0.17, 1.83], ds = 1.13, gs = 1.08. Within: t(9) = 4.74, [0.52, 1.48],
  // dz = t / √n.
  // prettier-ignore
  const movies = table(["Title", "Movie 1", "Movie 2"], [[9, 9], [7, 6], [8, 7], [9, 8], [8, 7], [9, 9], [9, 8], [10, 8], [9, 8], [9, 7]].map(([a, b]) => ["", String(a), String(b)]));
  const between = await runAnalysis("compare-two-groups", movies, {
    paired: false,
    gaussian: true,
    equalVariance: true,
    tails: "two-sided",
  } as AnalysisParams);
  same("Lakens t", statOf(between, "t"), 2.52, 2);
  same("Lakens CI lower", statOf(between, "95% CI lower"), 0.17, 2);
  same("Lakens CI upper", statOf(between, "95% CI upper"), 1.83, 2);
  same("Lakens ds", statOf(between, "Cohen's d"), 1.13, 2);
  same("Lakens gs", statOf(between, "Hedges' g"), 1.08, 2);
  const within = await runAnalysis("compare-two-groups", movies, {
    paired: true,
    gaussian: true,
    tails: "two-sided",
  } as AnalysisParams);
  same("Lakens paired t", statOf(within, "t"), 4.74, 2);
  same("Lakens paired CI lower", statOf(within, "95% CI lower"), 0.52, 2);
  same("Lakens paired CI upper", statOf(within, "95% CI upper"), 1.48, 2);
  same("Lakens dz", statOf(within, "Cohen's d"), (statOf(within, "t") ?? NaN) / Math.sqrt(10), 9);

  // Agresti, aspirin and myocardial infarction: placebo's risk 1.82 times aspirin's,
  // 95% CI 1.433 to 2.306 (on the log, as Katz).
  const aspirin = table(
    ["Title", "MI", "No MI"],
    [
      ["Placebo", "189", "10845"],
      ["Aspirin", "104", "10933"],
    ],
  );
  const rr = await runAnalysis("chi-square", aspirin);
  same("aspirin relative risk", statOf(rr, "Relative risk (MI)"), 1.817802, 6);
  same("aspirin RR CI lower", statOf(rr, "Relative risk 95% CI lower"), 1.433031, 6);
  same("aspirin RR CI upper", statOf(rr, "Relative risk 95% CI upper"), 2.305884, 6);

  // Newcombe (1998): 56/70 vs. 48/80, the difference 0.2, its CI 0.0524 to 0.3339 (his
  // method 10); the companion paper's 81/263, Wilson's CI 0.2553 to 0.3662 (as sensitivity).
  const newcombe = table(
    ["Title", "Yes", "No"],
    [
      ["A", "56", "14"],
      ["B", "48", "32"],
    ],
  );
  const nc = await runAnalysis("chi-square", newcombe, { test: "chi-square" } as AnalysisParams);
  same("Newcombe difference", statOf(nc, "Difference of risks (Yes)"), 0.2, 9);
  same("Newcombe CI lower", statOf(nc, "Difference of risks 95% CI lower"), 0.0524, 4);
  same("Newcombe CI upper", statOf(nc, "Difference of risks 95% CI upper"), 0.3339, 4);
  same("NNT", statOf(nc, "Number needed to treat"), 5, 9);
  same("NNT CI lower", statOf(nc, "Number needed to treat 95% CI lower"), 1 / 0.3339, 2);
  const wilson = table(
    ["Title", "Present", "Absent"],
    [
      ["Positive", "81", "5"],
      ["Negative", "182", "40"],
    ],
  );
  const ws = await runAnalysis("chi-square", wilson);
  same("Wilson CI lower (sensitivity 81/263)", statOf(ws, "Sensitivity 95% CI lower"), 0.2553, 4);
  same("Wilson CI upper (sensitivity 81/263)", statOf(ws, "Sensitivity 95% CI upper"), 0.3662, 4);

  // Agresti, the same malformations by drinks with scores 1 to 5: M² = 1.83, P = 0.18.
  const trendTest = await runAnalysis("chi-square", malformation, { test: "trend" } as AnalysisParams);
  same("Agresti trend M²", statOf(trendTest, "Chi-square for trend"), 1.83, 2);
  same("Agresti trend P", statOf(trendTest, "P value"), 0.18, 2);

  // Agresti, party affiliation by gender (GSS 1991): X² = 7.01, df 2, P = 0.030;
  // Cramér's V = √(X² / N).
  const party = table(
    ["Title", "Democrat", "Independent", "Republican"],
    [
      ["Female", "279", "73", "225"],
      ["Male", "165", "47", "191"],
    ],
  );
  const chi = await runAnalysis("chi-square", party);
  same("party X²", statOf(chi, "Chi-square"), 7.01, 2);
  same("party df", statOf(chi, "df"), 2, 0);
  same("party P", statOf(chi, "P value"), 0.03, 3);
  same("party Cramér's V", statOf(chi, "Cramér's V"), Math.sqrt((statOf(chi, "Chi-square") ?? NaN) / 980), 12);

  // Hollander & Wolfe, Hamilton depression scale at two visits: 9 pairs, one sum of ranks
  // 40 (the other 5); exactly 10 of the 2^9 sign patterns give 5 or less, so P = 20 / 512.
  const visits = table(
    ["Title", "First", "Second"],
    [
      [1.83, 0.878],
      [0.5, 0.647],
      [1.62, 0.598],
      [2.48, 2.05],
      [1.68, 1.06],
      [1.88, 1.29],
      [1.55, 1.06],
      [3.06, 3.14],
      [1.3, 1.29],
    ].map(([a, b]) => ["", String(a), String(b)]),
  );
  const wilcoxon = await runAnalysis("compare-two-groups", visits, {
    paired: true,
    gaussian: false,
    tails: "two-sided",
  } as AnalysisParams);
  same("Wilcoxon sum of ranks", statOf(wilcoxon, "Test statistic"), 40, 0);
  same("Wilcoxon exact P", statOf(wilcoxon, "P value"), 20 / 512, 12);

  // Hollander & Wolfe, 22 players rounding first base three ways: Friedman 11.14, df 2.
  // prettier-ignore
  const rounding = [[5.4, 5.5, 5.55], [5.85, 5.7, 5.75], [5.2, 5.6, 5.5], [5.55, 5.5, 5.4], [5.9, 5.85, 5.7], [5.45, 5.55, 5.6], [5.4, 5.4, 5.35], [5.45, 5.5, 5.35], [5.25, 5.15, 5], [5.85, 5.8, 5.7], [5.25, 5.2, 5.1], [5.65, 5.55, 5.45], [5.6, 5.35, 5.45], [5.05, 5, 4.95], [5.5, 5.5, 5.4], [5.45, 5.55, 5.5], [5.55, 5.55, 5.35], [5.45, 5.5, 5.55], [5.5, 5.45, 5.25], [5.65, 5.6, 5.4], [5.7, 5.65, 5.55], [6.3, 6.3, 6.25]];
  const friedman = await runAnalysis(
    "friedman",
    table(
      ["Title", "Round Out", "Narrow Angle", "Wide Angle"],
      rounding.map((r) => ["", ...r.map(String)]),
    ),
    { posthoc: "none" },
  );
  same("Friedman statistic", statOf(friedman, "Friedman statistic (Q)"), 11.14, 2);
  same("Friedman df", statOf(friedman, "df"), 2, 0);

  // The log-rank test for trend as the textbooks write it (Collett 2003, §3.5): at each event
  // time, each group's events minus those expected, scored 1, 2, 3…, over the hypergeometric
  // variance; computed here apart from R.
  const trend = await runAnalysis("survival", survival3, { curveTest: "trend", correction: "holm" });
  const { x, ys } = splitXY(readTable(survival3).columns);
  const subjects = ys.flatMap((y, i) => {
    const p = xyPoints(x!, y);
    return p.x.map((t, k) => ({ t, event: p.y[k] === 1, score: i + 1 }));
  });
  let [u, v] = [0, 0];
  for (const t of [...new Set(subjects.filter((s) => s.event).map((s) => s.t))]) {
    const risk = subjects.filter((s) => s.t >= t);
    const n = risk.length;
    const d = risk.filter((s) => s.t === t && s.event).length;
    const mean = risk.reduce((a, s) => a + s.score, 0) / n;
    const square = risk.reduce((a, s) => a + s.score ** 2, 0) / n;
    u += risk.filter((s) => s.t === t && s.event).reduce((a, s) => a + s.score, 0) - d * mean;
    if (n > 1) v += ((d * (n - d)) / (n - 1)) * (square - mean ** 2);
  }
  same("log-rank test for trend", statOf(trend, "Chi-square"), u ** 2 / v, 9);
  // The space shuttle's O-rings (Dalal et al., 1989): logit = 15.043 − 0.232 × temperature.
  const oring = await runAnalysis("logistic-regression", shuttle);
  const [b0, b1] = "error" in oring ? [] : oring.coefficients!.map((c) => c.estimate!);
  if (b0 == null || Math.abs(b0 - 15.0429) > 5e-4 || Math.abs(b1 - -0.232163) > 5e-6)
    out.push(`Logistic regression of the shuttle data: ${b0}, ${b1}, not 15.0429, -0.232163`);
  // Grubbs' P is 0.05 at his published critical values of G (two-sided, alpha = 0.05).
  const grubbs = await evalNamedVector(
    `${R_GRUBBS}\nc(n5=grubbsP(1.715,5),n10=grubbsP(2.290,10),n20=grubbsP(2.709,20))`,
  );
  for (const [n, p] of Object.entries(grubbs))
    if (p == null || Math.abs(p - 0.05) > 0.001) out.push(`Grubbs' P at the critical G for ${n}: ${p}, not 0.05`);
  // Dunnett's critical values (two-sided, 5%, equal groups) as his tables give them: 2 groups
  // against a control at 10 and 20 df, and 2 to 4 groups at infinite df; and T3's largest of
  // one t, which is that t.
  const dunnett = await evalNamedVector(
    `${R_MAXIMUM_T}\ncv<-function(k,df)uniroot(function(c)dun(c,rep(sqrt(0.5),k),df)-0.05,c(1.5,5),tol=1e-9)$root\n` +
      "c(a=cv(2,10),b=cv(2,20),c=cv(2,1e6),d=cv(3,1e6),f=cv(4,1e6),e=smm(2.1,1,12)-2*pt(-2.1,12))",
  );
  for (const [key, table] of [
    ["a", 2.57],
    ["b", 2.38],
    ["c", 2.21],
    ["d", 2.35],
    ["f", 2.44],
  ] as const) {
    const ours = dunnett[key];
    if (ours == null || Math.abs(ours - table) > 0.006) out.push(`Dunnett's critical value: ${ours}, table ${table}`);
  }
  if (dunnett.e == null || Math.abs(dunnett.e) > 1e-8) out.push(`T3 of one t: off by ${dunnett.e}`);
  // Freireich's data as the textbooks give it (SAS PROC LIFETEST, R survdiff and survfit with
  // log-log intervals): log-rank 16.79, Gehan-Wilcoxon 13.46; medians 23 (13 to —) and 8 (4 to 11).
  for (const [curveTest, chi] of [
    ["logrank", 16.7929],
    ["gehan", 13.4579],
  ] as const) {
    const r = await runAnalysis("survival", freireich, { curveTest, correction: "holm" });
    const ours = "error" in r ? null : r.stats[0].value;
    if (ours == null || Math.abs(ours - chi) > 1e-4)
      out.push(`Freireich ${curveTest} chi-square: ${ours}, published ${chi}`);
    const medians = "error" in r ? [] : r.survivalGroups?.map((g) => [g.median, g.low, g.high].join(" "));
    if (medians?.join(", ") !== "23 13 , 8 4 11") out.push(`Freireich medians: ${medians?.join(", ")}`);
  }
  // Its Cox regression, as published (Efron's ties): placebo's hazard 4.82 times 6-MP's, LR test 16.35.
  const cox = await runAnalysis("cox", freireich, { reference: "6-MP" });
  const hr = "error" in cox ? null : cox.hazardRatios?.[0]?.ratio;
  const lr = "error" in cox ? null : cox.stats[0].value;
  if (hr == null || Math.abs(hr - 4.817) > 0.001 || lr == null || Math.abs(lr - 16.35) > 0.01)
    out.push(`Freireich Cox: hazard ratio ${hr}, likelihood ratio ${lr}; published 4.817 and 16.35`);
  return out;
}
