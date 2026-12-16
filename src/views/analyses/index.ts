// What the New Analysis picker and the Analysis menu offer for each table type.
// The tests themselves (name, needs, computation) are in stats/index.ts.

import { ANALYSES } from "../../stats";
import type { AnalysisPickerValue } from "../../stats/types";
import type { Summary, TableData, TableType } from "../../store/types";
import type { SelectorOption } from "../../components/universal-modal";
import { groupsOf, readTable } from "../../lib/dataset";
import { titleCase } from "../../lib/format";

/** A test as the picker, the Analysis menu and its wizard name it. */
export const analysisLabel = (value: AnalysisPickerValue) =>
  titleCase(
    value === "compare-many-groups"
      ? "Compare more than two groups"
      : value === "interpolate"
        ? "Interpolate a standard curve"
        : value === "transform"
          ? "Transform or normalize"
          : ANALYSES[value].label,
  );

const optionsFor = (order: AnalysisPickerValue[]): SelectorOption<AnalysisPickerValue>[] =>
  order.map((value) => ({ value, label: analysisLabel(value) }));

/** Test options for the selector + menu, scoped per table type (each table's columns mean
 *  something different — a Column table's columns are independent groups, an XY table's are
 *  X + Y data series — so the tests that make statistical sense differ too) and given in a fixed
 *  logical order rather than sorted by label. ANOVA/Kruskal-Wallis and Repeated-measures
 *  ANOVA/Friedman aren't listed individually — Prism-style, one meta entry cascades to whichever
 *  the wizard's Paired?/Gaussian? answers resolve to. Shapiro-Wilk is its own entry, and is
 *  offered as "Not sure?" on every Gaussian? question too (see `normality-check.ts`). Transform
 *  or Normalize makes a table computed from this one (lib/transform.ts), not an analysis. */
export const ANALYSIS_OPTIONS_BY_TABLE: Record<TableType, SelectorOption<AnalysisPickerValue>[]> = {
  column: optionsFor([
    "descriptive-statistics",
    "shapiro-wilk",
    "compare-two-groups",
    "compare-many-groups",
    "one-sample-t",
    "outliers",
    "transform",
  ]),
  xy: optionsFor([
    "correlation",
    "linear-regression",
    "area-under-curve",
    "nonlinear-regression",
    "interpolate",
    "logistic-regression",
    "transform",
  ]),
  grouped: optionsFor(["two-way-anova", "multiple-t-tests", "outliers", "transform"]),
  multiple: optionsFor([
    "descriptive-statistics",
    "shapiro-wilk",
    "correlation-matrix",
    "linear-regression",
    "multiple-regression",
    "outliers",
    "transform",
  ]),
  survival: optionsFor(["survival", "cox"]),
  contingency: optionsFor(["chi-square"]),
};

/** The tests computed exactly from each data set's mean, SD and N (stats/column/summaries.ts,
 *  stats/xy/summaries.ts). */
const SUMMARY_ANALYSES: Partial<Record<TableType, SelectorOption<AnalysisPickerValue>[]>> = {
  column: optionsFor(["descriptive-statistics", "compare-two-groups", "compare-many-groups"]),
  grouped: optionsFor(["two-way-anova", "multiple-t-tests"]),
  xy: optionsFor(["correlation", "linear-regression", "area-under-curve", "nonlinear-regression", "interpolate"]),
};

/** The tests a table offers: its type's, or for a table of summaries those its summaries allow. */
export const analysisOptions = (type: TableType, summary?: Summary) =>
  summary ? (SUMMARY_ANALYSES[type] ?? []) : ANALYSIS_OPTIONS_BY_TABLE[type];

/** Count data columns (excluding the leading Title column) that hold ≥1 numeric value. */
export function countDataColumns(data: TableData | undefined): number {
  if (!data) return 0;
  return readTable(data).numeric.length;
}

/** Count Grouped-table column-groups (by "A:Y1"-style name prefix) that hold ≥1 numeric
 *  value. A table's `groups` field is structural (how many are provisioned), not how many
 *  actually have data entered — tests needing an exact data-group count must check this. */
export function countDataGroups(data: TableData | undefined): number {
  if (!data) return 0;
  return groupsOf(readTable(data).numeric).length;
}
