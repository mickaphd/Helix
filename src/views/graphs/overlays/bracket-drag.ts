// A significance bracket moved by hand, along the value axis only (it stays between its two
// ends): up or down, or right or left on horizontal bars (`across`);
// picked by its bar or its text, its shift kept on release.
import type * as React from "react";
import { DRAG, trackPointer } from "../../../ui/pointer";
import { drawnLayout, lifted, pixelOf, plotPixel, type PlotElement } from "../plot/plotly";
import { bracketName } from "./significance-overlay";
import { placed } from "../../../lib/format";

/** How near its bar a press grabs a bracket, in px. */
const GRAB = 6;

type Line = { name?: string; x0: number; x1: number; y0: number; y1: number };
type Text = { name?: string; x: number; y: number; unit?: number };
const parts = (el: PlotElement) => ({
  lines: (el.layout.shapes ?? []) as Line[],
  texts: (el.layout.annotations ?? []) as Text[],
});
const PREFIX = bracketName("");
const isBracket = (name?: string): name is string => !!name?.startsWith(PREFIX);

/** The bracket a press at (clientX, clientY) is on, by its comparison's key: within `GRAB`
 *  px of its bar, or on its stars or P value. */
export function bracketAt(el: PlotElement, clientX: number, clientY: number, across: boolean): string | undefined {
  const p = plotPixel(el, clientX, clientY, false);
  if (!p) return undefined;
  const { lines, texts } = parts(el);
  // Its bar lies across the value axis: level on Y, or upright on horizontal bars.
  const [along, side] = across ? (["x", "y"] as const) : (["y", "x"] as const);
  const bar = lines.find((l) => {
    if (!isBracket(l.name) || l[`${along}0`] !== l[`${along}1`]) return false;
    const [a, b] = [pixelOf(el, l.x0, l.y0), pixelOf(el, l.x1, l.y1)];
    return (
      Math.abs(p[along] - a[along]) <= GRAB &&
      p[side] >= Math.min(a[side], b[side]) - GRAB &&
      p[side] <= Math.max(a[side], b[side]) + GRAB
    );
  });
  const text = texts.findIndex((t, i) => {
    if (!isBracket(t.name)) return false;
    const box = el.querySelector(`.annotation[data-index="${i}"]`)?.getBoundingClientRect();
    return !!box && clientX >= box.left && clientX <= box.right && clientY >= box.top && clientY <= box.bottom;
  });
  const name = bar?.name ?? (text >= 0 ? texts[text].name : undefined);
  return name?.slice(PREFIX.length);
}

/** Slides bracket `key` with the pointer from a press on it, along the value axis; on release
 *  `commit` takes how far it went, in the brackets' stacking units (its text's `unit`). A
 *  press that doesn't move changes nothing. */
export function dragBracket(
  el: PlotElement,
  e: React.MouseEvent,
  key: string,
  across: boolean,
  commit: (shift: number) => void,
) {
  const axis = drawnLayout(el)?.[across ? "xaxis" : "yaxis"];
  const start = plotPixel(el, e.clientX, e.clientY, false);
  if (!axis?.range || !axis._length || !start) return;
  const name = bracketName(key);
  // How far a px of the plot goes on the axis; up the screen is up the Y axis.
  const perPx = ((axis.range[1] - axis.range[0]) / axis._length) * (across ? 1 : -1);
  const unit = parts(el).texts.find((t) => t.name === name)?.unit ?? 1;
  const lift = lifted(el, [name]);
  let by = 0;
  trackPointer(
    (ev) => {
      const at = plotPixel(el, ev.clientX, ev.clientY, false);
      const far = at ? (across ? at.x - start.x : at.y - start.y) : by;
      if (!by && Math.abs(far) <= DRAG) return;
      by = far;
      lift.to(across ? by : 0, across ? 0 : by);
    },
    (cancelled) => {
      lift.drop();
      if (by && !cancelled) commit(placed((by * perPx) / unit));
    },
  );
}
