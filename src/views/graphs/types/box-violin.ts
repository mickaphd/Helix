// "Box and violin": a box (quartiles and whiskers, Helix's: `boxTrace`) or violin per column, with optional
// individual points drawn over it. Each column is its own trace so it can carry its
// own series color; its points are a trace of their own, as on Individual values,
// so each can carry its own style (Plotly's box points take one color for all).
import type { GraphOptions } from "../../../store/types";
import type { GraphModule, GraphFigure } from "..";
import type { Column } from "../../../lib/dataset";
import { baseLayout, CATEGORY_AXES } from "../plot/layouts";
import { beyondWhiskers, boxPoints, boxTrace, columnPoints } from "../plot/traces";
import type { Paint } from "../plot/paint";
import { pointKeyOf } from "../../../lib/columns";

function build(columns: Column[], options: GraphOptions, paint: Paint): GraphFigure {
  const data: unknown[] = [];
  columns.forEach((c, i) => {
    const shape = {
      x: c.values.map(() => i),
      y: c.values,
      fillcolor: paint.fill(c.name, i),
      line: paint.edge(c.name, i),
      hoverinfo: "y",
    };
    data.push(
      options.kind === "violin"
        ? { type: "violin", ...shape, points: false, meanline: { visible: true }, spanmode: "hard" }
        : {
            type: "box",
            ...shape,
            ...boxTrace([i], [c.values], options.whiskers),
            y: undefined,
            boxpoints: false,
            whiskerwidth: options.whiskerWidth,
          },
    );
    if (options.showPoints) data.push(columnPoints(paint, c, i));
    else if (boxPoints(options))
      data.push(
        ...beyondWhiskers(
          paint,
          c.name,
          i,
          i,
          c.values,
          c.rows.map((r) => pointKeyOf(c.name, r)),
        ),
      );
  });

  return {
    data,
    layout: baseLayout(
      options,
      columns.map((c) => c.name),
    ),
  };
}

export const boxViolin: GraphModule = {
  label: "Box and violin",
  family: "column",
  axes: CATEGORY_AXES,
  defaults: { fill: 0.5, pointSize: 5, outline: 2 },
  points: boxPoints,
  build,
};
