// Host for a graph node: draws its figure (use-graph-figure.ts) with Plotly on a sheet
// (exactly the exported image), and shows the Format panel. It assembles; each concern
// lives apart: what it draws of its table (use-graph-data.ts),
// what the user does on the plot (plot/plot-events.ts), the sheet's zoom and its size
// dragged by an axis (plot/sheet.ts), Plotly itself (plot/plotly.ts), what the table's
// analyses draw on it (overlays/), what is drawn by hand (drawings/).
import * as React from "react";
import { cn } from "../../ui/controls";
import { useReveal, WithInspector } from "../../components/inspector";
import {
  GRAPH_LIMITS,
  SAME_AS_FILL,
  type GraphOptions,
  type PointStyle,
  type ProjectNode,
  type SeriesStyle,
} from "../../store/types";
import { useProjectStore } from "../../store/use-project-store";
import { isGrouped } from "../../lib/dataset";
import { paletteOf } from "../../lib/palettes";
import { GRAPHS, settingsAxis } from ".";
import { FormatPanel } from "./panel/format-panel";
import { copyImage, graphDraw, saveImage } from "./plot/graph-export";
import { marginsFor, titleStyleKey, withTitle } from "./plot/layouts";
import { INK } from "./plot/paint";
import { MOVABLE } from "./plot/texts";
import { useStartAnalysis } from "../analyses/use-analysis-launcher";
import {
  aroundAxes,
  drawnLayout,
  loadPlotly,
  titleUnder,
  valuesAt,
  type DrawnAxis,
  type PlotElement,
} from "./plot/plotly";
import { settingsAt } from "./plot/settings-of";
import { readRefLine } from "./plot/ref-source";
import { usePlotEvents } from "./plot/plot-events";
import { drawingIndex, drawMode, NEW_SHAPE } from "./drawings/drawings";
import { useDrawingClipboard } from "./drawings/drawing-clipboard";
import { useDrawings } from "./drawings/use-drawings";
import { dragTitleGap, useAxisResize, useSheetZoom, type Size } from "./plot/sheet";
import { TitleField, type TitleTyping } from "./plot/title-field";
import { ZoomPill } from "./plot/zoom-pill";
import { bracketAt, dragBracket } from "./overlays/bracket-drag";
import { drawnKeys, drawnStyle, picked, resizePoints, selectionRing, stylePoints } from "./plot/selection";
import { chooseSelectionStyle } from "./panel/style-menus";
import { drawingMenu } from "./panel/drawings-section";
import { popupMenu } from "../../native";
import { styleItems } from "../../text-menu";
import { vectorTraces } from "./plot/traces";
import { genesNamed } from "./types/volcano";
import { placed, titleCase } from "../../lib/format";
import { drawFigure, useGraphFigure } from "./use-graph-figure";

/** Each axis's group in the Axes section, by its title as drawn. */
const AXIS_GROUPS = { x: "X axis", y: "Y axis", y2: "Right Y axis" };

type Margins = { l: number; r: number; t: number; b: number };

export function GraphView({ node }: { node: ProjectNode }) {
  const { nodes, updateGraph, openSelector } = useProjectStore();
  const type = node.graphType!;
  const family = GRAPHS[type].family;
  // Its figure, and what it draws of its table.
  const {
    options,
    parent,
    analyses,
    comparisons,
    curveOutcome,
    figure,
    inputs,
    dataset,
    volcanoGroups,
    volcanoColumns,
    volcanoLeftOut,
    choosable,
    allSeries,
    seriesNames,
    buildOptions,
    atValues,
    horizontal,
    logDrawn,
    logLeftOut,
    binsTooMany,
    volcanoBelowZero,
    lack,
    hasData,
  } = useGraphFigure(node, nodes);
  // A setting chosen again (a choice already on) changes nothing, and leaves no Undo step.
  const set = (patch: Partial<GraphOptions>) => {
    const same = (Object.keys(patch) as (keyof GraphOptions)[]).every(
      (k) => JSON.stringify(patch[k]) === JSON.stringify(options[k]),
    );
    if (!same) updateGraph(node.id, { ...options, ...patch });
  };
  // A series styled by hand (the Series section's Reset puts them all back).
  const setSeriesStyle = (key: string, style: SeriesStyle) =>
    set({ series: { ...options.series, [key]: { ...options.series?.[key], ...style } } });

  // The points picked on the graph, by key: a click picks one, ⌘- or ⇧-click adds or
  // removes one, a click elsewhere or Escape clears them. Never saved, never undone;
  // another graph starts with none (the view is rebuilt per graph).
  const [selected, setSelected] = React.useState<ReadonlySet<string>>(new Set());
  // The settings of an axis title as drawn: horizontal bars keep their value axis's in y.
  const titleKey = (of: "x" | "y" | "y2") => (of === "y2" ? "y2" : settingsAxis(type, of));
  // The title being typed in place, if one is.
  const [titleTyping, setTitleTyping] = React.useState<TitleTyping | null>(null);
  // Each axis's title as drawn (by its settings key), so Text shows a title given by default.
  const [drawnTitles, setDrawnTitles] = React.useState<Partial<Record<"x" | "y" | "y2", string>>>({});
  // The element Plotly last drew the graph into, once it has.
  const [plotEl, setPlotEl] = React.useState<PlotElement | null>(null);
  const clearSelection = () => setSelected((s) => (s.size ? new Set() : s));
  const styleSelected = (keys: ReadonlySet<string>, style: PointStyle | null) =>
    set({ points: stylePoints(options.points, keys, style) });

  const containerRef = React.useRef<HTMLDivElement>(null);
  const plottedRef = React.useRef<HTMLDivElement | null>(null);
  const canvasRef = React.useRef<HTMLDivElement>(null);
  const startAnalysis = useStartAnalysis();
  const sheetRef = React.useRef<HTMLDivElement>(null);
  // The view's zoom; the saved size, and a live preview while dragging an axis (sheet.ts).
  const { zoom, setZoom, settled: settledZoom } = useSheetZoom(node.id, canvasRef, sheetRef);
  const size: Size = { width: options.width, height: options.height };
  const { drag, onResize } = useAxisResize(size, zoom, set);
  // The space around the axes as Plotly drew them, which grows for long labels (and
  // holds survival's number at risk) and places the resize grab zones on the real axes.
  const [margins, setMargins] = React.useState<Margins | null>(null);
  const [newLineAt, setNewLineAt] = React.useState(0);

  // What is drawn by hand on the graph (use-drawings.tsx).
  const draw = useDrawings({
    nodeId: node.id,
    drawings: options.drawings ?? [],
    save: (drawings) => set({ drawings }),
    el: plotEl,
    log: logDrawn,
    fontSize: options.fontSize,
    palette: paletteOf(options),
    scale: 1 / zoom,
    behind: true,
  });

  useDrawingClipboard({
    el: plotEl,
    drawings: options.drawings ?? [],
    picked: draw.chosen === null ? [] : [draw.chosen],
    fontSize: options.fontSize,
    behind: true,
    add: (pasted) => {
      const drawings = [...(options.drawings ?? []), ...pasted];
      set({ drawings });
      draw.choose(drawings.length - 1);
    },
    remove: draw.section.remove,
  });

  // The figure's traces as last drawn, without the selection ring.
  const [drawn, setDrawn] = React.useState<unknown[]>([]);
  // Each point made bigger or smaller from the size it is drawn at.
  const resizeSelected = (keys: ReadonlySet<string>, by: number) =>
    set({ points: resizePoints(options.points, drawn, keys, by) });
  // A point's style as the figure draws it, its outline color as chosen, and its name shown or not.
  const styleOf = (key: string) => {
    const style = drawnStyle(drawn, key);
    const own = options.points?.[key];
    return (
      style && {
        ...style,
        outlineColor: own?.outlineColor ?? options.pointOutlineColor ?? SAME_AS_FILL,
        label: own?.label ?? false,
      }
    );
  };
  const firstSelected = selected.values().next().value;
  const firstStyle = firstSelected === undefined ? undefined : styleOf(firstSelected);

  // The genes named in the Find by name field become the selection; returns the names no gene has.
  const findGenes = (query: string) => {
    const { keys, missing } = genesNamed(volcanoColumns, buildOptions, query, dataset?.titles);
    setSelected(new Set(keys));
    return missing;
  };

  // The right-click menu of the selected points; a point clicked outside them is picked first.
  const openSelectionMenu = (key: string | null) => {
    const keys = key && !selected.has(key) ? new Set([key]) : selected;
    if (keys !== selected) setSelected(keys);
    const first = keys.values().next().value;
    const style = first && styleOf(first);
    if (!style) return;
    void chooseSelectionStyle(paletteOf(options), style, {
      style: (style) => styleSelected(keys, style),
      resize: (by) => resizeSelected(keys, by),
      reset: () => styleSelected(keys, null),
    });
  };

  // The settings of what is double-clicked, opened in the Format panel (a reference line's
  // own, one at a time).
  const reveal = useReveal();
  const [refLine, setRefLine] = React.useState<number | null>(null);
  const showAxis = (group: string) => reveal("Axes", group);

  // What the user does on the plot: points picked by click or drag, texts moved and shapes
  // drawn by hand, a click on nothing, Escape, a right-click (plot-events.ts says how
  // Plotly reports them).
  const plot = usePlotEvents({
    // A point is picked with the pointer in hand only.
    click: (key, add) => {
      if (draw.tool !== "select") return false;
      setSelected((s) => {
        if (!add) return new Set([key]);
        const next = new Set(s);
        if (!next.delete(key)) next.add(key);
        return next;
      });
      return true;
    },
    drag: (keys, add) => setSelected((s) => picked(s, keys, add)),
    moved: (text) => {
      if (text.name === "legend") set({ legend: text.at });
      else if (text.name === "note") set({ note: text.at });
      else if (drawingIndex(text.name) === undefined)
        set({ points: stylePoints(options.points, [text.name], { labelOffset: text.at }) });
    },
    // With the pointer in hand, a press on a drawing is its own (drawing-edit.tsx); a drag
    // of a significance bracket moves it along the value axis; a click on a title types it in place,
    // a drag of an axis title moves it from its axis or to it.
    press: (e) => {
      if (draw.tool !== "select") return false;
      if (draw.press(e)) return true;
      if (e.detail === 2) return false; // its settings (`opened`)
      const bracket = plotEl && bracketAt(plotEl, e.clientX, e.clientY, !!horizontal);
      if (bracket) {
        const shifts = options.sigShifts ?? {};
        dragBracket(plotEl, e, bracket, !!horizontal, (d) =>
          set({ sigShifts: { ...shifts, [bracket]: placed((shifts[bracket] ?? 0) + d) } }),
        );
        return true;
      }
      const title = plotEl && titleUnder(e.target);
      if (!title) return false;
      const typeIn = () => {
        const r = title.el.getBoundingClientRect();
        const c = plotEl.getBoundingClientRect();
        setTitleTyping({
          of: title.of,
          x: (r.left + r.width / 2 - c.left) / zoom,
          y: (r.top + r.height / 2 - c.top) / zoom,
          text: title.el.textContent ?? "",
          size: getComputedStyle(title.el.querySelector("text") ?? title.el).fontSize,
        });
      };
      if (title.of === "plot") typeIn();
      else {
        const gap = `${titleKey(title.of)}TitleGap` as const;
        dragTitleGap(plotEl, e, title.of, options[gap], GRAPH_LIMITS[gap], zoom, (g) => set({ [gap]: g }), typeIn);
      }
      return true;
    },
    opened: (e) => {
      if (!plotEl || draw.tool !== "select") return;
      const drawnAxes = GRAPHS[type].axes(options, atValues);
      const place = settingsAt(plotEl, e, options, {
        horizontal: !!horizontal,
        hasAxes: !!(drawnAxes.x || drawnAxes.y),
        picked: selected.size > 0,
        lines: (options.refLines ?? []).map((l) => readRefLine(l, nodes)),
      });
      if (!place) return;
      if (place.refLine !== undefined) setRefLine(place.refLine);
      reveal(place.section, place.group);
    },
    erase: draw.erase,
    nudge: draw.nudge,
    drawn: draw.drawn,
    // With the text tool, a click places a text there, picked, its words to be typed; with
    // the pointer, a click on nothing clears the points and the drawing picked.
    missed: (e) => {
      const at = draw.tool === "text" && plotEl && valuesAt(plotEl, e.clientX, e.clientY);
      if (at) draw.placeText(at.x, at.y);
      else if (draw.tool === "select") {
        clearSelection();
        draw.choose(null);
      }
    },
    escape: () => {
      draw.choose(null);
      clearSelection();
    },
    // A right-click: a drawing's menu, a title's style, else the points', or Paste (a drawing).
    menu: (key, e) => {
      const d = draw.at(e);
      if (d !== undefined) return drawingMenu(draw.section, d);
      const title = titleUnder(e.target);
      if (!title) return key || selected.size ? openSelectionMenu(key) : void popupMenu([{ item: "Paste" }]);
      const k = titleStyleKey(title.of);
      void popupMenu(styleItems(options[k], (style) => set({ [k]: style })));
    },
  });

  // ── Drawing ──────────────────────────────────────────────────────────

  // The volcano's points are WebGL pixels, and with them the web view draws the whole sheet
  // at 100% and stretches it: zoomed in, once the gesture ends, they are drawn as shapes.
  const asShapes = family === "volcano" && settledZoom > 1;

  // Draws at the committed size. `Plotly.react` updates the chart in place, and an
  // explicit width and height make every draw a full, deterministic layout.
  React.useEffect(() => {
    const el = containerRef.current;
    if (!el || !hasData) return;
    let current = true;
    void loadPlotly().then(async () => {
      if (!current) return;
      const fig = figure();
      const titles = Object.fromEntries(
        (["x", "y", "y2"] as const).map((of) => {
          const axis = fig.layout[`${of === "y2" ? "yaxis2" : `${of}axis`}`] as
            { title?: { text?: string } } | undefined;
          return [titleKey(of), axis?.title?.text ?? ""];
        }),
      );
      setDrawnTitles((was) => (JSON.stringify(was) === JSON.stringify(titles) ? was : titles));
      const traces = asShapes ? vectorTraces(fig.data) : fig.data;
      // The selection ring, of the view only.
      const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent");
      fig.data = [...traces, ...selectionRing(traces, selected, accent)];
      // A graph of individual points picks them by dragging a rectangle, always: Plotly's
      // default turns a nearly vertical or horizontal drag into a band across the plot.
      // The others stay still.
      const keys = drawnKeys(traces);
      if (keys.size) Object.assign(fig.layout, { dragmode: "select", selectdirection: "d" });
      // A drawing tool in hand: Plotly draws its shape (a text is placed by a click).
      const mode = drawMode(draw.tool);
      if (mode !== undefined) Object.assign(fig.layout, { dragmode: mode, newshape: NEW_SHAPE });
      await drawFigure(el, fig, options, {
        displayModeBar: false,
        scrollZoom: false,
        doubleClick: false,
        edits: MOVABLE,
      });
      if (plottedRef.current !== el) plot.listen(el as PlotElement);
      plottedRef.current = el;
      if (!current) return;
      setDrawn(traces);
      setPlotEl(el as PlotElement);
      draw.measured(el as PlotElement);
      // A selected point that's no longer drawn (its row deleted…) leaves the selection.
      if ([...selected].some((key) => !keys.has(key)))
        setSelected(new Set([...selected].filter((key) => keys.has(key))));
      const resolved = drawnLayout(el);
      const around = aroundAxes(el);
      if (around) setMargins(around);
      setNewLineAt(middleOf(horizontal ? resolved?.xaxis : resolved?.yaxis) ?? 0);
    });
    return () => {
      current = false;
    };
  }, [...inputs, selected, asShapes, draw.tool]);

  // Frees Plotly's resources when the chart disappears (no data, or leaving the view).
  React.useEffect(() => {
    if (hasData) return;
    const el = plottedRef.current;
    plottedRef.current = null;
    if (el) void loadPlotly().then((Plotly) => Plotly.purge(el));
  }, [hasData]);
  React.useEffect(
    () => () => {
      const el = plottedRef.current;
      if (el) void loadPlotly().then((Plotly) => Plotly.purge(el));
    },
    [],
  );

  const box = drag ?? size;
  const m = margins ?? marginsFor(options); // until Plotly reports the real ones

  return (
    <WithInspector
      title={node.name}
      tags={[titleCase(GRAPHS[type].label)]}
      tools={hasData && draw.tools}
      node={node}
      settings={
        <FormatPanel
          graphId={node.id}
          drawnTitles={drawnTitles}
          newLineAt={newLineAt}
          refLine={refLine}
          setRefLine={setRefLine}
          nodes={nodes}
          tableId={node.parentId}
          allSeries={allSeries}
          sets={choosable}
          graphType={type}
          tableType={parent?.tableType}
          options={options}
          set={set}
          analyses={analyses}
          comparisons={comparisons}
          seriesNames={seriesNames}
          setSeriesStyle={setSeriesStyle}
          selection={
            firstStyle && {
              count: selected.size,
              style: firstStyle,
              styled: [...selected].some((key) => options.points?.[key]),
              set: (style) => styleSelected(selected, style),
              resize: (by) => resizeSelected(selected, by),
              reset: () => styleSelected(selected, null),
            }
          }
          drawings={draw.section}
          volcanoGroups={volcanoGroups}
          volcanoLeftOut={volcanoLeftOut}
          volcanoBelowZero={volcanoBelowZero}
          logLeftOut={logLeftOut}
          atValues={atValues}
          binsTooMany={binsTooMany}
          replicates={parent?.tableType === "xy" && Boolean(parent.data && isGrouped(parent.data))}
          summary={Boolean(parent?.data?.summary)}
          onFindGenes={findGenes}
          numericNames={dataset?.numeric.map((c) => c.name) ?? []}
          allNames={dataset?.columns.map((c) => c.name) ?? []}
          fitError={curveOutcome && "error" in curveOutcome ? curveOutcome.error : null}
          onNewAnalysis={(test, sets) => {
            if (!node.parentId) return;
            const forGraph = sets && { id: node.id, sets };
            if (test) startAnalysis(node.parentId, test, forGraph);
            else openSelector({ kind: "new-analysis", tableId: node.parentId, forGraph });
          }}
          canExport={hasData}
          onSave={(format, dpi) =>
            plottedRef.current && saveImage(graphDraw(plottedRef.current, size), "Graph", size, format, dpi, node.name)
          }
          onCopy={async (dpi) =>
            plottedRef.current !== null && copyImage(graphDraw(plottedRef.current, size), "Graph", size, dpi)
          }
        />
      }
    >
      {/* The desk scrolls; the zoom level stays in its corner, over it. */}
      <div className="relative min-h-0 flex-1">
        <div ref={canvasRef} className="absolute inset-0 overflow-auto bg-desk" style={{ clipPath: draw.deskClip }}>
          {hasData ? (
            <div className="flex min-h-full w-max min-w-full items-center justify-center p-12">
              {/* The sheet: exactly the exported image, white or checked (transparent). Zoomed, it
                  takes its zoomed size, so the view scrolls to every edge of it. */}
              <div
                ref={sheetRef}
                className="relative shrink-0"
                style={{ width: box.width * zoom, height: box.height * zoom }}
              >
                <div
                  data-drawing={draw.tool !== "select" || undefined}
                  className={cn(
                    "absolute top-0 left-0 shadow-sheet",
                    options.background === "transparent" ? "checkerboard" : "bg-white",
                  )}
                  style={{ ...box, transform: `scale(${zoom})`, transformOrigin: "0 0" }}
                >
                  {/* The plot, at the committed size; hidden while an axis is dragged. A click
                      that hit no point clears the selection; a right-click opens its menu. A
                      right press (or Control-click) never reaches Plotly: it would start a drag
                      and cover the window, a cover macOS never lifts after a context menu.
                      No className: Plotly keeps its own on this element (js-plotly-plot), which
                      React would wipe; hidden by its style. */}
                  <div
                    ref={containerRef}
                    style={{ ...size, visibility: drag ? "hidden" : undefined }}
                    {...plot.props}
                  />
                  {/* The title clicked, typed in place. */}
                  {titleTyping && (
                    <TitleField
                      typing={titleTyping}
                      style={options[titleStyleKey(titleTyping.of)]}
                      onStyle={(style) => set({ [titleStyleKey(titleTyping.of)]: style })}
                      onSettings={() =>
                        titleTyping.of === "plot" ? reveal("Title and font") : showAxis(AXIS_GROUPS[titleTyping.of])
                      }
                      done={(text) => {
                        setTitleTyping(null);
                        if (text === null || text === titleTyping.text) return;
                        const of = titleTyping.of;
                        set(of === "plot" ? { title: text } : withTitle(options, titleKey(of), text));
                      }}
                    />
                  )}
                  {/* A drawing's words, typed in place. */}
                  {!drag && draw.field}
                  {/* The drawing picked: its outline and handles, over the plot area and the axes' grab zones. */}
                  {!drag && draw.overlay && (
                    <svg
                      className="pointer-events-none absolute z-20 overflow-visible"
                      style={{ left: m.l, top: m.t }}
                      {...plot.props} // a press on a handle is the plot's
                    >
                      {draw.overlay}
                    </svg>
                  )}
                  {drag && (
                    <svg className="pointer-events-none absolute inset-0" width={drag.width} height={drag.height}>
                      <path
                        d={`M${m.l} ${m.t}V${drag.height - m.b}H${drag.width - m.r}`}
                        fill="none"
                        stroke={INK}
                        strokeWidth={1.5}
                      />
                    </svg>
                  )}
                  {/* Invisible grab zones on the axes: the cursor is the only hint. None with a drawing
                      tool in hand: a press there draws. */}
                  {draw.tool === "select" && (
                    <>
                      <div
                        onPointerDown={(e) => onResize(e, "x")}
                        onDoubleClick={() => showAxis("X axis")}
                        role="slider"
                        aria-label="Resize width"
                        title="Drag to resize, double-click for its settings"
                        className="absolute z-10 cursor-ew-resize rounded-full hover:bg-accent/10"
                        style={{ left: m.l, right: m.r, bottom: m.b - 7, height: 14 }}
                      />
                      <div
                        onPointerDown={(e) => onResize(e, "y")}
                        onDoubleClick={() => showAxis("Y axis")}
                        role="slider"
                        aria-label="Resize height"
                        title="Drag to resize, double-click for its settings"
                        className="absolute z-10 cursor-ns-resize rounded-full hover:bg-accent/10"
                        style={{ left: m.l - 7, width: 14, top: m.t, bottom: m.b }}
                      />
                    </>
                  )}
                  {/* Its size, under it and unscaled, live while an axis is dragged. */}
                  <p
                    className="absolute top-full right-0 left-0 mt-2 text-center text-small text-secondary tabular-nums"
                    style={{ transform: `scale(${1 / zoom})`, transformOrigin: "top" }}
                  >
                    {Math.round(box.width)} × {Math.round(box.height)} px
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex h-full items-center justify-center">
              <p className="text-regular text-secondary">
                {lack ?? "Enter numeric data in the source table to draw this graph."}
              </p>
            </div>
          )}
        </div>
        {hasData && draw.style}
        <ZoomPill zoom={zoom} reset={() => setZoom(1)} />
      </div>
    </WithInspector>
  );
}

/** The middle of an axis as drawn, rounded to 2 significant digits (its range is in log10
 *  on a log axis): where a new reference line goes. */
function middleOf(axis: DrawnAxis | undefined): number | undefined {
  const [a, b] = axis?.range ?? [];
  if (!Number.isFinite(a) || !Number.isFinite(b)) return undefined;
  const mid = axis!.type === "log" ? 10 ** ((a + b) / 2) : (a + b) / 2;
  return mid === 0 ? 0 : Number(mid.toPrecision(2));
}
