// What graphs draw of their data, shared: centers and error bars (with caps that go one
// way), boxes and their whiskers, points spread out, and sharp shapes for export.
import type { GraphOptions } from "../../../store/types";
import { pairUp, xyPoints, xyRows, type Column, type DataSet } from "../../../lib/dataset";
import { parsePointKey, pointKeyOf, seriesKeyOf } from "../../../lib/columns";
import { boxOf, maxOf, mean, median, minOf, sd, sem } from "../../../lib/summary";
import { tCrit95 } from "../../../lib/student-t";
import { seriesMarker, seriesPoints, type Paint } from "./paint";
import { withOpacity } from "../../../lib/palettes";

/** A trace as `withCaps` reads it. */
interface ErrorTrace {
  type: string;
  x: (number | string | null)[];
  y: (number | string | null)[];
  orientation?: string;
  width?: number;
  offsetgroup?: string;
  yaxis?: string;
  error_x?: { array?: number[]; color: string; thickness: number };
  error_y?: { array?: number[]; color: string; thickness: number };
}

/** The traces with WebGL ones (the volcano's genes, fast on screen) as plain shapes: sharp at
 *  any zoom or resolution, true vectors in an SVG (exports, figures, a graph zoomed in). */
export function vectorTraces(data: unknown[]): unknown[] {
  return data.map((trace) =>
    (trace as { type?: string }).type === "scattergl" ? { ...(trace as object), type: "scatter" } : trace,
  );
}

/** A column's bar (its own trace, at its own x): every one in the same `offsetgroup`, so
 *  Plotly draws each at its x instead of setting them side by side (with their caps'
 *  twins, which share it). */
export const COLUMN_BAR = { type: "bar", width: 0.6, offsetgroup: "column" } as const;

/** A line of centers `trace` (named for its series, its `index`) with its `errors`: as bars
 *  on it, or as a band under it (`errorStyle`): its two edges, the upper filled down to the
 *  lower, one legend item with the line (hiding it hides them all); in parts, each side of a
 *  center or an error missing (Plotly would fill across). */
export function withErrors(
  trace: { name: string; x: unknown[]; y: (number | null)[] },
  errors: (number | null)[] | null | undefined,
  options: GraphOptions,
  paint: Paint,
  index: number,
  color?: string, // the band's, when the line has no series
): unknown[] {
  if (!errors) return [trace];
  if (options.errorStyle === "bars") return [{ ...trace, error_y: paint.errorBars(trace.name, index, errors) }];
  const parts: number[][] = [[]];
  trace.y.forEach((c, k) => {
    if (c != null && errors[k] != null) parts.at(-1)!.push(k);
    else if (parts.at(-1)!.length) parts.push([]);
  });
  const edge = (part: number[], sign: number) => ({
    type: "scatter",
    mode: "lines",
    name: trace.name,
    legendgroup: trace.name,
    showlegend: false,
    x: part.map((k) => trace.x[k]),
    y: part.map((k) => trace.y[k]! + sign * errors[k]!),
    line: { width: 0 },
    hoverinfo: "skip",
  });
  const fillcolor = color ? withOpacity(color, options.errorFill) : paint.errorBand(trace.name, index);
  return [
    ...parts
      .filter((part) => part.length)
      .flatMap((part) => [edge(part, -1), { ...edge(part, 1), fill: "tonexty", fillcolor }]),
    { ...trace, legendgroup: trace.name },
  ];
}

/** The caps of error bars that go one way only: Plotly caps both ends, so those bars
 *  have none, and each such trace gets an invisible twin whose zero-long error bars, at
 *  their tips, are the caps. A bar's twin shares its place (`offsetgroup`). */
export function withCaps(data: unknown[], options: GraphOptions): unknown[] {
  if (options.errorDirection !== "above" || !options.errorCaps) return data;
  return (data as ErrorTrace[]).flatMap((trace, i) => {
    // None where the graph has no error bars (`visible: false`).
    const key = trace.error_y?.array ? "error_y" : trace.error_x?.array ? "error_x" : null;
    if (!key) return [trace];
    const { color, thickness } = trace[key]!;
    const array = trace[key]!.array!;
    const along = key === "error_y" ? "y" : "x";
    const tips = trace[along].map((v, j) => (typeof v === "number" ? v + array[j] : null));
    const bar = trace.type === "bar";
    const group = trace.offsetgroup ?? String(i);
    const twin = {
      type: trace.type,
      orientation: trace.orientation,
      x: trace.x,
      y: trace.y,
      [along]: tips,
      width: trace.width,
      ...(trace.yaxis && { yaxis: trace.yaxis }), // a right axis's series: its caps on it too
      ...(bar ? { offsetgroup: group } : { mode: "markers" }),
      marker: { color: "rgba(0,0,0,0)" },
      [key]: { type: "data", array: tips.map(() => 0), color, thickness, width: options.errorCaps },
      hoverinfo: "skip",
      showlegend: false,
    };
    return [bar ? { ...trace, offsetgroup: group } : trace, twin];
  });
}

/** Smallest and largest value (a loop, safe for any number of points). */
export const extent = (v: number[]): [number, number] => [minOf(v), maxOf(v)];

/** The center of values a graph draws: their mean or their median. */
export const centerOf = (v: number[], center: GraphOptions["center"]) => (center === "median" ? median(v) : mean(v));

/** Center value per column (mean or median). */
export const centers = (cols: Column[], center: GraphOptions["center"]) => cols.map((c) => centerOf(c.values, center));

/** A curve under the points (a fit, a regression's line or band's edge), never picked. */
export const curveTrace = (x: number[], y: number[], line: object, axis: object = {}) => ({
  type: "scatter",
  mode: "lines",
  x,
  y,
  line,
  ...axis,
  hoverinfo: "skip",
  showlegend: false,
});

/** The error of `v`: its SD, its SEM, or the half-width of its mean's 95% CI (t × SEM); none
 *  of a single value. */
export const errorOf = (v: number[], kind: GraphOptions["error"]) =>
  v.length < 2 ? null : kind === "sem" ? sem(v) : kind === "ci" ? tCrit95(v.length - 1) * sem(v) : sd(v);

/** The error of a table of summaries' data set at row `r`, from the SD and N typed there
 *  (null: what it needs isn't typed). */
export function spreadError({ spread }: Column, r: number, kind: GraphOptions["error"]): number | null {
  const [s, n] = [spread!.sd[r], spread!.n[r]];
  if (kind === "sd" || s == null) return s;
  if (n == null || n < (kind === "ci" ? 2 : 1)) return null;
  return (kind === "ci" ? tCrit95(n - 1) : 1) * (s / Math.sqrt(n));
}

/** The key of the center a data set (`columns`: its replicates) has at row `r`: its group's
 *  ("A#3"), so it is styled apart from its values; a lone column's, its value's own. */
export function centerKey(columns: Column[], r: number): string {
  const key = columns[0].keys?.[r] ?? pointKeyOf(columns[0].name, r);
  if (columns.length === 1 && !columns[0].spread) return key;
  const { column, row } = parsePointKey(key);
  return pointKeyOf(seriesKeyOf(column), row);
}

/** A Y data set of an XY graph, as drawn (keyed, so its points can be picked and styled):
 *  each value where X has one; or, for replicates shown as their center (`xyReplicates`), each X's
 *  center (mean or median) and its error (none when error bars are off). */
export function xyDrawn(
  x: Column,
  set: DataSet,
  options: GraphOptions,
): { x: number[]; y: number[]; keys: string[]; errors?: (number | null)[] } {
  const [means] = set.columns;
  const keysAt = (rows: number[]) => rows.map((r) => centerKey(set.columns, r));
  if (means.spread) {
    const rows = pairUp(x, means).rows;
    return {
      x: rows.map((r) => x.byRow[r]!),
      y: rows.map((r) => means.byRow[r]!),
      keys: keysAt(rows),
      ...(options.error === "none" ? {} : { errors: rows.map((r) => spreadError(means, r, options.error)) }),
    };
  }
  if (set.columns.length === 1 || options.xyReplicates === "each") {
    const points = xyPoints(x, set);
    return { x: points.x, y: points.y, keys: points.rows.map((r, i) => pointKeyOf(points.columns[i], r)) };
  }
  const rows = xyRows(x, set);
  return {
    x: rows.x,
    y: rows.values.map((v) => centerOf(v, options.center)),
    keys: keysAt(rows.rows),
    ...(options.error === "none" ? {} : { errors: rows.values.map((v) => errorOf(v, options.error)) }),
  };
}

/** Boxes at `x`, one per list of values, as Helix computes them (`boxOf`: the quartiles of
 *  Descriptive statistics, the graph's whiskers): Plotly only draws them. */
function boxTrace(x: number[], values: number[][], whiskers: GraphOptions["whiskers"]) {
  const boxes = values.map((v) => boxOf(v, whiskers));
  const field = (k: keyof (typeof boxes)[number]) => boxes.map((b) => b[k]);
  return {
    x,
    q1: field("q1"),
    median: field("median"),
    q3: field("q3"),
    lowerfence: field("lowerfence"),
    upperfence: field("upperfence"),
  };
}

/** The boxes or violins (`kind`) of values `y` at places `x`, a box at each place. */
export function shapeTrace(options: GraphOptions, shape: { x: number[]; y: number[]; [key: string]: unknown }) {
  if (options.kind === "violin")
    return { type: "violin", ...shape, points: false, meanline: { visible: true }, spanmode: "hard", hoverinfo: "y" };
  const at = [...new Set(shape.x)];
  const values = at.map((p) => shape.y.filter((_, k) => shape.x[k] === p));
  return {
    type: "box",
    ...shape,
    ...boxTrace(at, values, options.whiskers),
    y: undefined,
    boxpoints: false,
    whiskerwidth: options.whiskerWidth,
    hoverinfo: "y",
  };
}

/** The values beyond a box's Tukey whiskers, drawn one by one at its center `at`, each
 *  styled as a point of its series (`keys`: each value's point); none, nothing. */
export function beyondWhiskers(
  paint: Paint,
  series: string,
  index: number,
  at: number,
  values: number[],
  keys: string[],
) {
  const { lowerfence, upperfence } = boxOf(values, "tukey");
  const out = values.flatMap((v, k) => (v < lowerfence || v > upperfence ? [k] : []));
  return out.length
    ? [
        {
          type: "scatter",
          mode: "markers",
          x: out.map(() => at),
          y: out.map((k) => values[k]),
          ...seriesPoints(
            paint,
            series,
            index,
            out.map((k) => keys[k]),
          ),
          hoverinfo: "y",
          showlegend: false,
        },
      ]
    : [];
}

/** Whether a box graph draws points with these options: all of them, or the values beyond
 *  Tukey's whiskers. */
export const boxPoints = (options: GraphOptions) =>
  options.showPoints || (options.kind === "box" && options.whiskers === "tukey");

/** Error magnitude per column (SD, SEM or 95% CI), or null when error is off. */
export const errors = (cols: Column[], kind: GraphOptions["error"]) =>
  kind === "none" ? null : cols.map((c) => (c.spread ? spreadError(c, c.rows[0], kind) : errorOf(c.values, kind)));

/** Deterministic jitter in [-0.15, 0.15] so points don't jump on option changes. */
export const jitter = (col: number, i: number) => {
  const s = Math.sin(col * 131.7 + i * 977.3) * 43758.5453;
  return (s - Math.floor(s) - 0.5) * 0.3;
};

/** Where points at one place stand across it: each value its `jitters`' (within ± `half`),
 *  except equal values, side by side, centered, about a point apart, so none hides another. */
export function sideBySide(values: number[], jitters: number[], half = 0.15) {
  const count = new Map<number, number>();
  for (const v of values) count.set(v, (count.get(v) ?? 0) + 1);
  const seen = new Map<number, number>();
  return values.map((v, i) => {
    const k = count.get(v)!;
    if (k < 2) return jitters[i];
    const j = seen.get(v) ?? 0;
    seen.set(v, j + 1);
    return (j - (k - 1) / 2) * Math.min(0.07, (2 * half) / (k - 1));
  });
}

/** A column's individual points at its place `i` on the axis, spread across it, each styled. */
export function columnPoints(paint: Paint, c: Column, i: number) {
  const across = sideBySide(
    c.values,
    c.values.map((_, vi) => jitter(i, vi)),
  );
  return {
    type: "scatter",
    mode: "markers",
    x: across.map((d) => i + d),
    y: c.values,
    ...seriesPoints(
      paint,
      c.name,
      i,
      c.rows.map((r) => pointKeyOf(c.name, r)),
    ),
    hoverinfo: "y",
  };
}

/** Points drawn along X (on bars lying across): the trace with its X and Y swapped. */
export const lying = ({ x, y, ...trace }: { x: unknown; y: unknown; [key: string]: unknown }) => ({
  ...trace,
  x: y,
  y: x,
  hoverinfo: "x",
});

/** A trace as `pointsOverAxes` and `legendOfSeries` read it. */
interface MarkersTrace {
  type?: string;
  name?: string;
  legendgroup?: string;
  mode?: string;
  fill?: string;
  x?: (number | null)[];
  y?: (number | null)[];
  xaxis?: string;
  yaxis?: string;
  cliponaxis?: boolean;
  showlegend?: boolean;
  customdata?: string[];
}

/** `fig` with its points drawn whole over the axes, as a figure shows them: a point at an
 *  axis's end (100 on an axis to 100) or on an axis (0) is not cut in half, nor hidden
 *  behind its line. Plotly cuts them at the plot's edge (`cliponaxis`) and draws the axes
 *  over the traces; a graph of bars, areas or cells keeps its axes over them, its
 *  baseline. A point beyond a range typed isn't drawn, as Plotly cut it away before; a line
 *  still goes to it, cut at the plot's edge: apart from its points then, its legend too. */
export function pointsOverAxes(fig: { data: unknown[]; layout: Record<string, unknown> }) {
  const traces = fig.data as MarkersTrace[];
  // Where an axis's range ends, as its layout fixes it (in log10 on a log axis): none on its own.
  const limits = (key: string) => {
    const axis = fig.layout[key] as
      { range?: number[]; type?: string; autorangeoptions?: { minallowed?: number; maxallowed?: number } } | undefined;
    if (!axis) return undefined;
    const [lo, hi] = axis.range ?? [axis.autorangeoptions?.minallowed, axis.autorangeoptions?.maxallowed];
    if (lo == null && hi == null) return undefined;
    const log = axis.type === "log";
    return (v: number) => {
      const at = log ? Math.log10(v) : v;
      return (lo == null || at >= Math.min(lo, hi ?? lo)) && (hi == null || at <= Math.max(hi, lo ?? hi));
    };
  };
  const axisKey = (ref: string | undefined, letter: "x" | "y") => `${letter}axis${(ref ?? letter).slice(1)}`;
  fig.data = traces.flatMap((t): unknown[] => {
    if (t.type !== "scatter" || !t.mode?.includes("markers")) return [t];
    const [inX, inY] = [limits(axisKey(t.xaxis, "x")), limits(axisKey(t.yaxis, "y"))];
    const kept = (i: number) => {
      const [x, y] = [t.x?.[i], t.y?.[i]];
      return (x == null || !inX || inX(x)) && (y == null || !inY || inY(y));
    };
    const hidden = (t.y ?? []).some((_, i) => !kept(i));
    const shown = { ...t, cliponaxis: false, ...(hidden && { y: t.y!.map((y, i) => (kept(i) ? y : null)) }) };
    if (!hidden || !t.mode.includes("lines")) return [shown];
    const legendgroup = t.legendgroup ?? t.name;
    const line = { ...t, legendgroup, error_x: undefined, error_y: undefined };
    return [
      { ...line, mode: "lines", showlegend: false, hoverinfo: "skip" },
      { ...shown, legendgroup, mode: "markers", showlegend: false },
      { ...line, x: [null], y: [null] },
    ];
  });
  const under = !traces.some((t) => t.type === "bar" || t.type === "heatmap" || (t.fill && t.fill !== "none"));
  if (under)
    for (const key of Object.keys(fig.layout))
      if (/^[xy]axis\d*$/.test(key)) fig.layout[key] = { ...(fig.layout[key] as object), layer: "below traces" };
}

/** `data` with each of `series` in the legend as itself: Plotly draws a legend's point as the
 *  first of its trace, which may be styled on its own; its entry is then a trace apart. */
export const legendOfSeries = (data: unknown[], series: string[], options: GraphOptions, paint: Paint) =>
  (data as MarkersTrace[]).flatMap((t) => {
    const i = series.indexOf(t.name ?? "");
    if (i < 0 || t.showlegend === false || !options.points?.[t.customdata?.[0] ?? ""]) return [t];
    const legendgroup = t.legendgroup ?? t.name;
    const entry = {
      ...t,
      legendgroup,
      x: [null],
      y: [null],
      customdata: undefined,
      error_x: undefined,
      error_y: undefined,
    };
    return [
      { ...t, legendgroup, showlegend: false },
      { ...entry, marker: seriesMarker(paint, t.name!, i) },
    ];
  });
