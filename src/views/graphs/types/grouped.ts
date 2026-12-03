// The graphs of a grouped table but its box plots (grouped-box.ts): interleaved, stacked and
// horizontal bars, interleaved scatter, connected lines. A grouped table's columns are
// `groups × replicates` sub-columns and its rows are the X categories, so every grouped
// graph plots one series per group across the row categories. The bar variants share one
// builder; individual values and lines have their own.
import type { GraphOptions } from "../../../store/types";
import type { GraphFigure, GraphModule } from "..";
import { groupsOf, type Column } from "../../../lib/dataset";
import {
  rowCountOf,
  rowLabels,
  rowValues,
  perRowStats,
  groupOffset,
  groupPoints,
  separatedPositions,
} from "../plot/rows";
import { groupedBarLayout, groupedScatterLayout, CATEGORY_AXES, withRightAxis } from "../plot/layouts";
import { seriesColors, seriesMarker, seriesPoints, type Paint } from "../plot/paint";

/** Interleaved / stacked / horizontal bars: one bar trace per group, bar height =
 *  the group's center (mean/median) per row. Stacked bars omit error whiskers
 *  (they'd overlap the stack); interleaved/horizontal show them when enabled.
 *  "Separated" (group mode only — stacking already combines groups per category)
 *  gives each group its own block of categories instead of interleaving within
 *  each row's slot. */
function buildGroupedBars(
  columns: Column[],
  options: GraphOptions,
  mode: "group" | "stack",
  horizontal: boolean,
  paint: Paint,
  titles?: (string | null)[],
): GraphFigure {
  const groups = groupsOf(columns);
  const rows = rowCountOf(columns);
  const labels = rowLabels(rows, titles);
  const showError = mode !== "stack";
  const separated =
    mode === "group" && options.groupLayout === "separated" ? separatedPositions(groups.length, labels) : undefined;

  const stats = groups.map((g) => perRowStats(g.columns, rows, options.center, showError ? options.error : "none"));
  // 100 % stacked bars: each group's share of its row's total.
  const percent = mode === "stack" && options.stackAs === "percent";
  if (percent) {
    for (let r = 0; r < rows; r++) {
      const total = stats.reduce((sum, s) => sum + (s.center[r] ?? 0), 0);
      for (const s of stats) s.center[r] = s.center[r] == null || total === 0 ? null : (100 * s.center[r]!) / total;
    }
  }

  const data = groups.map((g, i) => {
    const { center, error } = stats[i];
    const x = separated ? Array.from({ length: rows }, (_, r) => separated.posOf(i, r)) : labels;
    return {
      type: "bar",
      name: g.name,
      orientation: horizontal ? "h" : "v",
      [horizontal ? "y" : "x"]: x,
      [horizontal ? "x" : "y"]: center,
      marker: paint.bars(g.name, i),
      ...(error
        ? {
            [horizontal ? "error_x" : "error_y"]: paint.errorBars(g.name, i, error),
          }
        : {}),
      hoverinfo: horizontal ? "y+x" : "x+y",
    };
  });

  // A row's bars apart by `barGap`, so their outlines never overlap.
  const gap = mode === "group" && !separated ? { bargroupgap: options.barGap } : {};
  return {
    data,
    layout: {
      ...groupedBarLayout(
        // Percent bars say so on their axis, until it is titled by hand.
        percent && !options.yLabel ? { ...options, yLabel: "Percent of total" } : options,
        groups.length,
        { horizontal, separated },
      ),
      barmode: mode,
      ...gap,
    },
  };
}

/** Connected/interaction lines: one line per group through its per-row centers
 *  (mean/median), a marker at each row, and optional error whiskers. Lines connect
 *  each group across the row categories, so parallel lines mean no interaction and
 *  crossing/diverging lines highlight one (Prism's interaction graph). With `rowsAt`
 *  "values", the rows stand at their titles' numbers (`rowValues`), as times on a time
 *  axis, when every row holding data has one. */
function buildGroupedLines(
  columns: Column[],
  options: GraphOptions,
  paint: Paint,
  titles?: (string | null)[],
): GraphFigure {
  const groups = groupsOf(columns);
  const rows = rowCountOf(columns);
  const labels = rowLabels(rows, titles);
  const values = options.rowsAt === "values" ? rowValues(columns, titles) : undefined;
  const x = values ?? labels.map((_, i) => i);

  const data = groups.map((g, i) => {
    const { center, error } = perRowStats(g.columns, rows, options.center, options.error);
    return {
      type: "scatter",
      mode: "lines+markers",
      name: g.name,
      x,
      y: center,
      // Break the line at rows where this group has no data instead of interpolating across.
      connectgaps: false,
      line: paint.line(g.name, i),
      marker: seriesMarker(paint, g.name, i),
      ...(error
        ? {
            error_y: paint.errorBars(g.name, i, error),
          }
        : {}),
      hoverinfo: "x+y",
    };
  });

  const layout = groupedScatterLayout(options, labels, groups.length, undefined, !!values);
  return withRightAxis({ data, layout }, options, seriesColors(groups, paint));
}

/** Interleaved scatter (individual values): every replicate as a jittered point,
 *  groups fanned out within each row (or, in "Separated" layout, given their own
 *  block of categories), plus a short center line and optional error whiskers
 *  per group. */
function buildGroupedScatter(
  columns: Column[],
  options: GraphOptions,
  paint: Paint,
  titles?: (string | null)[],
): GraphFigure {
  const groups = groupsOf(columns);
  const rows = rowCountOf(columns);
  const labels = rowLabels(rows, titles);
  const total = groups.length;
  const separated = options.groupLayout === "separated" ? separatedPositions(total, labels) : undefined;
  const data: unknown[] = [];

  groups.forEach((g, gi) => {
    const basePos = (r: number) => (separated ? separated.posOf(gi, r) : r + groupOffset(gi, total));

    // The individual points for this group.
    const points = groupPoints(g, gi, rows, basePos);
    data.push({
      type: "scatter",
      mode: "markers",
      name: g.name,
      x: points.x,
      y: points.y,
      ...seriesPoints(paint, g.name, gi, points.keys),
      hoverinfo: "y",
    });

    // Center line + optional error whiskers at each row for this group.
    const { center, error } = perRowStats(g.columns, rows, options.center, options.error);
    const lineX: (number | null)[] = [];
    const lineY: (number | null)[] = [];
    center.forEach((c, r) => {
      if (c != null) {
        const p = basePos(r);
        lineX.push(p - 0.1, p + 0.1, null);
        lineY.push(c, c, null);
      }
    });
    data.push({
      type: "scatter",
      mode: "lines",
      x: lineX,
      y: lineY,
      line: paint.centerLine(g.name, gi),
      hoverinfo: "skip",
      showlegend: false,
    });

    if (error) {
      const ex: number[] = [];
      const ey: number[] = [];
      const ea: (number | null)[] = [];
      center.forEach((c, r) => {
        if (c != null) {
          ex.push(basePos(r));
          ey.push(c);
          ea.push(error[r]);
        }
      });
      data.push({
        type: "scatter",
        mode: "markers",
        x: ex,
        y: ey,
        marker: { opacity: 0 },
        error_y: paint.errorBars(g.name, gi, ea),
        hoverinfo: "skip",
        showlegend: false,
      });
    }
  });

  return { data, layout: groupedScatterLayout(options, labels, total, separated) };
}

// ── The grouped graphs that these builders draw ──────────────────────────

/** Grouped "Interleaved bars": one bar per group, side-by-side at each row. */
export const groupedBars: GraphModule = {
  label: "Interleaved bars",
  family: "grouped",
  axes: CATEGORY_AXES,
  patterns: () => true,
  build: (columns, options, paint, titles) => buildGroupedBars(columns, options, "group", false, paint, titles),
};

/** Grouped "Stacked bars": groups stacked on top of each other at each row. Their value axis
 *  stays linear: on a log scale, a slice's height no longer says its value (nor its percent). */
export const groupedStacked: GraphModule = {
  label: "Stacked bars",
  family: "grouped",
  axes: () => ({ x: "labels", y: "range" }),
  patterns: () => true,
  build: (columns, options, paint, titles) =>
    buildGroupedBars(columns, { ...options, yScale: "linear" }, "stack", false, paint, titles),
};

/** Grouped "Horizontal bars": interleaved bars with categories on the Y axis. */
export const groupedHbars: GraphModule = {
  label: "Horizontal bars",
  family: "grouped",
  axes: () => ({ x: "scale", y: "labels" }),
  horizontal: true,
  patterns: () => true,
  build: (columns, options, paint, titles) => buildGroupedBars(columns, options, "group", true, paint, titles),
};

/** Grouped "Interleaved scatter" (individual values): every replicate as a jittered point,
 *  groups fanned out within each row, with a center line + error. */
export const groupedScatter: GraphModule = {
  label: "Interleaved scatter",
  family: "grouped",
  axes: CATEGORY_AXES,
  points: () => true,
  build: buildGroupedScatter,
};

/** Grouped "Connected lines": one line per group through its per-row centers, the
 *  interaction graph, showing how groups track across the rows. */
export const groupedLines: GraphModule = {
  label: "Connected lines",
  family: "grouped",
  axes: (options, rowValues) => ({ x: options.rowsAt === "values" && rowValues ? "scale" : "labels", y: "scale" }),
  placesRows: true,
  rightAxis: true,
  points: () => true,
  lines: () => true,
  build: buildGroupedLines,
};
