// Plotly, loaded on the first graph shown rather than at startup. The full
// `dist-min` build includes WebGL traces (`scattergl`) for large scatter plots (volcano).
// The only file that knows Plotly's own shapes: its functions, the element it draws into
// and its events, and what it resolved once drawn (fields it doesn't document, read here alone).
import { straight } from "../../../ui/pointer";
type Plotly = {
  newPlot: (el: HTMLElement, data: unknown[], layout: object, config: object) => Promise<unknown>;
  react: (el: HTMLElement, data: unknown[], layout: object, config: object) => Promise<unknown>;
  purge: (el: HTMLElement) => void;
  relayout: (el: HTMLElement, update: object) => Promise<unknown>;
  toImage: (
    figure: HTMLElement | { data: unknown[]; layout: object },
    opts: { format: "png" | "jpeg" | "svg"; width: number; height: number; scale: number },
  ) => Promise<string>;
};

let plotly: Promise<Plotly> | null = null;

export const loadPlotly = () => (plotly ??= import("plotly.js-dist-min").then((m) => m.default as Plotly));

/** What Plotly reports of something moved or drawn by hand: its new place, by attribute
 *  ("legend.x"…), or every shape once one is drawn (`shapes`). */
export type PlotMove = Record<string, unknown>;
/** A point event: the points under the pointer, and the mouse event. */
interface PlotEvent {
  points: { customdata?: unknown }[];
  event: MouseEvent;
}
/** The element Plotly draws into: its layout as given, and its events. */
export type PlotElement = HTMLDivElement & {
  layout: { annotations?: { name?: string }[]; shapes?: { name?: string }[] };
  on(name: "plotly_relayout", handler: (moved: PlotMove) => void): void;
  on(name: "plotly_restyle", handler: (update: [PlotMove, number[]]) => void): void;
  on(name: string, handler: (e: PlotEvent) => void): void;
  removeAllListeners(name: string): void;
};

/** An axis as Plotly drew it: its length in px, its range (log10 of the values on a log
 *  axis, places on an axis of categories), and its ticks, each at such a place. */
export type DrawnAxis = {
  _length?: number;
  _offset?: number;
  range?: number[];
  type?: string;
  _vals?: { x: number; text: string }[];
  p2l?: (px: number) => number;
  l2p?: (l: number) => number;
};
/** A plot as Plotly drew it: its size, margins and axes. */
export interface DrawnLayout {
  width?: number;
  height?: number;
  _size?: { l: number; r: number; t: number; b: number };
  xaxis?: DrawnAxis;
  yaxis?: DrawnAxis;
  yaxis2?: DrawnAxis;
}
/** What Plotly resolved when it last drew in `el` (none before). */
export const drawnLayout = (el: HTMLElement): DrawnLayout | undefined =>
  (el as { _fullLayout?: DrawnLayout })._fullLayout;

/** The space around the plot area of `el`'s X and Y axes as Plotly drew them, in px: its
 *  margins, and on a graph with a second plot under it (survival's number at risk) that
 *  plot too. None before it has drawn. */
export function aroundAxes(el: HTMLElement): { l: number; r: number; t: number; b: number } | undefined {
  const { width, height, xaxis: xa, yaxis: ya } = drawnLayout(el) ?? {};
  if (!width || !height || xa?._offset == null || ya?._offset == null) return undefined;
  const [l, t] = [xa._offset, ya._offset];
  return { l, t, r: width - l - (xa._length ?? 0), b: height - t - (ya._length ?? 0) };
}

/** A place on the plot area, in its px (the graph's own, unzoomed). */
export type Px = { x: number; y: number };

/** The px of the screen a px of `el`'s plot takes (the view's zoom). */
const zoomOf = (el: HTMLElement) =>
  el.getBoundingClientRect().width / (drawnLayout(el)?.width ?? el.getBoundingClientRect().width);

/** Where a point of the screen falls on the plot area `el` drew, in its px (a zoomed view's
 *  scale taken out); with `inside`, none outside the plot area. */
export function plotPixel(el: HTMLElement, clientX: number, clientY: number, inside = true): Px | undefined {
  const drawn = drawnLayout(el);
  const { xaxis: xa, yaxis: ya } = drawn ?? {};
  if (!drawn?.width || xa?._offset == null || ya?._offset == null) return undefined;
  const box = el.getBoundingClientRect();
  const scale = zoomOf(el);
  const p = { x: (clientX - box.left) / scale - xa._offset, y: (clientY - box.top) / scale - ya._offset };
  const out = p.x < 0 || p.y < 0 || p.x > (xa._length ?? 0) || p.y > (ya._length ?? 0);
  return inside && out ? undefined : p;
}

const lin = (axis: DrawnAxis, v: number) => (axis.type === "log" ? Math.log10(v) : v);
const value = (axis: DrawnAxis, l: number) => (axis.type === "log" ? 10 ** l : l);

/** The size of the plot area `el` drew, in its px. */
export function plotSize(el: HTMLElement): { width: number; height: number } {
  const { xaxis: xa, yaxis: ya } = drawnLayout(el) ?? {};
  return { width: xa?._length ?? 0, height: ya?._length ?? 0 };
}

/** Where values (x, y) of its axes stand on the plot area `el` drew, in its px. */
export function pixelOf(el: HTMLElement, x: number, y: number): Px {
  const { xaxis: xa, yaxis: ya } = drawnLayout(el) ?? {};
  return xa?.l2p && ya?.l2p ? { x: xa.l2p(lin(xa, x)), y: ya.l2p(lin(ya, y)) } : { x: NaN, y: NaN };
}

/** The values of its axes at a place of the plot area `el` drew, in its px. */
export function valuesOf(el: HTMLElement, p: Px): { x: number; y: number } {
  const { xaxis: xa, yaxis: ya } = drawnLayout(el) ?? {};
  return xa?.p2l && ya?.p2l ? { x: value(xa, xa.p2l(p.x)), y: value(ya, ya.p2l(p.y)) } : { x: NaN, y: NaN };
}

/** The place under a point of the screen, at values of the axes `el` drew; none outside its
 *  plot area. */
export function valuesAt(el: HTMLElement, clientX: number, clientY: number): { x: number; y: number } | undefined {
  const p = plotPixel(el, clientX, clientY);
  return p && valuesOf(el, p);
}

/** The name of the text under `target` that Plotly moves itself: "legend" for the legend or
 *  a color legend, an annotation's name ("" when it has none); none elsewhere. */
export function textUnder(el: PlotElement, target: EventTarget): string | undefined {
  if (!(target instanceof Element)) return undefined;
  if (target.closest(".legend, .colorbar")) return "legend";
  const a = target.closest(".annotation");
  return a ? (el.layout.annotations?.[Number(a.getAttribute("data-index"))]?.name ?? "") : undefined;
}

/** The title under `target`: the graph's ("plot") or an axis's (as drawn), and its element. */
export function titleUnder(target: EventTarget): { of: TitleOf; el: Element } | undefined {
  const el = target instanceof Element ? target.closest(".g-gtitle, .g-xtitle, .g-ytitle, .g-y2title") : null;
  if (!el) return undefined;
  const of = (["g-gtitle", "g-xtitle", "g-ytitle", "g-y2title"] as const).find((c) => el.classList.contains(c))!;
  return { of: ({ "g-gtitle": "plot", "g-xtitle": "x", "g-ytitle": "y", "g-y2title": "y2" } as const)[of], el };
}

/** A title: the graph's, or an axis's as drawn (`y2`: the right Y axis). */
export type TitleOf = "plot" | "x" | "y" | "y2";

/** Redraws the title of `axis` (as drawn) `gap` px from its tick labels. */
export const setTitleGap = (el: HTMLElement, axis: "x" | "y" | "y2", gap: number) =>
  loadPlotly().then((Plotly) =>
    Plotly.relayout(el, { [`${axis === "y2" ? "yaxis2" : `${axis}axis`}.title.standoff`]: gap }),
  );

/** Plotly moves a text itself (the legend, the note, a point's name), by the px of the screen:
 *  pressed (`e`), it is told where the pointer would be on an unzoomed sheet, on a straight way with
 *  ⇧, and, with Escape, back where it was pressed and released there (`cancelled` said first). */
export function followText(el: HTMLElement, e: { clientX: number; clientY: number }, cancelled: () => void) {
  const zoom = zoomOf(el);
  let over: EventTarget | null = null;
  let telling = false;
  const tell = (type: "mousemove" | "mouseup", dx: number, dy: number) => {
    telling = true;
    const at = { clientX: e.clientX + dx / zoom, clientY: e.clientY + dy / zoom };
    over!.dispatchEvent(new MouseEvent(type, { bubbles: true, buttons: type === "mouseup" ? 0 : 1, ...at }));
    telling = false;
  };
  const move = (ev: MouseEvent) => {
    if (telling) return;
    ev.stopImmediatePropagation();
    over = ev.target;
    const [dx, dy] = straight(ev, ev.clientX - e.clientX, ev.clientY - e.clientY);
    tell("mousemove", dx, dy);
  };
  const key = (ev: KeyboardEvent) => {
    if (ev.key !== "Escape" || !over) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    cancelled();
    tell("mousemove", 0, 0);
    tell("mouseup", 0, 0);
  };
  const stop = () => {
    window.removeEventListener("mousemove", move, true);
    window.removeEventListener("keydown", key, true);
  };
  window.addEventListener("mousemove", move, true);
  window.addEventListener("keydown", key, true);
  window.addEventListener("mouseup", stop, { capture: true, once: true });
}

/** What Plotly drew in `el` under `names`, lifted by a drag: slid by px of the plot (`to`), Plotly
 *  redrawing nothing, a copy left in place with `leaving` (⌥); put back by `drop`. */
export function lifted(el: PlotElement, names: string[], leaving = false) {
  const drawn = (list: "shapes" | "annotations", under: (i: number) => string) =>
    (el.layout[list] ?? []).flatMap(({ name }, i) =>
      name && names.includes(name) ? [...el.querySelectorAll<SVGElement>(under(i))] : [],
    );
  // A shape slides under its clip (the plot area's), which stays.
  const parts = [
    ...drawn("shapes", (i) => `.shape-group[data-index="${i}"] > *`),
    ...drawn("annotations", (i) => `.annotation[data-index="${i}"]`),
  ];
  const left = leaving ? parts.map((p) => p.parentNode!.insertBefore(p.cloneNode(true), p) as SVGElement) : [];
  const to = (x: number, y: number) => parts.forEach((p) => (p.style.translate = `${x}px ${y}px`));
  return { to, drop: () => (to(0, 0), left.forEach((p) => p.remove())) };
}

/** The box of the text named `name` as Plotly drew it in `el`, its corners in px of the plot
 *  area (none if it isn't drawn). */
export function textBox(el: PlotElement, name: string): [number, number, number, number] | undefined {
  const i = el.layout.annotations?.findIndex((a) => a.name === name) ?? -1;
  const box = i < 0 ? undefined : el.querySelector(`.annotation[data-index="${i}"]`)?.getBoundingClientRect();
  const a = box && plotPixel(el, box.left, box.top, false);
  const b = box && plotPixel(el, box.right, box.bottom, false);
  return a && b ? [a.x, a.y, b.x, b.y] : undefined;
}

/** A Plotly figure (untyped traces/layout — built as plain objects per module). */
export interface GraphFigure {
  data: unknown[];
  layout: Record<string, unknown>;
}

/** Adds shapes and texts (annotations) to `fig`, over those it has. */
export function addToLayout(fig: GraphFigure, parts: { shapes?: unknown[]; annotations?: unknown[] }) {
  for (const key of ["shapes", "annotations"] as const) {
    const more = parts[key];
    if (more?.length) fig.layout[key] = [...((fig.layout[key] as unknown[]) ?? []), ...more];
  }
}
