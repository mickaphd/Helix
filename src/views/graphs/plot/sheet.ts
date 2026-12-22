// The sheet a graph lies on, on its gray desk: the view's zoom (Ctrl+scroll or a pinch,
// round the pointer), the graph's size, changed by dragging an axis, and an axis title's
// gap, by dragging the title.
import * as React from "react";
import { clamp, GRAPH_LIMITS, type Limits } from "../../../store/types";
import { DRAG, trackPointer } from "../../../ui/pointer";
import { setTitleGap } from "./plotly";
import { rightPress } from "../../../lib/platform";
import { keepPlace, placeOf, useKeptScroll } from "../../../store/places";

export type Size = { width: number; height: number };

// The view's zoom, 25 % to 800 % (a figure's graphs lie small on their page).
const ZOOM = { min: 0.25, max: 8 };

/** Item `id`'s view: its zoom over `canvas` (the scrolling desk) and `sheet`, as it was left: Ctrl+scroll or a pinch
 *  zooms round the pointer, the spot of the sheet under it staying there, the view
 *  scrolling once the sheet has its new size (a non-passive listener, so the page itself
 *  doesn't zoom). `settled`: the zoom once a gesture has ended. */
export function useSheetZoom(
  id: string,
  canvas: React.RefObject<HTMLDivElement | null>,
  sheet: React.RefObject<HTMLDivElement | null>,
) {
  const [zoom, setZoom] = React.useState(() => placeOf<number>(id, "zoom") ?? 1);
  React.useEffect(() => keepPlace(id, "zoom", zoom), [id, zoom]);
  useKeptScroll(id, canvas);
  // The spot under the pointer, as a fraction of the sheet.
  const anchor = React.useRef<{ x: number; y: number; fx: number; fy: number } | null>(null);
  React.useEffect(() => {
    const el = canvas.current!;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const r = sheet.current?.getBoundingClientRect();
      if (r)
        anchor.current = {
          x: e.clientX,
          y: e.clientY,
          fx: (e.clientX - r.left) / r.width,
          fy: (e.clientY - r.top) / r.height,
        };
      setZoom((z) => clamp(z * (1 - e.deltaY * 0.01), ZOOM));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [canvas, sheet]);
  React.useLayoutEffect(() => {
    const a = anchor.current;
    const r = sheet.current?.getBoundingClientRect();
    const view = canvas.current;
    anchor.current = null;
    if (!a || !r || !view) return;
    view.scrollBy(r.left + a.fx * r.width - a.x, r.top + a.fy * r.height - a.y);
  }, [zoom, canvas, sheet]);
  const [settled, setSettled] = React.useState(1);
  React.useEffect(() => {
    const t = setTimeout(() => setSettled(zoom), 200);
    return () => clearTimeout(t);
  }, [zoom]);
  return { zoom, setZoom, settled };
}

/** Dragging an axis: X changes the width, Y the height, screen pixels divided by the view's
 *  `zoom`. Only `drag` (the size being dragged to) follows the pointer; the size is
 *  committed on release. */
export function useAxisResize(size: Size, zoom: number, commit: (size: Size) => void) {
  const [drag, setDrag] = React.useState<Size | null>(null);
  const onResize = (e: React.PointerEvent, axis: "x" | "y") => {
    if (e.button !== 0 || rightPress(e)) return;
    e.preventDefault();
    const side = axis === "x" ? "width" : "height";
    const at = (ev: { clientX: number; clientY: number }) => (axis === "x" ? ev.clientX : -ev.clientY);
    const start = at(e);
    let next: Size | null = null;
    trackPointer(
      (ev) => {
        const by = at(ev) - start;
        if (!next && Math.abs(by) <= DRAG) return;
        next = { ...size, [side]: clamp(Math.round(size[side] + by / zoom), GRAPH_LIMITS[side]) };
        setDrag(next);
      },
      (cancelled) => {
        setDrag(null);
        if (next && !cancelled) commit(next);
      },
    );
  };
  return { drag, onResize };
}

/** Dragging the title of `axis` (as drawn) away from its axis or toward it: its `gap` from
 *  the tick labels, within `limits`, screen pixels divided by `zoom`, Plotly redrawing it as
 *  it goes; committed on release. A press that doesn't move is a `click`. */
export function dragTitleGap(
  el: HTMLElement,
  e: React.MouseEvent,
  axis: "x" | "y" | "y2",
  gap: number,
  limits: Limits,
  zoom: number,
  commit: (gap: number) => void,
  click: () => void,
) {
  const start = axis === "x" ? e.clientY : e.clientX;
  let next = gap;
  let moved = false;
  trackPointer(
    (ev) => {
      // Away from its axis: down from X, left of the left Y axis, right of the right one.
      const away = axis === "x" ? ev.clientY - start : axis === "y" ? start - ev.clientX : ev.clientX - start;
      moved ||= Math.abs(away) > DRAG;
      if (!moved) return;
      const now = clamp(Math.round(gap + away / zoom), limits);
      if (now !== next) void setTitleGap(el, axis, (next = now));
    },
    (cancelled) => {
      if (!moved) cancelled || click();
      else if (cancelled) void setTitleGap(el, axis, gap);
      else if (next !== gap) commit(next);
    },
  );
}
