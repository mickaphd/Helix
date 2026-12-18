// Drawings picked, moved and resized by hand, with the pointer in hand: a press on a drawing
// and a drag moves it at once (a text drawn to what it lines up on, as a figure's graphs);
// a click picks it (its outline and handles in the accent color, over the plot); a drag of a
// handle resizes it (a text: its letters); a double-click is for its words; the arrow keys
// move the one picked by a px (⇧: 10), quick presses one Undo step; ⌥ held as a drag starts
// leaves the drawing where it is and moves a copy.
// Plotly draws the drawing as it goes (`relayout`: the live preview), the graph keeps it on
// release (one Undo step). Where a drawing lies, how it moves and resizes: drawings.ts.
import { GuideLines, HandleDot, PickedBox, resizeCursor } from "../../../ui/picked";
import * as React from "react";
import { MAGNET, snapped, type Guides, type Rect } from "../../figures/figure";
import type { Drawing } from "../../../store/types";
import { DRAG, trackPointer } from "../../../ui/pointer";
import {
  loadPlotly,
  pixelOf,
  plotPixel,
  plotSize,
  textBox,
  textUnder,
  valuesOf,
  type PlotElement,
} from "../plot/plotly";
import {
  copiesUpdate,
  CORNERS,
  drawingAt,
  drawingName,
  isDrawingName,
  handlesOf,
  moved,
  previewUpdate,
  resized,
  textResized,
  type LogAxes,
  type Px,
} from "./drawings";

/** How near a handle a press grabs it, in px of the screen. */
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
  /** A double-click on drawing `k`: its words, to be typed. */
  editText: (k: number) => void;
  log: LogAxes;
  fontSize: number;
  /** Each text's size as Plotly last drew it, by its place in the list (`textSizes`). */
  sizes: Record<number, Size>;
  /** A px of the screen, in px of the plot (the view's zoom): the outline keeps its size on screen. */
  scale: number;
  /** What a text moved lines up on beside the other texts and the plot area. */
  others?: Rect[];
  /** The pointer in hand: the handles take the mouse, and show they do. */
  active: boolean;
}

/** Its words' width and height, in px, at the font size it was drawn at. */
type Size = { width: number; height: number; fontSize: number };

/** The same text's once its font size is `fontSize`. */
const sizeAt = (s: Size, fontSize: number): Size => ({
  width: (s.width * fontSize) / s.fontSize,
  height: (s.height * fontSize) / s.fontSize,
  fontSize,
});

/** The room Plotly keeps around a text's words at any size, in px, and the one between it
 *  and the text's outline, in px of the screen. */
const PLOTLY_ROOM = 2;
const ROOM = 3;

/** The size of each of `drawings`' texts as Plotly drew them in `el`: read once it has drawn,
 *  as a render can't read the page. */
export function textSizes(el: PlotElement, drawings: Drawing[], fontSize: number): Record<number, Size> {
  const sizes: Record<number, Size> = {};
  drawings.forEach((d, i) => {
    const box = d.kind === "text" ? textBox(el, drawingName(i)) : undefined;
    if (box)
      sizes[i] = {
        width: box[2] - box[0] - 2 * PLOTLY_ROOM,
        height: box[3] - box[1] - 2 * PLOTLY_ROOM,
        fontSize: d.fontSize ?? fontSize,
      };
  });
  return sizes;
}

/** A handle in hand: the drawing once it is dragged to a place of the plot area. */
type Grip = (to: Px) => Drawing;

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
  others = [],
  active,
}: Props) {
  // The drawing as the drag has it so far, and the lines it lines up on (none outside a drag).
  const [draft, setDraft] = React.useState<{
    k: number;
    d: Drawing;
    guides?: Guides;
    /** The drawing it is a copy of (⌥), if it is one. */
    of?: number;
  } | null>(null);

  /** Text `k`'s size, now `d` (its font size may have changed since it was measured). */
  const sizeOf = (k: number, d: Drawing) => sizes[k] && sizeAt(sizes[k], d.fontSize ?? fontSize);

  /** The words of text `k`, now `d`, in px of the plot area (none before Plotly drew it). */
  const wordsOf = (el: PlotElement, k: number, d: Drawing): Rect | undefined => {
    const size = d.kind === "text" ? sizeOf(k, d) : undefined;
    const c = pixelOf(el, d.x0, d.y0);
    return size && { x: c.x - size.width / 2, y: c.y - size.height / 2, width: size.width, height: size.height };
  };

  /** The handle of `d` a press at `start` grabs, if any. */
  const gripOf = (el: PlotElement, d: Drawing, size: Size | undefined, start: Px): Grip | undefined => {
    const near = (p: Px, grab = GRAB * scale) => Math.hypot(p.x - start.x, p.y - start.y) <= grab;
    const toPx = (x: number, y: number) => pixelOf(el, x, y);
    if (d.kind === "text") {
      if (!size) return undefined;
      const box = textOutline(el, d, size, scale);
      const grab = grabOf(box, scale);
      const corner = CORNERS.find(([sx, sy]) => near({ x: box[sx < 0 ? 0 : 2], y: box[sy < 0 ? 1 : 3] }, grab));
      return (
        corner &&
        ((p) => textResized(d, corner, { x: p.x - start.x, y: p.y - start.y }, size, toPx, (q) => valuesOf(el, q)))
      );
    }
    const handle = handlesOf(d).find((h) => near(toPx(d[h[0]]!, d[h[1]]!)));
    return handle && ((p) => resized(d, handle, valuesOf(el, p)));
  };

  /** The drawing under the pointer, if any: a text wherever its words stand, a little around
   *  them too; a shape within the plot area alone, where Plotly draws it. */
  const at = (e: React.MouseEvent): number | undefined => {
    const p = el && plotPixel(el, e.clientX, e.clientY, false);
    if (!el || !p) return undefined;
    const room = ROOM * scale;
    return drawingAt(
      drawings,
      p,
      (x, y) => pixelOf(el, x, y),
      (i) => {
        const box = textBox(el, drawingName(i));
        return box && [box[0] - room, box[1] - room, box[2] + room, box[3] + room];
      },
      plotPixel(el, e.clientX, e.clientY) !== undefined,
    );
  };

  const press = (e: React.MouseEvent): boolean => {
    const start = el && plotPixel(el, e.clientX, e.clientY, false);
    if (!el || !start) return false;
    // A handle of the drawing picked first, then any drawing.
    const picked = chosen === null ? undefined : drawings[chosen];
    const handle = picked && gripOf(el, picked, sizeOf(chosen!, picked), start);
    // A text Plotly moves itself (the legend, the note, a point's name) lying over a drawing
    // is grabbed, not the drawing.
    const under = handle ? undefined : textUnder(el, e.target);
    if (under !== undefined && !isDrawingName(under)) return false;
    const k = handle ? chosen! : at(e);
    if (k === undefined) return false;
    // The press is the drawing's, the page's selection kept as it was: any text left selected
    // goes, so ⌘C and ⌘X are the drawing's.
    window.getSelection()?.removeAllRanges();
    if (e.detail === 2) {
      editText(k);
      return true;
    }
    drag(el, k, start, handle, e);
    return true;
  };

  /** Plotly draws drawings `changed` (by their place) as a drag has them so far. */
  const preview = (el: PlotElement, changed: Record<number, Drawing>) =>
    void loadPlotly().then((P) =>
      P.relayout(
        el,
        Object.assign({}, ...Object.entries(changed).map(([k, d]) => previewUpdate(el.layout, +k, d, log, fontSize))),
      ),
    );

  /** Plotly draws `copies` after the drawings, until they are kept (or none, to take them away). */
  const previewCopies = (el: PlotElement, copies: Drawing[]) =>
    void loadPlotly().then((P) =>
      P.relayout(el, copiesUpdate(el.layout, copies, drawings.length, log, fontSize) as Record<string, unknown>),
    );

  /** Follows the pointer from `start`: moves drawing `k` (a copy of it with ⌥), or its `handle`, Plotly redrawing
   *  it as it goes; a press that never went `DRAG` px of the screen is a click, which picks it. */
  const drag = (el: PlotElement, k: number, start: Px, handle: Grip | undefined, e: React.MouseEvent) => {
    const from = drawings[k];
    const copying = e.altKey && !handle;
    const to = copying ? drawings.length : k;
    const pressed = e.target as Element;
    const toPx = (x: number, y: number) => pixelOf(el, x, y);
    let now = from;
    // A text moved is drawn to the other texts, `others` and the plot area.
    const words = handle ? undefined : wordsOf(el, k, from);
    const magnets = words && [
      ...others,
      ...drawings.flatMap((d, i) => (i === k && !copying ? [] : (wordsOf(el, i, d) ?? []))),
    ];
    let dragging = false;
    let frame = 0;
    const onMove = (ev: PointerEvent) => {
      const p = plotPixel(el, ev.clientX, ev.clientY, false);
      if (!p) return;
      if (!dragging) {
        if (Math.hypot(p.x - start.x, p.y - start.y) <= DRAG * scale) return;
        dragging = true;
        if (copying) previewCopies(el, [from]);
      }
      let [dx, dy] = [p.x - start.x, p.y - start.y];
      let guides: Guides | undefined;
      if (words) {
        const near = snapped({ ...words, x: words.x + dx, y: words.y + dy }, magnets!, plotSize(el), MAGNET * scale);
        [dx, dy, guides] = [near.x - words.x, near.y - words.y, near.guides];
      }
      now = handle ? handle(p) : moved(from, dx, dy, toPx, (q) => valuesOf(el, q));
      setDraft({ k: to, d: now, guides, ...(copying && { of: k }) });
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => preview(el, { [to]: now }));
    };
    const end = (cancelled: boolean) => {
      cancelAnimationFrame(frame);
      setDraft(null);
      // A drag the system cancelled keeps nothing: the drawing back where it was, no copy.
      if (cancelled && dragging) {
        setChosen(k);
        if (copying) previewCopies(el, []);
        else preview(el, { [k]: from });
        return;
      }
      setChosen(dragging ? to : k);
      if (dragging) commit(copying ? [...drawings, now] : drawings.map((d, i) => (i === k ? now : d)));
    };
    trackPointer(onMove, end, copying ? "copy" : handle && getComputedStyle(pressed).cursor);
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
  const overlay =
    el && d && k !== null ? (
      <g className="text-accent">
        {draft?.guides && <GuideLines at={draft.guides} {...plotSize(el)} scale={scale} />}
        <Outline el={el} d={d} size={sizeOf(draft?.of ?? k, d)} scale={scale} active={active} />
      </g>
    ) : null;
  return { press, at, nudge, overlay, draft, sizeOf, preview, previewCopies };
}

/** The corners of a text's outline, at its place, a little room around its words. */
function textOutline(el: PlotElement, d: Drawing, size: Size, scale: number): [number, number, number, number] {
  const c = pixelOf(el, d.x0, d.y0);
  const room = PLOTLY_ROOM + ROOM * scale;
  const [w, h] = [size.width / 2 + room, size.height / 2 + room];
  return [c.x - w, c.y - h, c.x + w, c.y + h];
}

/** How near a corner of a text's outline a press grabs it: less on a small one, whose middle moves it. */
const grabOf = (box: [number, number, number, number], scale: number) =>
  Math.min(GRAB * scale, (box[2] - box[0]) / 3, (box[3] - box[1]) / 3);

/** The picked drawing's outline in the accent color, and its handles: a line's ends, the
 *  corners of a shape or of a text's box (`size`: none before Plotly drew it), each with its
 *  double arrow where a press grabs it (`active`). In px of the plot area. */
function Outline({
  el,
  d,
  size,
  scale,
  active,
}: {
  el: PlotElement;
  d: Drawing;
  size?: Size;
  scale: number;
  active: boolean;
}) {
  if (d.kind === "text" && !size) return null;
  const line = d.kind === "line" || d.kind === "arrow";
  const text = d.kind === "text" && textOutline(el, d, size!, scale);
  const handles = text
    ? CORNERS.map(([sx, sy]) => ({ x: text[sx < 0 ? 0 : 2], y: text[sy < 0 ? 1 : 3] }))
    : handlesOf(d).map((h) => pixelOf(el, d[h[0]]!, d[h[1]]!));
  const xs = handles.map((p) => p.x);
  const ys = handles.map((p) => p.y);
  const [x0, y0, x1, y1] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const grab = text ? grabOf(text, scale) : GRAB * scale;
  const cursorAt = (p: Px) =>
    line
      ? resizeCursor(x1 - x0, handles[0].x < handles[1].x === handles[0].y < handles[1].y ? y1 - y0 : y0 - y1)
      : resizeCursor(p.x > x0 ? 1 : -1, p.y > y0 ? 1 : -1);
  return (
    <>
      {!line && <PickedBox x0={x0} y0={y0} x1={x1} y1={y1} scale={scale} />}
      {handles.map((p, i) => (
        <React.Fragment key={i}>
          <HandleDot x={p.x} y={p.y} scale={scale} />
          {active && <circle cx={p.x} cy={p.y} r={grab} fill="none" pointerEvents="all" cursor={cursorAt(p)} />}
        </React.Fragment>
      ))}
    </>
  );
}
