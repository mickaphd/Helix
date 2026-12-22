// What was drawn by hand on a graph (`options.drawings`), as Plotly draws it: lines,
// arrows, rectangles and ellipses are its shapes (an arrow's head an annotation), texts its
// annotations. The one place that turns a drawing into Plotly's objects, and that says
// where a drawing lies, how a drag moves it and how its handles resize it; adding a kind
// is a case here.
import { clamp, DRAWING_FONT_SIZE, type Drawing, type GraphOptions } from "../../../store/types";
import { hiddenAxis } from "../plot/layouts";
import { addToLayout, type GraphFigure, type Px } from "../plot/plotly";
import { withOpacity } from "../../../lib/palettes";
import { placed } from "../../../lib/format";
import { FONT, styledFont } from "../plot/texts";
import { INK } from "../plot/paint";
import type { Corner } from "../../../ui/picked";

/** Which of the plot's axes, as drawn, are on a log scale. */
export type LogAxes = { x: boolean; y: boolean };

/** A drawing's name on the plot, by its place in the graph's list (its shape's and its
 *  annotations'); its place from a name (none: not a drawing's). */
export const drawingName = (index: number) => `drawing:${index}`;
export const isDrawingName = (name: string) => name.startsWith("drawing:");
export const drawingIndex = (name: string | undefined) => {
  const [, i] = name?.match(/^drawing:(\d+)$/) ?? [];
  return i === undefined ? undefined : Number(i);
};

/** From `a` toward `b`, the side of an ellipse to the side of the rectangle inside it, as drawn. */
export function inset(a: number, b: number, log: boolean): number {
  const share = (1 - Math.SQRT1_2) / 2;
  return log ? a ** (1 - share) * b ** share : a + (b - a) * share;
}

/** The ranges of the plot's axes, as drawn. */
type Ranges = { x?: number[]; y?: number[] };

/** Where a text is anchored on `axis`: at its value `v`, or, beyond the axis's `range` (where
 *  Plotly would leave it out), at its place across the plot area ("x domain": 0 to 1), shown. */
function anchor(axis: "x" | "y", v: number, range?: number[]) {
  const across = range && (v - range[0]) / (range[1] - range[0]);
  if (across === undefined || (across >= 0 && across <= 1)) return { [`${axis}ref`]: axis, [axis]: v };
  return { [`${axis}ref`]: `${axis} domain`, [axis]: across };
}

/** Where Plotly sets a shape's words: centered, or at its left or right; a line's at the end
 *  on that side, whichever way it was drawn (a vertical one's: where its words start). */
function labelPlace(d: Drawing) {
  if (!d.align) return {};
  if (d.kind === "rect" || d.kind === "ellipse") return { textposition: `middle ${d.align}` };
  const atStart = (d.align === "left") === d.x0 <= d.x1!;
  return { textposition: atStart ? "start" : "end", xanchor: d.align };
}

/** Plotly's shapes and annotations for `drawings` (the first one `first` in the graph's
 *  list), at their values: a shape takes them as they are, an annotation the log10 of them
 *  on a log axis (as Plotly places texts). An arrow is Plotly's own, an annotation's, its
 *  shaft and head of one piece (solid: Plotly dashes none), its shape kept for its text; a
 *  line's or a shape's text is its label (along it, or inside). */
export function drawingParts(
  drawings: Drawing[],
  log: LogAxes,
  fontSize: number,
  first = 0,
  ranges: Ranges = {},
): { shapes: unknown[]; annotations: unknown[] } {
  const ax = (v: number) => (log.x ? Math.log10(v) : v);
  const ay = (v: number) => (log.y ? Math.log10(v) : v);
  const font = (d: Drawing) => ({
    family: FONT,
    size: d.fontSize ?? fontSize,
    color: d.textColor ?? d.color ?? INK,
    ...styledFont(d.textStyle),
  });
  const line = (d: Drawing) => ({ color: d.color ?? INK, width: d.width, dash: d.dash });
  // Words on several lines (Return in the field) break where they were typed.
  const words = (d: Drawing) => (d.text ?? "").replaceAll("\n", "<br>");
  const label = (d: Drawing) => (d.text ? { label: { text: words(d), font: font(d), ...labelPlace(d) } } : {});
  const shapes: unknown[] = [];
  const annotations: unknown[] = [];
  drawings.forEach((d, i) => {
    const name = drawingName(first + i);
    const at = { xref: "x", yref: "y", name, layer: d.behind ? "below" : "above" };
    // Words at the side of an ellipse are set in the rectangle inside it, never on its outline:
    // an invisible one.
    const inEllipse = d.kind === "ellipse" && d.align && d.text;
    const corners = { x0: d.x0, y0: d.y0, x1: d.x1, y1: d.y1 };
    switch (d.kind) {
      case "line":
      case "arrow":
        // An arrow's shape draws its text alone (an invisible line), its annotation the arrow.
        shapes.push({
          type: "line",
          ...at,
          ...corners,
          line: d.kind === "arrow" ? { width: 0 } : line(d),
          ...label(d),
        });
        if (d.kind === "arrow")
          annotations.push({
            name,
            xref: "x",
            yref: "y",
            axref: "x",
            ayref: "y",
            x: ax(d.x1!),
            y: ay(d.y1!),
            ax: ax(d.x0),
            ay: ay(d.y0),
            showarrow: true,
            arrowhead: 2,
            arrowsize: 1,
            arrowwidth: d.width,
            arrowcolor: d.color ?? INK,
            // No text, the smallest box: the arrow starts where its tail is.
            text: "",
            font: { size: 1 },
            borderpad: 0,
          });
        break;
      case "rect":
      case "ellipse":
        shapes.push({
          type: d.kind === "rect" ? "rect" : "circle",
          ...at,
          ...corners,
          line: line(d),
          fillcolor: d.fill ? withOpacity(d.fill, d.opacity ?? 1) : "rgba(0,0,0,0)",
          ...(inEllipse ? {} : label(d)),
        });
        if (inEllipse)
          shapes.push({
            type: "rect",
            ...at,
            x0: inset(d.x0, d.x1!, log.x),
            y0: inset(d.y0, d.y1!, log.y),
            x1: inset(d.x1!, d.x0, log.x),
            y1: inset(d.y1!, d.y0, log.y),
            line: { width: 0 },
            ...label(d),
          });
        break;
      case "text":
        annotations.push({
          name,
          ...anchor("x", ax(d.x0), ranges.x),
          ...anchor("y", ay(d.y0), ranges.y),
          showarrow: false,
          text: words(d),
          font: font(d),
          ...(d.align && { align: d.align }),
        });
        break;
    }
  });
  return { shapes, annotations };
}

/** Adds the graph's drawings to its figure, over everything else it draws, hidden: Plotly
 *  widens an axis's automatic range to show every shape and text placed on it, and a drawing
 *  must never change the axes. Once drawn, `drawingsShown` shows them, the axes kept. */
export function addDrawings(fig: GraphFigure, options: GraphOptions, log: LogAxes) {
  if (!options.drawings?.length) return;
  const { shapes, annotations } = drawingParts(options.drawings, log, options.fontSize);
  const hidden = (parts: unknown[]) => parts.map((p) => ({ ...(p as object), visible: false }));
  addToLayout(fig, { shapes: hidden(shapes), annotations: hidden(annotations) });
}

/** A plot's layout as drawn: its drawings' parts, and its axes' ranges. */
type Drawn = {
  shapes?: { name?: string }[];
  annotations?: { name?: string }[];
  xaxis?: { range?: number[] };
  yaxis?: { range?: number[] };
};
export const rangesOf = (layout: Drawn): Ranges => ({ x: layout.xaxis?.range, y: layout.yaxis?.range });

/** What shows the drawings of a plot drawn with them hidden (`layout`, as given), its axes
 *  kept at the ranges Plotly gave them (`ranges`, as drawn), a text beyond them (which Plotly
 *  would leave out) anchored across the plot area: none without drawings. */
export function drawingsShown(
  layout: {
    shapes?: { name?: string }[];
    annotations?: { name?: string; x?: number; y?: number; showarrow?: boolean }[];
  },
  ranges: Ranges,
): Record<string, unknown> {
  const update: Record<string, unknown> = {};
  for (const list of ["shapes", "annotations"] as const)
    layout[list]?.forEach((p: { name?: string; x?: number; y?: number; showarrow?: boolean }, i) => {
      if (drawingIndex(p.name) === undefined) return;
      update[`${list}[${i}].visible`] = true;
      if (list === "annotations" && p.showarrow === false)
        for (const axis of ["x", "y"] as const)
          for (const [key, v] of Object.entries(anchor(axis, p[axis] ?? 0, ranges[axis])))
            update[`annotations[${i}].${key}`] = v;
    });
  if (!Object.keys(update).length) return update;
  for (const axis of ["x", "y"] as const)
    if (ranges[axis])
      Object.assign(update, { [`${axis}axis.range`]: [...ranges[axis]!], [`${axis}axis.autorange`]: false });
  return update;
}

/** Where a drag puts drawing `k`, now `d`, on a plot already drawn (its `layout`): its
 *  shape's and its annotation's places, and a text's size (a resize's live preview, as
 *  `relayout` takes it; a move redraws nothing: `lifted`). */
export function previewUpdate(
  layout: Drawn,
  k: number,
  d: Drawing,
  log: LogAxes,
  fontSize: number,
): Record<string, unknown> {
  const { shapes, annotations } = drawingParts([d], log, fontSize, k, rangesOf(layout));
  const name = drawingName(k);
  const update: Record<string, unknown> = {};
  // What is drawn of it: each shape, then each annotation, in the order `drawingParts` gives.
  const places = (list: "shapes" | "annotations", parts: unknown[], keys: string[]) => {
    const drawn = (layout[list] ?? []).flatMap((p, i) => (p.name === name ? [i] : []));
    parts.forEach((part, n) => {
      const at = part as Record<string, unknown>;
      if (drawn[n] !== undefined)
        for (const key of keys) if (key in at) update[`${list}[${drawn[n]}].${key}`] = at[key];
    });
    return drawn;
  };
  const [line] = places("shapes", shapes, ["x0", "y0", "x1", "y1"]);
  places("annotations", annotations, ["x", "y", "xref", "yref", "ax", "ay"]);
  // A line turned round by its end: its words stay at the side they are set to.
  if (d.align && d.text && line !== undefined && (d.kind === "line" || d.kind === "arrow"))
    for (const [key, at] of Object.entries(labelPlace(d))) update[`shapes[${line}].label.${key}`] = at;
  if (d.kind === "text") {
    const i = layout.annotations?.findIndex((a) => a.name === name) ?? -1;
    if (i >= 0) update[`annotations[${i}].font.size`] = d.fontSize ?? fontSize;
  }
  return update;
}

/** A plot of drawings alone, over a figure's page: its axes hidden, in px of the page
 *  (`size`), y down; the tool in hand's shape drawn by Plotly. */
export function drawingsLayout(
  size: { width: number; height: number },
  drawings: Drawing[],
  fontSize: number,
  tool: DrawTool,
) {
  return {
    ...size,
    margin: { l: 0, r: 0, t: 0, b: 0, pad: 0 },
    paper_bgcolor: "rgba(0,0,0,0)",
    plot_bgcolor: "rgba(0,0,0,0)",
    showlegend: false,
    xaxis: hiddenAxis([0, size.width]),
    yaxis: hiddenAxis([size.height, 0]),
    ...drawingParts(drawings, { x: false, y: false }, fontSize),
    dragmode: drawMode(tool) ?? false,
    newshape: NEW_SHAPE,
  };
}

// ── Picking, moving and resizing by hand ─────────────────────────────────

/** The conversions from values of the axes to px of the plot area and back, which the view
 *  gives (Plotly knows them once it has drawn). */
type ToPx = (x: number, y: number) => Px;
type FromPx = (p: Px) => { x: number; y: number };

/** How near a line a press picks it, in px. */
const NEAR = 6;

/** The drawing a press at `at` picks, the last drawn first: inside a rectangle or an
 *  ellipse (near its outline when it is behind the data, whose points inside stay
 *  pickable), near a line or an arrow, inside a text's box (`textBox`: its corners in px,
 *  as Plotly drew it); out of the plot area (`inside`), where no shape shows, a text alone. */
export function drawingAt(
  drawings: Drawing[],
  at: Px,
  toPx: ToPx,
  textBox: (k: number) => [number, number, number, number] | undefined,
  inside = true,
): number | undefined {
  for (let i = drawings.length - 1; i >= 0; i--) {
    const d = drawings[i];
    if (d.kind === "text") {
      const box = textBox(i);
      if (box && at.x >= box[0] && at.x <= box[2] && at.y >= box[1] && at.y <= box[3]) return i;
      continue;
    }
    if (!inside) continue;
    const a = toPx(d.x0, d.y0);
    const b = toPx(d.x1!, d.y1!);
    if (d.kind === "line" || d.kind === "arrow") {
      const [dx, dy] = [b.x - a.x, b.y - a.y];
      const t = Math.max(0, Math.min(1, ((at.x - a.x) * dx + (at.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
      if (Math.hypot(at.x - (a.x + t * dx), at.y - (a.y + t * dy)) <= NEAR) return i;
      continue;
    }
    const [cx, cy] = [(a.x + b.x) / 2, (a.y + b.y) / 2];
    const holds = (by: number) => {
      const [rx, ry] = [Math.abs(b.x - a.x) / 2 + by, Math.abs(b.y - a.y) / 2 + by];
      if (d.kind === "rect") return Math.abs(at.x - cx) <= rx && Math.abs(at.y - cy) <= ry;
      return rx > 0 && ry > 0 && ((at.x - cx) / rx) ** 2 + ((at.y - cy) / ry) ** 2 <= 1;
    };
    if (holds(NEAR) && !(d.behind && holds(-NEAR))) return i;
  }
  return undefined;
}

/** A drawing dragged by `dx`, `dy` px: each of its places moved as much on screen. */
export function moved(d: Drawing, dx: number, dy: number, toPx: ToPx, fromPx: FromPx): Drawing {
  const shift = (x: number, y: number) => {
    const p = toPx(x, y);
    return fromPx({ x: p.x + dx, y: p.y + dy });
  };
  const start = shift(d.x0, d.y0);
  const end = d.x1 === undefined || d.y1 === undefined ? undefined : shift(d.x1, d.y1);
  return { ...d, x0: placed(start.x), y0: placed(start.y), ...(end && { x1: placed(end.x), y1: placed(end.y) }) };
}

/** A handle of a drawing: a line's or an arrow's end, a rectangle's or an ellipse's corner,
 *  as the two places it sets. A text's are its box's corners (`textResized`). */
type Handle = readonly ["x0" | "x1", "y0" | "y1"];
export function handlesOf(d: Drawing): Handle[] {
  if (d.kind === "text") return [];
  if (d.kind === "line" || d.kind === "arrow")
    return [
      ["x0", "y0"],
      ["x1", "y1"],
    ];
  return [
    ["x0", "y0"],
    ["x1", "y0"],
    ["x0", "y1"],
    ["x1", "y1"],
  ];
}

/** A drawing whose handle was dragged to (x, y), at values of the axes. */
export const resized = (d: Drawing, [hx, hy]: Handle, to: { x: number; y: number }): Drawing => ({
  ...d,
  [hx]: placed(to.x),
  [hy]: placed(to.y),
});

/** A text (written at `fontSize`, `width` by `height` px) whose `corner` was dragged by `by`
 *  px: bigger or smaller by whole px, never stretched, the opposite corner staying put. */
export function textResized(
  d: Drawing,
  { x: sx, y: sy }: Corner,
  by: Px,
  { width, height, fontSize }: { width: number; height: number; fontSize: number },
  toPx: ToPx,
  fromPx: FromPx,
): Drawing {
  // How far along the box's diagonal the corner went.
  const ratio = 1 + (by.x * sx * width + by.y * sy * height) / (width ** 2 + height ** 2 || 1);
  const size = clamp(Math.round(fontSize * ratio), DRAWING_FONT_SIZE);
  const grown = (size / fontSize - 1) / 2; // its center goes half as far as its corner
  const c = toPx(d.x0, d.y0);
  const at = fromPx({ x: c.x + sx * width * grown, y: c.y + sy * height * grown });
  return size === fontSize ? d : { ...d, x0: placed(at.x), y0: placed(at.y), fontSize: size };
}

// ── Drawing by hand ──────────────────────────────────────────────────────

/** The tool in hand: the pointer (picking points and drawings), or a kind to draw. */
export type DrawTool = "select" | Drawing["kind"];

/** The drag mode Plotly draws a tool's shape with (an arrow is drawn as a line, then given
 *  its head); a text is placed by a click instead, nothing dragged. */
export function drawMode(tool: DrawTool): string | false | undefined {
  if (tool === "select") return undefined;
  if (tool === "text") return false;
  return { line: "drawline", arrow: "drawline", rect: "drawrect", ellipse: "drawcircle" }[tool];
}

/** How Plotly draws a shape while it is being drawn: as a new drawing is (`NEW_DRAWING`). */
export const NEW_SHAPE = { line: { color: INK, width: 1.5, dash: "solid" }, fillcolor: "rgba(0,0,0,0)", opacity: 1 };
const NEW_DRAWING = { width: 1.5, dash: "solid" } as const;

/** A shape as Plotly reports it once drawn, at values of the axes. */
export type PlotShape = { type?: string; x0?: number; y0?: number; x1?: number; y1?: number };

/** The drawing a shape just drawn with `tool` makes; none when it has no place. */
export function drawingOf(tool: DrawTool, shape: PlotShape): Drawing | undefined {
  if (tool === "select" || tool === "text") return undefined;
  const { x0, y0, x1, y1 } = shape;
  if (![x0, y0, x1, y1].every((v) => typeof v === "number" && Number.isFinite(v))) return undefined;
  return { kind: tool, x0: placed(x0!), y0: placed(y0!), x1: placed(x1!), y1: placed(y1!), ...NEW_DRAWING };
}

/** A text placed at (x, y), in the axes' values, its words then typed there. */
export const newText = (x: number, y: number): Drawing => ({
  kind: "text",
  x0: placed(x),
  y0: placed(y),
  ...NEW_DRAWING,
});
