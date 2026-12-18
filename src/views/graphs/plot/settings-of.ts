// What a double-click on a graph is on, and so which settings it opens: a section of the
// Format panel, and the group of it, or the reference line, when it is on one.
import type { GraphOptions, RefLine } from "../../../store/types";
import { bracketAt } from "../overlays/bracket-drag";
import { pixelOf, plotPixel, plotSize, textUnder, type PlotElement } from "./plotly";

/** How near a reference line is on it, in px. */
const NEAR = 5;

export interface SettingsPlace {
  section: string;
  group?: string;
  refLine?: number;
}

/** The settings of what stands at the pointer on graph `el`: an axis (its numbers, beside the
 *  plot), the legend, a bracket, a fit's note, a point (`picked`: by the first click), a
 *  reference line (`lines`: where they are drawn); else how the graph is drawn. */
export function settingsAt(
  el: PlotElement,
  e: { clientX: number; clientY: number; target: EventTarget },
  options: GraphOptions,
  on: { horizontal: boolean; hasAxes: boolean; picked: boolean; lines: (RefLine | undefined)[] },
): SettingsPlace | undefined {
  const { horizontal, hasAxes, picked, lines } = on;
  const text = textUnder(el, e.target);
  if (text === "legend") return { section: "Series" };
  if (text === "note" || bracketAt(el, e.clientX, e.clientY, horizontal)) return { section: "Statistics" };
  const p = plotPixel(el, e.clientX, e.clientY, false);
  if (!p) return undefined;
  const { width, height } = plotSize(el);
  if (hasAxes) {
    if (p.x < 0) return { section: "Axes", group: "Y axis" };
    if (p.y > height) return { section: "Axes", group: "X axis" };
    if (p.x > width) return options.y2Sets?.length ? { section: "Axes", group: "Right Y axis" } : undefined;
  }
  if (p.y < 0) return undefined;
  if (picked) return { section: "Selected points" };
  const refLine = lines.findIndex((l) => {
    if (!l) return false;
    const at = horizontal ? pixelOf(el, l.value, 1).x : pixelOf(el, 1, l.value).y;
    return Math.abs((horizontal ? p.x : p.y) - at) <= NEAR;
  });
  return refLine >= 0 ? { section: "Reference lines", refLine } : { section: "Style" };
}
