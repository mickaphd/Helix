// A figure: a page on the gray desk holding graphs of the project, each drawn as it exports
// and kept up to date (graph-tile.tsx), never edited here. A graph is placed by dropping it
// from the sidebar or with Add Graph… (Inspector). Graphs are picked as points are (a click,
// ⌘- or ⇧-click to add, a rectangle dragged over the page), then moved together by dragging
// them or with the arrow keys, resized by a corner (their proportions kept), each time drawn
// to the other graphs' and the page's edges and centers (`snapped`, `resized`); taken off
// with ⌫; opened with a double-click. Over them, what is drawn by hand on the page (panel
// letters, arrows…), with a graph's drawing bar and tools: a plot of drawings alone, its
// axes hidden and in px of the page (`drawingsLayout`), still but while a shape is drawn.
import * as React from "react";
import { WithInspector } from "../../components/inspector";
import { DROP_NODE, type DroppedNode } from "../../components/project-sidebar";
import { useProjectStore } from "../../store/use-project-store";
import {
  DEFAULT_GRAPH_OPTIONS,
  NODE_NAMES,
  PANEL_WIDTH,
  type Figure,
  type Panel,
  type ProjectNode,
} from "../../store/types";
import { paletteNamed } from "../../lib/palettes";
import { trackPointer } from "../../ui/pointer";
import { HandleDot, PickedBox } from "../../ui/picked";
import { GRAPHS } from "../graphs";
import { useSheetZoom } from "../graphs/plot/sheet";
import { ZoomPill } from "../graphs/plot/zoom-pill";
import { loadPlotly, type PlotElement } from "../graphs/plot/plotly";
import { listenDrawn } from "../graphs/plot/plot-events";
import { drawingsLayout, drawMode } from "../graphs/drawings/drawings";
import { useDrawings } from "../graphs/drawings/use-drawings";
import { copyImage, saveImage, type ExportFormat, type Resolution } from "../graphs/plot/graph-export";
import { pageDraw } from "./figure-export";
import { FigurePanel } from "./figure-panel";
import { GraphTile, Unshown } from "./graph-tile";
import {
  around,
  fitted,
  graphSize,
  MAGNET,
  meets,
  pageOf,
  placedAt,
  rectOf,
  resized,
  snapped,
  type Rect,
} from "./figure";

// Each corner, by its direction from the center.
const CORNERS = [
  { x: -1, y: -1 },
  { x: 1, y: -1 },
  { x: -1, y: 1 },
  { x: 1, y: 1 },
] as const;
type Guides = { x?: number; y?: number };
// The page's drawings take a new graph's text size and palette.
const { fontSize } = DEFAULT_GRAPH_OPTIONS;
const PALETTE = paletteNamed("okabe-ito")!;

export function FigureView({ node }: { node: ProjectNode }) {
  const { nodes, updateFigure, setActiveNode } = useProjectStore();
  const figure = node.figure!;
  const page = pageOf(figure);
  const set = (patch: Partial<Figure>) => updateFigure(node.id, { ...figure, ...patch });
  const setPanels = (panels: Panel[]) => set({ panels });
  // The graphs picked, by their place in the list (never saved).
  const [picked, setPicked] = React.useState<ReadonlySet<number>>(new Set());
  // Graphs being moved or resized: where each stands now, and the lines they line up on;
  // the rectangle dragged over the page to pick graphs.
  const [moving, setMoving] = React.useState<{ rects: Record<number, Rect>; guides: Guides } | null>(null);
  const [band, setBand] = React.useState<Rect | null>(null);
  const canvasRef = React.useRef<HTMLDivElement>(null);
  const sheetRef = React.useRef<HTMLDivElement>(null);
  const { zoom, setZoom } = useSheetZoom(canvasRef, sheetRef);
  // The plot of the page's drawings, once Plotly has drawn it.
  const layerRef = React.useRef<HTMLDivElement>(null);
  // Each graph drawn on the page, by its place in the list: what an export draws.
  const tiles = React.useRef(new Map<number, HTMLDivElement>());
  const [layer, setLayer] = React.useState<PlotElement | null>(null);
  const drawings = figure.drawings ?? [];
  const draw = useDrawings({
    nodeId: node.id,
    drawings,
    save: (drawings) => set({ drawings }),
    el: layer,
    log: { x: false, y: false },
    fontSize,
    palette: PALETTE,
    scale: 1 / zoom,
  });
  const drawing = typeof drawMode(draw.tool) === "string"; // a shape, which Plotly draws
  const onDrawn = React.useEffectEvent(draw.drawn);
  React.useEffect(() => {
    const el = layerRef.current;
    if (!el) return;
    let current = true;
    void loadPlotly().then(async (Plotly) => {
      if (!current) return;
      const config = { staticPlot: !drawing, displayModeBar: false, doubleClick: false, scrollZoom: false };
      await Plotly.react(el, [], drawingsLayout(page, drawings, fontSize, draw.tool), config);
      if (!current) return;
      listenDrawn(el as PlotElement, onDrawn);
      setLayer(el as PlotElement);
      draw.measured(el as PlotElement);
    });
    return () => {
      current = false;
    };
  }, [figure.drawings, page.width, page.height, draw.tool]);
  React.useEffect(() => {
    const el = layerRef.current;
    return () => void (el && loadPlotly().then((Plotly) => Plotly.purge(el)));
  }, []);
  // The whole page in sight when it opens (never larger than its size), within the desk's
  // margins: 48 px, 72 above (room for the drawing bar).
  React.useLayoutEffect(() => {
    const desk = canvasRef.current;
    if (desk) setZoom(Math.min(1, (desk.clientWidth - 96) / page.width, (desk.clientHeight - 120) / page.height));
  }, [figure.landscape]);

  const rects = figure.panels.map((p) => rectOf(p, nodes[p.graph]));
  const chosen = [...picked].filter((k) => rects[k]);
  const placed = (to: Record<number, Rect>) =>
    setPanels(
      figure.panels.map((p, i) =>
        to[i] ? { ...p, x: Math.round(to[i].x), y: Math.round(to[i].y), width: Math.round(to[i].width) } : p,
      ),
    );
  const add = (graph: ProjectNode, at = { x: page.width / 2, y: page.height / 2 }) => {
    setPanels([...figure.panels, placedAt(graph, at, figure)]);
    setPicked(new Set([figure.panels.length]));
  };
  const remove = (ks: number[]) => {
    setPanels(figure.panels.filter((_, i) => !ks.includes(i)));
    setPicked(new Set());
  };
  // A graph picked (with ⌘ or ⇧: added, or let go if it was); the arrow keys move them then.
  const pick = (k: number, add: boolean) => {
    setPicked((s) => {
      if (!add) return new Set([k]);
      const next = new Set(s);
      if (!next.delete(k)) next.add(k);
      return next;
    });
    canvasRef.current?.focus();
  };
  const onPage = (e: { clientX: number; clientY: number }) => {
    const r = sheetRef.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / zoom, y: (e.clientY - r.top) / zoom };
  };

  // A drag of graphs `ks` (or of a corner of what surrounds them): they follow the pointer
  // together, and are kept on release.
  const drag = (e: React.MouseEvent, ks: number[], corner?: (typeof CORNERS)[number]) => {
    const start = { x: e.clientX, y: e.clientY };
    const from = Object.fromEntries(ks.map((k) => [k, rects[k]]));
    const box = around(ks.map((k) => rects[k]));
    const others = rects.filter((_, i) => !ks.includes(i));
    // The width each graph may take, for what surrounds them.
    const limits = {
      min: box.width * Math.max(...ks.map((k) => PANEL_WIDTH.min / rects[k].width)),
      max: box.width * Math.min(...ks.map((k) => PANEL_WIDTH.max / rects[k].width)),
    };
    let to: Record<number, Rect> | null = null;
    trackPointer(
      (ev) => {
        const dx = (ev.clientX - start.x) / zoom;
        const dy = (ev.clientY - start.y) / zoom;
        let next = box;
        let guides: Guides;
        if (corner) ({ rect: next, guides } = resized(box, corner, dx, others, page, MAGNET / zoom, limits));
        else {
          const at = snapped({ ...box, x: box.x + dx, y: box.y + dy }, others, page, MAGNET / zoom);
          next = { ...box, x: at.x, y: at.y };
          guides = at.guides;
        }
        to = fitted(from, box, next);
        setMoving({ rects: to, guides });
      },
      (cancelled) => {
        setMoving(null);
        if (to && !cancelled) placed(to);
      },
    );
  };

  // A press on a graph picks it (⌘ or ⇧: adds it or lets it go) and drags what is picked.
  const pressGraph = (e: React.MouseEvent, k: number) => {
    if (e.button !== 0) return;
    // A double-click opens it (not one on a drawing over it: that press is the drawing's).
    if (e.detail === 2) return setActiveNode(figure.panels[k].graph);
    draw.choose(null);
    e.preventDefault();
    e.stopPropagation();
    canvasRef.current?.focus();
    if (e.metaKey || e.shiftKey) return pick(k, true);
    const ks = picked.has(k) ? chosen : [k];
    setPicked(new Set(ks));
    drag(e, ks);
  };
  // A press on the page drags a rectangle picking the graphs it meets (⌘ or ⇧: adding them);
  // a click lets them all go.
  const pressPage = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation(); // the desk's own lets go of everything
    if (draw.tool !== "select") return; // a shape being drawn: Plotly's
    e.preventDefault();
    draw.choose(null);
    canvasRef.current?.focus();
    const kept = e.metaKey || e.shiftKey ? chosen : [];
    const start = onPage(e);
    setPicked(new Set(kept));
    trackPointer(
      (ev) => {
        const at = onPage(ev);
        const r = {
          x: Math.min(start.x, at.x),
          y: Math.min(start.y, at.y),
          width: Math.abs(at.x - start.x),
          height: Math.abs(at.y - start.y),
        };
        setBand(r);
        setPicked(new Set([...kept, ...rects.flatMap((g, i) => (meets(g, r) ? [i] : []))]));
      },
      () => setBand(null),
    );
  };

  // With the pointer in hand, a press on a drawing is its own (moved, resized, picked, its
  // words asked for); with the text tool, a press places a text. Before the graphs' own.
  const pressDrawing = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    const at = onPage(e);
    if (!draw.press(e) && !draw.placeText(at.x, at.y)) return;
    e.preventDefault();
    e.stopPropagation();
    setPicked(new Set());
    canvasRef.current?.focus();
  };

  // The arrow keys move the drawing or the graphs picked by a px (⇧: 10), ⌫ takes them off,
  // Escape lets them go (and puts the pointer in hand).
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const by = e.shiftKey ? 10 : 1;
    const step = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] }[e.key];
    const some = chosen.length > 0;
    if (step) {
      if (draw.nudge(step[0], step[1])) return e.preventDefault();
      if (!some) return;
      placed(
        Object.fromEntries(chosen.map((k) => [k, { ...rects[k], x: rects[k].x + step[0], y: rects[k].y + step[1] }])),
      );
    } else if (e.key === "Backspace" || e.key === "Delete") {
      if (!draw.erase() && some) remove(chosen);
    } else if (e.key === "Escape") {
      draw.choose(null);
      setPicked(new Set());
    } else return;
    e.preventDefault();
  };

  // A graph dropped from the sidebar is placed where it was dropped.
  React.useEffect(() => {
    const el = sheetRef.current;
    if (!el) return;
    const onDrop = (e: Event) => {
      const { id, x, y } = (e as DroppedNode).detail;
      if (nodes[id]?.type === "graph") add(nodes[id], onPage({ clientX: x, clientY: y }));
    };
    el.addEventListener(DROP_NODE, onDrop);
    return () => el.removeEventListener(DROP_NODE, onDrop);
  });

  // The page as an image: its graphs as drawn, at their places, and its drawings.
  const pageImage = () =>
    pageDraw(
      page,
      [...tiles.current].flatMap(([k, el]) =>
        rects[k] ? [{ el, size: graphSize(nodes[figure.panels[k].graph]), at: rects[k] }] : [],
      ),
      layer,
    );
  const shown = (k: number) => moving?.rects[k] ?? rects[k];
  const box = chosen.length ? around(chosen.map(shown)) : null;
  const px = 1 / zoom; // a px of the screen, on the page

  return (
    <WithInspector
      title={node.name}
      tags={[NODE_NAMES.figure]}
      node={node}
      settings={
        <FigurePanel
          figure={figure}
          set={set}
          picked={picked}
          pick={pick}
          add={(g) => add(g)}
          remove={remove}
          drawings={draw.section}
          onSave={(format: ExportFormat, dpi: Resolution) =>
            saveImage(pageImage(), "Figure", page, format, dpi, node.name)
          }
          onCopy={(dpi: Resolution) => copyImage(pageImage(), "Figure", page, dpi)}
        />
      }
    >
      <div className="relative min-h-0 flex-1">
        <div
          ref={canvasRef}
          tabIndex={-1}
          onKeyDown={onKeyDown}
          onMouseDown={() => {
            setPicked(new Set());
            draw.choose(null);
          }}
          className="absolute inset-0 overflow-auto bg-desk outline-none"
        >
          <div className="flex min-h-full w-max min-w-full items-center justify-center px-12 pt-18 pb-12">
            {/* The page, zoomed: it takes its zoomed size, so the view scrolls to every edge. */}
            <div
              ref={sheetRef}
              data-drop
              className="relative shrink-0"
              style={{ width: page.width * zoom, height: page.height * zoom }}
            >
              <div
                className="absolute top-0 left-0 bg-white shadow-sheet"
                style={{ ...page, transform: `scale(${zoom})`, transformOrigin: "0 0" }}
                onMouseDownCapture={pressDrawing}
                onMouseDown={pressPage}
              >
                {figure.panels.map((p, k) => {
                  const r = shown(k);
                  const graph = nodes[p.graph];
                  return (
                    <div
                      key={k}
                      className="absolute overflow-hidden"
                      style={{ left: r.x, top: r.y, width: r.width, height: r.height }}
                      onMouseDown={(e) => pressGraph(e, k)}
                    >
                      {graph?.graphType && Object.hasOwn(GRAPHS, graph.graphType) ? (
                        <GraphTile
                          node={graph}
                          nodes={nodes}
                          scale={r.width / graphSize(graph).width}
                          plotRef={(el) => (el ? tiles.current.set(k, el) : tiles.current.delete(k))}
                        />
                      ) : (
                        <Unshown text="It was made with a newer version of Helix." />
                      )}
                    </div>
                  );
                })}
                {/* The drawings, over the graphs: no pointer (the page's presses find them)
                    but while a shape is drawn. No className: Plotly keeps its own here. */}
                <div
                  ref={layerRef}
                  style={{ position: "absolute", inset: 0, pointerEvents: drawing ? undefined : "none" }}
                />
                {/* The graphs picked and the corners of what surrounds them, the lines moved
                    graphs line up on, the rectangle picking graphs. */}
                <svg
                  className="pointer-events-none absolute inset-0 overflow-visible text-accent"
                  width={page.width}
                  height={page.height}
                >
                  {moving?.guides.x !== undefined && (
                    <line
                      x1={moving.guides.x}
                      x2={moving.guides.x}
                      y2={page.height}
                      stroke="currentColor"
                      strokeWidth={px}
                    />
                  )}
                  {moving?.guides.y !== undefined && (
                    <line
                      y1={moving.guides.y}
                      y2={moving.guides.y}
                      x2={page.width}
                      stroke="currentColor"
                      strokeWidth={px}
                    />
                  )}
                  {chosen.map((k) => {
                    const r = shown(k);
                    return <PickedBox key={k} x0={r.x} y0={r.y} x1={r.x + r.width} y1={r.y + r.height} scale={px} />;
                  })}
                  {box &&
                    CORNERS.map((c) => (
                      <HandleDot
                        key={`${c.x}${c.y}`}
                        x={box.x + (c.x > 0 ? box.width : 0)}
                        y={box.y + (c.y > 0 ? box.height : 0)}
                        scale={px}
                        className="pointer-events-auto"
                        cursor={c.x === c.y ? "nwse-resize" : "nesw-resize"}
                        onMouseDown={(e) => {
                          if (e.button !== 0) return;
                          e.preventDefault();
                          e.stopPropagation();
                          drag(e, chosen, c);
                        }}
                      />
                    ))}
                  {draw.overlay}
                  {band && (
                    <rect {...band} fill="currentColor" fillOpacity={0.08} stroke="currentColor" strokeWidth={px} />
                  )}
                </svg>
              </div>
              {/* Unzoomed, over the empty page. */}
              {!figure.panels.length && (
                <p className="pointer-events-none absolute inset-0 flex items-center justify-center p-12 text-center text-regular text-secondary">
                  Drag graphs here from the sidebar, or choose Add Graph… in the Inspector.
                </p>
              )}
            </div>
          </div>
        </div>
        {/* The drawing bar, over the desk above the page. */}
        {draw.bar}
        <ZoomPill zoom={zoom} reset={() => setZoom(1)} />
      </div>
    </WithInspector>
  );
}
