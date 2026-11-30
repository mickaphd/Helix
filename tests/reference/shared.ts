/// <reference types="node" />
// What the reference's comparisons share: a result's statistic, and two numbers that agree.
import type { AnalysisOutcome } from "../../src/stats/types";

/** The statistic of `outcome` named `label` (none when the analysis failed). */
export const statOf = (outcome: AnalysisOutcome, label: string) =>
  "error" in outcome ? null : outcome.stats.find((s) => s.label === label)?.value;

/** Whether `a` and `b` are both numbers and agree within `tol` of `b` (of 1 under 1). */
export const near = (a: number | null | undefined, b: number | null | undefined, tol = 1e-9) =>
  a != null && b != null && Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
