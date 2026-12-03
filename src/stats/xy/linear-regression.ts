// Ordinary least-squares simple linear regression of a chosen Y data series on X: an XY
// table's X, or two variables of a Multiple Variables table (`x`, `y`). Optionally forces the
// line through the origin (intercept = 0); reports 95% confidence intervals for the slope and
// intercept alongside the fit.
import type { AnalysisOutcome, Column, FitRow, LinearRegressionParams, StatRow } from "../types";
import { identical, outcomeOf, pRow, rBool, rVec, type ColumnTestSpec, type Group } from "../column/base";
import { evalNamedVector } from "../webr";
import { pairUp, splitXY, xyPoints, xyProblem, type DataSet } from "../../lib/dataset";
import { describePoints, describeXY, rWeights, weightsOf, type Weights } from "./summaries";
import { lineEquation } from "../../lib/format";

const DEFAULTS: LinearRegressionParams = { forceOrigin: false };

/** R: `line(x, y, origin, w, e)`, the least-squares line and its 95% CIs; on a table of
 *  summaries, of the means weighted by their N (`w`), the scatter around them added (`e`:
 *  xy/summaries.ts), which gives the values' line. X and Y are centered first (the same line,
 *  its intercept then taken back to X = 0 with its exact SE: the centered intercept and the
 *  slope are uncorrelated), so values far from 0 for their spread (dates in seconds,
 *  1000000000000.4…) lose no precision in lm's QR. r is Pearson's, from the same sums. */
export const R_LINE = `line<-function(x,y,origin,w=rep(1,length(y)),e=c(0,0)){
if(origin){m<-lm(y~x+0,weights=w);ty<-sum(w*y^2)+e[1]}else{mx<-sum(w*x)/sum(w);my<-sum(w*y)/sum(w);m<-lm(I(y-my)~I(x-mx),weights=w);ty<-sum(w*(y-my)^2)+e[1]}
ss<-deviance(m)+e[1];df<-df.residual(m)+e[2];V<-summary(m)$cov.unscaled*ss/df;q<-qt(0.975,df);cf<-coef(m);k<-length(cf)
a<-cf[[k]];sa<-sqrt(V[k,k]);v<-c(slope=a,slo=a-q*sa,shi=a+q*sa,b=0,blo=NA,bhi=NA,r=NA,r2=1-ss/ty,p=2*pt(-abs(a/sa),df),n=sum(w))
if(!origin){b<-cf[[1]]+my-a*mx;sb<-sqrt(V[1,1]+mx^2*V[2,2]);v[c("b","blo","bhi")]<-b+c(0,-1,1)*q*sb
v[["r"]]<-sum(w*(x-mx)*(y-my))/sqrt(sum(w*(x-mx)^2)*ty)};v}`;

/** What X and Y lack for a line, or nothing (`weights`: Y's means'; their values may vary
 *  around equal means). */
export function lineProblem(x: Group, y: Group, origin: boolean, weights?: Weights): string | undefined {
  const need = origin ? 2 : 3;
  const count = weights ? weights.w.reduce((a, b) => a + b, 0) : y.values.length;
  if (count < need) return `“${y.name}” needs at least ${need} ${weights ? "values" : "points"} to be regressed on X.`;
  const scatter = (weights?.e[0] ?? 0) > 0;
  // Through the origin, a line needs one X other than 0; else, two different Xs and a Y that changes.
  if (origin) {
    if (x.values.every((v) => v === 0)) return `“${x.name}” holds only 0s: a line through the origin needs another X.`;
    if (y.values.every((v) => v === 0) && !scatter)
      return `“${y.name}” holds only 0s: there is nothing to regress on “${x.name}”.`;
    return undefined;
  }
  if (identical(x.values)) return `“${x.name}”'s values are all identical: a line needs X values that differ.`;
  if (identical(y.values) && !scatter)
    return `“${y.name}”'s values are all identical: there is no change in it to regress on “${x.name}”.`;
}

/** X and Y regressed, on the points they make: two variables named (on the rows where
 *  both have a value), else an XY table's X and the chosen Y data set (the first by
 *  default), each replicate a point. */
export function pickXY(columns: Column[], params: LinearRegressionParams | undefined): Group[] {
  const named = (name?: string) => columns.find((c) => c.name === name);
  let points: { x: number[]; y: number[] } | undefined;
  let names: [string, string] = ["", ""];
  if (params?.x !== undefined) {
    const [x, y] = [named(params.x), named(params.y)];
    if (x && y) [points, names] = [pairUp(x, y), [x.name, y.name]];
  } else {
    const { x, ys } = splitXY(columns);
    const y = params?.y === undefined ? ys[0] : ys.find((s) => s.name === params.y);
    if (x && y) [points, names] = [xyPoints(x, y), [x.name, y.name]];
  }
  return points
    ? [
        { name: names[0], values: points.x },
        { name: names[1], values: points.y },
      ]
    : [];
}

/** R regressing `y` on `x` (on a table of summaries, their means weighted: `weights`), ending
 *  in the spec's named results. */
const lineCode = (x: number[], y: number[], origin: boolean, weights?: Weights) =>
  `${R_LINE};v<-line(${rVec(x)},${rVec(y)},${rBool(origin)}${rWeights(weights)});` +
  `c(slope=v[["slope"]],intercept=v[["b"]],r=v[["r"]],r2=v[["r2"]],p=v[["p"]],slopeCiLo=v[["slo"]],slopeCiHi=v[["shi"]],` +
  `interceptCiLo=v[["blo"]],interceptCiHi=v[["bhi"]])`;

export const linearRegressionSpec: ColumnTestSpec<LinearRegressionParams> = {
  testType: "linear-regression",
  minGroups: 2,
  check: (columns, params) => {
    if (params?.x === undefined) return xyProblem(columns, params?.y);
    const empty = [params.x, params.y].map((n) => columns.find((c) => c.name === n)).find((c) => c && !c.values.length);
    return empty && `“${empty.name}” holds no numbers yet.`;
  },
  parseGroups: pickXY,
  checkGroups: ([x, y], params) => lineProblem(x, y, (params ?? DEFAULTS).forceOrigin),
  rCode: ([x, y], params) => lineCode(x.values, y.values, (params ?? DEFAULTS).forceOrigin),
  rows: (v, _groups, params) => {
    const origin = (params ?? DEFAULTS).forceOrigin;
    const rows: StatRow[] = [
      { label: "Slope", value: v.slope },
      { label: "Slope 95% CI lower", value: v.slopeCiLo },
      { label: "Slope 95% CI upper", value: v.slopeCiHi },
    ];
    if (origin) {
      rows.push({ label: "Y-intercept", value: 0 });
    } else {
      rows.push(
        { label: "Y-intercept", value: v.intercept },
        { label: "Intercept 95% CI lower", value: v.interceptCiLo },
        { label: "Intercept 95% CI upper", value: v.interceptCiHi },
        { label: "Pearson r", value: v.r }, // of the data: says nothing of a line through the origin
      );
    }
    rows.push({ label: "R squared", value: v.r2 }, pRow("P value (slope ≠ 0)", v.p));
    return rows;
  },
  notes: (params, groups) =>
    `Ordinary least-squares linear regression of “${groups[1]?.name ?? "Y"}” on “${groups[0]?.name ?? "X"}”` +
    `${(params ?? DEFAULTS).forceOrigin ? ", forced through the origin" : ""}. ` +
    "Assumes a linear relationship and homoscedastic residuals.",
  subtitle: (params) =>
    (params ?? DEFAULTS).forceOrigin ? "Simple linear regression (through origin)" : "Simple linear regression",
  equation: (v, _groups, params) =>
    v.slope == null ? undefined : lineEquation(v.slope, (params ?? DEFAULTS).forceOrigin ? 0 : v.intercept),
};

/** An XY table's X and the Y data sets named, each one's points (and their weights, on a
 *  table of summaries); else what one lacks for a line. */
function lines(columns: Column[], names: (string | undefined)[], origin: boolean) {
  const { x, ys } = splitXY(columns);
  const sets = names.map((name) => (name === undefined ? ys[0] : ys.find((s) => s.name === name)));
  const lacking = sets.findIndex((s) => !s);
  if (!x || lacking >= 0) return xyProblem(columns, names[Math.max(0, lacking)])!;
  const fits = [];
  for (const set of sets as DataSet[]) {
    const points = xyPoints(x, set);
    const weights = weightsOf(set, x, points.rows);
    if (typeof weights === "string") return weights;
    const problem = lineProblem(
      { name: x.name, values: points.x },
      { name: set.name, values: points.y },
      origin,
      weights,
    );
    if (problem) return problem;
    fits.push({ set, points, weights });
  }
  return { x, fits };
}

/** One Y data set of an XY table of summaries regressed on X: what the spec gives on values. */
export async function runLineOfSummaries(
  columns: Column[],
  params: LinearRegressionParams | undefined,
): Promise<AnalysisOutcome> {
  const origin = (params ?? DEFAULTS).forceOrigin;
  const read = lines(columns, [params?.y], origin);
  if (typeof read === "string") return { error: read };
  const { set, points, weights } = read.fits[0];
  const groups = [
    { name: read.x.name, values: points.x },
    { name: set.name, values: points.y },
  ];
  const v = await evalNamedVector(lineCode(points.x, points.y, origin, weights));
  const described = await describePoints(read.x, points.x, set, points.rows, weights!);
  return outcomeOf(linearRegressionSpec, params, groups, columns, v, { groups: described, diff: () => null }, []);
}

/** Several Y data sets of an XY table, each regressed on X on its own (each replicate a
 *  point, or each mean weighted by its N): their best-fit values side by side, every number R's. */
export async function runLinearRegressions(
  columns: Column[],
  params: LinearRegressionParams & { ys: string[] },
): Promise<AnalysisOutcome> {
  const origin = params.forceOrigin;
  const read = lines(columns, params.ys, origin);
  if (typeof read === "string") return { error: read };
  const { x, fits } = read;
  const v = await evalNamedVector(
    `${R_LINE};` +
      fits
        .map(
          ({ points: p, weights }, i) => `v${i}<-line(${rVec(p.x)},${rVec(p.y)},${rBool(origin)}${rWeights(weights)})`,
        )
        .join(";") +
      `;c(${fits.map((_, i) => `setNames(v${i},paste0(names(v${i}),"_${i}"))`).join(",")})`,
  );
  const sets = fits.map((f) => f.set);
  const of = (key: string) => sets.map((_, i) => v[`${key}_${i}`] ?? null);
  const range = (lo: string, hi: string) =>
    sets.map((_, i): [number | null, number | null] => [v[`${lo}_${i}`] ?? null, v[`${hi}_${i}`] ?? null]);
  const rows: FitRow[] = [
    { label: "Slope", values: of("slope") },
    { label: "95% CI", ranges: range("slo", "shi") },
    { label: "Y-intercept", values: of("b") },
    ...(origin
      ? []
      : [
          { label: "95% CI", ranges: range("blo", "bhi") },
          { label: "Pearson r", values: of("r") },
        ]),
    { label: "R squared", values: of("r2") },
    { label: "P value (slope ≠ 0)", values: of("p"), p: true },
    { label: "N", values: of("n") },
  ];
  return {
    testType: "linear-regression",
    subtitle: origin ? "Simple linear regression (through origin)" : "Simple linear regression",
    stats: [],
    fit: { sets: sets.map((s) => s.name), rows },
    groups: await describeXY(x, sets),
    notes:
      `Ordinary least-squares linear regression of each Y data set on “${x.name}”, each on its own` +
      `${origin ? ", forced through the origin" : ""}. Assumes a linear relationship and homoscedastic residuals.`,
  };
}
