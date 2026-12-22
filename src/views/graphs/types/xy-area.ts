// "XY area": each Y data set drawn as a line with the area beneath it filled,
// against the shared X (replicates as each X's center, `xyDrawn`).
import type { GraphOptions } from "../../../store/types";
import type { GraphModule } from "..";
import { splitXY, type Column } from "../../../lib/dataset";
import { emptyXY, withRightAxis, XY_AXES, xyLayout } from "../plot/layouts";
import type { GraphFigure } from "../plot/plotly";
import { xyDrawn } from "../plot/traces";
import { seriesColors, type Paint } from "../plot/paint";

function build(columns: Column[], options: GraphOptions, paint: Paint): GraphFigure {
  const { x: xCol, ys } = splitXY(columns);
  if (!xCol || ys.length === 0) return emptyXY(columns, options);

  const data = ys.map((set, i) => {
    // An area joins one value per X: replicates as their center, whatever `xyReplicates`.
    const drawn = xyDrawn(xCol, set, { ...options, xyReplicates: "mean" });
    const over = paint.pattern(set.name, i);
    return {
      type: "scatter",
      mode: "lines",
      name: set.name,
      x: drawn.x,
      y: drawn.y,
      line: paint.edge(set.name, i),
      fill: "tozeroy",
      fillcolor: paint.fill(set.name, i),
      ...(over && { fillpattern: over }),
      ...(drawn.errors ? { error_y: paint.errorBars(set.name, i, drawn.errors) } : {}),
      hoverinfo: "x+y",
    };
  });

  const layout = xyLayout(options, xCol.name, ys.length, { zeroBase: true });
  return withRightAxis({ data, layout }, options, seriesColors(ys, paint), true);
}

export const xyArea: GraphModule = {
  label: "Area",
  family: "xy",
  legend: true,
  axes: XY_AXES,
  defaults: { fill: 0.5, outline: 2 },
  patterns: () => true,
  rightAxis: () => true,
  build,
};
