// "Mean or median and error": the center (mean or median) per column shown as bars,
// points, or a connected line, with optional SD/SEM error bars. Each column's
// marker/bar/error whisker is its own trace so it can carry its own series color;
// the "line" shape's connector between columns is a single trace underneath, gray unless
// colored (Plotly can't vary a single line's color per segment), its error a band if asked.
import type { GraphOptions } from "../../../store/types";
import type { GraphModule } from "..";
import type { Column } from "../../../lib/dataset";
import { baseLayout, CATEGORY_AXES } from "../plot/layouts";
import type { GraphFigure } from "../plot/plotly";
import { centers, COLUMN_BAR, errors, withErrors } from "../plot/traces";
import { GUIDE, seriesMarker, type Paint } from "../plot/paint";

function build(columns: Column[], options: GraphOptions, paint: Paint): GraphFigure {
  const idx = columns.map((_, i) => i);
  const y = centers(columns, options.center);
  const errs = errors(columns, options.error);
  const data: unknown[] = [];
  const line = options.shape === "line";
  const band = line && options.errorStyle === "band";

  if (line) {
    const color = options.lineColor ?? GUIDE;
    const trace = { type: "scatter", mode: "lines", name: "", x: idx, y, hoverinfo: "skip" };
    const drawn = { ...trace, line: { color, width: options.lineWidth, dash: options.lineDash } };
    data.push(...(band ? withErrors(drawn, errs, options, paint, 0, options.errorColor ?? color) : [drawn]));
  }

  columns.forEach((c, i) => {
    const error_y = errs && !band ? paint.errorBars(c.name, i, [errs[i]]) : { visible: false };

    data.push(
      options.shape === "bar"
        ? { ...COLUMN_BAR, x: [i], y: [y[i]], marker: paint.bars(c.name, i), error_y, hoverinfo: "y" }
        : {
            type: "scatter",
            mode: "markers",
            x: [i],
            y: [y[i]],
            marker: seriesMarker(paint, c.name, i),
            error_y,
            hoverinfo: "y",
          },
    );
  });

  return {
    data,
    layout: baseLayout(
      options,
      columns.map((c) => c.name),
      { zeroBase: options.shape === "bar" },
    ),
  };
}

export const meanError: GraphModule = {
  label: "Mean or median and error",
  family: "column",
  axes: CATEGORY_AXES,
  defaults: { pointSize: 9 },
  points: (options) => options.shape !== "bar",
  lines: (options) => options.shape === "line",
  errorBand: (options) => options.shape === "line",
  patterns: (options) => options.shape === "bar",
  build,
};
