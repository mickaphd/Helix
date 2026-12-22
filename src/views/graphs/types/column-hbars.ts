// A Column table's "Horizontal bars": each column's center (mean or median) as a bar lying
// along X, with its error bar and, if asked, its points, the columns up the Y axis as a
// grouped table's rows are. As on the grouped table's, the value axis keeps the y keys and
// the columns the x keys.
import type { GraphOptions } from "../../../store/types";
import type { GraphModule } from "..";
import type { Column } from "../../../lib/dataset";
import { baseLayout } from "../plot/layouts";
import type { GraphFigure } from "../plot/plotly";
import { centers, columnPoints, COLUMN_BAR, errors, lying } from "../plot/traces";
import type { Paint } from "../plot/paint";

function build(columns: Column[], options: GraphOptions, paint: Paint): GraphFigure {
  const x = centers(columns, options.center);
  const errs = errors(columns, options.error);
  const data: unknown[] = columns.map((c, i) => ({
    ...COLUMN_BAR,
    orientation: "h",
    x: [x[i]],
    y: [i],
    marker: paint.bars(c.name, i),
    error_x: errs ? paint.errorBars(c.name, i, [errs[i]]) : { visible: false },
    hoverinfo: "x",
  }));
  // Every value over its bar, spread across it, as Individual values draws them.
  if (options.showPoints) data.push(...columns.map((c, i) => lying(columnPoints(paint, c, i))));
  const { xaxis, yaxis, ...layout } = baseLayout(
    options,
    columns.map((c) => c.name),
    { zeroBase: true },
  );
  return { data, layout: { ...layout, xaxis: yaxis, yaxis: xaxis } };
}

export const columnHbars: GraphModule = {
  label: "Horizontal bars",
  family: "column",
  axes: () => ({ x: "scale", y: "labels" }),
  horizontal: true,
  points: (options) => options.showPoints,
  patterns: () => true,
  build,
};
