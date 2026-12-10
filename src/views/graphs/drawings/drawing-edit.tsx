// Drawings picked, moved and resized by hand, with the pointer in hand: a press on a drawing
// and a drag moves it at once; a click picks it (its outline and handles in the accent
// color, over the plot); a drag of a handle resizes it; a double-click is for its words; the
// arrow keys move the one picked by a px (⇧: 10), quick presses one Undo step.
// Plotly draws the drawing as it goes (`relayout`: the live preview), the graph keeps it on
// release (one Undo step). Where a drawing lies, how it moves and resizes: drawings.ts.
import { HandleDot, PickedBox } from "../../../ui/picked";
import * as React from "react";
import type { Drawing } from "../../../store/types";
import { trackPointer } from "../../../ui/pointer";
import { loadPlotly, pixelOf, plotPixel, textBox, textUnder, valuesOf, type PlotElement } from "../plot/plotly";
import {
  drawingAt,
  drawingName,
  isDrawingName,
  handlesOf,
  moved,
  previewUpdate,
  resized,
  type Handle,
  type LogAxes,
  type Px,
} from "./drawings";

/** How far a press goes before it is a drag, not a click, in px; how near a handle it grabs it. */
const DRAG = 3;
const GRAB = 7;

interface Props {
  /** The element Plotly drew the graph into (none before it has drawn). */
  el: PlotElement | null;
  drawings: Drawing[];
  /** The drawing picked, by its place in the list. */
  chosen: number | null;
  setChosen: (k: number | null) => void;
  /** Keeps the drawings as a drag left them. */
  commit: (drawings: Drawing[]) => void;
  /** A double-click on a drawing: its words, to be typed. */
  editText: () => void;
  log: LogAxes;
  fontSize: number;
  /** Each text's size as Plotly last drew it, by its place in the list (`textSizes`). */
  sizes: Record<number, Size>;
  /** A px of the screen, in px of the plot (the view's zoom): the outline keeps its size on screen. */
  scale: number;
}

/** A text's width and height, in px. */
type Size = [number, number];

/** The size of each of `drawings`' texts as Plotly drew them in `el`: read once it has drawn,
 *  as a render can't read the page. */
export function textSizes(el: PlotElement, drawings: Drawing[]): Record<number, Size> {
  const sizes: Record<number, Size> = {};
  drawings.forEach((d, i) => {
    const box = d.kind === "text" ? textBox(el, drawingName(i)) : undefined;
    if (box) sizes[i] = [box[2] - box[0], box[3] - box[1]];
  });
  return sizes;
}

/** `press`: what a press on the plot does with the pointer in hand (true: it was a drawing's,
 *  so no point is picked); `overlay`: the picked drawing's outline and handles, to lie over
 *  the plot area. */
export function useDrawingEdit({
  el,
  drawings,
  chosen,
  setChosen,
  commit,
  editText,
  log,
  fontSize,
  sizes,
  scale,
}: Props) {
  // The drawing as the drag has it so far (none outside a drag).
  const [draft, setDraft] = React.useState<{ k: number; d: Drawing } | null>(null);

  const press = (e: React.MouseEvent): boolean => {
    const start = el && plotPixel(el, e.clientX, e.clientY);
    if (!el || !start) return false;
    const toPx = (x: number, y: number) => pixelOf(el, x, y);
    // A handle of the drawing picked first, then any drawing.
    const picked = chosen === null ? undefined : drawings[chosen];
    const handle =
      picked &&
      handlesOf(picked).find((h) => {
        const p = toPx(picked[h[0]]!, picked[h[1]]!);
        return Math.hypot(p.x - start.x, p.y - start.y) <= GRAB;
      });
    // A text Plotly moves itself (the legend, the note, a point's name) lying over a drawing
    // is grabbed, not the drawing.
    const under = handle ? undefined : textUnder(el, e.target);
    if (under !== undefined && !isDrawingName(under)) return false;
    const k = handle ? chosen! : drawingAt(drawings, start, toPx, (i) => textBox(el, drawingName(i)));
    if (k === undefined) return false;
    if (e.detail === 2) {
      setChosen(k);
      editText();
      return true;
    }
    drag(el, k, start, handle);
    return true;
  };

  /** Follows the pointer from `start`: moves drawing `k`, or its `handle`, Plotly redrawing
   *  it as it goes; a press that never went `DRAG` px is a click, which picks it. */
  const drag = (el: PlotElement, k: number, start: Px, handle: Handle | undefined) => {
    const from = drawings[k];
    const toPx = (x: number, y: number) => pixelOf(el, x, y);
    let now = from;
    let dragging = false;
    let frame = 0;
    const onMove = (ev: PointerEvent) => {
      const p = plotPixel(el, ev.clientX, ev.clientY, false);
      if (!p) return;
      dragging ||= Math.hypot(p.x - start.x, p.y - start.y) > DRAG;
      if (!dragging) return;
      now = handle
        ? resized(from, handle, valuesOf(el, p))
        : moved(from, p.x - start.x, p.y - start.y, toPx, (q) => valuesOf(el, q));
      setDraft({ k, d: now });
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(
        () => void loadPlotly().then((P) => P.relayout(el, previewUpdate(el.layout, k, now, log, fontSize))),
      );
    };
    trackPointer(onMove, () => {
      cancelAnimationFrame(frame);
      setDraft(null);
      setChosen(k);
      if (dragging) commit(drawings.map((d, i) => (i === k ? now : d)));
    });
  };

  /** Moves the drawing picked by `dx`, `dy` px of the graph (the arrow keys); false with none. */
  const nudge = (dx: number, dy: number): boolean => {
    if (!el || chosen === null || !drawings[chosen]) return false;
    const by = moved(
      drawings[chosen],
      dx,
      dy,
      (x, y) => pixelOf(el, x, y),
      (q) => valuesOf(el, q),
    );
    commit(drawings.map((d, i) => (i === chosen ? by : d)));
    return true;
  };

  const k = draft?.k ?? chosen;
  const d = draft?.d ?? (k === null ? undefined : drawings[k]);
  const overlay = el && d && k !== null ? <Outline el={el} d={d} size={sizes[k]} scale={scale} /> : null;
  /** The drawing under the pointer, if any. */
  const at = (e: React.MouseEvent) => {
    const start = el && plotPixel(el, e.clientX, e.clientY);
    return el && start
      ? drawingAt(
          drawings,
          start,
          (x, y) => pixelOf(el, x, y),
          (i) => textBox(el, drawingName(i)),
        )
      : undefined;
  };

  return { press, at, nudge, overlay };
}

/** The picked drawing's outline in the accent color, and its handles: a line's ends, a
 *  shape's corners; a text's box, at its place (`size`: as Plotly drew it). In px of the
 *  plot area. */
function Outline({ el, d, size = [0, 0], scale }: { el: PlotElement; d: Drawing; size?: Size; scale: number }) {
  const handles = handlesOf(d).map((h) => pixelOf(el, d[h[0]]!, d[h[1]]!));
  const line = d.kind === "line" || d.kind === "arrow";
  let box: [number, number, number, number];
  if (d.kind === "text") {
    const c = pixelOf(el, d.x0, d.y0);
    const [w, h] = [size[0] / 2, size[1] / 2];
    box = [c.x - w, c.y - h, c.x + w, c.y + h];
  } else {
    const xs = handles.map((p) => p.x);
    const ys = handles.map((p) => p.y);
    box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }
  const [x0, y0, x1, y1] = box;
  return (
    <g className="text-accent">
      {!line && <PickedBox x0={x0} y0={y0} x1={x1} y1={y1} scale={scale} />}
      {handles.map((p, i) => (
        <HandleDot key={i} x={p.x} y={p.y} scale={scale} />
      ))}
    </g>
  );
}
