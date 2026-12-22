// A graph's figure, as exported: what it draws of its table (use-graph-data.ts), what its
// table's analyses draw on it (overlays/), its texts, reference lines and drawings. The
// graph's view adds what only the view has (the selection ring, the tool in hand); a figure
// page draws it as it is. Built afresh for each draw: Plotly writes its ranges into what
// it is given.
import * as React from "react";
import { DEFAULT_GRAPH_OPTIONS, type GraphOptions, type ProjectNode } from "../../store/types";
import type { LinearRegressionParams, LogisticRegressionParams, NonlinearRegressionParams } from "../../stats/types";
import { splitXY } from "../../lib/dataset";
import { useAnalysis } from "../analyses/use-analysis";
import { GRAPHS, hasValueAxis } from ".";
import { fitLabels, onAxis, pieOnSheet, refLineParts } from "./plot/layouts";
import { addToLayout, type GraphFigure, drawnLayout, loadPlotly, type PlotElement } from "./plot/plotly";
import { addFittedCurves, addLogisticCurve } from "./overlays/fitted-curve";
import { addRegression } from "./overlays/regression-overlay";
import { addSignificance, deriveComparisons, starsFit, takesStars } from "./overlays/significance-overlay";
import { readRefLine } from "./plot/ref-source";
import { paintOf } from "./plot/paint";
import { legendOfSeries, pointsOverAxes, withCaps } from "./plot/traces";
import { pointLabels } from "./plot/selection";
import { addDrawings, drawingsShown, rangesOf } from "./drawings/drawings";
import { useGraphData } from "./use-graph-data";

export function useGraphFigure(node: ProjectNode, nodes: Record<string, ProjectNode>) {
  const type = node.graphType!;
  const family = GRAPHS[type].family;
  const parent = node.parentId ? nodes[node.parentId] : undefined;
  const data = parent?.data;
  // Merged over the defaults, so options added after a file was saved have a value.
  const options: GraphOptions = { ...DEFAULT_GRAPH_OPTIONS, ...node.graphOptions };
  const graph = useGraphData(type, options, parent);
  const { dataset, columns, volcanoColumns, allSeries, buildOptions, horizontal, scaled, logDrawn } = graph;

  // The table's analyses; significance brackets read the chosen one's own result (the one
  // its view shows), none while it runs (its stars come once R answers), none from an
  // analysis of other data sets than those the graph shows (`starsFit`).
  const analyses = Object.values(nodes).filter((n) => n.type === "analysis" && n.parentId === node.parentId);
  const sigAnalysis = options.sigAnalysisId ? nodes[options.sigAnalysisId] : undefined;
  const stars = takesStars(type);
  const sigOutcome = useAnalysis(stars ? sigAnalysis?.analysisType : undefined, data, sigAnalysis?.analysisParams);
  const sigFits =
    sigAnalysis !== undefined && starsFit(sigAnalysis, graph.choosable, graph.shownSets ?? graph.choosable);
  const comparisons = React.useMemo(
    () => (!sigFits ? [] : sigAnalysis && !sigOutcome ? null : deriveComparisons(sigOutcome)),
    [sigFits, sigAnalysis, sigOutcome],
  );
  // An XY scatter draws a regression of its table: a linear one's line and band it computes
  // itself; a nonlinear or logistic one's curve, from its result.
  const regNode = options.regAnalysisId ? nodes[options.regAnalysisId] : undefined;
  const regParams = regNode?.analysisParams as LinearRegressionParams | undefined;
  const curveParams =
    regNode?.analysisType === "nonlinear-regression"
      ? (regNode.analysisParams as NonlinearRegressionParams)
      : undefined;
  const logistic = regNode?.analysisType === "logistic-regression";
  const curveOutcome = useAnalysis(
    type === "xy-scatter" && (curveParams || logistic) ? regNode!.analysisType : undefined,
    data,
    regNode?.analysisParams,
  );
  const curveFit = curveOutcome && !("error" in curveOutcome) ? curveOutcome : null;

  // The reference lines, those taken from a data set where it is now.
  const refLines = (options.refLines ?? []).flatMap((l) => readRefLine(l, nodes) ?? []);

  // The data set an analysis that names none ran on, whether the graph shows it or not.
  const firstY = dataset ? splitXY(dataset.columns).ys[0]?.name : undefined;

  const figure = (): GraphFigure => {
    const paint = paintOf(options, allSeries.length, allSeries);
    const fig = GRAPHS[type].build(volcanoColumns, buildOptions, paint, dataset?.titles);
    fig.data = withCaps(fig.data, options);
    if (stars && options.sigAnalysisId)
      addSignificance(fig, columns, type, options, comparisons ?? [], dataset?.titles);
    if (type === "xy-scatter" && curveParams) {
      const { x, ys } = splitXY(columns);
      const fitted = curveParams.ys ?? [curveParams.y ?? firstY ?? ""];
      if (curveFit && x && options.regShowLine)
        addFittedCurves(fig, x, fitted, ys, curveParams.model, curveFit, options.regShowEquation, options, paint);
    } else if (type === "xy-scatter" && logistic) {
      const { x, ys } = splitXY(columns);
      const y = ys.find((s) => s.name === ((regNode.analysisParams as LogisticRegressionParams)?.y ?? firstY));
      if (curveFit && x && y && options.regShowLine)
        addLogisticCurve(fig, x, y, ys, curveFit, options.regShowEquation, options, paint);
    } else if (type === "xy-scatter" && regNode) addRegression(fig, columns, options, regParams, paint);
    pointsOverAxes(fig);
    fig.data = legendOfSeries(fig.data, allSeries, options, paint);
    // The points' names (the volcano places its own, among the genes it names).
    const labels =
      family === "volcano"
        ? []
        : pointLabels(fig.data, options.points, dataset?.titles, options.fontSize).map((label) => ({
            ...label,
            // A text sits at the log10 of its place on a log axis.
            x: scaled.x ? onAxis(label.x, options.xScale) : label.x,
            y:
              label.yref === "y2"
                ? onAxis(label.y, options.y2Scale)
                : scaled.y
                  ? onAxis(label.y, options.yScale)
                  : label.y,
          }));
    addToLayout(fig, { annotations: labels });
    if (hasValueAxis(family) && refLines.length)
      addToLayout(fig, refLineParts({ ...options, refLines }, !!horizontal, graph.smallestY()));
    // What was drawn by hand, over everything else.
    addDrawings(fig, options, logDrawn);
    return fig;
  };

  return {
    ...graph,
    options,
    parent,
    analyses,
    comparisons,
    curveOutcome,
    figure,
    // What the figure is drawn from: a draw follows any change of them.
    inputs: [
      type,
      graph.hasData,
      volcanoColumns,
      node.graphOptions,
      comparisons,
      regParams,
      curveParams,
      curveFit,
      allSeries.join("\n"),
      JSON.stringify(refLines),
    ],
  };
}

/** Draws a figure at its size (a pie, twice: `pieOnSheet`); labels that would overlap, on any axis, are spaced; the
 *  drawings, drawn hidden so they never widen an axis, are shown, the axes kept as Plotly
 *  ranged them. One more relayout, before the screen is painted. */
export async function drawFigure(
  el: HTMLElement,
  fig: GraphFigure,
  options: GraphOptions,
  config: Record<string, unknown>,
): Promise<PlotElement> {
  const Plotly = await loadPlotly();
  const draw = ({ data, layout }: GraphFigure) =>
    Plotly.react(el, data, { ...layout, width: options.width, height: options.height }, config);
  await draw(fig);
  const pie = pieOnSheet(fig, options, drawnLayout(el)?._size);
  if (pie) await draw(pie);
  const drawnNow = drawnLayout(el) ?? {};
  const after = {
    ...fitLabels(fig.layout, drawnNow, options.fontSize),
    ...drawingsShown((el as PlotElement).layout, rangesOf(drawnNow)),
  };
  if (Object.keys(after).length) await Plotly.relayout(el, after);
  return el as PlotElement;
}
