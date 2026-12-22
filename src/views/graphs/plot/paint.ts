// How a graph paints its series (`Paint`): colors, fills, patterns, outlines, points.
import {
  isDotted,
  SAME_AS_FILL,
  type FillPattern,
  type GraphOptions,
  type LineDash,
  type PointShape,
  type PointStyle,
} from "../../../store/types";
import { paletteColor, paletteOf, withOpacity } from "../../../lib/palettes";

export const INK = "#111827"; // axes + titles only
export const GUIDE = "#9CA3AF"; // what guides the eye: threshold lines, a name's leader line

/** How a graph paints its series (a column, or a Grouped-family group, by name). */
export interface Paint {
  /** The series' color: its lines, and what its fills and outlines start from. */
  color: (key: string, index: number) => string;
  /** The outline of its bars, boxes, violins, areas and slices (Plotly's `line`). */
  edge: (key: string, index: number) => { color: string; width: number };
  /** Its line (Plotly's `line`): its dashes, else the graph's. */
  line: (key: string, index: number) => { color: string; width: number; dash: LineDash };
  /** The bars of a series: their fill, outline and pattern (Plotly's bar `marker`). */
  bars: (key: string, index: number) => Record<string, unknown>;
  /** The pattern over its fill, if it has one (Plotly's `pattern` / `fillpattern`). */
  pattern: (key: string, index: number) => { shape: string; fgcolor: string; bgcolor: string } | undefined;
  /** Its error bars of `errors` (Plotly's `error_y` or `error_x`; none where null). */
  errorBars: (key: string, index: number, errors: (number | null)[]) => Record<string, unknown>;
  /** The fill of its error band (the error bars' color, at `errorFill`). */
  errorBand: (key: string, index: number) => string;
  /** Its fitted line or curve (`dash`: unless chosen) and the 95% band's fill. */
  fit: (key: string, index: number, dash: LineDash) => { color: string; width: number; dash: LineDash };
  band: (key: string, index: number) => string;
  /** Its mean or median line, drawn like its error bars (Plotly's `line`). */
  centerLine: (key: string, index: number) => { color: string; width: number };
  /** The fill of its bars, boxes, violins and areas. */
  fill: (key: string, index: number) => string;
  /** The fill of its points. */
  dot: (key: string, index: number) => string;
  /** Its points' shape: the series' own, else the graph's. */
  shape: (key: string) => PointShape;
  /** One point's style (`pointKey`, see `pointKeyOf`): its own, else its series'. */
  point: (pointKey: string, key: string, index: number) => Required<Omit<PointStyle, "label" | "labelOffset">>;
  /** Every point's size and outline thickness (px). */
  size: number;
  outline: number;
  /** The outline color of a point colored `color`: `own` (its own choice), else the graph's. */
  outlineColor: (color: string, own?: string) => string;
}

/** How fine a pattern is drawn (`replace`: its own background shows between its lines). */
export const PATTERN_LOOK = { fillmode: "replace", size: 8, solidity: 0.3 };
/** How strong a patterned fill's tint is, of the fill's opacity. */
export const TINT = 0.4;

/** Each fill pattern as Plotly draws it. */
const PATTERN_SHAPES: Record<FillPattern, string> = {
  diagonal: "/",
  "back-diagonal": "\\",
  crosshatch: "x",
  horizontal: "-",
  vertical: "|",
  grid: "+",
  dots: ".",
};

/** The thickness an outline of none (0) takes when given a color, so the color shows. */
export const visibleOutline = (width: number, color: string | undefined) =>
  width === 0 && color && color !== SAME_AS_FILL ? 1.5 : undefined;

/** An outline's color: `chosen`, or with none (or `SAME_AS_FILL`) that of what it outlines. */
const outlineOf = (chosen: string | undefined, color: string) => (!chosen || chosen === SAME_AS_FILL ? color : chosen);

/** A series takes its color picked by hand, else the palette's for its place
 *  (`index` among `count`). */
export function paintOf(options: GraphOptions, count: number, order?: string[]): Paint {
  const palette = paletteOf(options);
  // A series takes its place in `order` (the table's series), so it keeps its color in a
  // graph showing only some of them; else its place in the graph.
  const place = (key: string, index: number) => {
    const at = order?.indexOf(key) ?? -1;
    return at >= 0 ? at : index;
  };
  const color = (key: string, index: number) =>
    options.series?.[key]?.color ?? paletteColor(palette, place(key, index), count);
  const shape = (key: string) => options.series?.[key]?.shape ?? options.pointShape;
  const outlineColor = (c: string, own?: string) => outlineOf(own ?? options.pointOutlineColor, c);
  const errorColor = (key: string, index: number) => options.errorColor ?? color(key, index);
  const fill = (key: string, index: number) => withOpacity(color(key, index), options.fill);
  const edge = (key: string, index: number) => ({
    color: outlineOf(options.outlineColor, color(key, index)),
    width: options.outline,
  });
  // Lines in the series' color over a light tint of it (its fill's strength), so they show.
  const pattern = (key: string, index: number) => {
    const name = options.series?.[key]?.pattern;
    const c = color(key, index);
    return (
      name && { shape: PATTERN_SHAPES[name], fgcolor: c, bgcolor: withOpacity(c, options.fill * TINT), ...PATTERN_LOOK }
    );
  };
  return {
    color,
    edge,
    line: (key, index) => ({
      color: options.lineColor ?? color(key, index),
      width: options.lineWidth,
      dash: options.series?.[key]?.dash ?? options.lineDash,
    }),
    bars: (key, index) => {
      const over = pattern(key, index);
      return { color: fill(key, index), line: edge(key, index), ...(over && { pattern: over }) };
    },
    pattern,
    errorBars: (key, index, errors) => {
      // Only above (or right of) the value: none below, and no cap at its foot (`withCaps`).
      const above = options.errorDirection === "above";
      const array = errors.map((e) => e ?? NaN); // NaN: Plotly draws no bar
      return {
        type: "data",
        array,
        ...(above ? { symmetric: false, arrayminus: array.map(() => 0) } : {}),
        color: errorColor(key, index),
        thickness: options.errorWidth,
        width: above ? 0 : options.errorCaps,
      };
    },
    errorBand: (key, index) => withOpacity(errorColor(key, index), options.errorFill),
    centerLine: (key, index) => ({ color: errorColor(key, index), width: options.errorWidth }),
    fit: (key, index, dash) => ({
      color: options.fitColor ?? color(key, index),
      width: options.fitWidth,
      dash: options.fitDash ?? dash,
    }),
    band: (key, index) => withOpacity(options.bandColor ?? options.fitColor ?? color(key, index), options.bandFill),
    fill,
    dot: (key, index) => withOpacity(color(key, index), options.pointFill),
    shape,
    point: (pointKey, key, index) => {
      const own = options.points?.[pointKey];
      const c = own?.color ?? color(key, index);
      return {
        color: c,
        size: own?.size ?? options.pointSize,
        shape: own?.shape ?? shape(key),
        fill: own?.fill ?? options.pointFill,
        outline: own?.outline ?? options.pointOutline,
        outlineColor: outlineColor(c, own?.outlineColor),
      };
    },
    size: options.pointSize,
    outline: options.pointOutline,
    outlineColor,
  };
}

// A dotted shape is open: Plotly draws its ring and dot in the marker's color, at the
// outline's thickness, so they take the point's own color, unfaded, at 1.5 px at least.
const markerColor = (shape: PointShape, color: string, fill: number) =>
  isDotted(shape) ? color : withOpacity(color, fill);
const markerLine = (shape: PointShape, outline: number) => (isDotted(shape) ? Math.max(outline, 1.5) : outline);

/** A series' point marker: its fill, shape, size and outline. */
export function seriesMarker(paint: Paint, key: string, index: number) {
  const [color, shape] = [paint.color(key, index), paint.shape(key)];
  return {
    color: isDotted(shape) ? color : paint.dot(key, index),
    size: paint.size,
    symbol: shape,
    line: { color: paint.outlineColor(color), width: markerLine(shape, paint.outline) },
  };
}

/** A series' individual points, each (`pointKeys[i]`) with its own style — Plotly's
 *  marker color, size, symbol and outline accept a same-length array — and its key, so
 *  a click tells which point it was (`customdata`). */
export function seriesPoints(paint: Paint, key: string, index: number, pointKeys: string[]) {
  const styles = pointKeys.map((k) => paint.point(k, key, index));
  return {
    customdata: pointKeys,
    marker: {
      color: styles.map((s) => markerColor(s.shape, s.color, s.fill)),
      size: styles.map((s) => s.size),
      symbol: styles.map((s) => s.shape),
      line: { color: styles.map((s) => s.outlineColor), width: styles.map((s) => markerLine(s.shape, s.outline)) },
    },
  };
}

/** Each of `sets` with the color it is drawn in (its place among them, as `paint` places it). */
export const seriesColors = (sets: { name: string }[], paint: Paint) =>
  sets.map((s, i) => ({ name: s.name, color: paint.color(s.name, i) }));
