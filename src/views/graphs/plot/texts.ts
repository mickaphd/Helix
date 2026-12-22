// The graphs' texts: their font and width, the ones moved by hand (legend, note, points'
// names), and the note.
import type { GraphOptions, Place, TextStyle } from "../../../store/types";
import { addToLayout, type GraphFigure } from "./plotly";
import { INK, GUIDE } from "./paint";
import { placed } from "../../../lib/format";

/** What Helix draws is in Arial (graphs, their texts, figures), every app having it: an
 *  exported SVG opens as it was drawn. Helix's own windows keep the system's font. */
export const FONT = "Arial";
// Texts are measured in it before drawing; where there is no page (the tests), estimated.
const measure = typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");

/** Plotly's font for a text written in `style` (bold, italic, underlined). */
export const styledFont = (style: TextStyle[] | undefined) => ({
  ...(style?.includes("bold") && { weight: "bold" }),
  ...(style?.includes("italic") && { style: "italic" }),
  ...(style?.includes("underline") && { lineposition: "under" }),
});

/** The width a text of `fontSize` takes in the graphs' font, with a little room. */
export function textWidth(text: string, fontSize: number): number {
  if (!measure) return text.length * fontSize * 0.6 + 4;
  measure.font = `${fontSize}px ${FONT}`;
  return measure.measureText(text).width + 4;
}

// The texts that can be moved by hand: those with an arrow (the note's is invisible),
// so significance labels, which have none, stay on their brackets. Plotly reports where
// each was dropped; graph-view keeps it by the annotation's `name`. Titles are Helix's own
// to move and type in (sheet.ts): Plotly's title editing keeps room for an empty title.
export const MOVABLE = { annotationTail: true, legendPosition: true, colorbarPosition: true };

/** Which text Plotly says was moved (`moved`: its new place, by attribute, as
 *  "legend.x" or "annotations[2].ax"; `names`: each annotation's), and to where. */
export function movedText(moved: Record<string, number | undefined>, names: (string | undefined)[]) {
  const x = moved["legend.x"] ?? moved["colorbar.x"];
  const y = moved["legend.y"] ?? moved["colorbar.y"];
  if (x !== undefined && y !== undefined) return { name: "legend", at: { x: placed(x), y: placed(y) } };
  const [, index] = Object.keys(moved)[0]?.match(/^annotations\[(\d+)\]\.a[xy]$/) ?? [];
  const name = index && names[Number(index)];
  const ax = moved[`annotations[${index}].ax`];
  const ay = moved[`annotations[${index}].ay`];
  return name && ax !== undefined && ay !== undefined ? { name, at: { x: placed(ax), y: placed(ay) } } : null;
}

/** Adds a text note in the plot's top-left corner (a fit's equation), or where it was moved. */
export function addNote(fig: GraphFigure, text: string, options: GraphOptions) {
  addToLayout(fig, {
    annotations: [
      {
        name: "note",
        xref: "paper",
        yref: "paper",
        x: 0.02,
        y: 0.98,
        xanchor: "left",
        yanchor: "top",
        align: "left",
        showarrow: true,
        arrowcolor: "rgba(0,0,0,0)",
        ax: options.note?.x ?? 0,
        ay: options.note?.y ?? 0,
        text,
        font: { color: INK, size: Math.max(options.fontSize - 1, 8) },
      },
    ],
  });
}

/** A point's name (`key`, see `pointKeyOf`) at `offset` px from it, joined to it by a
 *  thin line once it's moved away from a point `size` px wide. */
export const pointName = (
  key: string,
  x: number,
  y: number,
  text: string,
  offset: Place,
  size: number,
  fontSize: number,
  yref = "y",
) => ({
  name: key,
  x,
  y,
  xref: "x",
  yref,
  text,
  showarrow: true,
  arrowhead: 0,
  arrowwidth: 0.5,
  arrowcolor: GUIDE,
  standoff: size / 2,
  ax: offset.x,
  ay: offset.y,
  font: { color: INK, size: fontSize },
});
