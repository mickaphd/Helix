// Linear-regression overlay for the XY scatter graph: an OLS fit line + 95% confidence or
// prediction band, computed directly from the same x/y pairs the scatter plots — no WebR
// round-trip needed. OLS has one unique solution, so the slope/intercept
// here always match the sibling "Linear regression" analysis's R-computed fit
// (checked by `npm test`).
import type { GraphOptions } from "../../../store/types";
import type { LinearRegressionParams } from "../../../stats/types";
import { splitXY, xyPoints, type Column } from "../../../lib/dataset";
import { lineEquation, num, pText } from "../../../lib/format";
import { tCrit95, tTwoSidedP } from "../../../lib/student-t";
import { addNote } from "../plot/texts";
import { curveXs, onRight } from "../plot/layouts";
import type { GraphFigure } from "../plot/plotly";
import type { Paint } from "../plot/paint";
import { weightsOf, type Weights } from "../../../stats/xy/summaries";
import { curveTrace } from "../plot/traces";

interface LinearFit {
  slope: number;
  intercept: number; // 0 when forced through the origin
  forceOrigin: boolean;
  n: number;
  dof: number;
  r: number; // Pearson's
  r2: number;
  p: number;
  xbar: number;
  sxx: number; // Σ(x-x̄)² (or Σx² when forced through the origin)
  s: number; // residual standard error
}

/** Ordinary least-squares fit of y on x (optionally forced through the origin), plus
 *  the slope's P value; on a table of summaries, of the means weighted by their N, the
 *  scatter around them added (`weights`: stats/xy/summaries.ts), which is the values' fit.
 *  Returns null with fewer than 3 values or a degenerate (all-identical) X — too little
 *  residual freedom for a meaningful band. */
export function fitLinear(x: number[], y: number[], forceOrigin: boolean, weights?: Weights): LinearFit | null {
  const w = weights?.w ?? x.map(() => 1);
  const [scatter, more] = weights?.e ?? [0, 0];
  const sum = (f: (i: number) => number) => w.reduce((s, wi, i) => s + wi * f(i), 0);
  const n = sum(() => 1);
  if (n < 3) return null;
  const xbar = sum((i) => x[i]) / n;
  const ybar = sum((i) => y[i]) / n;
  const sxx = forceOrigin ? sum((i) => x[i] ** 2) : sum((i) => (x[i] - xbar) ** 2);
  if (sxx === 0) return null;
  const slope = forceOrigin ? sum((i) => x[i] * y[i]) / sxx : sum((i) => (x[i] - xbar) * (y[i] - ybar)) / sxx;
  const intercept = forceOrigin ? 0 : ybar - slope * xbar;
  const ssRes = sum((i) => (y[i] - (intercept + slope * x[i])) ** 2) + scatter;
  const ssTot = (forceOrigin ? sum((i) => y[i] ** 2) : sum((i) => (y[i] - ybar) ** 2)) + scatter;
  const dof = x.length + more - (forceOrigin ? 1 : 2);
  const s = Math.sqrt(ssRes / dof);
  const t = slope / (s / Math.sqrt(sxx));
  const r = sum((i) => (x[i] - xbar) * (y[i] - ybar)) / Math.sqrt(sxx * ssTot);
  return { slope, intercept, forceOrigin, n, dof, r, r2: 1 - ssRes / ssTot, p: tTwoSidedP(t, dof), xbar, sxx, s };
}

/** The line at `x0` and its 95% band: of the line itself (`confidence`, R's
 *  `predict(interval="confidence")`), or of a new point (`prediction`, its own scatter added:
 *  `interval="prediction"`). */
export function bandAt(fit: LinearFit, x0: number, band: GraphOptions["regBand"]): [number, number, number] {
  const yHat = fit.intercept + fit.slope * x0;
  const line = fit.forceOrigin ? x0 ** 2 / fit.sxx : 1 / fit.n + (x0 - fit.xbar) ** 2 / fit.sxx;
  const half = tCrit95(fit.dof) * fit.s * Math.sqrt(line + (band === "prediction" ? 1 : 0));
  return [yHat, yHat - half, yHat + half];
}

/** Points across the data's X range (see `curveXs`) with the fit line and its 95% band at
 *  each — ready to hand to Plotly as line/fill traces. */
function regressionCurve(
  fit: LinearFit,
  xs: number[],
  scale: GraphOptions["xScale"],
  band: GraphOptions["regBand"],
): { x: number[]; yFit: number[]; yLo: number[]; yHi: number[] } {
  const x = curveXs(xs, scale, 60);
  const at = x.map((x0) => bandAt(fit, x0, band));
  return { x, yFit: at.map((a) => a[0]), yLo: at.map((a) => a[1]), yHi: at.map((a) => a[2]) };
}

/** "Y = 2.927*X − 0.3322<br>r = 0.9346, R² = 0.8734, P = 0.0021" (no r through the
 *  origin): the analysis's equation (`lineEquation`), then the fit, a line apart (`<br>`). */
function regressionLabel(fit: LinearFit): string {
  const stats = `${fit.forceOrigin ? "" : `r = ${num(fit.r)}, `}R² = ${num(fit.r2)}, ${pText(fit.p)}`;
  return `${lineEquation(fit.slope, fit.intercept)}<br>${stats}`;
}

/** Draws a linear-regression analysis's fit on an XY scatter (`columns` = X, then
 *  the Y series): each data set's line, 95% CI band and equation as chosen, under the
 *  points (several equations one per line, after each one's name). A regression of two
 *  named variables is drawn only on the scatter of those two. */
export function addRegression(
  fig: GraphFigure,
  columns: Column[],
  options: GraphOptions,
  params: LinearRegressionParams | undefined,
  paint: Paint,
) {
  const { x, ys } = splitXY(columns);
  if (!x || (params?.x !== undefined && params.x !== x.name)) return;
  const names = params?.ys ?? [params?.y ?? (params?.x === undefined ? ys[0]?.name : undefined)];
  const many = names.length > 1;
  const traces: unknown[] = [];
  const notes: string[] = [];
  for (const name of names) {
    const y = ys.find((s) => s.name === name);
    if (!y) continue;
    const pairs = xyPoints(x, y);
    const weights = weightsOf(y, x, pairs.rows);
    if (typeof weights === "string") continue;
    const fit = fitLinear(pairs.x, pairs.y, params?.forceOrigin ?? false, weights);
    if (!fit) continue;
    const curve = regressionCurve(fit, pairs.x, options.xScale, options.regBand);
    const line = (yv: number[], style: object) => curveTrace(curve.x, yv, style, onRight(options, y.name));
    if (options.regShowBand) {
      traces.push(line(curve.yLo, { width: 0 }), {
        ...line(curve.yHi, { width: 0 }),
        fill: "tonexty",
        fillcolor: paint.band(y.name, ys.indexOf(y)),
      });
    }
    if (options.regShowLine) traces.push(line(curve.yFit, paint.fit(y.name, ys.indexOf(y), "dash")));
    const label = regressionLabel(fit);
    notes.push(many ? `${y.name}: ${label.replace("<br>", ", ")}` : label);
  }
  fig.data = [...traces, ...fig.data];
  if (options.regShowEquation && notes.length) addNote(fig, notes.join("<br>"), options);
}
