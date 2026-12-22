// The graphs of a grouped table but its box plots (grouped-box.ts): interleaved, stacked and
// horizontal bars, interleaved scatter, connected lines. A grouped table's columns are
// `groups × replicates` sub-columns and its rows are the X categories, so every grouped
// graph plots one series per group across the row categories. The bar variants share one
// builder; individual values and lines have their own.
import type { GraphOptions } from "../../../store/types";
import type { GraphModule } from "..";
import { groupsOf, type Column } from "../../../lib/dataset";
import { rowLabels } from "../../../lib/columns";
import {
  rowCountOf,
  rowValues,
  perRowStats,
  groupOffset,
  groupPlace,
  groupPoints,
  separatedPositions,
  arranged,
} from "../plot/rows";
import { groupedBarLayout, groupedScatterLayout, CATEGORY_AXES, inTableOrder, withRightAxis } from "../plot/layouts";
import type { GraphFigure } from "../plot/plotly";
import { seriesColors, seriesPoints, type Paint } from "../plot/paint";
import { centerKey, COLUMN_BAR, lying, withErrors } from "../plot/traces";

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

  // Points need a numeric axis: the rows then stand at 0, 1… with their names as ticks.
  const withPoints = horizontal && options.showPoints;
  const numbered = withPoints &&
    !separated && {
      tickvals: labels.map((_, r) => r),
      ticktext: labels,
      range: [-0.5, rows - 0.5] as [number, number],
    };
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
    const x = separated
      ? Array.from({ length: rows }, (_, r) => separated.posOf(i, r))
      : withPoints
        ? Array.from({ length: rows }, (_, r) => r)
        : labels;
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

  // Lying bars can show every value over its bar, spread across it, at the bar's center in
  // its row's slot (as Plotly places a row's bars side by side), or in its own block.
  const points = withPoints
    ? groups.map((g, i) => {
        const at = (r: number) => (separated ? separated.posOf(i, r) : r - 0.4 + (0.8 * (i + 0.5)) / groups.length);
        const { x, y, keys } = groupPoints(g, i, rows, at);
        return lying({
          type: "scatter",
          mode: "markers",
          x,
          y,
          ...seriesPoints(paint, g.name, i, keys),
          showlegend: false,
        });
      })
    : [];

  // A row's bars apart by `barGap`, so their outlines never overlap.
  const gap = mode === "group" && !separated ? { bargroupgap: options.barGap } : {};
  return {
    data: [...data, ...points],
    layout: {
      ...groupedBarLayout(
        // Percent bars say so on their axis, until it is titled by hand.
        percent && !options.yLabel ? { ...options, yLabel: "Percent of total" } : options,
        groups.length,
        { horizontal, separated: separated || numbered || undefined },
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

  const data = groups.flatMap((g, i) => {
    const { center, error } = perRowStats(g.columns, rows, options.center, options.error);
    const line = {
      type: "scatter",
      mode: options.showPoints ? "lines+markers" : "lines",
      name: g.name,
      x,
      y: center,
      // Break the line at rows where this group has no data instead of interpolating across.
      connectgaps: false,
      line: paint.line(g.name, i),
      ...(options.showPoints &&
        seriesPoints(
          paint,
          g.name,
          i,
          labels.map((_, r) => centerKey(g.columns, r)),
        )),
      hoverinfo: "x+y",
    };
    return withErrors(line, error, options, paint, i);
  });

  const layout = groupedScatterLayout(options, labels, groups.length, undefined, !!values);
  return withRightAxis({ data, layout: inTableOrder(layout) }, options, seriesColors(groups, paint));
}

/** Interleaved scatter (individual values): every replicate as a jittered point,
 *  groups fanned out within each row (or, in "Separated" layout, given their own
 *  block of categories), plus a short center line, optional error whiskers and
 *  optional bars behind, per group. */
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

  // Bars behind the points (as Individual values' on a Column table): one per group and row,
  // at its center, as wide as the group's place, `barGap` apart.
  const barWidth = separated || total <= 1 ? COLUMN_BAR.width : groupPlace(total) * (1 - options.barGap);

  groups.forEach((g, gi) => {
    const basePos = (r: number) => (separated ? separated.posOf(gi, r) : r + groupOffset(gi, total));
    const { center, error } = perRowStats(g.columns, rows, options.center, options.error);

    if (options.bars) {
      const held = center.flatMap((c, r) => (c == null ? [] : [r]));
      data.push({
        ...COLUMN_BAR,
        width: barWidth,
        x: held.map(basePos),
        y: held.map((r) => center[r]),
        marker: paint.bars(g.name, gi),
        hoverinfo: "skip",
        showlegend: false,
      });
    }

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

    // Center line + optional error whiskers at each row for this group, never into the next one's.
    const reach = separated ? 0.1 : Math.min(0.1, groupPlace(total) * 0.4);
    const lineX: (number | null)[] = [];
    const lineY: (number | null)[] = [];
    center.forEach((c, r) => {
      if (c != null) {
        const p = basePos(r);
        lineX.push(p - reach, p + reach, null);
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

  return { data, layout: groupedScatterLayout(options, labels, total, separated, false, options.bars) };
}

// ── The grouped graphs that these builders draw ──────────────────────────

/** A grouped graph drawn by `draw` from its table as its axis holds it (`axisHolds`): rows,
 *  or groups (the table turned over: no right axis then, its data sets being rows). */
export const turnable =
  (draw: GraphModule["build"]): GraphModule["build"] =>
  (columns, options, paint, titles) => {
    const shown = arranged(columns, options, titles);
    const drawn = options.axisHolds === "groups" ? { ...options, y2Sets: undefined } : options;
    return draw(shown.columns, drawn, paint, shown.titles);
  };

/** Grouped "Interleaved bars": one bar per group, side-by-side at each row. */
export const groupedBars: GraphModule = {
  label: "Interleaved bars",
  family: "grouped",
  legend: true,
  axes: CATEGORY_AXES,
  patterns: () => true,
  build: turnable((columns, options, paint, titles) =>
    buildGroupedBars(columns, options, "group", false, paint, titles),
  ),
};

/** Grouped "Stacked bars": groups stacked on top of each other at each row. Their value axis
 *  stays linear: on a log scale, a slice's height no longer says its value (nor its percent). */
export const groupedStacked: GraphModule = {
  label: "Stacked bars",
  family: "grouped",
  legend: true,
  axes: () => ({ x: "labels", y: "range" }),
  patterns: () => true,
  build: turnable((columns, options, paint, titles) =>
    buildGroupedBars(columns, { ...options, yScale: "linear" }, "stack", false, paint, titles),
  ),
};

/** Grouped "Horizontal bars": interleaved bars with categories on the Y axis. */
export const groupedHbars: GraphModule = {
  label: "Horizontal bars",
  family: "grouped",
  legend: true,
  axes: () => ({ x: "scale", y: "labels" }),
  horizontal: true,
  points: (options) => options.showPoints,
  patterns: () => true,
  build: turnable((columns, options, paint, titles) =>
    buildGroupedBars(columns, options, "group", true, paint, titles),
  ),
};

/** Grouped "Interleaved scatter" (individual values): every replicate as a jittered point,
 *  groups fanned out within each row, with a center line + error, and bars behind if asked. */
export const groupedScatter: GraphModule = {
  label: "Interleaved scatter",
  family: "grouped",
  legend: true,
  axes: CATEGORY_AXES,
  points: () => true,
  patterns: (options) => options.bars,
  build: turnable(buildGroupedScatter),
  defaults: { fill: 0.5 },
};

/** Grouped "Connected lines": one line per group through its per-row centers, the
 *  interaction graph, showing how groups track across the rows. */
export const groupedLines: GraphModule = {
  label: "Connected lines",
  family: "grouped",
  legend: true,
  axes: (options, rowValues) => ({ x: options.rowsAt === "values" && rowValues ? "scale" : "labels", y: "scale" }),
  placesRows: true,
  // Turned over, its data sets are the axis's categories: none to set apart.
  rightAxis: (o) => o.axisHolds !== "groups",
  points: (options) => options.showPoints,
  lines: () => true,
  defaults: { showPoints: true },
  errorBand: () => true,
  build: turnable(buildGroupedLines),
};
