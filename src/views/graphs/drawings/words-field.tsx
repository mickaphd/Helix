// A drawing's words typed in place, as they will be drawn (font, size, color, style,
// alignment): a text's where it stands, a shape's inside it, a line's over its middle,
// level. Return starts a new line; Escape, or a click elsewhere, keeps them. Plotly's own are
// hidden meanwhile (`showWords`).
import * as React from "react";
import type { Drawing } from "../../../store/types";
import { fieldMenu, wordsItems } from "../../../text-menu";
import { INK } from "../plot/paint";
import { aroundAxes, pixelOf, type PlotElement } from "../plot/plotly";
import { FONT } from "../plot/texts";
import { drawingName, inset } from "./drawings";

/** Plotly's own line height, and the room it keeps between a shape's side and its words, px. */
const LINE_HEIGHT = 1.3;
const SIDE = 6;

/** Shows or hides the words of drawing `k` as Plotly drew them in `el` (a text's, or a shape's
 *  label: never an arrow, an annotation without words). */
export function showWords(el: PlotElement, k: number, shown: boolean) {
  const { annotations = [], shapes = [] } = el.layout as Record<string, { name?: string; text?: string }[]>;
  const ours = (p: { name?: string }) => p.name === drawingName(k);
  const of = [
    ...shapes.flatMap((p, i) => (ours(p) ? [`.shape-label[data-index="${i}"]`] : [])),
    ...annotations.flatMap((p, i) => (ours(p) && p.text ? [`.annotation[data-index="${i}"]`] : [])),
  ];
  if (!of.length) return;
  for (const drawn of el.querySelectorAll<SVGElement>(of.join())) drawn.style.visibility = shown ? "" : "hidden";
}

/** Where the words of `d` are typed, in px of `el`, and how much of their box lies left of
 *  and over that place. */
function placeOf(el: PlotElement, d: Drawing): { x: number; y: number; left: number; over: number } {
  const around = aroundAxes(el);
  const at = (x: number, y: number) => {
    const p = pixelOf(el, x, y);
    return { x: p.x + (around?.l ?? 0), y: p.y + (around?.t ?? 0) };
  };
  const a = at(d.x0, d.y0);
  if (d.x1 === undefined || d.y1 === undefined || d.kind === "text") return { ...a, left: 50, over: 50 };
  const b = at(d.x1, d.y1);
  const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  if (d.kind === "line" || d.kind === "arrow") return { ...middle, left: 50, over: 100 };
  if (!d.align) return { ...middle, left: 50, over: 50 };
  const [lo, hi] = [Math.min(a.x, b.x), Math.max(a.x, b.x)];
  const side = d.align === "left" ? [lo, hi] : [hi, lo];
  const from = d.kind === "ellipse" ? inset(side[0], side[1], false) : side[0];
  return { x: from + (d.align === "left" ? SIDE : -SIDE), y: middle.y, left: d.align === "left" ? 0 : 100, over: 50 };
}

export function WordsField({
  el,
  drawing: d,
  fontSize,
  scale,
  text,
  onText,
  onWords,
  done,
}: {
  el: PlotElement;
  drawing: Drawing;
  /** The graph's own: the words', until they are given theirs. */
  fontSize: number;
  /** A px of the screen, in px of the plot (the view's zoom). */
  scale: number;
  text: string;
  onText: (text: string) => void;
  /** Changes how they are written (the right-click menu). */
  onWords: (patch: Pick<Drawing, "textStyle" | "align">) => void;
  done: () => void;
}) {
  // Kept once; taken away with its drawing (Delete), never.
  const ended = React.useRef(false);
  React.useLayoutEffect(() => {
    ended.current = false;
    return () => {
      ended.current = true;
    };
  }, []);
  const at = placeOf(el, d);
  return (
    <div
      // As wide and tall as its words: the same ones, unseen, under the field (which asks no width),
      // never narrowed by the plot's edge near it.
      className="absolute z-30 grid w-max whitespace-pre *:col-start-1 *:row-start-1"
      style={{
        left: at.x,
        top: at.y,
        transform: `translate(-${at.left}%, -${at.over}%)`,
        font: `${d.fontSize ?? fontSize}px/${LINE_HEIGHT} ${FONT}`,
        fontWeight: d.textStyle?.includes("bold") ? "bold" : undefined,
        fontStyle: d.textStyle?.includes("italic") ? "italic" : undefined,
        textAlign: d.align ?? "center",
        color: d.textColor ?? d.color ?? INK,
      }}
      // Its presses are the field's, never the page's under it.
      onMouseDown={(e) => e.stopPropagation()}
    >
      <span className="invisible min-w-[1ch]">{text + "​"}</span>
      <textarea
        autoFocus
        aria-label="Text"
        rows={1}
        wrap="off"
        spellCheck={false}
        value={text}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => onText(e.currentTarget.value)}
        onBlur={() => {
          if (ended.current) return;
          ended.current = true;
          done();
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key !== "Escape") return;
          e.preventDefault();
          // A figure's page takes the keyboard back: its keys move and delete what is picked.
          const page = e.currentTarget.closest<HTMLElement>("[tabindex]");
          if (page) page.focus();
          else e.currentTarget.blur();
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          fieldMenu(e.currentTarget, wordsItems({ ...d, text }, onWords));
        }}
        className="m-0 h-full w-0 min-w-full resize-none overflow-hidden border-0 bg-transparent p-0 outline-accent"
        style={{
          font: "inherit",
          color: "inherit",
          textAlign: "inherit",
          textDecoration: d.textStyle?.includes("underline") ? "underline" : undefined,
          outlineStyle: "solid",
          outlineWidth: 1.5 * scale,
          outlineOffset: 4 * scale,
        }}
      />
    </div>
  );
}
