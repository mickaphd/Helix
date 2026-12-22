// A figure: a page on the gray desk holding graphs of the project, each drawn as it exports
// and kept up to date (graph-tile.tsx), never edited here, and images of the disk (images.ts).
// A graph is placed by dropping it from the sidebar or with Add Graph… (Inspector), an image
// by dropping it from the Finder or with Add Image…. All on the page is picked as points are (a click,
// ⌘- or ⇧-click to add, a rectangle dragged over the page), then moved together by dragging
// them or with the arrow keys, resized by a corner (their proportions kept), each time drawn
// to the other graphs' and the page's edges and centers (`snapped`, `resized`); taken off
// with ⌫; opened with a double-click. Over them, what is drawn by hand on the page (panel
// letters, arrows…), with a graph's drawing tools: a plot of drawings alone, its
// axes hidden and in px of the page (`drawingsLayout`), still but while a shape is drawn. They
// are picked, moved and resized with the graphs; one alone has its own handles and style.
import { keepPlace, placeOf } from "../../store/places";
import * as React from "react";
import { WithInspector } from "../../components/inspector";
import { DROP_NODE, type DroppedNode } from "../../components/project-sidebar";
import { useOutline, useProjectStore } from "../../store/use-project-store";
import {
  DEFAULT_GRAPH_OPTIONS,
  DRAWING_FONT_SIZE,
  IMAGE_TYPES,
  NODE_NAMES,
  PANEL_WIDTH,
  type Drawing,
  type Figure,
  type Panel,
  type ProjectNode,
} from "../../store/types";
import { paletteNamed } from "../../lib/palettes";
import { DRAG, straight, trackPointer } from "../../ui/pointer";
import { CORNERS, GuideLines, HandleDot, PickedBox, resizeCursor, type Corner } from "../../ui/picked";
import { GRAPHS } from "../graphs";
import { useSheetZoom } from "../graphs/plot/sheet";
import { ZoomPill } from "../graphs/plot/zoom-pill";
import { lifted, loadPlotly, type PlotElement } from "../graphs/plot/plotly";
import { listenDrawn } from "../graphs/plot/plot-events";
import { drawingName, drawingsLayout, drawMode } from "../graphs/drawings/drawings";
import { useDrawingClipboard } from "../graphs/drawings/drawing-clipboard";
import { useDrawings } from "../graphs/drawings/use-drawings";
import { copyImage, saveImage, type ExportFormat, type Resolution } from "../graphs/plot/graph-export";
import { pageDraw, type Tile } from "./figure-export";
import { DROP_IMAGES, imageAt, imageName, locate, useImages, type DroppedImages } from "./images";
import { alert, chooseImages, popupMenu } from "../../native";
import { separator } from "../../menus";
import { chooseGraph, graphsByTable } from "../graphs/graph-menu";
import { drawingMenu } from "../graphs/panel/drawings-section";
import { andList } from "../../lib/format";
import { fileName } from "../../lib/paths";
import { FigurePanel } from "./figure-panel";
import { GraphTile, Unshown } from "./graph-tile";
import {
  around,
  carried,
  drawingRect,
  fitted,
  grown,
  graphSize,
  MAGNET,
  sizeOf,
  withImage,
  meets,
  pageOf,
  placedAt,
  rectOf,
  resized,
  snapped,
  within,
  type Guides,
  type Rect,
} from "./figure";
import { FILES, withCommand } from "../../lib/platform";

// The page's drawings take a new graph's text size and palette.
const { fontSize } = DEFAULT_GRAPH_OPTIONS;
const PALETTE = paletteNamed("okabe-ito")!;

export function FigureView({ node }: { node: ProjectNode }) {
  const { nodes, filePath, updateFigure, setActiveNode, get } = useProjectStore();
  const figure = node.figure!;
  const page = pageOf(figure);
  const set = (patch: Partial<Figure>) => updateFigure(node.id, { ...figure, ...patch });
  const setPanels = (panels: Panel[]) => set({ panels });
  // What is picked (never saved): graphs and images by their place in the list, drawings by
  // theirs turned negative (`~k`). A drawing picked alone is the drawing tools' (`draw.chosen`:
  // its own handles, its style).
  const [picked, setPicked] = React.useState<ReadonlySet<number>>(new Set());
  // What is being moved or resized: where each stands now, and the lines they line up on;
  // the rectangle dragged over the page to pick.
  const [moving, setMoving] = React.useState<{ rects: Record<number, Rect>; guides: Guides } | null>(null);
  const [band, setBand] = React.useState<Rect | null>(null);
  const canvasRef = React.useRef<HTMLDivElement>(null);
  const sheetRef = React.useRef<HTMLDivElement>(null);
  const { zoom, setZoom } = useSheetZoom(node.id, canvasRef, sheetRef);
  // The plot of the page's drawings, once Plotly has drawn it.
  const layerRef = React.useRef<HTMLDivElement>(null);
  // Each graph drawn on the page, by its place in the list: what an export draws.
  const tiles = React.useRef(new Map<number, HTMLDivElement>());
  const [layer, setLayer] = React.useState<PlotElement | null>(null);
  const drawings = figure.drawings ?? [];
  const panelRects = figure.panels.map((p) => rectOf(p, nodes));
  const draw = useDrawings({
    nodeId: node.id,
    drawings,
    save: (drawings) => set({ drawings }),
    el: layer,
    log: { x: false, y: false },
    fontSize,
    palette: PALETTE,
    scale: 1 / zoom,
    others: panelRects,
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
      await Plotly.newPlot(el, [], drawingsLayout(page, drawings, fontSize, draw.tool), config);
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
  // margins, 48 px, or turned; but as it was left when it was open before in this window.
  React.useLayoutEffect(() => {
    const desk = canvasRef.current;
    if (!desk || placeOf(node.id, "fitted") === figure.landscape) return;
    keepPlace(node.id, "fitted", figure.landscape);
    setZoom(Math.min(1, (desk.clientWidth - 96) / page.width, (desk.clientHeight - 96) / page.height));
  }, [figure.landscape]);

  const images = useImages(
    figure.panels.map((p) => p.image),
    filePath,
  );
  // Where each thing of the page stands, by what `picked` calls it.
  const rects: Record<number, Rect> = { ...panelRects };
  drawings.forEach((d, k) => (rects[~k] = drawingRect(d, draw.sizeOf(k))));
  const keys = Object.keys(rects).map(Number);
  const chosen = draw.chosen !== null ? [~draw.chosen] : [...picked].filter((k) => rects[k]);
  const select = (ks: number[]) => {
    const alone = ks.length === 1 && ks[0] < 0;
    draw.choose(alone ? ~ks[0] : null);
    setPicked(new Set(alone ? [] : ks));
  };
  /** Drawings `ks` as what surrounds them all, `from`, became `to`. */
  const carry = (ks: number[], from: Rect, to: Rect): Record<number, Drawing> =>
    Object.fromEntries(ks.flatMap((k) => (k < 0 ? [[~k, carried(drawings[~k], from, to, fontSize)]] : [])));
  /** Keeps `ks` as what surrounds them, `from`, became `to`. */
  const place = (ks: number[], from: Rect, to: Rect) => {
    // Whole px, so graphs and drawings moved together stay as they were to each other.
    if (to.width === from.width)
      to = { ...to, x: from.x + Math.round(to.x - from.x), y: from.y + Math.round(to.y - from.y) };
    const at = fitted(Object.fromEntries(ks.map((k) => [k, rects[k]])), from, to);
    const marks = carry(ks, from, to);
    set({
      panels: figure.panels.map((p, i) =>
        at[i] ? { ...p, x: Math.round(at[i].x), y: Math.round(at[i].y), width: Math.round(at[i].width) } : p,
      ),
      ...(ks.some((k) => k < 0) && { drawings: drawings.map((d, i) => marks[i] ?? d) }),
    });
  };
  const center = { x: page.width / 2, y: page.height / 2 };
  const add = (graph: ProjectNode, at = center) => {
    setPanels([...figure.panels, placedAt({ graph: graph.id }, graphSize(graph), at, figure)]);
    pickAll([figure.panels.length]);
  };
  // Images of the disk, each a little lower and further right than the one before.
  // After reading the disk: the figure as it is now.
  const latest = () => get().nodes[node.id]?.figure;
  const addImages = async (paths: string[], at = center) => {
    const read = await Promise.all(paths.map(imageAt));
    const unread = paths.filter((_, i) => !read[i]).map(fileName);
    if (unread.length) void alert("Couldn't Read the Image", unread.join("\n"), "error");
    const now = latest();
    if (!now) return;
    const added = read.flatMap((image, i) =>
      image ? [placedAt({ image }, image, { x: at.x + 20 * i, y: at.y + 20 * i }, now)] : [],
    );
    if (!added.length) return;
    updateFigure(node.id, { ...now, panels: [...now.panels, ...added] });
    pickAll(added.map((_, i) => now.panels.length + i));
  };
  const relocate = async (k: number) => {
    const found = await locate(figure.panels[k].image!);
    const now = latest();
    if (found && now?.panels[k]?.image) updateFigure(node.id, withImage(now, k, found));
  };
  const { tables } = useOutline();
  const graphs = graphsByTable(tables, nodes);
  const addGraph = (at = center) => void chooseGraph(graphs, (id) => add(nodes[id], at));
  const addImage = (at = center) =>
    void chooseImages("Add Image", IMAGE_TYPES).then((paths) => void (paths.length && addImages(paths, at)));
  // The right-click menu of `ks` (on the page and in the Inspector), picked first.
  const pickedMenu = (ks: number[]) => {
    select(ks);
    const one = ks.length === 1 ? figure.panels[ks[0]] : undefined;
    void popupMenu([
      ...(one
        ? [
            one.image
              ? { text: "Locate Image…", action: () => void relocate(ks[0]) }
              : { text: "Open Graph", action: () => setActiveNode(one.graph!) },
            separator,
          ]
        : []),
      ...(ks.some((k) => k < 0)
        ? [{ item: "Cut" as const }, { item: "Copy" as const }, { item: "Paste" as const }, separator]
        : []),
      { text: "Bring to Front", enabled: canRestack(ks, true), action: () => restack(ks, true) },
      { text: "Send to Back", enabled: canRestack(ks, false), action: () => restack(ks, false) },
      separator,
      { text: "Remove from Figure", action: () => remove(ks) },
    ]);
  };
  const remove = (ks: number[]) => {
    set({
      panels: figure.panels.filter((_, i) => !ks.includes(i)),
      ...(drawings.length > 0 && { drawings: drawings.filter((_, i) => !ks.includes(~i)) }),
    });
    select([]);
  };
  // `ks` drawn over the others (`front`), or under them, still picked: graphs and images
  // among themselves, drawings among theirs, always over.
  const restacked = <T,>(list: T[], at: (i: number) => boolean, front: boolean) => {
    const order = list.map((_, i) => i);
    const [moved, others] = [order.filter(at), order.filter((i) => !at(i))];
    return front ? [...others, ...moved] : [...moved, ...others];
  };
  const restack = (ks: number[], front: boolean) => {
    const panels = restacked(figure.panels, (i) => ks.includes(i), front);
    const marks = restacked(drawings, (i) => ks.includes(~i), front);
    set({
      panels: panels.map((i) => figure.panels[i]),
      ...(drawings.length > 0 && { drawings: marks.map((i) => drawings[i]) }),
    });
    select(ks.map((k) => (k < 0 ? ~marks.indexOf(~k) : panels.indexOf(k))));
  };
  const canRestack = (ks: number[], front: boolean) =>
    restacked(figure.panels, (i) => ks.includes(i), front).some((i, at) => i !== at) ||
    restacked(drawings, (i) => ks.includes(~i), front).some((i, at) => i !== at);
  // One picked (with ⌘ or ⇧: added, or let go if it was); the arrow keys move them then.
  const pickAll = (ks: number[]) => {
    select(ks);
    canvasRef.current?.focus();
  };
  const pick = (k: number, add = false) =>
    pickAll(!add ? [k] : chosen.includes(k) ? chosen.filter((c) => c !== k) : [...chosen, k]);
  // The drawings picked, copied, cut and pasted: never the graphs or the images with them.
  useDrawingClipboard({
    el: layer,
    drawings,
    picked: chosen.flatMap((k) => (k < 0 ? [~k] : [])).sort((a, b) => a - b),
    fontSize,
    add: (pasted) => {
      set({ drawings: [...drawings, ...pasted] });
      pickAll(pasted.map((_, i) => ~(drawings.length + i)));
    },
    remove: (ks) => remove(ks.map((k) => ~k)),
  });
  // What the Drawings section does with them, as on the page.
  const section = {
    ...draw.section,
    picked: new Set(chosen.filter((k) => k < 0).map((k) => ~k)),
    choose: (k: number) => pick(~k),
    menu: (k: number) => menuOf(~k),
  };
  // Right-clicked: the menu of all that is picked with it, else its own.
  const menuOf = (k: number) => {
    if (chosen.length > 1 && chosen.includes(k)) pickedMenu(chosen);
    else if (k < 0) drawingMenu(section, ~k);
    else pickedMenu([k]);
  };
  const onPage = (e: { clientX: number; clientY: number }) => {
    const r = sheetRef.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / zoom, y: (e.clientY - r.top) / zoom };
  };

  // A drag of `ks` (or of a corner of what surrounds them): they follow the pointer together,
  // and are kept on release (drawings alone, with ⌥: copies of them); `clicked`: what a press that never went `DRAG` px does.
  const drag = (e: React.MouseEvent, ks: number[], corner?: Corner, clicked?: () => void) => {
    const start = onPage(e); // the page scrolled meanwhile, what is dragged stays under the pointer
    const from = Object.fromEntries(ks.map((k) => [k, rects[k]]));
    const box = around(ks.map((k) => rects[k]));
    // Drawings line up on the texts too.
    const toTexts = ks.every((k) => k < 0);
    const copying = e.altKey && !corner && toTexts;
    const others = keys
      .filter((k) => (copying || !ks.includes(k)) && (k >= 0 || (toTexts && drawings[~k].kind === "text")))
      .map((k) => rects[k]);
    // How much bigger or smaller each may be, for what surrounds them.
    const scales = ks.map((k) => {
      if (k >= 0) return { min: PANEL_WIDTH.min / rects[k].width, max: PANEL_WIDTH.max / rects[k].width };
      const size = drawings[~k].fontSize ?? fontSize;
      if (drawings[~k].text) return { min: DRAWING_FONT_SIZE.min / size, max: DRAWING_FONT_SIZE.max / size };
      return { min: 0.1, max: 10 };
    });
    const limits = {
      min: box.width * Math.max(...scales.map((s) => s.min)),
      max: box.width * Math.min(...scales.map((s) => s.max)),
    };
    const marks = ks.flatMap((k) => (k < 0 ? [drawingName(~k)] : []));
    const lift = !corner && layer ? lifted(layer, marks, copying) : undefined;
    let to: Rect | null = null;
    let frame = 0;
    trackPointer(
      (ev) => {
        const at = onPage(ev);
        const [dx, dy, along] = straight(ev, at.x - start.x, at.y - start.y);
        if (!to && Math.hypot(dx, dy) * zoom <= DRAG) return;
        const reach = MAGNET / zoom;
        const { rect: next, guides } = corner
          ? resized(box, corner, at.x - start.x, others, page, reach, limits)
          : snapped({ ...box, x: box.x + dx, y: box.y + dy }, others, page, reach, along);
        to = next;
        setMoving({ rects: fitted(from, box, next), guides });
        if (lift) return lift.to(next.x - box.x, next.y - box.y);
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => draw.preview(carry(ks, box, next)));
      },
      (cancelled) => {
        cancelAnimationFrame(frame);
        setMoving(null);
        lift?.drop();
        if (copying && to) {
          if (cancelled) return;
          set({ drawings: [...drawings, ...Object.values(carry(ks, box, to))] });
          select(ks.map((_, i) => ~(drawings.length + i)));
        } else if (to && !cancelled) {
          place(ks, box, to);
          select(ks);
        } else if (to && corner) draw.preview(carry(ks, box, box));
        else if (!cancelled) clicked?.();
      },
      copying ? "copy" : corner && resizeCursor(corner.x, corner.y),
    );
  };

  /** `k` pressed with ⌘ or ⇧: a click adds it or lets it go, a drag moves it with those picked. */
  const pressAdding = (e: React.MouseEvent, k: number) =>
    drag(e, chosen.includes(k) ? chosen : [...chosen, k], undefined, () => pick(k, true));

  /** What is under the pointer, the one on top: a drawing, else a graph or an image. */
  const under = (e: React.MouseEvent): number | undefined => {
    const d = draw.at(e);
    if (d !== undefined) return ~d;
    const at = onPage(e);
    const k = panelRects.findLastIndex((r) => within(at, r));
    return k < 0 ? undefined : k;
  };

  // A press on a graph picks it (⌘ or ⇧: adds it or lets it go) and drags it.
  const pressGraph = (e: React.MouseEvent, k: number) => {
    if (e.button !== 0) return;
    // A double-click opens a graph, or looks for an image not found (not one on a drawing
    // over it: that press is the drawing's).
    const { graph } = figure.panels[k];
    if (e.detail === 2) return graph ? setActiveNode(graph) : images[k] === null && void relocate(k);
    e.preventDefault();
    e.stopPropagation();
    if (withCommand(e) || e.shiftKey) return pressAdding(e, k);
    select([k]);
    drag(e, [k]);
  };
  // A press on the page drags a rectangle picking what it meets (⌘ or ⇧: adding them);
  // a click lets them all go.
  const pressPage = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation(); // the desk's own lets go of everything
    if (draw.tool !== "select") return; // a shape being drawn: Plotly's
    e.preventDefault();
    const kept = withCommand(e) || e.shiftKey ? chosen : [];
    const start = onPage(e);
    let met = kept;
    select(kept);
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
        met = [...new Set([...kept, ...keys.filter((k) => meets(rects[k], r))])];
        draw.choose(null);
        setPicked(new Set(met));
      },
      (cancelled) => {
        setBand(null);
        select(cancelled ? kept : met); // a drawing alone gets its handles and its style
      },
    );
  };

  // Before a graph's own press or the page's. With several picked, a drag anywhere in what
  // surrounds them moves them, whatever is under it; a click picks that. Else, with the
  // pointer in hand, a press on a drawing is its own (moved, resized, picked, its words asked
  // for); with the text tool, it places a text.
  const pressFirst = (e: React.MouseEvent) => {
    // A corner of what surrounds those picked may lie over a drawing; words being typed are their field's.
    if (e.button !== 0 || (e.target as Element).matches("[data-corner], textarea")) return;
    const at = onPage(e);
    const adds = withCommand(e) || e.shiftKey;
    const over = under(e);
    const several = draw.tool === "select" && e.detail !== 2 && !adds && chosen.length > 1;
    if ((several && box && within(at, box)) || (adds && over !== undefined && over < 0)) {
      e.preventDefault();
      e.stopPropagation();
      if (adds) pressAdding(e, over!);
      else drag(e, chosen, undefined, () => select(over === undefined ? [] : [over]));
      return;
    }
    if (!draw.press(e) && !draw.placeText(at.x, at.y)) return;
    e.preventDefault();
    e.stopPropagation();
    setPicked(new Set());
  };

  // A right-click: a drawing's menu, else the menu of the graph or image under the pointer
  // (the one on top), else the page's, placing what it adds there.
  const contextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const at = onPage(e);
    const over = under(e);
    if (over !== undefined) return menuOf(over);
    if (box && within(at, box)) return pickedMenu(chosen);
    select([]);
    void popupMenu([
      { text: "Add Graph…", enabled: graphs.length > 0, action: () => addGraph(at) },
      { text: "Add Image…", action: () => addImage(at) },
      separator,
      { item: "Paste" },
    ]);
  };

  // The arrow keys move what is picked by a px (⇧: 10), ⌫ takes them off,
  // Escape lets them go (and puts the pointer in hand).
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const by = e.shiftKey ? 10 : 1;
    const step = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] }[e.key];
    const some = chosen.length > 0;
    if (step) {
      if (draw.nudge(step[0], step[1])) return e.preventDefault();
      if (!some) return;
      const from = around(chosen.map((k) => rects[k]));
      place(chosen, from, { ...from, x: from.x + step[0], y: from.y + step[1] });
    } else if (e.key === "Backspace" || e.key === "Delete") {
      if (some) remove(chosen);
    } else if (e.key === "Escape") {
      select([]);
    } else return;
    e.preventDefault();
  };

  // A graph dropped from the sidebar is placed where it was dropped, images from the Finder too.
  React.useEffect(() => {
    const el = sheetRef.current;
    if (!el) return;
    const onDrop = (e: Event) => {
      const { id, x, y } = (e as DroppedNode).detail;
      if (nodes[id]?.type === "graph") add(nodes[id], onPage({ clientX: x, clientY: y }));
    };
    const onImages = (e: Event) => {
      const { paths, at } = (e as DroppedImages).detail;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const inside = at.x >= r.left && at.x <= r.right && at.y >= r.top && at.y <= r.bottom;
      void addImages(paths, inside ? onPage({ clientX: at.x, clientY: at.y }) : undefined);
    };
    el.addEventListener(DROP_NODE, onDrop);
    window.addEventListener(DROP_IMAGES, onImages);
    return () => {
      el.removeEventListener(DROP_NODE, onDrop);
      window.removeEventListener(DROP_IMAGES, onImages);
    };
  });

  // The page as an image: its graphs as drawn and its images, in order, and its drawings.
  const pageImage = () =>
    pageDraw(
      page,
      figure.panels.flatMap((p, k): Tile[] => {
        const el = tiles.current.get(k);
        const image = images[k];
        if (el) return [{ el, size: sizeOf(p, nodes), at: rects[k] }];
        return image ? [{ image, at: rects[k] }] : [];
      }),
      layer,
    );
  // An image found nowhere is no part of the export: said.
  const lost = figure.panels.flatMap((p, k) => (p.image && images[k] === null ? [`“${imageName(p.image)}”`] : []));
  const sayLost = () =>
    lost.length && alert("Some Images Are Missing", `The export is without ${andList(lost)}, which can't be found.`);
  // Each graph or image's own, whatever its place in the list: put to the front, none is drawn again.
  const tileKeys = figure.panels.map(({ graph, image }, k) => {
    const same = figure.panels.slice(0, k).filter((o) => o.graph === graph && o.image?.path === image?.path);
    return `${graph ?? image!.path} ${same.length}`;
  });
  const shown = (k: number) => moving?.rects[k] ?? rects[k];
  const px = 1 / zoom; // a px of the screen, on the page
  // Around those picked (a drawing alone has its own); several: with a little room, so a
  // corner never covers a letter.
  const held = chosen.length && draw.chosen === null ? around(chosen.map(shown)) : null;
  const box = held && (chosen.length > 1 ? grown(held, 6 * px) : held);

  return (
    <WithInspector
      title={node.name}
      tags={[NODE_NAMES.figure]}
      tools={draw.tools}
      node={node}
      settings={
        <FigurePanel
          figure={figure}
          set={set}
          picked={chosen}
          pick={pick}
          pickAll={pickAll}
          graphs={graphs.length > 0}
          addGraph={() => addGraph()}
          addImage={() => addImage()}
          missing={(k) => images[k] === null}
          locate={(k) => void relocate(k)}
          menu={menuOf}
          drawings={section}
          onSave={async (format: ExportFormat, dpi: Resolution) => {
            await sayLost();
            await saveImage(pageImage(), "Figure", page, format, dpi, node.name);
          }}
          onCopy={async (dpi: Resolution) => {
            const copied = await copyImage(pageImage(), "Figure", page, dpi);
            if (copied) await sayLost();
            return copied;
          }}
        />
      }
    >
      <div className="relative min-h-0 flex-1">
        <div
          ref={canvasRef}
          tabIndex={-1}
          onKeyDown={onKeyDown}
          onContextMenu={(e) => e.preventDefault()}
          // The page takes the keyboard before a press does anything: what was being typed is kept
          // first (a text left without words goes), so a drag starts from the page as it is.
          onPointerDownCapture={(e) => e.target instanceof HTMLTextAreaElement || e.currentTarget.focus()}
          onMouseDown={() => select([])}
          className="absolute inset-0 overflow-auto bg-desk outline-none"
          style={{ clipPath: draw.deskClip }}
        >
          <div className="flex min-h-full w-max min-w-full items-center justify-center p-12">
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
                onMouseDownCapture={pressFirst}
                onMouseDown={pressPage}
                onContextMenu={contextMenu}
              >
                {figure.panels.map((p, k) => {
                  const r = shown(k);
                  const graph = nodes[p.graph ?? ""];
                  const image = images[k];
                  return (
                    <div
                      key={tileKeys[k]}
                      className="absolute overflow-hidden"
                      style={{ left: r.x, top: r.y, width: r.width, height: r.height }}
                      onMouseDown={(e) => pressGraph(e, k)}
                    >
                      {p.image ? (
                        image ? (
                          <img src={image.url} alt="" draggable={false} className="size-full object-contain" />
                        ) : (
                          image === null && <Missing text={`“${imageName(p.image)}” can't be found.`} />
                        )
                      ) : graph?.graphType && Object.hasOwn(GRAPHS, graph.graphType) ? (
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
                {/* What surrounds those picked and its corners (several: each tinted), the lines
                    they line up on as they move, the rectangle picking them. */}
                <svg
                  className="pointer-events-none absolute inset-0 overflow-visible text-accent"
                  width={page.width}
                  height={page.height}
                >
                  {moving && <GuideLines at={moving.guides} {...page} scale={px} />}
                  {chosen.length > 1 &&
                    chosen.map((k) => <rect key={k} {...shown(k)} fill="currentColor" fillOpacity={0.08} />)}
                  {box && <PickedBox x0={box.x} y0={box.y} x1={box.x + box.width} y1={box.y + box.height} scale={px} />}
                  {box &&
                    held!.width > 0 &&
                    held!.height > 0 &&
                    CORNERS.map((c) => (
                      <HandleDot
                        key={`${c.x}${c.y}`}
                        x={box.x + (c.x > 0 ? box.width : 0)}
                        y={box.y + (c.y > 0 ? box.height : 0)}
                        scale={px}
                        data-corner
                        className="pointer-events-auto"
                        cursor={resizeCursor(c.x, c.y)}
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
                {draw.field}
              </div>
              {/* Unzoomed, over the empty page. */}
              {!figure.panels.length && (
                <p className="pointer-events-none absolute inset-0 flex items-center justify-center p-12 text-center text-regular text-secondary">
                  Drag graphs here from the sidebar and images from {FILES}, or choose Add Graph… or Add Image… in the
                  Inspector.
                </p>
              )}
            </div>
          </div>
        </div>
        {draw.style}
        <ZoomPill zoom={zoom} reset={() => setZoom(1)} />
      </div>
    </WithInspector>
  );
}

/** What stands in an image's place while it can't be found: an empty box, dashed. */
const Missing = ({ text }: { text: string }) => (
  <div className="flex size-full items-center justify-center border-2 border-dashed border-black/25 p-2 text-center text-small text-black/60">
    {text}
  </div>
);
