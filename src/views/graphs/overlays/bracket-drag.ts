// A significance bracket moved by hand, along the value axis only (it stays between its two
// ends): up or down, or right or left on horizontal bars (`across`);
// picked by its bar or its text, Plotly redrawing it as it goes, its shift kept on release.
import type * as React from "react";
import { trackPointer } from "../../../ui/pointer";
import { drawnLayout, loadPlotly, pixelOf, plotPixel, type PlotElement } from "../plot/plotly";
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

/** Follows the pointer from a press on bracket `key`: Plotly redraws it as it goes (the value
 *  axis kept as drawn), and on release `commit` takes how far it went, in the brackets'
 *  stacking units (its text's `unit`). A press that doesn't move changes nothing. */
export function dragBracket(
  el: PlotElement,
  e: React.MouseEvent,
  key: string,
  across: boolean,
  commit: (shift: number) => void,
) {
  const along = across ? "x" : "y";
  const axis = drawnLayout(el)?.[`${along}axis`];
  if (!axis?.range || !axis._length) return;
  const range = [...axis.range];
  const perPx = (range[1] - range[0]) / axis._length;
  const log = axis.type === "log";
  const name = bracketName(key);
  const { lines, texts } = parts(el);
  // Where its parts stand as drawn (Plotly changes the layout's own as it redraws them).
  const from = {
    lines: lines.flatMap((l, i) => (l.name === name ? [{ i, v0: l[`${along}0`], v1: l[`${along}1`] }] : [])),
    texts: texts.flatMap((t, i) => (t.name === name ? [{ i, v: t[along] }] : [])),
  };
  const unit = texts.find((t) => t.name === name)?.unit ?? 1;
  const box = el.getBoundingClientRect();
  // The sheet's zoom: its px on screen per px of the plot.
  const scale = across
    ? box.width / (drawnLayout(el)?.width ?? box.width)
    : box.height / (drawnLayout(el)?.height ?? box.height);
  const start = across ? e.clientX : e.clientY;
  let shift = 0;
  trackPointer(
    (ev) => {
      // Up the screen is up the Y axis; right is up the X axis.
      shift = ((across ? ev.clientX - start : start - ev.clientY) / scale) * perPx;
      // Lines take values (10^ on a log axis), texts their place on the axis.
      const at = (v: number) => (log ? v * 10 ** shift : v + shift);
      const update: Record<string, unknown> = { [`${along}axis.autorange`]: false, [`${along}axis.range`]: range };
      for (const l of from.lines)
        Object.assign(update, {
          [`shapes[${l.i}].${along}0`]: at(l.v0),
          [`shapes[${l.i}].${along}1`]: at(l.v1),
        });
      for (const t of from.texts) update[`annotations[${t.i}].${along}`] = t.v + shift;
      void loadPlotly().then((Plotly) => Plotly.relayout(el, update));
    },
    (cancelled) => {
      if (!cancelled && shift !== 0) commit(placed(shift / unit));
    },
  );
}
