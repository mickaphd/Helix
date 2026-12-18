/// <reference types="node" />
// In plain words, on the cases the reference's tables don't reach: each says the right
// direction, its interval turned with it, and nothing it can't know. The Hodges-Lehmann
// intervals against their definition, worked out apart from R.
import { runAnalysis } from "../../src/stats";
import type { AnalysisParams, AnalysisType } from "../../src/stats/types";
import type { TableData } from "../../src/store/types";
import { near, statOf } from "./shared";
import { table, twoGroups } from "./tables";

/** A table of columns of numbers, titled "1", "2"… */
const columns = (sets: Record<string, number[]>): TableData => {
  const values = Object.values(sets);
  return table(
    ["Title", ...Object.keys(sets)],
    Array.from({ length: Math.max(...values.map((v) => v.length)) }, (_, r) => [
      String(r + 1),
      ...values.map((v) => (v[r] === undefined ? "" : String(v[r]))),
    ]),
  );
};

const A = [1.1, 2.3, 3.7, 4.2, 5.9, 6.4, 7.8];
const B = [4.5, 6.1, 8.2, 9.3, 10.6, 12.4, 13.7];
const ranks = { paired: false, gaussian: false, tails: "two-sided" };
const means = { paired: false, gaussian: true, equalVariance: true, tails: "two-sided" };
const zero = table(["Title", "Sick", "Well"], [["Drug", "0", "20"], ["Placebo", "9", "11"]]); // prettier-ignore
// A share that grows down the rows; the same rows from the last to the first.
const grows = table(["Title", "Yes", "No"], [["1", "2", "30"], ["2", "8", "24"], ["3", "16", "16"], ["4", "25", "7"]]); // prettier-ignore
const shrinks = { ...grows, rows: [...grows.rows].reverse() };
// The later the group, the later its events: time, group, 1 (event) or 0 (censored).
const LATER = [[2, 0, 1], [3, 0, 1], [4, 0, 1], [5, 0, 1], [6, 1, 1], [8, 1, 1], [9, 1, 1], [11, 1, 1], [14, 2, 1], [18, 2, 1], [19, 2, 1], [25, 2, 0]]; // prettier-ignore
const survival = (order: number[]) =>
  table(
    ["Title", "Days", ...order.map((g) => ["Low", "Mid", "High"][g])],
    LATER.map(([t, g, e]) => ["", String(t), ...order.map((k) => (k === g ? String(e) : ""))]),
  );

/** What each says, or part of it. */
// prettier-ignore
const CASES: [what: string, type: AnalysisType, data: TableData, params: unknown, says: string][] = [
  ["a lower mean", "compare-two-groups", columns({ A, B }), means, "A is lower than B, by 4.771 on average (95% CI 1.431 to 8.112; P = 0.008985)"],
  ["one tail", "compare-two-groups", columns({ A, B }), { ...means, tails: "less" }, "(95% CI 2.039 to ∞; one-tailed P = 0.004493)"],
  ["the other tail", "compare-two-groups", columns({ A, B }), { ...means, tails: "greater" }, "don't show that A is higher than B on average (one-tailed P = 0.9955). Their means are 4.486 and 9.257, but A could truly be up to 7.504 lower (one-sided 95% CI)."],
  ["lower ranks", "compare-two-groups", columns({ A, B }), ranks, "A tends to be lower than B, by about 4.7 (Hodges-Lehmann estimate, 95% CI 0.8 to 8.3; P = 0.01107)."],
  ["ranks too few for a 95% CI", "compare-two-groups", columns({ A: A.slice(0, 3), B: B.slice(0, 3) }), ranks, "(P = 0.1). That doesn't prove there is no difference."],
  ["pairs apart, the groups not", "anova", columns({ A, B: A.map((v) => v + 1.2), C: A.map((v) => v + 2.9) }), { posthoc: "fisher" }, "The comparisons still find a difference:\nA is lower than C, by 2.9 (95% CI 0.243 to 5.557; P = 0.0341)."],
  ["uncorrected rows", "multiple-t-tests", twoGroups, { paired: false, gaussian: true, pooledSd: false, correction: "none" }, "without correction"],
  ["corrected rows", "multiple-t-tests", twoGroups, { paired: false, gaussian: true, pooledSd: false, correction: "holm" }, "Gene 3 (A higher) and Gene 5 (A lower). Each P value is corrected for testing 5 rows."],
  ["none in a row", "chi-square", zero, {}, "Sick is less frequent in Drug than in Placebo (P = 0.001229)."],
  ["a share that grows", "chi-square", grows, { test: "trend" }, "Yes tends to become more frequent"],
  ["a share that shrinks", "chi-square", shrinks, { test: "trend" }, "Yes tends to become less frequent"],
  ["longer survival", "survival", survival([0, 1, 2]), { curveTest: "trend", correction: "holm" }, "Survival tends to get longer from Low to High"],
  ["shorter survival", "survival", survival([2, 1, 0]), { curveTest: "trend", correction: "holm" }, "Survival tends to get shorter from High to Low"],
  ["two not normal", "shapiro-wilk", columns({ A: [1, 1, 1, 1, 1, 1, 1, 50], B: [2, 2, 2, 2, 2, 3, 2, 90] }), {}, "A (P < 0.0001) and B (P < 0.0001) don't follow a normal distribution."],
];

export async function wordsDisagreements(): Promise<string[]> {
  const out: string[] = [];
  for (const [what, type, data, params, says] of CASES) {
    const r = await runAnalysis(type, data, params as AnalysisParams);
    const said = "error" in r ? `error: ${r.error}` : (r.summary ?? "");
    if (!said.includes(says) || /NaN|undefined|null|\( |; \)/.test(said)) out.push(`Words, ${what}: ${said}`);
  }

  // Hodges-Lehmann: the median of all the differences; its exact 95% CI, the differences left
  // once the most extreme are cut at each end: 8 of the 49 of 7 against 7 (the table of U: 8).
  const all = A.flatMap((a) => B.map((b) => a - b)).sort((a, b) => a - b);
  const mw = await runAnalysis("compare-two-groups", columns({ A, B }), ranks as AnalysisParams);
  const expected = { difference: all[24], "95% CI lower": all[8], "95% CI upper": all[40] };
  for (const [label, value] of Object.entries(expected))
    if (!near(statOf(mw, `Hodges-Lehmann ${label}`), value, 1e-9))
      out.push(`Hodges-Lehmann ${label}: ${statOf(mw, `Hodges-Lehmann ${label}`)}, by hand ${value}`);
  return out;
}
