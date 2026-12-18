// Drawings copied, cut and pasted (⌘C, ⌘X, ⌘V, Edit, a right-click), from a graph or a
// figure to any other, in any project open: kept in px of the plot area, so a copy looks the
// same whatever the axes. The web view's own clipboard events, as the grid's: the native
// commands reach the page through them.
import * as React from "react";
import { readDrawings } from "../../../lib/project-file";
import { typedIn } from "../../../lib/typing";
import { placed } from "../../../lib/format";
import { readStored, writeStored } from "../../../lib/stored";
import type { Drawing } from "../../../store/types";
import { pixelOf, plotSize, valuesOf, type PlotElement } from "../plot/plotly";
import type { Px } from "./drawings";

/** What the clipboard holds them as: Helix's alone (their words go as plain text too). */
const CLIP = "application/x-helix-drawings";
/** Whether drawings were the last thing Helix copied (every window's): Paste is offered for
 *  them alone. Another app's copy can't be seen; a paste of no drawing then does nothing. */
const COPIED_KEY = "helix.drawingsCopied";
// Any copy in Helix first forgets them; a copy of drawings then says so again (below). Not
// where there is no page (the tests).
for (const type of ["copy", "cut"]) globalThis.document?.addEventListener(type, () => writeStored(COPIED_KEY, false));
/** Unknown (storage off): offered. */
const copied = () => readStored(COPIED_KEY, (kept) => kept) !== false;

/** How far each copy lands from the one before, in px. */
const ASIDE = 10;

/** A drawing with each of its places turned by `to`. */
function placedBy(d: Drawing, to: (x: number, y: number) => Px): Drawing {
  const [a, b] = [to(d.x0, d.y0), d.x1 === undefined || d.y1 === undefined ? undefined : to(d.x1, d.y1)];
  return { ...d, x0: placed(a.x), y0: placed(a.y), ...(b && { x1: placed(b.x), y1: placed(b.y) }) };
}

/** Drawings as the clipboard keeps them: in px, a text's size said. */
export const clipOf = (drawings: Drawing[], fontSize: number, toPx: (x: number, y: number) => Px): string =>
  JSON.stringify(drawings.map((d) => ({ ...placedBy(d, toPx), ...(d.text && { fontSize: d.fontSize ?? fontSize }) })));

/** The drawings the clipboard's `clip` adds to `drawings`, on a plot area of `size` px: where
 *  they were, or at its center if that falls outside; aside of those already there, toward
 *  the side with room. None when it holds no drawing. */
export function pastedFrom(
  clip: string,
  drawings: Drawing[],
  on: { size: { width: number; height: number }; fontSize: number; behind?: boolean },
  toPx: (x: number, y: number) => Px,
  fromPx: (p: Px) => Px,
): Drawing[] {
  let held: Drawing[];
  try {
    held = readDrawings(JSON.parse(clip)) ?? [];
  } catch {
    return [];
  }
  if (!held.length || !on.size.width) return []; // no axes drawn: nowhere to put them
  // Along each axis: how far to bring them in, and which way the copies go.
  const along = (ends: (number | undefined)[], length: number) => {
    const at = ends.filter((v) => v !== undefined);
    const [lo, hi] = [Math.min(...at), Math.max(...at)];
    const by = (lo + hi) / 2 < 0 || (lo + hi) / 2 > length ? (length - lo - hi) / 2 : 0;
    const [before, after] = [lo + by, length - hi - by];
    return { by, way: after >= Math.min(before, 10 * ASIDE) ? ASIDE : -ASIDE };
  };
  const x = along(
    held.flatMap((d) => [d.x0, d.x1]),
    on.size.width,
  );
  const y = along(
    held.flatMap((d) => [d.y0, d.y1]),
    on.size.height,
  );
  const there = drawings.map((d) => placedBy(d, toPx));
  const at = (d: Drawing, n: number) =>
    placedBy(d, (px, py) => ({ x: px + x.by + n * x.way, y: py + y.by + n * y.way }));
  const same = (a: Drawing, b: Drawing) =>
    a.kind === b.kind && (["x0", "y0", "x1", "y1"] as const).every((k) => a[k] === b[k] || Math.abs(a[k]! - b[k]!) < 1);
  let n = 0;
  while (there.some((d) => same(d, at(held[0], n)))) n++;
  return held.map((d) => {
    const { fontSize, behind, ...rest } = placedBy(at(d, n), (px, py) => fromPx({ x: px, y: py }));
    return {
      ...rest,
      ...(fontSize !== undefined && fontSize !== on.fontSize && { fontSize }),
      ...(behind && on.behind && { behind }),
    };
  });
}

/** Whether the keyboard is the page's: no field being typed in, no text selected. */
const idle = () => !typedIn(document.activeElement) && !String(window.getSelection() ?? "");

/** Copies, cuts and pastes the drawings of the graph or figure shown. */
export function useDrawingClipboard({
  el,
  drawings,
  picked,
  fontSize,
  behind,
  add,
  remove,
}: {
  /** The element Plotly drew them into (none before it has drawn). */
  el: PlotElement | null;
  drawings: Drawing[];
  /** Those picked, by their place in the list. */
  picked: number[];
  fontSize: number;
  /** Whether a shape can lie under the data (a graph's). */
  behind?: boolean;
  /** Keeps the drawings pasted, after the others, and picks them. */
  add: (pasted: Drawing[]) => void;
  remove: (ks: number[]) => void;
}) {
  const onClipboard = React.useEffectEvent((e: Event) => {
    if (!el || !idle()) return;
    const paste = e.type.endsWith("paste");
    if (paste ? !copied() : !picked.length) return;
    // Asked first (`before…`) whether the command is for the page: taken, the menus offer it.
    if (e.type.startsWith("before")) return e.preventDefault();
    const data = (e as ClipboardEvent).clipboardData;
    if (!data) return;
    const toPx = (x: number, y: number) => pixelOf(el, x, y);
    if (paste) {
      const on = { size: plotSize(el), fontSize, behind };
      const pasted = pastedFrom(data.getData(CLIP), drawings, on, toPx, (p) => valuesOf(el, p));
      if (!pasted.length) return;
      e.preventDefault();
      return add(pasted);
    }
    e.preventDefault();
    const taken = picked.map((k) => drawings[k]);
    data.setData(CLIP, clipOf(taken, fontSize, toPx));
    const words = taken.flatMap((d) => d.text ?? []);
    if (words.length) data.setData("text/plain", words.join("\n"));
    writeStored(COPIED_KEY, true);
    if (e.type === "cut") remove(picked);
  });
  React.useEffect(() => {
    const types = ["beforecopy", "beforecut", "beforepaste", "copy", "cut", "paste"];
    const on = (e: Event) => onClipboard(e);
    for (const type of types) document.addEventListener(type, on);
    return () => {
      for (const type of types) document.removeEventListener(type, on);
    };
  }, []);
}
