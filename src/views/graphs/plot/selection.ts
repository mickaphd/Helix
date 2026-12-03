// Points picked on a graph (by their key, see `pointKeyOf`): the ring drawn round
// them, never exported; the style set on them; and the names of the points that
// show theirs. The selection itself is the graph view's, never saved.
import { clamp, GRAPH_LIMITS, type PointShape, type PointStyle } from "../../../store/types";
import { parsePointKey } from "../../../lib/columns";
import { hexOf, opacityOf } from "../../../lib/palettes";
import { INK } from "./paint";
import { pointName, textWidth } from "./texts";

/** A trace of individual points, as `seriesPoints` (or the volcano) makes it: a style
 *  field is one value for all, or one per point. */
type PerPoint<T> = T | T[];
interface PointsTrace {
  x: number[];
  y: (number | null)[];
  yaxis?: string;
  customdata?: unknown;
  marker?: {
    color?: PerPoint<string>;
    size?: PerPoint<number>;
    symbol?: PerPoint<PointShape>;
    line?: { width?: PerPoint<number> };
  };
}

const RING = "selection"; // the ring trace's `meta`, which export leaves out
const at = <T>(v: PerPoint<T> | undefined, i: number, fallback: T) => (Array.isArray(v) ? v[i] : (v ?? fallback));

/** Every keyed point the figure draws: where, and how (its color, and apart its fill's
 *  opacity). A point beyond a range typed (no Y) isn't drawn. */
function drawnPoints(data: unknown[]) {
  return (data as PointsTrace[]).flatMap((t) =>
    Array.isArray(t.customdata)
      ? (t.customdata as string[]).flatMap((key, i) => {
          const y = t.y[i];
          return y == null ? [] : [point(t, key, i, y)];
        })
      : [],
  );
}

/** Point `i` of trace `t`, keyed `key`, at `y`. */
function point(t: PointsTrace, key: string, i: number, y: number) {
  return {
    key,
    x: t.x[i],
    y,
    axis: t.yaxis ?? "y",
    style: {
      color: hexOf(at(t.marker?.color, i, INK)),
      size: at(t.marker?.size, i, 7),
      shape: at(t.marker?.symbol, i, "circle" as PointShape),
      fill: opacityOf(at(t.marker?.color, i, INK)),
      outline: at(t.marker?.line?.width, i, 0),
    },
  };
}

/** How the figure draws the point `key`, if it does. */
export const drawnStyle = (data: unknown[], key: string) => drawnPoints(data).find((p) => p.key === key)?.style;

/** The keys of every point the figure draws. */
export const drawnKeys = (data: unknown[]) => new Set(drawnPoints(data).map((p) => p.key));

/** The keys of the points Plotly reports (a click, a dragged rectangle): only drawn
 *  points carry one. */
export const keysOf = (points: { customdata?: unknown }[]) =>
  points.map((p) => p.customdata).filter((k): k is string => typeof k === "string");

/** The selection after picking `keys`: them alone, or (`add`) added to it. */
export const picked = (selected: ReadonlySet<string>, keys: string[], add: boolean): ReadonlySet<string> =>
  new Set(add ? [...selected, ...keys] : keys);

/** The rings round the selected points, in the accent color: one trace per Y axis they
 *  are read on (a right axis's points ringed on it). None when nothing is selected. */
export function selectionRing(data: unknown[], selected: ReadonlySet<string>, color: string): unknown[] {
  const ringed = drawnPoints(data).filter((p) => selected.has(p.key));
  return [...new Set(ringed.map((p) => p.axis))].map((axis) => {
    const on = ringed.filter((p) => p.axis === axis);
    return {
      type: "scatter",
      mode: "markers",
      x: on.map((p) => p.x),
      y: on.map((p) => p.y),
      yaxis: axis,
      cliponaxis: false,
      marker: { symbol: "circle-open", size: on.map((p) => p.style.size + 8), color, line: { width: 2, color } },
      hoverinfo: "skip",
      showlegend: false,
      meta: RING,
    };
  });
}

/** A figure's traces without the selection ring: what gets exported. */
export const withoutSelection = (data: unknown[]) => data.filter((t) => (t as { meta?: unknown }).meta !== RING);

/** `points` with `style` merged into each of `keys` (an undefined field unset), or
 *  (null) their styles removed; a point left with no style leaves the list. */
export function stylePoints(
  points: Record<string, PointStyle> | undefined,
  keys: Iterable<string>,
  style: PointStyle | null,
): Record<string, PointStyle> | undefined {
  const next = { ...points };
  for (const key of keys) {
    const merged = Object.fromEntries(Object.entries({ ...next[key], ...style }).filter(([, v]) => v !== undefined));
    if (style && Object.keys(merged).length) next[key] = merged;
    else delete next[key];
  }
  return Object.keys(next).length ? next : undefined;
}

/** `points` with each of `keys` made `by` pixels bigger (or smaller) than the figure
 *  draws it, within `GRAPH_LIMITS.pointSize`: points of different sizes keep their difference. */
export function resizePoints(
  points: Record<string, PointStyle> | undefined,
  data: unknown[],
  keys: Iterable<string>,
  by: number,
) {
  const sizes = new Map(drawnPoints(data).map((p) => [p.key, p.style.size]));
  const next = { ...points };
  for (const key of keys) {
    const size = sizes.get(key);
    if (size !== undefined) next[key] = { ...next[key], size: clamp(size + by, GRAPH_LIMITS.pointSize) };
  }
  return Object.keys(next).length ? next : undefined;
}

/** `points` with each of `keys` made `by` pixels bigger (or smaller) than its own size,
 *  else `size` (the graph's): how a table's menu resizes points it doesn't see drawn. */
export function growPoints(
  points: Record<string, PointStyle> | undefined,
  keys: Iterable<string>,
  by: number,
  size: number,
) {
  const next = { ...points };
  for (const key of keys)
    next[key] = { ...next[key], size: clamp((next[key]?.size ?? size) + by, GRAPH_LIMITS.pointSize) };
  return Object.keys(next).length ? next : undefined;
}

/** The names of the points that show theirs (`label`): each its row's title, else
 *  "Row N", just right of it or where it was moved. */
export function pointLabels(
  data: unknown[],
  points: Record<string, PointStyle> | undefined,
  titles: (string | null)[] = [],
  fontSize: number,
) {
  const textSize = Math.max(fontSize - 2, 8);
  return drawnPoints(data)
    .filter((p) => points?.[p.key]?.label)
    .map((p) => {
      const { row } = parsePointKey(p.key);
      const text = titles[row]?.trim() || `Row ${row + 1}`;
      const offset = points?.[p.key]?.labelOffset ?? { x: p.style.size / 2 + 3 + textWidth(text, textSize) / 2, y: 0 };
      return pointName(p.key, p.x, p.y, text, offset, p.style.size, textSize, p.axis);
    });
}
