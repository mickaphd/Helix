// Where each item was left in this window (its scroll, zoom, selection), so that coming back
// to it finds it as it was: kept while the window is open, never in the file.
import * as React from "react";

const places = new Map<string, Record<string, unknown>>();

/** What item `id` kept under `key`, if it was left once. */
export const placeOf = <T>(id: string, key: string): T | undefined => places.get(id)?.[key] as T | undefined;

/** Keeps `value` under `key` for item `id` (from an event or an effect, never while drawing). */
export function keepPlace(id: string, key: string, value: unknown) {
  places.set(id, { ...places.get(id), [key]: value });
}

/** Item `id`'s scroll in `ref`: put back once `ready` (its content drawn), then kept as it moves. */
export function useKeptScroll(id: string, ref: React.RefObject<HTMLElement | null>, ready = true) {
  React.useLayoutEffect(() => {
    const el = ref.current;
    const at = placeOf<{ top: number; left: number }>(id, "scroll");
    if (!el || !ready) return;
    if (at) el.scrollTo(at.left, at.top);
    const keep = () => keepPlace(id, "scroll", { top: el.scrollTop, left: el.scrollLeft });
    el.addEventListener("scroll", keep, { passive: true });
    return () => {
      el.removeEventListener("scroll", keep);
      keep(); // a scroll whose event hasn't come yet
    };
  }, [id, ref, ready]);
}
