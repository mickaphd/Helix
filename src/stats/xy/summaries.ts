// An XY table of summaries: each Y data set typed, at each X, as its mean, SD (or SEM) and N.
// A regression or a curve fitted to them gives what it gives on the values themselves: it fits
// the means, each weighted by its N (the values' sum of squares is the means', so weighted,
// plus the scatter around them), then adds that scatter, Σ (N − 1) × SD², to its sum of
// squares, and Σ N − (the number of means) to its degrees of freedom: `e` in R.
import type { Column, GroupDescriptives } from "../types";
import { asGroup, describe, rVec } from "../column/base";
import { pooledGroups } from "../column/summaries";
import type { DataSet } from "../../lib/dataset";

/** Means fitted in place of the values: each one's weight (its N) and what they leave out. */
export interface Weights {
  w: number[];
  /** The scatter around the means, and the values' degrees of freedom beyond the means'. */
  e: [number, number];
}

/** A data set's mean, SD and N at row `r` (a single value, N = 1, needs no SD); else what
 *  it lacks; none without a mean there. */
function cellAt(c: Column, r: number, where: string) {
  const [mean, sd, n] = [c.byRow[r], c.spread?.sd[r], c.spread?.n[r]];
  if (mean == null) return undefined;
  if (n == null || !Number.isInteger(n) || n < 1)
    return `“${c.name}”'s N ${where} ${n == null ? "is missing" : `is ${n}`}: a fit needs a whole number of 1 or more.`;
  if (sd == null && n > 1) return `“${c.name}” has no SD (or SEM) ${where}: a fit needs it when N is 2 or more.`;
  if (sd != null && sd < 0) return `“${c.name}”'s SD ${where} is ${sd}: an SD can't be below 0.`;
  return { mean, sd: n > 1 ? sd! : 0, n };
}

/** The weights of a table of summaries' data set at `rows` (those holding a mean and an X),
 *  else what one lacks; none for a data set of values. */
export function weightsOf(set: DataSet, x: Column, rows: number[]): Weights | string | undefined {
  const c = set.columns[0];
  if (!c?.spread) return undefined;
  const w: number[] = [];
  let scatter = 0;
  for (const r of rows) {
    const s = cellAt(c, r, `at X = ${x.byRow[r]}`);
    if (typeof s !== "object") return s;
    w.push(s.n);
    scatter += (s.n - 1) * s.sd ** 2;
  }
  return { w, e: [scatter, w.reduce((a, b) => a + b, 0) - w.length] };
}

/** R arguments passing the weights (nothing for values). */
export const rWeights = (weights: Weights | undefined) => (weights ? `,w=${rVec(weights.w)},e=${rVec(weights.e)}` : "");

/** X and each Y data set described by R: their values, or a table of summaries' data sets
 *  pooled over their rows (those lacking something left out). */
export async function describeXY(x: Column, sets: DataSet[]): Promise<GroupDescriptives[]> {
  if (!sets.some((s) => s.columns[0]?.spread)) return (await describe([x, ...sets.map(asGroup)])).groups;
  const cells = (c: Column) =>
    c.rows.flatMap((r) => {
      const s = cellAt(c, r, "");
      return typeof s === "object" ? [`c(${s.mean},${s.sd ** 2},${s.n})`] : [];
    });
  const pooled = await pooledGroups(sets.map((s) => ({ name: s.name, cells: cells(s.columns[0]) })));
  return [(await describe([x])).groups[0], ...pooled];
}

/** X and Y as a regression on a table of summaries runs on them, described as the values'
 *  points are: X repeated N times at each mean, and Y's values at those Xs (their cells). */
export function describePoints(x: Column, xs: number[], set: DataSet, rows: number[], weights: Weights) {
  const c = set.columns[0];
  return pooledGroups([
    { name: x.name, cells: xs.map((v, i) => `c(${v},0,${weights.w[i]})`) },
    {
      name: set.name,
      cells: rows.map((r, i) => `c(${c.byRow[r]},${weights.w[i] > 1 ? c.spread!.sd[r]! ** 2 : 0},${weights.w[i]})`),
    },
  ]);
}
