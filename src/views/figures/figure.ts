// A figure's geometry, pure: its page, where its graphs stand, a graph placed on it, and
// the magnets that line a moved graph up with the others and the page.
import {
  clamp,
  DEFAULT_GRAPH_OPTIONS,
  DRAWING_FONT_SIZE,
  PAGES,
  PANEL_WIDTH,
  type Drawing,
  type Figure,
  type PageSize,
  type Panel,
  type PanelImage,
  type ProjectNode,
} from "../../store/types";
import { placed } from "../../lib/format";
import type { Corner } from "../../ui/picked";

export type Rect = { x: number; y: number; width: number; height: number };

// Regions whose paper is US Letter; the others' is A4.
const LETTER_REGIONS = ["US", "CA", "MX", "PH", "CL", "CO", "VE", "GT", "CR", "PA", "DO", "PR", "SV", "NI", "BZ"];
/** This Mac's paper, by its region. */
export function defaultPage(language = navigator.language): PageSize {
  const region = new Intl.Locale(language).maximize().region;
  return region && LETTER_REGIONS.includes(region) ? "letter" : "a4";
}

export const newFigure = (): Figure => ({ page: defaultPage(), landscape: false, panels: [] });

/** The page's size, turned for landscape. */
export function pageOf({ page, landscape }: Figure) {
  const { width, height } = PAGES[page] ?? PAGES.a4;
  return landscape ? { width: height, height: width } : { width, height };
}

/** A graph's own size (what it exports at). */
export function graphSize(graph: ProjectNode | undefined) {
  const o = { ...DEFAULT_GRAPH_OPTIONS, ...graph?.graphOptions };
  return { width: o.width, height: o.height };
}

/** A panel's own size: its image's, or its graph's. */
export const sizeOf = (panel: Panel, nodes: Record<string, ProjectNode>) =>
  panel.image ?? graphSize(nodes[panel.graph ?? ""]);

/** `figure` with panel `k` showing `image`, at the same place and width. */
export const withImage = (figure: Figure, k: number, image: PanelImage): Figure => ({
  ...figure,
  panels: figure.panels.map((p, i) => (i === k ? { ...p, image } : p)),
});

/** Where a placed graph or image stands on the page: its height keeps its proportions. */
export function rectOf(panel: Panel, nodes: Record<string, ProjectNode>): Rect {
  const own = sizeOf(panel, nodes);
  return { x: panel.x, y: panel.y, width: panel.width, height: (panel.width * own.height) / own.width };
}

/** A graph or an image (`what`, of size `own`) placed with its center at `at`, within the
 *  page: at its own size, or half the page's width inside its margins (two columns) if that
 *  is smaller. */
export function placedAt(
  what: Pick<Panel, "graph" | "image">,
  own: { width: number; height: number },
  at: { x: number; y: number },
  figure: Figure,
): Panel {
  const page = pageOf(figure);
  const width = Math.round(clamp(Math.min(own.width, (page.width - 2 * MARGIN) / 2), PANEL_WIDTH));
  const height = (width * own.height) / own.width;
  const x = clamp(at.x - width / 2, { min: 0, max: Math.max(0, page.width - width) });
  const y = clamp(at.y - height / 2, { min: 0, max: Math.max(0, page.height - height) });
  return { ...what, x: Math.round(x), y: Math.round(y), width };
}
const MARGIN = 40;

/** The lines what is moved lines up on, if any. */
export type Guides = { x?: number; y?: number };

/** How near (px of the page) an edge or center comes before it is drawn to another. */
export const MAGNET = 5;

type Lines = { x: number[]; y: number[] };
/** The lines a graph is drawn to: the page's edges and center, the others' edges and centers. */
const linesOf = (others: Rect[], page: { width: number; height: number }): Lines => ({
  x: [0, page.width / 2, page.width, ...others.flatMap((o) => [o.x, o.x + o.width / 2, o.x + o.width])],
  y: [0, page.height / 2, page.height, ...others.flatMap((o) => [o.y, o.y + o.height / 2, o.y + o.height])],
});

/** The line nearest one of `at` within `reach`, and how far to it. */
function nearest(at: number[], lines: number[], reach: number) {
  let best: { by: number; line: number } | undefined;
  for (const own of at)
    for (const line of lines) {
      const by = line - own;
      if (Math.abs(by) <= reach && (!best || Math.abs(by) < Math.abs(best.by))) best = { by, line };
    }
  return best;
}

/** What surrounds `rects`. */
export function around(rects: Rect[]): Rect {
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  const width = Math.max(...rects.map((r) => r.x + r.width)) - x;
  const height = Math.max(...rects.map((r) => r.y + r.height)) - y;
  return { x, y, width, height };
}

/** Graphs moved to `rect` (what surrounds them), its edges or center drawn to the nearest
 *  line of the others or the page within `reach` px, in each direction; `guides`: the lines
 *  it lines up on. Moved `along` one axis, it is drawn to nothing on the other. */
export function snapped(
  rect: Rect,
  others: Rect[],
  page: { width: number; height: number },
  reach: number,
  along?: "x" | "y",
) {
  const lines = linesOf(others, page);
  const x = along === "y" ? undefined : nearest([rect.x, rect.x + rect.width / 2, rect.x + rect.width], lines.x, reach);
  const y =
    along === "x" ? undefined : nearest([rect.y, rect.y + rect.height / 2, rect.y + rect.height], lines.y, reach);
  return { rect: { ...rect, x: rect.x + (x?.by ?? 0), y: rect.y + (y?.by ?? 0) }, guides: { x: x?.line, y: y?.line } };
}

/** Graphs (what surrounds them: `rect`) resized by dragging its corner `corner` (−1 or 1
 *  each way) `dx` px across, their proportions kept, the opposite corner still, its width
 *  within `limits`; the corner's nearer edge drawn to a line of the others or the page
 *  within `reach`. */
export function resized(
  rect: Rect,
  corner: Corner,
  dx: number,
  others: Rect[],
  page: { width: number; height: number },
  reach: number,
  limits: { min: number; max: number },
) {
  const ratio = rect.height / rect.width;
  const sized = (width: number): Rect => {
    const w = clamp(width, limits);
    return {
      x: corner.x < 0 ? rect.x + rect.width - w : rect.x,
      y: corner.y < 0 ? rect.y + rect.height - w * ratio : rect.y,
      width: w,
      height: w * ratio,
    };
  };
  const free = sized(rect.width + corner.x * dx);
  const lines = linesOf(others, page);
  const x = nearest([corner.x < 0 ? free.x : free.x + free.width], lines.x, reach);
  const y = nearest([corner.y < 0 ? free.y : free.y + free.height], lines.y, reach);
  const byX = x && (!y || Math.abs(x.by) <= Math.abs(y.by));
  const to = sized(free.width + (byX ? corner.x * x.by : y ? (corner.y * y.by) / ratio : 0));
  // At its limits, it may not reach the line.
  const on = (edge: number, line: number) => Math.abs(edge - line) < 0.01;
  if (byX && on(corner.x < 0 ? to.x : to.x + to.width, x.line)) return { rect: to, guides: { x: x.line } };
  if (!byX && y && on(corner.y < 0 ? to.y : to.y + to.height, y.line)) return { rect: to, guides: { y: y.line } };
  return { rect: to, guides: {} };
}

/** Graphs `rects` (keyed by their place) as `from`, what surrounds them, became `to`: each
 *  moved and scaled with it. */
export function fitted(rects: Record<number, Rect>, from: Rect, to: Rect): Record<number, Rect> {
  const f = scaleOf(from, to);
  return Object.fromEntries(
    Object.entries(rects).map(([k, r]) => [
      k,
      { x: to.x + (r.x - from.x) * f, y: to.y + (r.y - from.y) * f, width: r.width * f, height: r.height * f },
    ]),
  );
}

/** How much bigger `to` is than `from` (lines all upright have no width: as big). */
const scaleOf = (from: Rect, to: Rect) => to.width / from.width || 1;

/** A drawing of the page as `from`, what surrounds it and others, became `to`: moved and
 *  scaled with it, its words too (`fontSize`: theirs while they have none of their own). */
export function carried(d: Drawing, from: Rect, to: Rect, fontSize: number): Drawing {
  const f = scaleOf(from, to);
  const x = (v: number) => placed(to.x + (v - from.x) * f);
  const y = (v: number) => placed(to.y + (v - from.y) * f);
  return {
    ...d,
    x0: x(d.x0),
    y0: y(d.y0),
    ...(d.x1 !== undefined && d.y1 !== undefined && { x1: x(d.x1), y1: y(d.y1) }),
    ...(f !== 1 && d.text && { fontSize: clamp(Math.round((d.fontSize ?? fontSize) * f), DRAWING_FONT_SIZE) }),
  };
}

/** Where a drawing stands on the page: around its ends or corners, or a text's words
 *  (`size`: none before they are drawn). */
export function drawingRect(d: Drawing, size = { width: 0, height: 0 }): Rect {
  if (d.x1 === undefined || d.y1 === undefined)
    return { x: d.x0 - size.width / 2, y: d.y0 - size.height / 2, width: size.width, height: size.height };
  return {
    x: Math.min(d.x0, d.x1),
    y: Math.min(d.y0, d.y1),
    width: Math.abs(d.x1 - d.x0),
    height: Math.abs(d.y1 - d.y0),
  };
}

/** Those of a list's `rows` a ⇧-click on `k` picks, as the Finder: from the last one picked
 *  to it. That one stays last, so another ⇧-click starts from it again. */
export function through(rows: number[], picked: number[], k: number): number[] {
  const last = picked.at(-1);
  const [a, b] = [last === undefined ? -1 : rows.indexOf(last), rows.indexOf(k)];
  if (a < 0 || a === b) return [k];
  return [...rows.slice(Math.min(a, b), Math.max(a, b) + 1).filter((r) => r !== last), last!];
}

/** A rect with `by` px more on each side. */
export const grown = (r: Rect, by: number): Rect => ({
  x: r.x - by,
  y: r.y - by,
  width: r.width + 2 * by,
  height: r.height + 2 * by,
});

/** Whether a place is in a rect. */
export const within = (at: { x: number; y: number }, r: Rect) =>
  at.x >= r.x && at.x <= r.x + r.width && at.y >= r.y && at.y <= r.y + r.height;

/** Whether two rects overlap. */
export const meets = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
