// What is drawn by hand on a plot, wherever it lies (a graph, a figure's page): the tool in
// hand, the drawing picked, its words asked for, and what the tools, the plot and the
// Drawings section do with them. The view says where the drawings are kept and draws them.
import * as React from "react";
import type { Drawing, GraphPalette } from "../../../store/types";
import type { Rect } from "../../figures/figure";
import { useFound } from "../../../store/use-search";
import { loadPlotly, type PlotElement } from "../plot/plotly";
import { DrawingStyle, DrawingTools } from "./drawing-bar";
import { textSizes, useDrawingEdit } from "./drawing-edit";
import { showWords, WordsField } from "./words-field";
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
  /** What a text moved lines up on beside the other texts and the plot area (a page's graphs). */
  others?: Rect[];
  /** Whether a shape can lie under the data (a graph's). */
  behind?: boolean;
}

/** The desk's outline around the style bar, `width` by `height` px at its top right: cut out
 *  there (its corner rounded, as the bar's), it lets the toolbar's own background show. */
function around([width, height]: [number, number]) {
  const radius = 8;
  const corner = [0, 1, 2, 3, 4, 5, 6].map((i) => {
    const a = (i * Math.PI) / 12;
    return [width - radius * (1 - Math.cos(a)), height - radius * (1 - Math.sin(a))];
  });
  const cut = [[width, 0], ...corner].map(([x, y]) => `calc(100% - ${x}px) ${y}px`);
  return `polygon(0 0, ${cut.join(", ")}, 100% ${height}px, 100% 100%, 0 100%)`;
}

export function useDrawings({ nodeId, drawings, save, el, log, fontSize, palette, scale, others, behind }: Props) {
  // The tool in hand: the pointer, or a kind to draw; the drawing picked, by its place
  // in the list (never saved).
  const [tool, setTool] = React.useState<DrawTool>("select");
  const [chosen, setChosen] = React.useState<number | null>(null);
  // The words being typed on drawing `k`; `fresh`: a text just placed, a drawing once it has some.
  const [writing, setWriting] = React.useState<{ k: number; text: string; fresh?: Drawing } | null>(null);
  // The texts as Plotly last drew them: their outline's size.
  const [sizes, setSizes] = React.useState<ReturnType<typeof textSizes>>({});

  // The style bar's size, while there is one.
  const [bar, setBar] = React.useState<[number, number] | null>(null);
  const measureBar = React.useCallback((el: HTMLDivElement) => {
    const measure = () => setBar([el.offsetWidth, el.offsetHeight]);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => {
      observer.disconnect();
      setBar(null);
    };
  }, []);

  const choose = (k: number | null) => {
    setTool("select");
    setChosen(k);
  };
  const typeText = (k: number) => {
    choose(k);
    setWriting({ k, text: drawings[k].text ?? "" });
  };
  // Typed: kept (the empty lines at their end left out); a text left without words goes.
  const keepWords = () => {
    if (!writing) return;
    const { k, fresh } = writing;
    const text = writing.text.trimEnd() || undefined;
    setWriting(null);
    if (fresh) {
      if (!text) return;
      save([...drawings, { ...fresh, text }]);
      setChosen(k);
    } else if (!drawings[k]) return;
    else if (!text && drawings[k].kind === "text") remove([k]);
    else if (text !== drawings[k].text) save(drawings.map((d, i) => (i === k ? { ...d, text } : d)));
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
  // The drawing written on, its words as typed so far; and the one the style bar shows.
  const under = writing && (writing.fresh ?? drawings[writing.k]);
  const typed = under && { ...under, text: writing.text };
  const change = (patch: Partial<Drawing>) => {
    if (writing?.fresh) setWriting({ ...writing, fresh: { ...writing.fresh, ...patch } });
    else save(drawings.map((d, i) => (i === (writing?.k ?? chosen) ? { ...d, ...patch } : d)));
  };
  // Plotly's own words are hidden while they are typed, each time it has drawn them (`sizes`).
  const k = writing?.k;
  React.useLayoutEffect(() => {
    if (!el || k === undefined) return;
    showWords(el, k, false);
    return () => showWords(el, k, true);
  }, [el, k, sizes]);
  useFound(nodeId, (target) => "drawing" in target && choose(target.drawing));

  const edit = useDrawingEdit({
    el,
    drawings,
    chosen,
    setChosen,
    commit: save,
    editText: typeText,
    log,
    fontSize,
    sizes,
    scale,
    others,
    active: tool === "select",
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
    /** None over a text being typed: its field has its own outline. */
    overlay: under?.kind === "text" ? null : edit.overlay,
    /** The words being typed, to lie over the plot (its element's corner). */
    field: el && typed && (
      <WordsField
        key={writing.k}
        el={el}
        drawing={typed}
        fontSize={fontSize}
        scale={scale}
        text={writing.text}
        onText={(text) => setWriting({ ...writing, text })}
        onWords={change}
        done={keepWords}
      />
    ),
    /** The drawing picked, by its place; a text's size, as drawn. */
    chosen: picked ? chosen : null,
    sizeOf: (k: number) => edit.sizeOf(k, drawings[k]),
    /** Shows drawings as a drag of several has them so far. */
    preview: (changed: Record<number, Drawing>) => el && edit.preview(el, changed),
    choose,
    /** Deletes the drawing picked, if any. */
    erase: () => {
      if (picked) remove([chosen!]);
    },
    /** A shape Plotly just drew with the tool in hand becomes a drawing (Escape pressed meanwhile,
     *  the tool left: Plotly takes it off); the pointer is in hand again. */
    drawn: (shape: PlotShape) => {
      const d = drawingOf(tool, shape);
      if (d) save([...drawings, d]);
      else if (el) {
        const last = `shapes[${el.layout.shapes!.length - 1}]`;
        void loadPlotly().then((P) => P.relayout(el, { [last]: "remove" }));
      }
      setTool("select");
    },
    /** With the text tool, a text placed at (x, y), its words to be typed there; false with another tool. */
    placeText: (x: number, y: number) => {
      if (tool !== "text") return false;
      choose(null);
      setWriting({ k: drawings.length, text: "", fresh: newText(x, y) });
      return true;
    },
    /** Once Plotly has drawn them: their texts' sizes. */
    measured: (el: PlotElement) => setSizes(textSizes(el, drawings, fontSize)),
    /** What the Drawings section shows and does. */
    section: {
      drawings,
      picked: new Set(picked ? [chosen!] : []) as ReadonlySet<number>,
      choose: (k: number) => choose(k),
      editText: typeText,
      remove,
      restack,
      setWords: (k: number, patch: Pick<Drawing, "textStyle" | "align">) =>
        save(drawings.map((d, i) => (i === k ? { ...d, ...patch } : d))),
      // A shape under the data: a graph's alone (a figure's graphs are drawn on their own).
      ...(behind && {
        setBehind: (k: number, on: boolean) =>
          save(drawings.map((d, i) => (i === k ? { ...d, behind: on || undefined } : d))),
      }),
    },
    /** The tools, for the toolbar. */
    tools: <DrawingTools tool={tool} onTool={setTool} />,
    /** The desk's outline: cut out where the style bar is. */
    deskClip: bar ? around(bar) : undefined,
    /** The picked drawing's style, coming down from the toolbar, under its tools. */
    style: (typed ?? picked) && (
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex justify-end">
        <DrawingStyle
          ref={measureBar}
          // As a drag has it so far: its size is read as it changes.
          drawing={typed ?? (edit.draft?.k === chosen ? edit.draft.d : picked!)}
          palette={palette}
          fontSize={fontSize}
          onChange={change}
          writing={writing !== null}
          onWrite={() => writing || typeText(chosen!)}
          onDelete={() => {
            setWriting(null);
            if (!writing?.fresh) remove([chosen!]);
          }}
        />
      </div>
    ),
  };
}
