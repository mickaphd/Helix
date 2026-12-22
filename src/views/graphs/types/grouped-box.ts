// Grouped "Box and violin": at each row, a box (min–max whiskers) or violin per group
// drawn from its replicates, groups side by side as on Interleaved scatter (or in
// blocks, "Separated"). One shape trace per group, so each carries its series color;
// its points are a trace of their own at Interleaved scatter's places, so a point
// keeps its place and its own style from one graph to the other.
import type { GraphOptions } from "../../../store/types";
import type { GraphModule } from "..";
import { groupsOf, type Column } from "../../../lib/dataset";
import { beyondWhiskers, boxPoints, shapeTrace } from "../plot/traces";
import { CATEGORY_AXES, groupedScatterLayout } from "../plot/layouts";
import type { GraphFigure } from "../plot/plotly";
import { turnable } from "./grouped";
import { groupOffset, groupPlace, groupPoints, rowCountOf, separatedPositions } from "../plot/rows";
import { rowLabels } from "../../../lib/columns";
import { seriesPoints, type Paint } from "../plot/paint";

function build(columns: Column[], options: GraphOptions, paint: Paint, titles?: (string | null)[]): GraphFigure {
  const groups = groupsOf(columns);
  const rows = rowCountOf(columns);
  const labels = rowLabels(rows, titles);
  const total = groups.length;
  const separated = options.groupLayout === "separated" ? separatedPositions(total, labels) : undefined;
  // A shape fills most of the room its group has in a row, never more than a column's.
  const width = separated ? 0.5 : Math.min(0.5, groupPlace(total) * 0.8);
  const data: unknown[] = [];

  groups.forEach((g, gi) => {
    const basePos = (r: number) => (separated ? separated.posOf(gi, r) : r + groupOffset(gi, total));
    const { at: x, x: px, y, keys } = groupPoints(g, gi, rows, basePos);
    // A box per row, of the group's values there.
    data.push(
      shapeTrace(options, {
        name: g.name,
        x,
        y,
        width,
        fillcolor: paint.fill(g.name, gi),
        line: paint.edge(g.name, gi),
      }),
    );
    if (!options.showPoints && boxPoints(options))
      for (const p of new Set(x)) {
        const here = x.flatMap((q, k) => (q === p ? [k] : []));
        data.push(
          ...beyondWhiskers(
            paint,
            g.name,
            gi,
            p,
            here.map((k) => y[k]),
            here.map((k) => keys[k]),
          ),
        );
      }
    if (options.showPoints) {
      data.push({
        type: "scatter",
        mode: "markers",
        x: px,
        y,
        ...seriesPoints(paint, g.name, gi, keys),
        hoverinfo: "y",
        showlegend: false,
      });
    }
  });

  return { data, layout: groupedScatterLayout(options, labels, total, separated) };
}

export const groupedBox: GraphModule = {
  label: "Box and violin",
  family: "grouped",
  legend: true,
  axes: CATEGORY_AXES,
  defaults: { fill: 0.5, pointSize: 5, outline: 2 },
  points: boxPoints,
  build: turnable(build),
};
