// "XY scatter": each Y data set plotted against the shared X, as points, a
// connecting line, or both (Prism's Scatter / Scatter+line / Line-only icons
// collapsed into one graph type via a style toggle). Replicates are drawn each, or
// as each X's center with its error bars (`xyDrawn`).
import type { GraphOptions } from "../../../store/types";
import type { GraphModule, GraphFigure } from "..";
import { splitXY, type Column } from "../../../lib/dataset";
import { seriesColors, seriesMarker, seriesPoints, type Paint } from "../plot/paint";
import { emptyXY, inTableOrder, withRightAxis, XY_AXES, xyLayout } from "../plot/layouts";
import { withErrors, xyDrawn } from "../plot/traces";

function build(columns: Column[], options: GraphOptions, paint: Paint): GraphFigure {
  const { x: xCol, ys } = splitXY(columns);
  if (!xCol || ys.length === 0) return emptyXY(columns, options);

  const mode = options.xyStyle === "line" ? "lines" : options.xyStyle === "points+line" ? "lines+markers" : "markers";
  const data = ys.flatMap((set, i) => {
    const drawn = xyDrawn(xCol, set, options);
    const line = {
      type: "scatter",
      mode,
      name: set.name,
      x: drawn.x,
      y: drawn.y,
      ...(mode !== "lines"
        ? drawn.keys
          ? seriesPoints(paint, set.name, i, drawn.keys)
          : { marker: seriesMarker(paint, set.name, i) }
        : {}),
      ...(mode !== "markers" ? { line: paint.line(set.name, i) } : {}),
      hoverinfo: "x+y",
    };
    return withErrors(line, drawn.errors, options, paint, i);
  });

  const layout = xyLayout(options, xCol.name, ys.length, { yName: ys.length === 1 ? ys[0].name : "" });
  return withRightAxis({ data, layout: inTableOrder(layout) }, options, seriesColors(ys, paint));
}

export const xyScatter: GraphModule = {
  label: "Scatter or line",
  family: "xy",
  legend: true,
  axes: XY_AXES,
  points: (options) => options.xyStyle !== "line",
  lines: (options) => options.xyStyle !== "points",
  errorBand: () => true,
  rightAxis: () => true,
  build,
};
