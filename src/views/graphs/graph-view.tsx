// Host for a graph node: reads the parent table (lib/dataset.ts), draws the chart
// with Plotly on a sheet (exactly the exported image), and shows the Format panel. It
// assembles; each concern lives apart: what it draws of its table (use-graph-data.ts),
// what the user does on the plot (plot/plot-events.ts), the sheet's zoom and its size
// dragged by an axis (plot/sheet.ts), Plotly itself (plot/plotly.ts), what the table's
// analyses draw on it (overlays/), what is drawn by hand (drawings/).
import * as React from "react";
import { useFound } from "../../store/use-search";
import { cn } from "../../ui/controls";
import { WithInspector } from "../../components/inspector";
import {
  clamp,
  DEFAULT_GRAPH_OPTIONS,
  GRAPH_LIMITS,
  SAME_AS_FILL,
  type GraphOptions,
  type Drawing,
  type PointStyle,
  type ProjectNode,
  type SeriesStyle,
} from "../../store/types";
import type { LinearRegressionParams, LogisticRegressionParams, NonlinearRegressionParams } from "../../stats/types";
import { useProjectStore } from "../../store/use-project-store";
import { isGrouped, splitXY } from "../../lib/dataset";
import { paletteOf } from "../../lib/palettes";
import { useAnalysis } from "../analyses/use-analysis";
import { addToLayout, GRAPHS, hasValueAxis, settingsAxis } from ".";
import { addFittedCurves, addLogisticCurve } from "./overlays/fitted-curve";
import { FormatPanel } from "./panel/format-panel";
import { copyGraphImage, saveGraphImage } from "./plot/graph-export";
import { fitLabels, marginsFor, onAxis, refLineParts, withTitle } from "./plot/layouts";
import { INK, paintOf } from "./plot/paint";
import { MOVABLE } from "./plot/texts";
import { pointsOverAxes, withCaps } from "./plot/traces";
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
import { usePlotEvents } from "./plot/plot-events";
import {
  addDrawings,
  drawingIndex,
  drawingOf,
  drawingsShown,
  drawMode,
  newText,
  NEW_SHAPE,
  type DrawTool,
} from "./drawings/drawings";
import { DrawingBar, DrawingStyle } from "./drawings/drawing-bar";
import { textSizes, useDrawingEdit } from "./drawings/drawing-edit";
import { dragTitleGap, useAxisResize, useSheetZoom, type Size } from "./plot/sheet";
import { TitleField, type TitleTyping } from "./plot/title-field";
import { addRegression } from "./overlays/regression-overlay";
import { addSignificance, deriveComparisons, GROUPED_STARS, starsFit } from "./overlays/significance-overlay";
import { bracketAt, dragBracket } from "./overlays/bracket-drag";
import { drawnKeys, drawnStyle, picked, pointLabels, resizePoints, selectionRing, stylePoints } from "./plot/selection";
import { chooseSelectionStyle } from "./panel/style-menus";
import { genesNamed } from "./types/volcano";
import { placed, titleCase } from "../../lib/format";
import { useGraphData } from "./use-graph-data";

// WebGL's resolution, which Plotly takes up to 4.
const GL_RATIO = { min: 1, max: 4 };
type Margins = { l: number; r: number; t: number; b: number };

export function GraphView({ node }: { node: ProjectNode }) {
  const { nodes, updateGraph, openSelector } = useProjectStore();
  const type = node.graphType!;
  const family = GRAPHS[type].family;
  const parent = node.parentId ? nodes[node.parentId] : undefined;
  const data = parent?.data;
  // Merged over the defaults, so options added after a file was saved have a value.
  const options = { ...DEFAULT_GRAPH_OPTIONS, ...node.graphOptions };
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
  // The drawing bar's tool in hand: the pointer, or a kind to draw; the drawing chosen, by
  // its place in the list (never saved, as the points picked).
  const [tool, setTool] = React.useState<DrawTool>("select");
  const [chosen, setChosen] = React.useState<number | null>(null);
  // A search result found here: its drawing picked.
  useFound(node.id, (target) => {
    if (!("drawing" in target)) return;
    setTool("select");
    setChosen(target.drawing);
  });
  // Asks the style bar for the picked drawing's words (a text just placed, a double-click).
  const [typing, setTyping] = React.useState(0);
  // The settings of an axis title as drawn: horizontal bars keep their value axis's in y.
  const titleKey = (of: "x" | "y" | "y2") => (of === "y2" ? "y2" : settingsAxis(type, of));
  // The title being typed in place, if one is.
  const [titleTyping, setTitleTyping] = React.useState<TitleTyping | null>(null);
  // Each axis's title as drawn (by its settings key), so Text shows a title given by default.
  const [drawnTitles, setDrawnTitles] = React.useState<Partial<Record<"x" | "y" | "y2", string>>>({});
  // The element Plotly last drew the graph into, once it has.
  const [plotEl, setPlotEl] = React.useState<PlotElement | null>(null);
  // The drawings' texts as Plotly last drew them: their outline's size.
  const [sizes, setSizes] = React.useState<ReturnType<typeof textSizes>>({});
  const drawings = options.drawings ?? [];
  const chosenDrawing = chosen === null ? undefined : drawings[chosen];
  const changeDrawing = (k: number, patch: Partial<Drawing>) =>
    set({ drawings: drawings.map((d, i) => (i === k ? { ...d, ...patch } : d)) });
  const deleteChosen = () => {
    if (chosen === null || !drawings[chosen]) return;
    set({ drawings: drawings.filter((_, i) => i !== chosen) });
    setChosen(null);
  };
  const clearSelection = () => setSelected((s) => (s.size ? new Set() : s));
  const styleSelected = (keys: ReadonlySet<string>, style: PointStyle | null) =>
    set({ points: stylePoints(options.points, keys, style) });

  const containerRef = React.useRef<HTMLDivElement>(null);
  const plottedRef = React.useRef<HTMLDivElement | null>(null);
  const canvasRef = React.useRef<HTMLDivElement>(null);
  const startAnalysis = useStartAnalysis();
  const sheetRef = React.useRef<HTMLDivElement>(null);
  // The view's zoom; the saved size, and a live preview while dragging an axis (sheet.ts).
  const { zoom, setZoom, settled: settledZoom } = useSheetZoom(canvasRef, sheetRef);
  const size: Size = { width: options.width, height: options.height };
  const { drag, onResize } = useAxisResize(size, zoom, set);
  // The space around the axes as Plotly drew them, which grows for long labels (and
  // holds survival's number at risk) and places the resize grab zones on the real axes.
  const [margins, setMargins] = React.useState<Margins | null>(null);
  const [newLineAt, setNewLineAt] = React.useState(0);

  // What it draws of its table.
  const {
    dataset,
    columns,
    volcanoGroups,
    volcanoColumns,
    volcanoLeftOut,
    choosable,
    shownSets,
    allSeries,
    seriesNames,
    buildOptions,
    atValues,
    horizontal,
    axes,
    scaled,
    logDrawn,

    logLeftOut,
    binsTooMany,
    volcanoBelowZero,
    lack,
    hasData,
  } = useGraphData(type, options, parent);
  // Drawings picked, moved and resized with the pointer in hand.
  const edit = useDrawingEdit({
    el: plotEl,
    drawings,
    chosen,
    setChosen,
    commit: (moved) => set({ drawings: moved }),
    editText: () => setTyping((n) => n + 1),
    log: logDrawn,
    fontSize: options.fontSize,
    sizes,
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

  // What the user does on the plot: points picked by click or drag, texts moved and shapes
  // drawn by hand, a click on nothing, Escape, a right-click (plot-events.ts says how
  // Plotly reports them).
  const plot = usePlotEvents({
    // A point is picked with the pointer in hand only.
    click: (key, add) => {
      if (tool !== "select") return false;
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
    // of a significance bracket moves it up or down; a click on a title types it in place,
    // a drag of an axis title moves it from its axis or to it.
    press: (e) => {
      if (tool !== "select") return false;
      if (edit.press(e)) return true;
      const bracket = plotEl && bracketAt(plotEl, e.clientX, e.clientY);
      if (bracket) {
        const shifts = options.sigShifts ?? {};
        dragBracket(plotEl, e, bracket, (d) =>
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
          width: Math.max(Math.max(r.width, r.height) / zoom + 40, 240), // room to type more
          text: title.el.textContent ?? "",
        });
      };
      if (title.of === "plot") typeIn();
      else {
        const gap = `${titleKey(title.of)}TitleGap` as const;
        dragTitleGap(plotEl, e, title.of, options[gap], GRAPH_LIMITS[gap], zoom, (g) => set({ [gap]: g }), typeIn);
      }
      return true;
    },
    erase: deleteChosen,
    // A shape drawn by hand becomes a drawing, and the pointer is in hand again.
    drawn: (shape) => {
      const drawing = drawingOf(tool, shape);
      if (drawing) set({ drawings: [...drawings, drawing] });
      setTool("select");
    },
    // With the text tool, a click places a text there, picked, its words to be typed; with
    // the pointer, a click on nothing clears the points and the drawing picked.
    missed: (e) => {
      const at = tool === "text" && plotEl && valuesAt(plotEl, e.clientX, e.clientY);
      if (at) {
        set({ drawings: [...drawings, newText(at.x, at.y)] });
        setChosen(drawings.length);
        setTyping((n) => n + 1);
        setTool("select");
      } else if (tool === "select") {
        clearSelection();
        setChosen(null);
      }
    },
    escape: () => {
      setTool("select");
      setChosen(null);
      clearSelection();
    },
    menu: openSelectionMenu,
  });

  // ── Overlays from the table's analyses ───────────────────────────────

  const analyses = Object.values(nodes).filter((n) => n.type === "analysis" && n.parentId === node.parentId);
  // Significance brackets read the chosen analysis's own result (the one its view shows).
  const sigAnalysis = options.sigAnalysisId ? nodes[options.sigAnalysisId] : undefined;
  const stars = family === "column" || GROUPED_STARS.has(type);
  const sigOutcome = useAnalysis(stars ? sigAnalysis?.analysisType : undefined, data, sigAnalysis?.analysisParams);
  // None while its analysis runs (its stars come once R answers); none from an analysis
  // of other data sets than those the graph shows (`starsFit`).
  const sigFits = sigAnalysis !== undefined && starsFit(sigAnalysis, choosable, shownSets ?? choosable);
  const comparisons = React.useMemo(
    () => (!sigFits ? [] : sigAnalysis && !sigOutcome ? null : deriveComparisons(sigOutcome)),
    [sigFits, sigAnalysis, sigOutcome],
  );
  // An XY scatter draws a regression of its table: a linear one's line and band it computes
  // itself; a nonlinear or logistic one's curve, from its result.
  const regNode = options.regAnalysisId ? nodes[options.regAnalysisId] : undefined;
  const regParams = regNode?.analysisParams as LinearRegressionParams | undefined;
  const curveParams =
    regNode?.analysisType === "nonlinear-regression"
      ? (regNode.analysisParams as NonlinearRegressionParams)
      : undefined;
  const logistic = regNode?.analysisType === "logistic-regression";
  const curveOutcome = useAnalysis(
    type === "xy-scatter" && (curveParams || logistic) ? regNode!.analysisType : undefined,
    data,
    regNode?.analysisParams,
  );
  const curveFit = curveOutcome && !("error" in curveOutcome) ? curveOutcome : null;

  // ── Drawing ──────────────────────────────────────────────────────────

  // The volcano's points are WebGL pixels, not shapes: once a zoom gesture ends, they are
  // redrawn at the screen's resolution times the zoom (Plotly allows up to 4), so they stay sharp.
  const glRatio = family === "volcano" ? clamp(Math.ceil(devicePixelRatio * settledZoom * 2) / 2, GL_RATIO) : 2;

  // Draws at the committed size. `Plotly.react` updates the chart in place, and an
  // explicit width and height make every draw a full, deterministic layout.
  React.useEffect(() => {
    const el = containerRef.current;
    if (!el || !hasData) return;
    let current = true;
    void loadPlotly().then(async (Plotly) => {
      if (!current) return;
      const paint = paintOf(options, allSeries.length, allSeries);
      const fig = GRAPHS[type].build(volcanoColumns, buildOptions, paint, dataset?.titles);
      fig.data = withCaps(fig.data, options);
      const titles = Object.fromEntries(
        (["x", "y", "y2"] as const).map((of) => {
          const axis = fig.layout[`${of === "y2" ? "yaxis2" : `${of}axis`}`] as
            { title?: { text?: string } } | undefined;
          return [titleKey(of), axis?.title?.text ?? ""];
        }),
      );
      setDrawnTitles((was) => (JSON.stringify(was) === JSON.stringify(titles) ? was : titles));
      if (stars && options.sigAnalysisId)
        addSignificance(fig, columns, type, options, comparisons ?? [], dataset?.titles);
      if (type === "xy-scatter" && curveParams) {
        const { x, ys } = splitXY(columns);
        const fitted = curveParams.ys ?? [curveParams.y ?? ys[0]?.name ?? ""];
        if (curveFit && x && options.regShowLine)
          addFittedCurves(fig, x, fitted, ys, curveParams.model, curveFit, options.regShowEquation, options, paint);
      } else if (type === "xy-scatter" && logistic) {
        const { x, ys } = splitXY(columns);
        const y = ys.find((s) => s.name === (regNode.analysisParams as LogisticRegressionParams)?.y) ?? ys[0];
        if (curveFit && x && y && options.regShowLine)
          addLogisticCurve(fig, x, y, ys, curveFit, options.regShowEquation, options, paint);
      } else if (type === "xy-scatter" && regNode) addRegression(fig, columns, options, regParams, paint);
      pointsOverAxes(fig);
      // The points' names are part of the figure (the volcano places its own, among the
      // genes it names); the selection ring only of the view.
      const labels =
        family === "volcano"
          ? []
          : pointLabels(fig.data, options.points, dataset?.titles, options.fontSize).map((label) => ({
              ...label,
              // A text sits at the log10 of its place on a log axis.
              x: scaled.x ? onAxis(label.x, options.xScale) : label.x,
              y:
                label.yref === "y2"
                  ? onAxis(label.y, options.y2Scale)
                  : scaled.y
                    ? onAxis(label.y, options.yScale)
                    : label.y,
            }));
      addToLayout(fig, { annotations: labels });
      if (hasValueAxis(family) && options.refLines?.length) addToLayout(fig, refLineParts(options, !!horizontal));
      // What was drawn by hand, over everything else, on a graph with axes.
      if (axes.x || axes.y) addDrawings(fig, options, logDrawn);
      const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent");
      const ring = selectionRing(fig.data, selected, accent);
      // A graph of individual points picks them by dragging a rectangle, always: Plotly's
      // default turns a nearly vertical or horizontal drag into a band across the plot.
      // The others stay still.
      const keys = drawnKeys(fig.data);
      if (keys.size) Object.assign(fig.layout, { dragmode: "select", selectdirection: "d" });
      // A drawing tool in hand: Plotly draws its shape (a text is placed by a click).
      const mode = drawMode(tool);
      if (mode !== undefined) Object.assign(fig.layout, { dragmode: mode, newshape: NEW_SHAPE });
      await Plotly.react(
        el,
        [...fig.data, ...ring],
        { ...fig.layout, ...size },
        { displayModeBar: false, scrollZoom: false, doubleClick: false, plotGlPixelRatio: glRatio, edits: MOVABLE },
      );
      // Labels that would overlap, on any axis, are spaced; the drawings, drawn hidden so
      // they never widen an axis, are shown, the axes kept as Plotly ranged them. One more
      // relayout, before the screen is painted.
      const drawnNow = drawnLayout(el) ?? {};
      const after = {
        ...fitLabels(fig.layout, drawnNow, options.fontSize),
        ...drawingsShown((el as PlotElement).layout, { x: drawnNow.xaxis?.range, y: drawnNow.yaxis?.range }),
      };
      if (Object.keys(after).length) await Plotly.relayout(el, after);
      if (plottedRef.current !== el) plot.listen(el as PlotElement);
      plottedRef.current = el;
      if (!current) return;
      setDrawn(fig.data);
      setPlotEl(el as PlotElement);
      setSizes(textSizes(el as PlotElement, drawings));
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
  }, [
    type,
    hasData,
    volcanoColumns,
    node.graphOptions,
    comparisons,
    regParams,
    curveParams,
    curveFit,
    allSeries.join("\n"),
    selected,
    glRatio,
    tool,
  ]);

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
      node={node}
      settings={
        <FormatPanel
          graphId={node.id}
          drawnTitles={drawnTitles}
          newLineAt={newLineAt}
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
            plottedRef.current && saveGraphImage(plottedRef.current, size, format, dpi, node.name)
          }
          onCopy={(dpi) => plottedRef.current && copyGraphImage(plottedRef.current, size, dpi)}
        />
      }
    >
      {/* The desk scrolls; the zoom level stays in its corner, over it. */}
      <div className="relative min-h-0 flex-1">
        <div ref={canvasRef} className="absolute inset-0 overflow-auto bg-desk">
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
                      fontSize={options.fontSize + (titleTyping.of === "plot" ? 3 : 0)}
                      done={(text) => {
                        setTitleTyping(null);
                        if (text === null || text === titleTyping.text) return;
                        const of = titleTyping.of;
                        set(of === "plot" ? { title: text } : withTitle(options, titleKey(of), text));
                      }}
                    />
                  )}
                  {/* The drawing picked: its outline and handles, over the plot area. */}
                  {!drag && edit.overlay && (
                    <svg className="pointer-events-none absolute overflow-visible" style={{ left: m.l, top: m.t }}>
                      {edit.overlay}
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
                  {/* Invisible grab zones on the axes: the cursor is the only hint. */}
                  <div
                    onPointerDown={(e) => onResize(e, "x")}
                    role="slider"
                    aria-label="Resize width"
                    title="Drag the X axis to resize"
                    className="absolute z-10 cursor-ew-resize rounded-full hover:bg-accent/10"
                    style={{ left: m.l, right: m.r, bottom: m.b - 7, height: 14 }}
                  />
                  <div
                    onPointerDown={(e) => onResize(e, "y")}
                    role="slider"
                    aria-label="Resize height"
                    title="Drag the Y axis to resize"
                    className="absolute z-10 cursor-ns-resize rounded-full hover:bg-accent/10"
                    style={{ left: m.l - 7, width: 14, top: m.t, bottom: m.b }}
                  />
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
        {/* The drawing bar, over the desk above the graph, on a graph with axes. */}
        {hasData && (axes.x || axes.y) && (
          <div className="absolute top-3 left-1/2 z-20 flex -translate-x-1/2 flex-col items-center gap-2">
            <DrawingBar tool={tool} onTool={setTool} />
            {chosenDrawing && (
              <DrawingStyle
                drawing={chosenDrawing}
                palette={paletteOf(options)}
                fontSize={options.fontSize}
                onChange={(patch) => changeDrawing(chosen!, patch)}
                typing={typing}
                onDelete={deleteChosen}
              />
            )}
          </div>
        )}
        {zoom !== 1 && (
          <button
            type="button"
            onClick={() => setZoom(1)}
            title="Reset zoom to 100%"
            className="absolute right-3 bottom-3 z-20 rounded-full bg-black/70 px-2.5 py-1 text-small text-white hover:bg-black/80"
          >
            {Math.round(zoom * 100)}%
          </button>
        )}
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
