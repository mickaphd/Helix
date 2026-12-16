// The sheet a graph lies on, on its gray desk: the view's zoom (Ctrl+scroll or a pinch,
// round the pointer), the graph's size, changed by dragging an axis, and an axis title's
// gap, by dragging the title.
import * as React from "react";
import { clamp, GRAPH_LIMITS, type Limits } from "../../../store/types";
import { DRAG, trackPointer } from "../../../ui/pointer";
import { setTitleGap } from "./plotly";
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
    view.scrollLeft += r.left + a.fx * r.width - a.x;
    view.scrollTop += r.top + a.fy * r.height - a.y;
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
    e.preventDefault();
    const start = { x: e.clientX, y: e.clientY, ...size };
    let next = size;
    trackPointer(
      (ev) => {
        next = {
          width:
            axis === "x"
              ? clamp(Math.round(start.width + (ev.clientX - start.x) / zoom), GRAPH_LIMITS.width)
              : start.width,
          height:
            axis === "y"
              ? clamp(Math.round(start.height + (start.y - ev.clientY) / zoom), GRAPH_LIMITS.height)
              : start.height,
        };
        setDrag(next);
      },
      () => {
        commit(next);
        setDrag(null);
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
      const now = clamp(Math.round(gap + away / zoom), limits);
      if (now !== next) void setTitleGap(el, axis, (next = now));
    },
    (cancelled) => {
      if (!moved) click();
      else if (!cancelled && next !== gap) commit(next);
    },
  );
}
