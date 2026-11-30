// Following the pointer through a drag, wherever it goes in the window: a selection, a
// column's width, a sidebar row moved.

/** Calls `move` on each move of the pointer until it is released, then `end` (`cancelled`:
 *  the system took the pointer away). Returns what stops it early: once, whatever calls it. */
export function trackPointer(move: (e: PointerEvent) => void, end: (cancelled: boolean) => void = () => {}) {
  let on = true;
  const stop = () => {
    if (!on) return;
    on = false;
    window.removeEventListener("pointermove", move);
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
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", cancel);
  return stop;
}
