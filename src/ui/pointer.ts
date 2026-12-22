// Following the pointer through a drag, wherever it goes in the window: a selection, a
// column's width, a sidebar row moved.

/** How far (px) a press goes before it is a drag, not a click. */
export const DRAG = 3;

/** How far a drag moves things: with ⇧ held, along one axis alone (named), the one it went furthest on. */
export const straight = (e: MouseEvent, dx: number, dy: number): [dx: number, dy: number, along?: "x" | "y"] =>
  !e.shiftKey ? [dx, dy] : Math.abs(dx) >= Math.abs(dy) ? [dx, 0, "x"] : [0, dy, "y"];

/** Calls `move` on each move of the pointer until it is released, then `end` (`cancelled`:
 *  Escape was pressed, the system took the pointer away, or it was released over a native menu, which tells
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
    window.removeEventListener("keydown", key, true);
  };
  const up = () => {
    stop();
    end(false);
  };
  const cancel = () => {
    stop();
    end(true);
  };
  // Escape is the drag's alone: what is picked stays so.
  const key = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopImmediatePropagation();
    cancel();
  };
  const follow = (e: PointerEvent) => (e.buttons ? move(e) : cancel());
  window.addEventListener("pointermove", follow);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", cancel);
  window.addEventListener("keydown", key, true);
  return stop;
}
