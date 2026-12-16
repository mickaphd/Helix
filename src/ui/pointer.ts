// Following the pointer through a drag, wherever it goes in the window: a selection, a
// column's width, a sidebar row moved.

/** How far (px) a press goes before it is a drag, not a click. */
export const DRAG = 3;

/** Calls `move` on each move of the pointer until it is released, then `end` (`cancelled`:
 *  the system took the pointer away, or it was released over a native menu, which tells
 *  nothing: ⌃-click). `cursor`: the pointer's look until then, over whatever it
 *  strays. Returns what stops it early: once, whatever calls it. */
export function trackPointer(
  move: (e: PointerEvent) => void,
  end: (cancelled: boolean) => void = () => {},
  cursor?: string,
) {
  let on = true;
  const root = document.documentElement;
  if (cursor) {
    root.style.setProperty("--drag-cursor", cursor);
    root.dataset.dragging = "";
  }
  const stop = () => {
    if (!on) return;
    on = false;
    if (cursor) delete root.dataset.dragging;
    window.removeEventListener("pointermove", follow);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", cancel);
  };
  const up = () => {
    stop();
    end(false);
  };
  const cancel = () => {
    stop();
    end(true);
  };
  const follow = (e: PointerEvent) => (e.buttons ? move(e) : cancel());
  window.addEventListener("pointermove", follow);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", cancel);
  return stop;
}
