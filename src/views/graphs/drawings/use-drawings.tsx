// What is drawn by hand on a plot, wherever it lies (a graph, a figure's page): the tool in
// hand, the drawing picked, its words asked for, and what the bar, the plot and the
// Drawings section do with them. The view says where the drawings are kept and draws them.
import * as React from "react";
import type { Drawing, GraphPalette } from "../../../store/types";
import { useFound } from "../../../store/use-search";
import type { PlotElement } from "../plot/plotly";
import { DrawingBar, DrawingStyle } from "./drawing-bar";
import { textSizes, useDrawingEdit } from "./drawing-edit";
import { drawingOf, newText, type DrawTool, type LogAxes, type PlotShape } from "./drawings";

interface Props {
  /** The item they belong to: a search result found there picks its drawing. */
  nodeId: string;
  drawings: Drawing[];
  /** Keeps the drawings changed. */
  save: (drawings: Drawing[]) => void;
  /** The element Plotly drew them into (none before it has drawn). */
  el: PlotElement | null;
  log: LogAxes;
  fontSize: number;
  palette: GraphPalette;
  /** A px of the screen, in px of the plot (the view's zoom). */
  scale: number;
  /** Whether a shape can lie under the data (a graph's). */
  behind?: boolean;
}

export function useDrawings({ nodeId, drawings, save, el, log, fontSize, palette, scale, behind }: Props) {
  // The bar's tool in hand: the pointer, or a kind to draw; the drawing picked, by its place
  // in the list (never saved).
  const [tool, setTool] = React.useState<DrawTool>("select");
  const [chosen, setChosen] = React.useState<number | null>(null);
  // Asks the style bar for the picked drawing's words (a text just placed, a double-click).
  const [typing, setTyping] = React.useState(0);
  // The texts as Plotly last drew them: their outline's size.
  const [sizes, setSizes] = React.useState<ReturnType<typeof textSizes>>({});

  const choose = (k: number | null) => {
    setTool("select");
    setChosen(k);
  };
  const typeText = (k: number) => {
    choose(k);
    setTyping((n) => n + 1);
  };
  const remove = (ks: number[]) => {
    save(drawings.filter((_, i) => !ks.includes(i)));
    setChosen(null);
  };
  // Drawing `k` drawn over the others (last in the list), or under them (first); still picked.
  const restack = (k: number, front: boolean) => {
    const rest = drawings.filter((_, i) => i !== k);
    save(front ? [...rest, drawings[k]] : [drawings[k], ...rest]);
    setChosen(front ? rest.length : 0);
  };
  const picked = chosen === null ? undefined : drawings[chosen];
  useFound(nodeId, (target) => "drawing" in target && choose(target.drawing));

  const edit = useDrawingEdit({
    el,
    drawings,
    chosen,
    setChosen,
    commit: save,
    editText: () => setTyping((n) => n + 1),
    log,
    fontSize,
    sizes,
    scale,
  });

  return {
    tool,
    setTool,
    picked,
    /** A press with the pointer in hand: true when a drawing takes it (drawing-edit.tsx). */
    press: (e: React.MouseEvent) => tool === "select" && edit.press(e),
    /** The drawing under the pointer (the pointer in hand), if any. */
    at: (e: React.MouseEvent) => (tool === "select" ? edit.at(e) : undefined),
    nudge: edit.nudge,
    overlay: edit.overlay,
    choose,
    /** Deletes the drawing picked; false with none. */
    erase: () => picked !== undefined && (remove([chosen!]), true),
    /** A shape Plotly just drew with the tool in hand becomes a drawing; the pointer is in hand again. */
    drawn: (shape: PlotShape) => {
      const d = drawingOf(tool, shape);
      if (d) save([...drawings, d]);
      setTool("select");
    },
    /** With the text tool, a text placed at (x, y), picked, its words to be typed; false with another tool. */
    placeText: (x: number, y: number) => {
      if (tool !== "text") return false;
      save([...drawings, newText(x, y)]);
      typeText(drawings.length);
      return true;
    },
    /** Once Plotly has drawn them: their texts' sizes. */
    measured: (el: PlotElement) => setSizes(textSizes(el, drawings)),
    /** What the Drawings section shows and does. */
    section: {
      drawings,
      chosen,
      choose,
      editText: typeText,
      remove,
      restack,
      // A shape under the data: a graph's alone (a figure's graphs are drawn on their own).
      ...(behind && {
        setBehind: (k: number, on: boolean) =>
          save(drawings.map((d, i) => (i === k ? { ...d, behind: on || undefined } : d))),
      }),
    },
    /** The drawing bar, and under it the picked drawing's style. */
    bar: (
      <div className="absolute top-3 left-1/2 z-20 flex -translate-x-1/2 flex-col items-center gap-2">
        <DrawingBar tool={tool} onTool={setTool} />
        {picked && (
          <DrawingStyle
            drawing={picked}
            palette={palette}
            fontSize={fontSize}
            onChange={(patch) => save(drawings.map((d, i) => (i === chosen ? { ...d, ...patch } : d)))}
            typing={typing}
            onDelete={() => remove([chosen!])}
          />
        )}
      </div>
    ),
  };
}
