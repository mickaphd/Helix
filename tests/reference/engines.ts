/// <reference types="node" />
// Where TypeScript computes what R also computes, both must agree; and an analysis agrees
// with R's own functions, and with the same result worked out apart.
import { runAnalysis } from "../../src/stats";
import {
  type AnalysisParams,
  type AnalysisType,
  DOSE_MODELS,
  NONLINEAR_MODELS,
  type NonlinearModel,
} from "../../src/stats/types";
import { type TableData, hasXColumn, type TableType, type Transform } from "../../src/store/types";
import { GRAPHS, newGraphOptions, plotColumns } from "../../src/views/graphs";
import type { GraphFigure } from "../../src/views/graphs/plot/plotly";
import { errorOf } from "../../src/views/graphs/plot/traces";
import { paintOf } from "../../src/views/graphs/plot/paint";
import { pairUp, readTable, splitXY, valuesAt, xyPoints } from "../../src/lib/dataset";
import { bandAt, fitLinear } from "../../src/views/graphs/overlays/regression-overlay";
import { computeGroupedDEG } from "../../src/lib/deg";
import { tCrit95 } from "../../src/lib/student-t";
import { atRisk, kaplanMeier } from "../../src/lib/kaplan-meier";
import { binCounts, binEdges } from "../../src/lib/histogram";
import { rVec } from "../../src/stats/shared";
import { qnorm } from "../../src/lib/normal";
import { qqPoints } from "../../src/views/graphs/types/qq-plot";
import { residualsOf } from "../../src/views/graphs/types/residuals";
import { transformTable } from "../../src/lib/transform";
import { parseCell } from "../../src/lib/numeric";
import { addFittedCurves, evaluate as doseCurveAt, logisticAt } from "../../src/views/graphs/overlays/fitted-curve";
import { fittedXs, R_ROUT_CURVE, rFit } from "../../src/stats/xy/nonlinear-regression";
import { weightsOf, type Weights } from "../../src/stats/xy/summaries";
import { evalNamedVector } from "../../src/stats/webr";
import {
  table,
  column,
  xy,
  doseLog,
  growth,
  logisticGrowth,
  gompertz,
  twoPhase,
  decay,
  enzyme,
  doseUnknowns,
  xyReps,
  doseReps,
  decayY,
  decayOutlier,
  shuttle,
  doseTwo,
  doseFall,
  doseRaw,
  freireich,
  survival3,
  grouped,
  matched,
  matchedGaps,
  twoGroups,
  multiple,
  malformation,
} from "./tables";
import { near, sourceOf, statOf } from "./shared";

/** A graph's regression line, its r and bands are R's; data sets fitted together are each fitted as alone; replicates are each a point; a logistic curve is R's probability. */
async function regressions(out: string[]) {
  const { x, ys } = splitXY(readTable(xy).columns);
  for (const y of ys) {
    for (const forceOrigin of [false, true]) {
      const r = await runAnalysis("linear-regression", xy, { y: y.name, forceOrigin });
      const pairs = xyPoints(x!, y);
      const js = fitLinear(pairs.x, pairs.y, forceOrigin);
      const [rSlope, rR] = [statOf(r, "Slope"), statOf(r, "Pearson r")];
      if (rSlope == null || js == null || Math.abs(rSlope - js.slope) > 1e-9)
        out.push(
          `Regression of ${y.name}${forceOrigin ? " through the origin" : ""}: graph slope ${js?.slope}, R slope ${rSlope}`,
        );
      if (!forceOrigin && (rR == null || js == null || Math.abs(rR - js.r) > 1e-9))
        out.push(`Regression of ${y.name}: graph r ${js?.r}, R's ${rR}`);
      // Its 95% bands, of the line and of a new point, are R's predict()'s.
      const at = [Math.min(...pairs.x) - 1, ...pairs.x, Math.max(...pairs.x) + 2];
      const band = await evalNamedVector(
        `m<-lm(y~x${forceOrigin ? "+0" : ""},data.frame(x=${rVec(pairs.x)},y=${rVec(pairs.y)}));nd<-data.frame(x=${rVec(at)});` +
          `c(setNames(predict(m,nd,interval="confidence")[,2],paste0("c",seq_along(nd$x))),` +
          `setNames(predict(m,nd,interval="prediction")[,3],paste0("p",seq_along(nd$x))))`,
      );
      at.forEach((x0, k) => {
        const [, lo] = bandAt(js!, x0, "confidence");
        const [, , hi] = bandAt(js!, x0, "prediction");
        if (
          Math.abs(lo - band[`c${k + 1}`]!) > 1e-9 * Math.max(1, Math.abs(lo)) ||
          Math.abs(hi - band[`p${k + 1}`]!) > 1e-9 * Math.max(1, Math.abs(hi))
        )
          out.push(
            `Regression band of ${y.name}${forceOrigin ? " through the origin" : ""} at ${x0}: ${lo}, ${hi} vs. predict() ${band[`c${k + 1}`]}, ${band[`p${k + 1}`]}`,
          );
      });
    }
  }
  // Data sets fitted together are each fitted as alone.
  const together = await runAnalysis("nonlinear-regression", doseTwo, {
    ys: ["Control", "Treated"],
    model: "sigmoidal-4pl-logx",
  });
  const lines = await runAnalysis("linear-regression", xy, { ys: ["Y1", "Y2", "Y3"], forceOrigin: false });
  for (const [i, y] of ["Control", "Treated"].entries()) {
    const alone = await runAnalysis("nonlinear-regression", doseTwo, { y, model: "sigmoidal-4pl-logx" });
    const ec50 = (r: typeof alone, k: number) =>
      "error" in r ? null : r.fit?.rows.find((w) => w.label === "EC50")?.values?.[k];
    if (ec50(together, i) == null || Math.abs(ec50(together, i)! - ec50(alone, 0)!) > 1e-9)
      out.push(`EC50 of ${y} fitted with another: ${ec50(together, i)}, alone ${ec50(alone, 0)}`);
  }
  // A scatter draws each one's curve, as its own fit gives it.
  if (!("error" in together)) {
    const fig: GraphFigure = { data: [], layout: {} };
    const { x: dose, ys: sets } = splitXY(readTable(doseTwo).columns);
    const options = newGraphOptions("xy-scatter");
    addFittedCurves(
      fig,
      dose!,
      ["Control", "Treated"],
      sets,
      "sigmoidal-4pl-logx",
      together,
      true,
      options,
      paintOf(options, 2),
    );
    for (const [i, y] of ["Control", "Treated"].entries()) {
      const alone = await runAnalysis("nonlinear-regression", doseTwo, { y, model: "sigmoidal-4pl-logx" });
      const curve = fig.data[i] as { x: number[]; y: number[] };
      const at = "error" in alone ? NaN : doseCurveAt("sigmoidal-4pl-logx", alone.coefficients!, curve.x[40]);
      if (!(Math.abs(curve.y[40] - at) < 1e-9))
        out.push(`Curve of ${y} drawn with another: ${curve.y[40]}, alone ${at}`);
    }
    const note = (fig.layout.annotations as { text: string }[] | undefined)?.[0]?.text ?? "";
    if (!note.startsWith("Control: EC50 = ") || !note.includes("<br>Treated: EC50 = "))
      out.push(`Two curves' note: ${note}`);
  }
  for (const [i, y] of ["Y1", "Y2", "Y3"].entries()) {
    const alone = await runAnalysis("linear-regression", xy, { y, forceOrigin: false });
    const slope = statOf(alone, "Slope");
    const many = "error" in lines ? null : lines.fit?.rows[0].values?.[i];
    if (slope == null || many == null || Math.abs(slope - many) > 1e-9)
      out.push(`Slope of ${y} regressed with others: ${many}, alone ${slope}`);
  }
  // With replicates, every replicate is a point of the regression (R's lm on them all), and
  // an area joins each X's mean.
  const reps = splitXY(readTable(xyReps).columns);
  for (const y of reps.ys) {
    const pts = xyPoints(reps.x!, y);
    const r = await runAnalysis("linear-regression", xyReps, { y: y.name, forceOrigin: false });
    const lm = await evalNamedVector(`c(s=unname(coef(lm(${rVec(pts.y)}~${rVec(pts.x)}))[2]))`);
    const slope = statOf(r, "Slope");
    const js = fitLinear(pts.x, pts.y, false);
    if (slope == null || lm.s == null || Math.abs(slope - lm.s) > 1e-9 || Math.abs(js!.slope - lm.s) > 1e-9)
      out.push(`Regression of replicates ${y.name}: Helix ${slope}, graph ${js?.slope}, lm ${lm.s}`);
  }
  const area = await runAnalysis("area-under-curve", xyReps, { baseline: 0 });
  const meansA = await evalNamedVector(
    "x<-c(0,1,2,3,4);y<-c(mean(c(1.1,1.4,0.8)),mean(c(2.9,3.3)),mean(c(5.2,4.8,5.5)),mean(c(6.8,7.4,6.1)),mean(c(9.1,8.6,9.9)));" +
      "c(a=sum(diff(x)*(head(y,-1)+tail(y,-1))/2))",
  );
  const areaA = "error" in area ? null : area.areas?.[0].area;
  if (areaA == null || Math.abs(areaA - meansA.a!) > 1e-9) out.push(`AUC of replicates: ${areaA}, R ${meansA.a}`);
  // A regression of two variables takes those two, not the table's first column.
  const variables = readTable(multiple).columns;
  const named = (name: string) => variables.find((c) => c.name === name)!;
  const pairs = pairUp(named("Height"), named("Weight"));
  const twoVariables = await runAnalysis("linear-regression", multiple, {
    x: "Height",
    y: "Weight",
    forceOrigin: false,
  });
  const slope = statOf(twoVariables, "Slope");
  if (slope == null || Math.abs(slope - fitLinear(pairs.x, pairs.y, false)!.slope) > 1e-9)
    out.push(`Regression of Weight on Height: R slope ${slope}`);
  // The graph's S curve of the shuttle data is R's own probability.
  const oring = await runAnalysis("logistic-regression", shuttle);
  if (!("error" in oring)) {
    const p = await evalNamedVector(
      `x<-c(53,57,58,63,66,67,67,67,68,69,70,70,70,70,72,73,75,75,76,76,78,79,81);` +
        `y<-c(1,1,1,1,0,0,0,0,0,0,0,1,0,1,0,0,0,1,0,0,0,0,0);m<-glm(y~x,family=binomial);` +
        `c(p=unname(predict(m,data.frame(x=60),type="response")))`,
    );
    if (p.p == null || Math.abs(logisticAt(oring.coefficients!, 60) - p.p) > 1e-9)
      out.push(`Logistic curve at 60 °F: graph ${logisticAt(oring.coefficients!, 60)}, R ${p.p}`);
  }
}

/** Every model's curve drawn is R's fit; ROUT on a curve, an ECF, an interpolated X and two curves compared, each worked out apart. */
async function curves(out: string[]) {
  // ROUT finds the point far off the curve, and nothing in the same data without it, whose
  // fit is then the plain least-squares one; its robust fit minimizes the sum of
  // ln(1 + (residual / RSDR)²) at its RSDR (no step of optim lowers it).
  const routed = await runAnalysis("nonlinear-regression", decayOutlier, {
    ys: ["A", "B"],
    model: "one-phase-decay",
    rout: true,
  });
  const found = "error" in routed ? "error" : routed.curveOutliers?.map((o) => `${o.set}@${o.x}`).join();
  if (found !== "B@3") out.push(`ROUT on a decay: ${found}, not B@3`);
  const plain = await runAnalysis("nonlinear-regression", decayOutlier, { y: "A", model: "one-phase-decay" });
  const k = (r: typeof plain, i: number) =>
    "error" in r ? null : r.coefficients?.filter((c) => c.term.endsWith("K"))[i]?.estimate;
  if (k(routed, 0) == null || Math.abs(k(routed, 0)! - k(plain, 0)!) > 1e-9)
    out.push(`ROUT without outliers: K ${k(routed, 0)}, least squares ${k(plain, 0)}`);
  // On the scatter, the point left out is drawn hollow, the others as they were.
  if (!("error" in routed)) {
    const options = newGraphOptions("xy-scatter");
    const columns = plotColumns(readTable(decayOutlier), "xy-scatter", options, "xy");
    const fig = GRAPHS["xy-scatter"].build(columns, options, paintOf(options, 2));
    const { x: hours, ys: sets } = splitXY(columns);
    addFittedCurves(fig, hours!, ["A", "B"], sets, "one-phase-decay", routed, false, options, paintOf(options, 2));
    const b = fig.data.at(-1) as { marker: { color: string[] } };
    const clear = b.marker.color.flatMap((c, i) => (c === "rgba(0,0,0,0)" ? [i] : []));
    if (clear.join() !== "3") out.push(`Points drawn hollow: ${clear}, not B's at X = 3`);
  }
  const merit = await evalNamedVector(
    `${rFit("one-phase-decay")}\n${R_ROUT_CURVE}\nx<-0:12;y<-${rVec(decayY.map((y, i) => +(i === 3 ? y + 900 : y).toFixed(1)))}\n` +
      `ro<-routOf(x,y,3,0.01);s<-ro$rsdr;cf<-coef(ro$m);f<-function(p)sum(log(1+((y-((p[1]-p[2])*exp(-p[3]*x)+p[2]))/s)^2))\n` +
      `c(at=f(cf[c("Y0","Plateau","K")]),best=optim(cf[c("Y0","Plateau","K")],f,control=list(reltol=1e-14,maxit=5000))$value)`,
  );
  if (merit.at == null || merit.best == null || merit.at - merit.best > 1e-6 * merit.at)
    out.push(`ROUT's robust fit: merit ${merit.at}, optim finds ${merit.best}`);
  // Graphs draw each model's curve as R fits it: its squared distances to the points add up to
  // R's sum of squares.
  const curveData: Partial<Record<NonlinearModel, TableData>> = {
    "inhibitor-3pl-logx": doseFall,
    "semilog-line": doseRaw,
    hyperbola: doseRaw,
    line: xy,
    quadratic: xy,
    cubic: xy,
    "exponential-growth": growth,
    "logistic-growth": logisticGrowth,
    "gompertz-growth": gompertz,
    "one-phase-decay": decay,
    "two-phase-decay": twoPhase,
    "michaelis-menten": enzyme,
  };
  for (const [model, data] of NONLINEAR_MODELS.map(
    (m) => [m, curveData[m] ?? (m.endsWith("-x") ? doseRaw : doseLog)] as const,
  )) {
    const r = await runAnalysis("nonlinear-regression", data, { model });
    if ("error" in r) {
      out.push(`${model}: ${r.error}`);
      continue;
    }
    const { x: dose, ys } = splitXY(readTable(data).columns);
    const pairs = xyPoints(dose!, ys[0]);
    const ss = pairs.x.reduce(
      (sum, x, i) =>
        !fittedXs(model, [x]).length ? sum : sum + (pairs.y[i] - doseCurveAt(model, r.coefficients!, x)) ** 2,
      0,
    );
    const rss = r.fit?.rows.find((row) => row.label === "Sum of squares")?.values?.[0];
    if (rss == null || Math.abs(ss - rss) > 1e-6 * Math.max(1, rss))
      out.push(`${model}: the graph's curve misses R's fit (${ss} vs. ${rss})`);
  }
  // A dose-response curve's ECF: the curve there has come F % of the way from Bottom to Top
  // (an IC: fallen F %), every model; its CI, the delta method's, is what refitting with
  // log EC80 as a parameter gives.
  for (const model of DOSE_MODELS) {
    const data = model === "inhibitor-3pl-logx" ? doseFall : model.endsWith("-x") ? doseRaw : doseLog;
    const r = await runAnalysis("nonlinear-regression", data, { model, ecx: 80 } as AnalysisParams);
    if ("error" in r) {
      out.push(`${model} EC80: ${r.error}`);
      continue;
    }
    const label = model.startsWith("inhibitor") ? "IC80" : "EC80";
    const at = r.fit?.rows.find((row) => row.label === label)?.values?.[0];
    const c = (t: string) => r.coefficients!.find((k) => k.term === t)?.estimate ?? NaN;
    const x = model.endsWith("-logx") ? Math.log10(at ?? NaN) : (at ?? NaN);
    const share = (doseCurveAt(model, r.coefficients!, x) - c("Bottom")) / (c("Top") - c("Bottom"));
    const want = model.startsWith("inhibitor") ? 0.2 : 0.8;
    if (!(Math.abs(share - want) < 1e-9))
      out.push(`${model}: at its ${label} the curve is ${share} of the way, not ${want}`);
  }
  const refit = await evalNamedVector(
    `x<-${rVec(xyPoints(splitXY(readTable(doseLog).columns).x!, splitXY(readTable(doseLog).columns).ys[0]).x)};` +
      `y<-${rVec(xyPoints(splitXY(readTable(doseLog).columns).x!, splitXY(readTable(doseLog).columns).ys[0]).y)};` +
      `m0<-nls(y~Bottom+(Top-Bottom)/(1+10^((LogEC50-x)*HillSlope)),start=list(Bottom=min(y),Top=max(y),LogEC50=median(x),HillSlope=1));` +
      `cf<-coef(m0);m<-nls(y~Bottom+(Top-Bottom)/(1+10^((L80-log10(4)/HillSlope-x)*HillSlope)),start=list(Bottom=cf[[1]],Top=cf[[2]],L80=cf[[3]]+log10(4)/cf[[4]],HillSlope=cf[[4]]));` +
      `s<-summary(m)$coefficients;q<-qt(0.975,df.residual(m));c(e=10^s["L80",1],lo=10^(s["L80",1]-q*s["L80",2]),hi=10^(s["L80",1]+q*s["L80",2]))`,
  );
  const ec80 = await runAnalysis("nonlinear-regression", doseLog, {
    model: "sigmoidal-4pl-logx",
    ecx: 80,
  } as AnalysisParams);
  const rows = "error" in ec80 ? [] : (ec80.fit?.rows ?? []);
  const e80 = rows.findIndex((row) => row.label === "EC80");
  const [lo, hi] = rows[e80 + 1]?.ranges?.[0] ?? [null, null];
  for (const [what, ours, theirs] of [
    ["EC80", rows[e80]?.values?.[0], refit.e],
    ["EC80 CI lower", lo, refit.lo],
    ["EC80 CI upper", hi, refit.hi],
  ] as const)
    if (ours == null || theirs == null || Math.abs(ours - theirs) > 1e-5 * Math.abs(theirs))
      out.push(`${what}: delta method ${ours}, refit ${theirs}`);
  // An interpolated X, put back in the curve, gives its unknown's Y.
  const interpolated = await runAnalysis("nonlinear-regression", doseUnknowns, {
    model: "sigmoidal-4pl-logx",
    interpolate: true,
  });
  if ("error" in interpolated) out.push(`Interpolation: ${interpolated.error}`);
  else
    for (const u of interpolated.interpolated ?? [])
      if (u.x != null) {
        const y = doseCurveAt("sigmoidal-4pl-logx", interpolated.coefficients!, u.x);
        if (u.y == null || Math.abs(y - u.y) > 1e-6 || Math.abs(10 ** u.x - u.concentration!) > 1e-9 * 10 ** u.x)
          out.push(`Interpolation: ${u.label}'s X gives ${y}, not ${u.y}`);
      }
  // Comparing two curves: F from the two fits on their own and one fit on all their points.
  const both = await runAnalysis("nonlinear-regression", doseTwo, {
    y: "Control",
    model: "sigmoidal-4pl-logx",
    compareWith: "Treated",
    compare: "all",
  });
  const pooled = await runAnalysis(
    "nonlinear-regression",
    table(
      ["Title", "X", "Y"],
      doseTwo.rows.flatMap(([, x, a, b]) => [
        ["", x ?? "", a ?? ""],
        ["", x ?? "", b ?? ""],
      ]),
    ),
    { model: "sigmoidal-4pl-logx" },
  );
  if (!("error" in both) && !("error" in pooled)) {
    const row = (r: typeof both, label: string) =>
      ("error" in r ? [] : (r.fit?.rows.find((row) => row.label === label)?.values ?? [])).map((v) => v!);
    const [ssf, dff] = ["Sum of squares", "Degrees of freedom"].map((l) => row(both, l)[0] + row(both, l)[1]);
    const [ssr, dfr] = ["Sum of squares", "Degrees of freedom"].map((l) => row(pooled, l)[0]);
    const f = (ssr - ssf) / (dfr - dff) / (ssf / dff);
    const ours = both.stats.find((s) => s.label === "F")?.value;
    if (ours == null || Math.abs(f - ours) > 1e-6 * f) out.push(`Comparing curves: F ${ours}, by hand ${f}`);
  } else out.push("Comparing curves: a fit failed");
}

/** What graphs compute is R's: error bars, boxes, histograms, the volcano's P values, QQ and residual plots, t. */
async function drawn(out: string[]) {
  // A graph's 95% CI error bar is R's t.test interval of the mean, half its width.
  for (const c of readTable(column).numeric) {
    const r = await evalNamedVector(`ci<-t.test(${rVec(c.values)})$conf.int;c(h=(ci[2]-ci[1])/2)`);
    if (r.h == null || Math.abs(errorOf(c.values, "ci")! - r.h) > 1e-9)
      out.push(`95% CI error bar of ${c.name}: graph ${errorOf(c.values, "ci")}, R ${r.h}`);
  }
  // A box shows R's quartiles (type 6, as Descriptive statistics) and whiskers to the
  // minimum and maximum, or Tukey's (the furthest values within 1.5 × IQR of the quartiles,
  // those beyond drawn one by one), on a Column table and at each row of a Grouped one;
  // `outlying` holds values beyond them, one (14) between 1.5 and 2 IQR from its quartile.
  const outlying = table(
    ["Title", "A", "B", "C"],
    [
      ["", "1", "40", "5"],
      ["", "2", "3", "5.5"],
      ["", "3", "4", "6"],
      ["", "4", "5", "6.5"],
      ["", "5", "6", "7"],
      ["", "6", "-30", "7.5"],
      ["", "7", "7", "8"],
      ["", "14", "8", "8.5"],
    ],
  );
  for (const [data, type] of [
    [column, "box-violin"],
    [outlying, "box-violin"],
    [grouped, "grouped-box"],
  ] as const)
    for (const whiskers of ["minmax", "tukey"] as const) {
      const options = { ...newGraphOptions(type), kind: "box" as const, whiskers };
      const cols = readTable(data).numeric;
      const fig = GRAPHS[type].build(cols, options, paintOf(options, 3));
      type Trace = {
        type: string;
        q1: number[];
        median: number[];
        q3: number[];
        lowerfence: number[];
        upperfence: number[];
        y: number[];
      };
      const traces = fig.data as Trace[];
      const sets =
        type === "box-violin"
          ? cols.map((c) => c.values)
          : readTable(data).sets.flatMap((s) =>
              data.rows.map((_, r) => s.columns.flatMap((c) => (c.byRow[r] == null ? [] : [c.byRow[r]!]))),
            );
      const drawn = traces
        .filter((t) => t.type === "box")
        .flatMap((b) => b.q1.map((_, i) => [b.lowerfence[i], b.q1[i], b.median[i], b.q3[i], b.upperfence[i]]));
      const beyond = traces
        .filter((t) => t.type === "scatter")
        .flatMap((t) => t.y)
        .sort((a, b) => a - b);
      const reach = whiskers === "tukey" ? "1.5" : "Inf";
      const r = await evalNamedVector(
        `S<-list(${sets.map(rVec).join(",")});k<-${reach};out<-c();b<-unlist(lapply(seq_along(S),function(i){x<-S[[i]];q<-quantile(x,c(0.25,0.5,0.75),type=6,names=FALSE);w<-k*(q[3]-q[1]);if(is.nan(w))w<-Inf;inside<-x[x>=q[1]-w&x<=q[3]+w];out<<-c(out,x[x<min(inside)|x>max(inside)]);setNames(c(min(inside),q,max(inside)),paste0("b",i,"_",1:5))}));if(length(out))c(b,setNames(sort(out),paste0("o",seq_along(out))))else b`,
      );
      const expected = sets.map((_, i) => [1, 2, 3, 4, 5].map((k) => r[`b${i + 1}_${k}`]));
      const outside = Object.keys(r)
        .filter((k) => k.startsWith("o"))
        .map((k) => r[k]!);
      const round = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === "number" ? +x.toPrecision(12) : x));
      if (round(drawn) !== round(expected))
        out.push(`Boxes of ${type} (${whiskers}): drawn ${JSON.stringify(drawn)}, R ${JSON.stringify(expected)}`);
      if (round(beyond) !== round(outside))
        out.push(`Values beyond the whiskers of ${type} (${whiskers}): drawn ${beyond}, R ${outside}`);
      if (data === outlying && whiskers === "tukey" && outside.length !== 3)
        out.push(`The outlying table should hold 3 values beyond Tukey's whiskers, not ${outside.length}.`);
    }
  // A histogram's bins and counts are R's hist(): its own bins (Sturges, pretty), and a
  // typed width's, with values on the edges, negatives, one value, a wide spread.
  const spreads: [number[], number?][] = [
    ...readTable(column).numeric.map((c): [number[]] => [c.values]),
    [readTable(column).numeric.flatMap((c) => c.values)],
    [[1, 2, 2, 3, 3, 3, 4, 4, 5, 10]],
    [[-3.2, -1, 0, 0.5, 2, 2, 7.25]],
    [[42]],
    [[0.001, 0.0042, 0.013, 0.02, 0.0205]],
    [[120, 3400, 56000, 780000, 1e6]],
    [[1, 2, 2, 3, 3, 3, 4, 4, 5, 10], 2],
    [[-3.2, -1, 0, 0.5, 2, 2, 7.25], 0.5],
  ];
  for (const [values, width] of spreads) {
    const edges = binEdges(values, width);
    const counts = binCounts(values, edges);
    const breaks = width ? `seq(${edges[0]},${edges.at(-1)},by=${width})` : '"Sturges"';
    const r = await evalNamedVector(
      `h<-hist(${rVec(values)},breaks=${breaks},plot=FALSE);c(setNames(h$breaks,paste0("b",seq_along(h$breaks))),setNames(h$counts,paste0("c",seq_along(h$counts))))`,
    );
    const rBreaks = Object.keys(r)
      .filter((k) => k[0] === "b")
      .map((k) => r[k] ?? NaN);
    const rCounts = Object.keys(r)
      .filter((k) => k[0] === "c")
      .map((k) => r[k] ?? NaN);
    if (
      rBreaks.length !== edges.length ||
      rBreaks.some((b, i) => Math.abs(b - edges[i]) > 1e-9 * Math.max(1, Math.abs(b))) ||
      rCounts.join() !== counts.join()
    )
      out.push(`Histogram of ${values.join(",")}: ${edges} / ${counts}, R ${rBreaks} / ${rCounts}`);
  }
  const tests = await runAnalysis("multiple-t-tests", twoGroups, {
    paired: false,
    gaussian: true,
    pooledSd: false,
    correction: "none",
  });
  const volcano = computeGroupedDEG(twoGroups, "A", "B", "difference");
  for (const row of volcano) {
    const p = "error" in tests ? null : tests.comparisons?.find((c) => c.group1 === row.label)?.p;
    if (p == null || Math.abs(p - row.p) > 1e-9)
      out.push(`Volcano P for ${row.label}: ${row.p}, multiple t tests: ${p}`);
  }
  // The QQ plots' normal quantiles are R's qnorm(ppoints()), i.e. qqnorm's; the residual
  // plot's residuals, lm's.
  {
    const ps = [1e-300, 1e-12, 0.001, 0.02425, 0.1, 0.3, 0.5, 0.7, 0.975, 0.999999, 1 - 1e-12];
    const q = await evalNamedVector(`setNames(qnorm(${rVec(ps)}),paste0("q",1:${ps.length}))`);
    ps.forEach((p, i) => {
      if (Math.abs(qnorm(p) - q[`q${i + 1}`]!) > 1e-12 * Math.max(1, Math.abs(q[`q${i + 1}`]!)))
        out.push(`qnorm(${p}): ${qnorm(p)}, R ${q[`q${i + 1}`]}`);
    });
    for (const n of [5, 10, 11, 40]) {
      const values = Array.from({ length: n }, (_, i) => Math.sin(i * 1.7) * 10 + i);
      const r = await evalNamedVector(
        `q<-qqnorm(${rVec(values)},plot.it=FALSE);o<-order(q$y);setNames(q$x[o],paste0("z",1:${n}))`,
      );
      qqPoints(values).z.forEach((z, i) => {
        if (Math.abs(z - r[`z${i + 1}`]!) > 1e-12)
          out.push(`QQ plot of ${n} values, point ${i + 1}: ${z}, qqnorm ${r[`z${i + 1}`]}`);
      });
    }
    for (const data of [xy, xyReps]) {
      const { x, ys } = splitXY(readTable(data).columns);
      const ours = residualsOf(readTable(data).columns);
      for (const set of ys) {
        const pairs = xyPoints(x!, set);
        const r = await evalNamedVector(
          `setNames(resid(lm(y~x,data.frame(x=${rVec(pairs.x)},y=${rVec(pairs.y)}))),paste0("e",1:${pairs.x.length}))`,
        );
        const mine = ours.find((o) => o.name === set.name)?.residuals ?? [];
        pairs.x.forEach((_, k) => {
          if (mine[k] == null || Math.abs(mine[k] - r[`e${k + 1}`]!) > 1e-9 * Math.max(1, Math.abs(r[`e${k + 1}`]!)))
            out.push(`Residual plot of ${set.name}, point ${k + 1}: ${mine[k]}, lm ${r[`e${k + 1}`]}`);
        });
      }
    }
  }
  const q = await evalNamedVector("c(a=qt(0.975,3),b=qt(0.975,10),c=qt(0.975,50))");
  for (const [key, df] of [
    ["a", 3],
    ["b", 10],
    ["c", 50],
  ] as const) {
    if (Math.abs(tCrit95(df) - q[key]!) > 1e-9) out.push(`t critical value, df ${df}: ${tCrit95(df)}, R: ${q[key]}`);
  }
}

/** Descriptive statistics' quartiles worked out by hand; a lognormal test is the test of the logarithms. */
async function columnStats(out: string[]) {
  // Descriptive statistics' quartiles are the (n + 1)p method, worked out here by hand;
  // a value at or under 0 leaves no geometric mean.
  const atP = (values: number[], p: number) => {
    const x = [...values].sort((a, b) => a - b);
    const h = Math.min(Math.max((x.length + 1) * p, 1), x.length) - 1;
    return x[Math.floor(h)] + (h - Math.floor(h)) * ((x[Math.ceil(h)] ?? 0) - x[Math.floor(h)]);
  };
  const described = await runAnalysis("descriptive-statistics", column);
  for (const [i, c] of readTable(column).numeric.entries()) {
    const g = "error" in described ? undefined : described.groups[i];
    if (g?.q1 == null || Math.abs(g.q1 - atP(c.values, 0.25)) > 1e-9 || Math.abs(g.q3! - atP(c.values, 0.75)) > 1e-9)
      out.push(`Quartiles of ${c.name}: ${g?.q1}, ${g?.q3}, by hand ${atP(c.values, 0.25)}, ${atP(c.values, 0.75)}`);
  }
  const withZero = await runAnalysis(
    "descriptive-statistics",
    table(
      ["Title", "A"],
      [
        ["", "0"],
        ["", "2"],
      ],
    ),
  );
  if ("error" in withZero || withZero.groups[0].geoMean != null) out.push("A geometric mean with a value of 0");
  // A lognormal ANOVA is the ANOVA of the logarithms, its comparisons' differences and CIs
  // made ratios; a lognormal one-sample t test, the t test of the logarithms against log(value).
  const lnColumn = transformTable(column, "column", { from: "t", kind: "ln" });
  for (const posthoc of ["tukey", "dunnett", "t3"] as const) {
    const params = { posthoc, control: "Control", equalSd: posthoc !== "t3" };
    const [log, plain] = await Promise.all([
      runAnalysis("anova", column, { ...params, lognormal: true } as AnalysisParams),
      runAnalysis("anova", lnColumn, params as AnalysisParams),
    ]);
    if ("error" in log || "error" in plain) {
      out.push(
        `Lognormal ANOVA (${posthoc}): ${"error" in log ? log.error : ""}${"error" in plain ? plain.error : ""}`,
      );
      continue;
    }
    if (!near(log.stats.find((r) => r.p)?.value, plain.stats.find((r) => r.p)?.value, 1e-8))
      out.push(`Lognormal ANOVA (${posthoc}) P: not the ANOVA of the logarithms'`);
    log.comparisons?.forEach((c, k) => {
      const d = plain.comparisons![k];
      if (
        !near(c.p, d.p, 1e-8) ||
        !near(Math.log(c.diff!), d.diff, 1e-8) ||
        !near(Math.log(c.low!), d.low, 1e-8) ||
        !near(Math.log(c.high!), d.high, 1e-8)
      )
        out.push(
          `Lognormal ANOVA (${posthoc}), ${c.group1} vs. ${c.group2}: ${JSON.stringify(c)} vs. logs ${JSON.stringify(d)}`,
        );
    });
  }
  const [logT, plainT] = await Promise.all([
    runAnalysis("one-sample-t", column, {
      hypotheticalValue: 12,
      tails: "two-sided",
      gaussian: true,
      lognormal: true,
    } as AnalysisParams),
    runAnalysis("one-sample-t", lnColumn, {
      hypotheticalValue: Math.log(12),
      tails: "two-sided",
      gaussian: true,
    } as AnalysisParams),
  ]);
  if (!("error" in logT) && !("error" in plainT))
    for (const label of ["Control — P value", "Low — t"]) {
      // The ln table holds 10 significant digits.
      const [a, b] = [logT, plainT].map((r) => r.stats.find((x) => x.label === label)?.value ?? NaN);
      if (!(Math.abs(a - b) <= 1e-7 * Math.max(1, Math.abs(b))))
        out.push(`Lognormal one-sample t, ${label}: not the t test of the logarithms'`);
    }
}

/** ANOVAs agree with R's own functions (drop1, TukeyHSD, anova.mlm) and with each other. */
async function anovas(out: string[]) {
  // Scheirer-Ray-Hare on an unbalanced table: each H is the Type III sum of squares of the
  // ranks, worked out apart (a Wald form on the sum-contrast fit), over the ranks' variance,
  // the same whatever the factors' order.
  const srh = await runAnalysis("two-way-anova", grouped, {
    design: "nonparametric",
    posthoc: "none",
    posthocTarget: "groups",
  });
  const cells = grouped.rows.flatMap((row) =>
    row.slice(1).flatMap((v, c) => (v == null ? [] : [{ v, g: grouped.columns[c + 1].split(":")[0], r: row[0] }])),
  );
  const ranks = await evalNamedVector(
    `v<-c(${cells.map((c) => c.v).join(",")});g<-factor(c(${cells.map((c) => `"${c.g}"`).join(",")}));` +
      `r<-factor(c(${cells.map((c) => `"${c.r}"`).join(",")}));k<-rank(v);contrasts(g)<-"contr.sum";contrasts(r)<-"contr.sum";` +
      `m<-lm(k~g*r);b<-coef(m);XtXi<-vcov(m)/(deviance(m)/df.residual(m));nm<-names(b);` +
      `ss<-function(i){Lb<-b[i];as.numeric(t(Lb)%*%solve(XtXi[i,i,drop=FALSE])%*%Lb)};` +
      `c(g=ss(grep("^g[0-9]+$",nm))/var(k),r=ss(grep("^r[0-9]+$",nm))/var(k),` +
      `rg=drop1(aov(k~r*g),~.)$"Sum of Sq"[3]/var(k))`,
  );
  if (
    [sourceOf(srh, "g", "stat"), sourceOf(srh, "r", "stat")].some(
      (x, i) => x == null || Math.abs(x - [ranks.g!, ranks.r!][i]) > 1e-9,
    ) ||
    Math.abs(sourceOf(srh, "g", "stat")! - ranks.rg!) > 1e-9
  )
    out.push(
      `Scheirer-Ray-Hare: H ${sourceOf(srh, "g", "stat")}, ${sourceOf(srh, "r", "stat")}; by hand ${ranks.g}, ${ranks.r}; factors swapped ${ranks.rg}`,
    );
  // Tukey after a repeated-measures ANOVA equals R's TukeyHSD on the same model.
  const rm = await runAnalysis("rm-anova", column, { posthoc: "tukey" });
  const hsd = await evalNamedVector(
    "g0<-c(12.1,10.9);g1<-c(14.3,14.9);g2<-c(18.2,18.8);g3<-c(9,10.5);v<-c(g0,g1,g2,g3);gr<-factor(rep(1:4,each=2));" +
      'subj<-factor(rep(1:2,4));tk<-TukeyHSD(aov(v~gr+subj),"gr")$gr;c(a=tk["2-1",4],b=tk["3-1",4],c=tk["3-2",4])',
  );
  const rmP = "error" in rm ? [] : (rm.comparisons ?? []).map((c) => c.p);
  [hsd.a, hsd.b, hsd.c].forEach((p, i) => {
    const ours = rmP[[0, 1, 3][i]];
    if (p == null || ours == null || Math.abs(p - ours) > 1e-9) out.push(`RM ANOVA Tukey P: ${ours}, TukeyHSD: ${p}`);
  });
  // The Geisser-Greenhouse P equals R's own, from a multivariate model (anova.mlm).
  const gg = await runAnalysis("rm-anova", matched, { posthoc: "none", sphericity: false });
  const mlm = await evalNamedVector(
    `M<-cbind(${["Day 0", "Day 7", "Day 14"].map((d) => rVec(readTable(matched).columns.find((c) => c.name === d)!.values)).join(",")});` +
      'f<-lm(M~1);s<-anova(f,X=~1,test="Spherical");c(p=s$"G-G Pr"[1])',
  );
  const ours = "error" in gg ? {} : Object.fromEntries(gg.stats.map((s) => [s.label, s.value]));
  if (mlm.p == null || Math.abs(mlm.p - (ours["P value"] ?? NaN)) > 1e-9)
    out.push(`Geisser-Greenhouse P: ${ours["P value"]}, R's: ${mlm.p}`);
  // Two-way, rows repeated: the corrected row and interaction P equal anova.mlm's, on the
  // subjects holding every row (C:Y2 lacks one); rows within a group, a paired t test.
  const gg2 = await runAnalysis("two-way-anova", grouped, {
    design: "repeated-measures",
    posthoc: "bonferroni",
    posthocTarget: "rows",
    sphericity: false,
  });
  const subjects = readTable(grouped).columns.filter((c) => c.name !== "C:Y2");
  const mlm2 = await evalNamedVector(
    `Y<-rbind(${subjects.map((c) => rVec(c.values)).join(",")});gs<-factor(c(${subjects.map((c) => `"${c.name[0]}"`).join(",")}));` +
      's<-anova(lm(Y~gs),X=~1,test="Spherical");' +
      'c(row=s$"G-G Pr"[1],inter=s$"G-G Pr"[2],pair=min(1,10*t.test(Y[1:3,1],Y[1:3,3],paired=TRUE)$p.value))',
  );
  for (const [ours, theirs, what] of [
    [sourceOf(gg2, "r", "p"), mlm2.row, "row"],
    [sourceOf(gg2, "i", "p"), mlm2.inter, "interaction"],
    ["error" in gg2 ? null : gg2.comparisons?.[1].p, mlm2.pair, "Day 1 vs. Day 3 (A)"],
  ] as const)
    if (ours == null || theirs == null || Math.abs(ours - theirs) > 1e-9)
      out.push(`Two-way Geisser-Greenhouse, ${what}: ${ours}, R's: ${theirs}`);
  // Sphericity assumed, the comparisons are of the subjects the ANOVA kept: C at Day 4 is
  // (12 + 13) / 2 without C:Y2, which lacks Day 2, so A − C is 18 − 12.5.
  const kept = await runAnalysis("two-way-anova", grouped, {
    design: "repeated-measures",
    posthoc: "tukey",
    posthocTarget: "groups",
  });
  const a4 =
    "error" in kept ? undefined : kept.comparisons?.find((c) => c.group1 === "A (Day 4)" && c.group2 === "C (Day 4)");
  if (a4?.diff !== 5.5) out.push(`Two-way RM comparisons: A − C at Day 4 is ${a4?.diff}, not 5.5`);
  // A two-way ANOVA's Dunnett lies between its uncorrected P (Fisher's LSD) and Bonferroni's
  // over its family; its Games-Howell within a row is the one-way ANOVA's of that row's cells.
  for (const target of ["groups", "rows"] as const) {
    const base = { design: "ordinary", posthocTarget: target };
    const [dun, lsd] = await Promise.all([
      runAnalysis("two-way-anova", grouped, {
        ...base,
        posthoc: "dunnett",
        control: target === "groups" ? "B" : "Day 1",
      } as AnalysisParams),
      runAnalysis("two-way-anova", grouped, { ...base, posthoc: "fisher" } as AnalysisParams),
    ]);
    if ("error" in dun || "error" in lsd) {
      out.push(`Two-way Dunnett (${target}): ${"error" in dun ? dun.error : ""}${"error" in lsd ? lsd.error : ""}`);
      continue;
    }
    const family = (c: { cells?: [{ group: string; row: number }, unknown] }) =>
      target === "groups" ? c.cells![0].row : c.cells![0].group;
    for (const c of dun.comparisons ?? []) {
      const raw = lsd.comparisons!.find(
        (d) => (d.group1 === c.group1 && d.group2 === c.group2) || (d.group1 === c.group2 && d.group2 === c.group1),
      )?.p;
      const m = (dun.comparisons ?? []).filter((d) => family(d) === family(c)).length;
      // Dunnett's integral is 1 − its mass: its P is exact to 1e-10 or so, not finer.
      if (raw == null || c.p == null || c.p < raw - 1e-10 || c.p > Math.min(1, m * raw) + 1e-10)
        out.push(
          `Two-way Dunnett (${target}) ${c.group1} vs. ${c.group2}: P ${c.p}, uncorrected ${raw}, family of ${m}`,
        );
    }
  }
  const gh = await runAnalysis("two-way-anova", grouped, {
    design: "ordinary",
    posthoc: "games-howell",
    posthocTarget: "groups",
  } as AnalysisParams);
  const day1 = table(
    ["Title", "A", "B", "C"],
    [0, 1, 2].map((k) => ["", ...[1, 4, 7].map((c) => grouped.rows[0][c + k] ?? "")]),
  );
  const oneWay = await runAnalysis("anova", day1, { posthoc: "games-howell", equalSd: false } as AnalysisParams);
  if ("error" in gh || "error" in oneWay) out.push("Two-way Games-Howell: an error");
  else
    for (const c of oneWay.comparisons ?? []) {
      const d = gh.comparisons!.find((x) => x.group1 === `${c.group1} (Day 1)` && x.group2 === `${c.group2} (Day 1)`);
      for (const k of ["p", "diff", "low", "high"] as const)
        if (d?.[k] == null || Math.abs(d[k]! - c[k]!) > 1e-8)
          out.push(`Two-way Games-Howell ${c.group1} vs. ${c.group2} (Day 1) ${k}: ${d?.[k]}, one-way ${c[k]}`);
    }

  // The mixed-effects model: on complete subjects, exactly the repeated-measures ANOVA
  // (sphericity assumed) and its Tukey comparisons; with values missing, what REML maximized
  // over the dense covariance and Kenward-Roger written out from the paper give.
  {
    const [mixed, anova] = await Promise.all([
      runAnalysis("rm-anova", matched, { posthoc: "tukey", mixed: true } as AnalysisParams),
      runAnalysis("rm-anova", matched, { posthoc: "tukey", sphericity: true } as AnalysisParams),
    ]);
    if ("error" in mixed || "error" in anova) out.push("Mixed-effects model on complete subjects: an error");
    else {
      mixed.stats.slice(0, 4).forEach((r, i) => {
        if (!near(r.value, anova.stats[i].value))
          out.push(`Mixed model, complete subjects, ${r.label}: ${r.value}, RM ANOVA ${anova.stats[i].value}`);
      });
      mixed.comparisons?.forEach((c, i) => {
        const d = anova.comparisons![i];
        if (!near(c.p, d.p) || !near(c.low, d.low) || !near(c.high, d.high) || !near(c.diff, d.diff))
          out.push(
            `Mixed model, complete subjects, ${c.group1} vs. ${c.group2}: ${JSON.stringify(c)} vs. ${JSON.stringify(d)}`,
          );
      });
    }
    const gaps = await runAnalysis("rm-anova", matchedGaps, { posthoc: "tukey", mixed: true } as AnalysisParams);
    const cols = readTable(matchedGaps).columns;
    const cells = matchedGaps.rows.flatMap((_, r) =>
      cols.flatMap((c, j) => (c.byRow[r] == null ? [] : [[c.byRow[r]!, j + 1, r + 1]])),
    );
    const dense = await evalNamedVector(
      `y<-${rVec(cells.map((c) => c[0]))};g<-factor(${rVec(cells.map((c) => c[1]))});s<-factor(${rVec(cells.map((c) => c[2]))});` +
        `X<-model.matrix(~0+g);Z<-model.matrix(~0+s);N<-length(y);p<-ncol(X);G<-list(Z%*%t(Z),diag(N))\n` +
        `Vof<-function(t)t[1]*G[[1]]+t[2]*G[[2]]\n` +
        `nll<-function(lt){V<-Vof(exp(lt));Vi<-solve(V);A<-t(X)%*%Vi%*%X;b<-solve(A,t(X)%*%Vi%*%y);r<-y-X%*%b;` +
        `(as.numeric(determinant(V)$modulus)+as.numeric(determinant(A)$modulus)+drop(t(r)%*%Vi%*%r))/2}\n` +
        `o<-optim(c(0,0),nll,method="BFGS",control=list(reltol=1e-14,maxit=1000));th<-exp(o$par)\n` +
        `V<-Vof(th);Vi<-solve(V);Phi<-solve(t(X)%*%Vi%*%X);beta<-Phi%*%t(X)%*%Vi%*%y\n` +
        `Pm<-Vi-Vi%*%X%*%Phi%*%t(X)%*%Vi;P<-lapply(G,function(Gi)t(X)%*%Vi%*%Gi%*%Vi%*%X)\n` +
        `Q<-lapply(G,function(Gi)lapply(G,function(Gj)t(X)%*%Vi%*%Gi%*%Vi%*%Gj%*%Vi%*%X))\n` +
        `I<-outer(1:2,1:2,Vectorize(function(i,j)sum(diag(Pm%*%G[[i]]%*%Pm%*%G[[j]]))/2));W<-solve(I)\n` +
        `Lam<-Reduce("+",lapply(1:4,function(q){i<-(q-1)%/%2+1;j<-(q-1)%%2+1;W[i,j]*(Q[[i]][[j]]-P[[i]]%*%Phi%*%P[[j]])}));PhiA<-Phi+2*Phi%*%Lam%*%Phi\n` +
        `L<-cbind(-1,diag(p-1));l<-nrow(L);Fv<-drop(t(L%*%beta)%*%solve(L%*%PhiA%*%t(L),L%*%beta))/l\n` +
        `Th<-t(L)%*%solve(L%*%Phi%*%t(L),L);A1<-0;A2<-0\n` +
        `for(i in 1:2)for(j in 1:2){Mi<-Th%*%Phi%*%P[[i]]%*%Phi;Mj<-Th%*%Phi%*%P[[j]]%*%Phi;A1<-A1+W[i,j]*sum(diag(Mi))*sum(diag(Mj));A2<-A2+W[i,j]*sum(diag(Mi%*%Mj))}\n` +
        `B<-(A1+6*A2)/(2*l);g2<-((l+1)*A1-(l+4)*A2)/((l+2)*A2);d<-3*l+2*(1-g2);c1<-g2/d;c2<-(l-g2)/d;c3<-(l+2-g2)/d\n` +
        `E<-1/(1-A2/l);Vs<-2/l*(1+c1*B)/((1-c2*B)^2*(1-c3*B));rho<-Vs/(2*E^2);m<-4+(l+2)/(l*rho-1);lam<-m/(E*(m-2))\n` +
        `c(F=lam*Fv,df=m,sb=sqrt(th[1]),se=sqrt(th[2]),m1=beta[1])`,
    );
    for (const [label, key] of [
      ["F", "F"],
      ["DFd (Kenward-Roger)", "df"],
      ["SD between subjects", "sb"],
      ["SD within subjects (residual)", "se"],
      ["Model mean (Day 0)", "m1"],
    ] as const) {
      const [ours, theirs] = [statOf(gaps, label), dense[key]];
      if (ours == null || theirs == null || Math.abs(ours - theirs) > 1e-5 * Math.max(1, Math.abs(theirs)))
        out.push(`Mixed model with gaps, ${label}: ${ours}, dense REML and Kenward-Roger ${theirs}`);
    }
  }
}

/** The Survival curve's own Kaplan-Meier and number at risk are survfit's. */
async function survivalCurves(out: string[]) {
  // The Survival curve's own Kaplan-Meier (TS) draws R's: the same steps and 95% band.
  for (const data of [freireich, survival3]) {
    const { x, ys } = splitXY(readTable(data).columns);
    for (const y of ys) {
      const { x: t, y: s } = xyPoints(x!, y);
      const km = kaplanMeier(t, s);
      const r = await evalNamedVector(
        `library(survival);f<-survfit(Surv(${rVec(t)},${rVec(s)})~1,conf.type="log-log");e<-f$n.event>0;` +
          `c(setNames(f$surv[e],paste0("s",1:sum(e))),setNames(f$lower[e],paste0("l",1:sum(e))),setNames(f$upper[e],paste0("u",1:sum(e))))`,
      );
      // The curve's steps after (0, 1), one per event time; its last point only carries the curve on.
      km.t.slice(1, km.t.length).forEach((_, k) => {
        if (r[`s${k + 1}`] === undefined) return;
        const pairs: [number | null, number | null | undefined][] = [
          [km.s[k + 1], r[`s${k + 1}`]],
          [km.lower[k + 1], r[`l${k + 1}`]],
          [km.upper[k + 1], r[`u${k + 1}`]],
        ];
        for (const [ours, theirs] of pairs) {
          if ((ours ?? null) === (theirs ?? null)) continue;
          if (ours == null || theirs == null || Math.abs(ours - theirs) > 1e-9)
            out.push(`Kaplan-Meier of ${y.name}, step ${k + 1}: ${ours}, survfit: ${theirs}`);
        }
      });
      // The number at risk under the curve, at times between, on and past the subjects'.
      const at = [0, ...t.map((v) => v - 0.5), ...t, Math.max(...t) + 1];
      const n = await evalNamedVector(
        `library(survival);setNames(summary(survfit(Surv(${rVec(t)},${rVec(s)})~1),times=${rVec(at)},extend=TRUE)$n.risk,paste0("n",1:${at.length}))`,
      );
      at.forEach((time, k) => {
        if (atRisk(t, time) !== n[`n${k + 1}`])
          out.push(`Number at risk of ${y.name} at ${time}: ${atRisk(t, time)}, survfit: ${n[`n${k + 1}`]}`);
      });
    }
  }
}

/** Cochran-Armitage's test for trend and Wilson's CI, written out. */
async function contingency(out: string[]) {
  // The chi-square for trend is Cochran-Armitage's, written out (scores 1, 2, …); Wilson's
  // CI is prop.test's without continuity correction.
  const ca = await evalNamedVector(
    `x<-c(48,38,5,1,1);n<-x+c(17066,14464,788,126,37);s<-seq_along(x);N<-sum(n);p<-sum(x)/N;` +
      `t<-sum(s*(x-n*p));v<-p*(1-p)*(sum(n*s^2)-sum(n*s)^2/N);w<-prop.test(81,263,correct=FALSE)$conf.int;` +
      `c(chi=t^2/v,p=pchisq(t^2/v,1,lower.tail=FALSE),lo=w[1],hi=w[2])`,
  );
  const trend = await runAnalysis("chi-square", malformation, { test: "trend" } as AnalysisParams);
  const sens = await runAnalysis(
    "chi-square",
    table(
      ["Title", "Present", "Absent"],
      [
        ["+", "81", "5"],
        ["-", "182", "40"],
      ],
    ),
  );
  for (const [what, ours, theirs] of [
    ["chi-square for trend", statOf(trend, "Chi-square for trend"), ca.chi],
    ["its P", statOf(trend, "P value"), ca.p],
    ["Wilson lower", statOf(sens, "Sensitivity 95% CI lower"), ca.lo],
    ["Wilson upper", statOf(sens, "Sensitivity 95% CI upper"), ca.hi],
  ] as const)
    if (ours == null || theirs == null || Math.abs(ours - theirs) > 1e-10 * Math.max(1, Math.abs(theirs)))
      out.push(`Contingency ${what}: ${ours}, by hand ${theirs}`);
}

/** A transformed table holds what R computes. */
async function transforms(out: string[]) {
  // A transformed table holds what R computes: logarithms, each data set normalized, a
  // percent of the control's mean (row by row where rows match), z-scores (scale()) within
  // a data set or a row.
  const TRANSFORMED: [string, TableData, TableType, string][] = [
    ["Column", column, "column", "Control"],
    ["Grouped", grouped, "grouped", "B"],
    ["XY", xyReps, "xy", "A"],
    ["Multiple Variables", multiple, "multiple", "Age"],
  ];
  for (const [name, data, type, control] of TRANSFORMED) {
    const t = readTable(data);
    const cols = t.columns.slice(hasXColumn(type) ? 1 : 0);
    const sets = [...new Set(cols.map((c) => c.set ?? c.name))];
    const setOf = rVec(cols.map((c) => sets.indexOf(c.set ?? c.name) + 1));
    const byRow = type === "grouped" || type === "xy";
    const r = await evalNamedVector(
      `M<-matrix(${rVec(cols.flatMap((c) => c.byRow.map((v) => v ?? NaN)))},nrow=${data.rows.length});M[is.nan(M)]<-NA;g<-${setOf};` +
        `pos<-function(f)ifelse(!is.na(M)&M>0,f(pmax(M,1e-300)),NA);each<-function(f){o<-M;for(k in unique(g))o[,g==k]<-f(M[,g==k]);o};` +
        `ct<-M[,g==${sets.indexOf(control) + 1},drop=FALSE];base<-${byRow ? "rowMeans(ct,na.rm=TRUE)" : "mean(ct,na.rm=TRUE)"};` +
        `out<-list(log10=pos(log10),log2=pos(log2),ln=pos(log),` +
        `normalize=each(function(x){r<-range(x,na.rm=TRUE);(x-r[1])/(r[2]-r[1])*100}),pct=M/base*100,` +
        `zset=each(function(x)(x-mean(x,na.rm=TRUE))/sd(as.vector(x),na.rm=TRUE)),` +
        `zrow=t(apply(M,1,function(x)if(sum(!is.na(x))>1)(x-mean(x,na.rm=TRUE))/sd(x,na.rm=TRUE) else NA*x)));` +
        `v<-unlist(lapply(out,as.vector));v[!is.finite(v)]<-NA;setNames(v,paste0(rep(names(out),each=length(M)),"_",seq_along(M)))`,
    );
    const kinds: [string, Omit<Transform, "from">][] = [
      ["log10", { kind: "log10" }],
      ["log2", { kind: "log2" }],
      ["ln", { kind: "ln" }],
      ["normalize", { kind: "normalize" }],
      ["pct", { kind: "percent-of-control", control }],
      ["zset", { kind: "z-score", within: "set" }],
      ["zrow", { kind: "z-score", within: "row" }],
    ];
    for (const [key, how] of kinds) {
      const done = readTable(transformTable(data, type, { from: "t", ...how }));
      const first = data.columns.length - cols.length; // its first transformed column
      cols.forEach((c, j) =>
        c.byRow.forEach((v, row) => {
          if (v == null) return;
          const ours = parseCell(done.columns[first - 1 + j].cells[row]);
          const theirs = r[`${key}_${j * data.rows.length + row + 1}`] ?? null;
          if (
            (ours == null) !== (theirs == null) ||
            (ours != null && Math.abs(ours - theirs!) > 1e-9 * Math.max(1, Math.abs(theirs!)))
          )
            out.push(`${name} ${key}, ${c.name} row ${row + 1}: ${ours}, R: ${theirs}`);
        }),
      );
    }
  }
}

/** A table of summaries gives what its values give: each test computed from the means, SDs
 *  (or SEMs) and Ns of the reference Column table, as on its values. */
async function summaries(out: string[]) {
  const mean = (x: number[]) => x.reduce((a, b) => a + b, 0) / x.length;
  const sd = (x: number[]) => Math.sqrt(x.reduce((a, b) => a + (b - mean(x)) ** 2, 0) / (x.length - 1));
  // A table's summaries: each data set's mean, SD (or SEM) and N, of all its values (a Column
  // table's one row) or at each row (a grouped table's cells).
  const summaryOf = (data: TableData, sem: boolean, perRow = false): TableData => {
    const { sets, titles } = readTable(data);
    const held = sets.filter((s) => s.columns.some((c) => c.values.length));
    const of = (x: number[]) =>
      x.length ? [mean(x), sd(x) / (sem ? Math.sqrt(x.length) : 1), x.length].map(String) : ["", "", ""];
    return {
      columns: ["Title", ...held.flatMap((s) => [`${s.name}:Mean`, `${s.name}:${sem ? "SEM" : "SD"}`, `${s.name}:N`])],
      rows: perRow
        ? titles.map((t, r) => [t ?? "", ...held.flatMap((s) => of(valuesAt(s.columns, r)))])
        : [["", ...held.flatMap((s) => of(s.columns.flatMap((c) => c.values)))]],
      groups: held.length,
      replicates: 3,
      summary: sem ? "sem" : "sd",
    };
  };
  const same = (a: number | null | undefined, b: number | null | undefined) => a === b || near(a, b);
  const two = (posthoc: string, posthocTarget: string, control?: string) =>
    ({ design: "ordinary", posthoc, posthocTarget, ...(control ? { control } : {}) }) as AnalysisParams;
  const cases: [TableData, boolean, AnalysisType, AnalysisParams][] = [
    [column, false, "descriptive-statistics", {} as AnalysisParams],
    ...(["two-sided", "less", "greater"] as const).flatMap((tails) =>
      [true, false].map((equalVariance): [TableData, boolean, AnalysisType, AnalysisParams] => [
        column,
        false,
        "compare-two-groups",
        { paired: false, gaussian: true, equalVariance, ratio: false, tails },
      ]),
    ),
    ...["none", "tukey", "dunnett", "bonferroni", "sidak", "holm-sidak", "fisher"].map(
      (posthoc): [TableData, boolean, AnalysisType, AnalysisParams] => [
        column,
        false,
        "anova",
        { posthoc, control: "Low" } as AnalysisParams,
      ],
    ),
    ...["none", "games-howell", "t3"].map((posthoc): [TableData, boolean, AnalysisType, AnalysisParams] => [
      column,
      false,
      "anova",
      { posthoc, equalSd: false } as AnalysisParams,
    ]),
    // The grouped table is unbalanced: C holds 2 values on Day 2.
    ...[
      two("none", "groups"),
      two("tukey", "groups"),
      two("tukey", "rows"),
      two("dunnett", "groups", "A"),
      two("dunnett", "rows", "Day 1"),
      two("bonferroni", "rows"),
      two("sidak", "groups"),
      two("holm-sidak", "groups"),
      two("fisher", "rows"),
      two("games-howell", "groups"),
    ].map((params): [TableData, boolean, AnalysisType, AnalysisParams] => [grouped, true, "two-way-anova", params]),
    ...[false, true].flatMap((pooledSd) =>
      (["holm", "fdr", "none"] as const).map((correction): [TableData, boolean, AnalysisType, AnalysisParams] => [
        grouped,
        true,
        "multiple-t-tests",
        { paired: false, gaussian: true, pooledSd, correction, sets: ["A", "C"] } as AnalysisParams,
      ]),
    ),
  ];
  // What summaries lack is said before R runs.
  const lacking = (row: string[]) => ({ ...summaryOf(column, false), rows: [["", ...row]] });
  const t = { paired: false, gaussian: true, equalVariance: true, ratio: false, tails: "two-sided" } as AnalysisParams;
  for (const [what, data, type, params] of [
    ["N of 1", lacking(["1", "1", "1", "2", "1", "3"]), "compare-two-groups", t],
    ["no N", lacking(["1", "1", "", "2", "1", "3"]), "compare-two-groups", t],
    ["no SD", lacking(["1", "", "3", "2", "1", "3"]), "descriptive-statistics", {}],
    ["SDs of 0", lacking(["1", "0", "3", "2", "0", "3"]), "compare-two-groups", t],
    ["an SD of 0 in Welch's", lacking(["1", "0", "3", "2", "1", "3", "4", "1", "3"]), "anova", { equalSd: false }],
    ["a paired test", summaryOf(column, false), "compare-two-groups", { ...t, paired: true }],
    [
      "a repeated-measures two-way ANOVA",
      summaryOf(grouped, false, true),
      "two-way-anova",
      { design: "repeated-measures", posthoc: "none", posthocTarget: "groups" },
    ],
    [
      "paired multiple t tests",
      summaryOf(grouped, false, true),
      "multiple-t-tests",
      { paired: true, gaussian: true, pooledSd: false, correction: "holm", sets: ["A", "B"] },
    ],
  ] as [string, TableData, AnalysisType, AnalysisParams][]) {
    const r = await runAnalysis(type, data, params);
    if (!("error" in r)) out.push(`Summaries, ${what}: no error said`);
  }
  for (const sem of [false, true])
    for (const [data, perRow, type, params] of cases) {
      const what = `${type} ${JSON.stringify(params)} on ${sem ? "SEMs" : "SDs"}`;
      const [a, b] = await Promise.all([
        runAnalysis(type, summaryOf(data, sem, perRow), params),
        runAnalysis(type, data, params),
      ]);
      if ("error" in a || "error" in b) {
        out.push(`Summaries, ${what}: ${"error" in a ? a.error : ""}${"error" in b ? b.error : ""}`);
        continue;
      }
      for (const r of b.stats)
        if (!same(statOf(a, r.label), r.value))
          out.push(`Summaries, ${what}, ${r.label}: ${statOf(a, r.label)} vs. ${r.value}`);
      for (const s of b.sources ?? [])
        for (const field of ["ss", "df", "ms", "stat", "p"] as const)
          if (s[field] !== undefined && !same(sourceOf(a, s.key, field), s[field]))
            out.push(`Summaries, ${what}, ${s.source} ${field}: ${sourceOf(a, s.key, field)} vs. ${s[field]}`);
      b.groupMeans?.forEach((g, k) => {
        if (!same(a.groupMeans?.[k]?.mean, g.mean))
          out.push(`Summaries, ${what}, ${g.name}'s mean: ${a.groupMeans?.[k]?.mean} vs. ${g.mean}`);
      });
      b.rowMeans?.forEach((r, k) => {
        if (!same(a.rowMeans?.[k]?.mean, r.mean))
          out.push(`Summaries, ${what}, ${r.name}'s mean: ${a.rowMeans?.[k]?.mean} vs. ${r.mean}`);
      });
      b.groups.forEach((g, i) => {
        const h = a.groups[i];
        for (const key of ["mean", "sd", "sem", "n", "ciLow", "ciHigh"] as const)
          if (!same(h?.[key], g[key])) out.push(`Summaries, ${what}, ${g.name}'s ${key}: ${h?.[key]} vs. ${g[key]}`);
      });
      b.comparisons?.forEach((c, k) => {
        const d = a.comparisons?.[k];
        if (!(same(d?.p, c.p) && same(d?.diff, c.diff) && same(d?.low, c.low) && same(d?.high, c.high)))
          out.push(`Summaries, ${what}, ${c.group1} vs. ${c.group2}: ${JSON.stringify(d)} vs. ${JSON.stringify(c)}`);
      });
    }
}

/** An XY table of summaries gives what its values give: each regression, correlation, curve
 *  and area computed from the means, SDs (or SEMs) and Ns at each X of an XY table of
 *  replicates, as on its values; its regression line drawn as the values' is. */
async function xySummaries(out: string[]) {
  const mean = (x: number[]) => x.reduce((a, b) => a + b, 0) / x.length;
  const sd = (x: number[]) => Math.sqrt(x.reduce((a, b) => a + (b - mean(x)) ** 2, 0) / (x.length - 1));
  // Each data set's mean, SD (or SEM) and N at each row; a single value has no SD.
  const summaryOf = (data: TableData, sem: boolean): TableData => {
    const { sets, titles, columns } = readTable(data);
    const ys = sets.slice(1);
    const of = (x: number[]) =>
      x.length
        ? [mean(x), x.length > 1 ? sd(x) / (sem ? Math.sqrt(x.length) : 1) : "", x.length].map(String)
        : ["", "", ""];
    return {
      columns: [
        "Title",
        columns[0].name,
        ...ys.flatMap((s) => [`${s.name}:Mean`, `${s.name}:${sem ? "SEM" : "SD"}`, `${s.name}:N`]),
      ],
      rows: titles.map((t, r) => [
        t ?? "",
        columns[0].cells[r] ?? "",
        ...ys.flatMap((s) => of(valuesAt(s.columns, r))),
      ]),
      groups: ys.length,
      replicates: 3,
      summary: sem ? "sem" : "sd",
    };
  };
  // Two dose-response curves in triplicate: the second lower and flatter, its EC50 the same.
  const R = readTable(doseReps).sets[1].columns;
  const doseTwoReps = table(
    ["Title", "X", "R:Y1", "R:Y2", "R:Y3", "S:Y1", "S:Y2", "S:Y3"],
    doseReps.rows.map((row, r) => [
      ...row.map((c) => c ?? ""),
      ...R.map((c) => (c.byRow[r] == null ? "" : String(+(c.byRow[r]! * 0.8 + 3 + (r % 3) * 0.7).toFixed(2)))),
    ]),
    { groups: 2, replicates: 3 },
  );
  // Single values at some Xs (N = 1, no SD).
  const xyOnes = {
    ...xyReps,
    rows: xyReps.rows.map((row, r) =>
      r === 1 || r === 4 ? [...row.slice(0, 3), null, null, ...row.slice(5, 6), null, null] : row,
    ),
  };
  const curve = (model: string, more: object = {}) => ({ model, ...more }) as AnalysisParams;
  const cases: [string, TableData, AnalysisType, AnalysisParams][] = [
    ...[false, true].flatMap((forceOrigin): [string, TableData, AnalysisType, AnalysisParams][] => [
      ["xyReps", xyReps, "linear-regression", { forceOrigin } as AnalysisParams],
      ["xyReps", xyReps, "linear-regression", { ys: ["A", "B"], forceOrigin } as AnalysisParams],
    ]),
    ["xyOnes", xyOnes, "linear-regression", { ys: ["A", "B"], forceOrigin: false } as AnalysisParams],
    ["xyOnes", xyOnes, "correlation", { method: "pearson", mode: "x-vs-every-y" } as AnalysisParams],
    ["xyOnes", xyOnes, "nonlinear-regression", curve("exponential-growth", { y: "A" })],
    ["xyReps", xyReps, "correlation", { method: "pearson", mode: "x-vs-every-y" } as AnalysisParams],
    ["xyReps", xyReps, "area-under-curve", { baseline: 1 } as AnalysisParams],
    ["xyReps", xyReps, "nonlinear-regression", curve("quadratic", { ys: ["A", "B"] })],
    ["xyReps", xyReps, "nonlinear-regression", curve("exponential-growth", { y: "A" })],
    ["doseReps", doseReps, "nonlinear-regression", curve("sigmoidal-4pl-logx", { ecx: 80 })],
    ["doseReps", doseReps, "nonlinear-regression", curve("asymmetric-5pl-logx")],
    ["doseReps", doseReps, "nonlinear-regression", curve("sigmoidal-4pl-logx", { interpolate: true })],
    [
      "doseTwoReps",
      doseTwoReps,
      "nonlinear-regression",
      curve("sigmoidal-4pl-logx", { y: "R", compareWith: "S", compare: "ec50" }),
    ],
    [
      "doseTwoReps",
      doseTwoReps,
      "nonlinear-regression",
      curve("agonist-3pl-logx", { y: "R", compareWith: "S", compare: "all" }),
    ],
  ];
  // Every number of a result agrees (a line's to 1e-9; a curve's to 1e-5, where nls stops
  // converging from where each starts: both polished, they agree to 1e-9), and every text but
  // the notes and checks (which say the values aren't tested); summaries have no median.
  const compare = (what: string, a: unknown, b: unknown, tol = 1e-9) => {
    if (typeof b === "number") {
      if (!(a === b || near(a as number, b, tol))) out.push(`XY summaries, ${what}: ${a} vs. ${b}`);
    } else if (b && typeof b === "object") {
      for (const key of Object.keys(b))
        if (key !== "notes" && key !== "checks" && key !== "median")
          compare(`${what}.${key}`, (a as Record<string, unknown>)?.[key], (b as Record<string, unknown>)[key], tol);
    } else if (a !== b) out.push(`XY summaries, ${what}: ${JSON.stringify(a)} vs. ${JSON.stringify(b)}`);
  };
  for (const sem of [false, true])
    for (const [name, data, type, params] of cases) {
      const what = `${type} ${name} ${JSON.stringify(params)} on ${sem ? "SEMs" : "SDs"}`;
      const [a, b] = await Promise.all([
        runAnalysis(type, summaryOf(data, sem), params),
        runAnalysis(type, data, params),
      ]);
      if ("error" in a || "error" in b)
        out.push(`XY summaries, ${what}: ${"error" in a ? a.error : ""}${"error" in b ? b.error : ""}`);
      else compare(what, a, b, type === "nonlinear-regression" ? 1e-5 : 1e-9);
    }
  // The regression line a graph draws: the values' line, band and fit.
  const { x, ys } = splitXY(readTable(xyReps).columns);
  const summed = splitXY(readTable(summaryOf(xyReps, false)).columns);
  for (const forceOrigin of [false, true])
    ys.forEach((y, i) => {
      const p = xyPoints(x!, y);
      const q = xyPoints(summed.x!, summed.ys[i]);
      const w = weightsOf(summed.ys[i], summed.x!, q.rows) as Weights;
      const [fa, fb] = [fitLinear(q.x, q.y, forceOrigin, w), fitLinear(p.x, p.y, forceOrigin)];
      compare(`fitLinear ${y.name}${forceOrigin ? " through the origin" : ""}`, fa, fb);
      compare(`bandAt ${y.name}`, bandAt(fa!, 2.5, "prediction"), bandAt(fb!, 2.5, "prediction"));
    });
  // What summaries lack is said before R runs; what needs the values is refused.
  const lacking = (cells: string[]) => {
    const data = summaryOf(xyReps, false);
    return { ...data, rows: data.rows.map((row, r) => (r ? row : [...row.slice(0, 2), ...cells, ...row.slice(5)])) };
  };
  for (const [what, data, type, params] of [
    ["no N", lacking(["1", "0.5", ""]), "linear-regression", { forceOrigin: false }],
    ["an N of 2.5", lacking(["1", "0.5", "2.5"]), "nonlinear-regression", curve("quadratic")],
    ["no SD", lacking(["1", "", "3"]), "correlation", { method: "pearson", mode: "x-vs-every-y" }],
    ["Spearman", summaryOf(xyReps, false), "correlation", { method: "spearman", mode: "x-vs-every-y" }],
    ["a matrix", summaryOf(xyReps, false), "correlation", { method: "pearson", mode: "matrix" }],
    ["ROUT", summaryOf(xyReps, false), "nonlinear-regression", curve("quadratic", { rout: true })],
  ] as [string, TableData, AnalysisType, AnalysisParams][]) {
    const r = await runAnalysis(type, data, params);
    if (!("error" in r)) out.push(`XY summaries, ${what}: no error said`);
  }
}

/** Where TypeScript computes what R also computes, both agree; and an analysis agrees with
 *  R's own functions, and with the same result worked out apart. */
export async function disagreements(): Promise<string[]> {
  const out: string[] = [];
  for (const part of [
    regressions,
    curves,
    drawn,
    columnStats,
    summaries,
    xySummaries,
    anovas,
    survivalCurves,
    contingency,
    transforms,
  ])
    await part(out);
  return out;
}
