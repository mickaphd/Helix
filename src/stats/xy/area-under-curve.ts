// Area under the curve for an XY table: trapezoidal-rule AUC of each Y series against X,
// measured from a horizontal baseline (Prism's "Baseline Y =", default 0), computed by R.
import type { AnalysisOutcome, AreaUnderCurveParams, AreaUnderCurveRow, Column } from "../types";
import { rVec } from "../shared";
import { describeXY } from "./summaries";
import { splitXY, xyProblem, xyRows } from "../../lib/dataset";
import { evalNamedVector } from "../webr";

export async function runAreaUnderCurve(
  columns: Column[],
  params: AreaUnderCurveParams | undefined,
): Promise<AnalysisOutcome> {
  const baseline = params?.baseline ?? 0;
  const { x: xCol, ys: yCols } = splitXY(columns);
  if (!xCol || yCols.length < 1) return { error: xyProblem(columns)! };

  // Each series' points sorted by X, a row's replicates as their mean (by R; a table of
  // summaries' mean as typed); heights from the baseline, so area below it is negative.
  const rows = yCols.map((y) => xyRows(xCol, y));
  const means = (values: number[][]) => `sapply(list(${values.map(rVec).join(",")}),mean)`;
  const v = await evalNamedVector(
    `auc<-function(x,y){u<-sort(unique(x));if(length(u)<2)return(NA);y<-sapply(u,function(k)mean(y[x==k]))-${baseline};` +
      `sum(diff(u)*(head(y,-1)+tail(y,-1))/2)};` +
      `c(${rows.map((p, i) => `a_${i}=auc(${rVec(p.x)},${means(p.values)}),n_${i}=${p.x.length}`).join(",")})`,
  );
  const areas: AreaUnderCurveRow[] = yCols.map((y, i) => ({
    variable: y.name,
    area: v[`a_${i}`] ?? null,
    n: v[`n_${i}`] ?? 0,
  }));

  return {
    testType: "area-under-curve",
    subtitle: `Area under the curve (trapezoidal rule, baseline Y = ${baseline})`,
    stats: [],
    groups: await describeXY(xCol, yCols),
    notes:
      `Trapezoidal-rule area under the curve for each Y data set vs. X, measured from a baseline of Y = ${baseline}. ` +
      "Area below the baseline counts as negative. Points are sorted by X first, replicates and rows of the same X " +
      "as their mean; a data set needs at least 2 different X.",
    areas,
  };
}
