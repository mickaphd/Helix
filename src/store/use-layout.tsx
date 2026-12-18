// The window's layout: the sidebar and the right panel (each item's note, or a graph's or a
// grouped table's settings), each shown or not, and its width; which one the right panel
// shows. It belongs to this Mac, not to the project: kept in local storage, never in the
// .hlx file.
import * as React from "react";
import { clamp, type Limits } from "./types";
import { readStored, texts, writeStored } from "../lib/stored";

type Width = Limits & { initial: number };
export const SIDEBAR_WIDTH: Width = { min: 180, max: 400, initial: 224 };
// At its narrowest, every setting's name still fits on one line.
export const INSPECTOR_WIDTH: Width = { min: 256, max: 480, initial: 256 };
// The least room left between the panels for the table, analysis or graph; more with a panel
// hidden, its buttons (and the traffic lights, for the sidebar) being in the toolbar then.
const minContent = (sidebar: boolean, inspector: boolean) => 360 + (sidebar ? 0 : 116) + (inspector ? 0 : 76);

/** The narrowest the window goes, as its panels are shown. */
export const minWindowWidth = (sidebar: boolean, inspector: boolean) =>
  minContent(sidebar, inspector) + (sidebar ? SIDEBAR_WIDTH.min : 0) + (inspector ? INSPECTOR_WIDTH.min : 0);

interface Layout {
  sidebar: boolean;
  sidebarWidth: number;
  inspector: boolean;
  inspectorWidth: number;
  /** What the right panel shows: the item's note, or its settings (where it has some). */
  panel: "notes" | "settings";
}

const KEY = "helix.layout";
const INITIAL: Layout = {
  sidebar: true,
  sidebarWidth: SIDEBAR_WIDTH.initial,
  inspector: true,
  inspectorWidth: INSPECTOR_WIDTH.initial,
  panel: "settings",
};

export const clampWidth = (width: number, limits: Limits) => Math.round(clamp(width, limits));

const load = (): Layout => readStored(KEY, read) ?? INITIAL;

/** The layout kept, each part checked (a wrong one is the default). */
function read(kept: unknown): Layout | undefined {
  if (typeof kept !== "object" || kept === null) return undefined;
  const saved = kept as Record<string, unknown>;
  return {
    sidebar: typeof saved.sidebar === "boolean" ? saved.sidebar : INITIAL.sidebar,
    sidebarWidth:
      typeof saved.sidebarWidth === "number" ? clampWidth(saved.sidebarWidth, SIDEBAR_WIDTH) : INITIAL.sidebarWidth,
    inspector: typeof saved.inspector === "boolean" ? saved.inspector : INITIAL.inspector,
    inspectorWidth:
      typeof saved.inspectorWidth === "number"
        ? clampWidth(saved.inspectorWidth, INSPECTOR_WIDTH)
        : INITIAL.inspectorWidth,
    panel: saved.panel === "notes" ? "notes" : "settings",
  };
}

/** A table's sections saying how it is laid out, one per table. */
export const STRUCTURE = ["Groups", "Data sets", "Replicates"];

// The Inspector's sections open, kept for every graph, figure and table and every launch:
// Statistics, Page, Graphs and the tables' at first (those known before a table's folded, 1.1.6).
const OPEN_KEY = "helix.openSections";
const GRAPHS_KEY = "helix.graph.openSections";
const readOpen = (): ReadonlySet<string> =>
  new Set(
    readStored(OPEN_KEY, texts) ?? [
      ...(readStored(GRAPHS_KEY, texts) ?? ["Statistics", "Page", "Graphs"]),
      ...STRUCTURE,
      "Export",
    ],
  );

const FOLDED_KEY = "helix.foldedFolders";
const MAX_FOLDED = 500;
const readFolded = (): ReadonlySet<string> => new Set(readStored(FOLDED_KEY, texts) ?? []);

/** The layout, with the panels' widths as shown (see `fitWidths`). */
type LayoutValue = Layout & {
  /** The Inspector's sections open (this Mac's), and the sidebar's tables folded (this
   *  window's): each one by its triangle, several by ⌥, all by the View menu. */
  openSections: ReadonlySet<string>;
  setOpenSections: (open: ReadonlySet<string>) => void;
  foldedTables: ReadonlySet<string>;
  setFoldedTables: (folded: ReadonlySet<string>) => void;
  /** The sidebar's folders folded, by id, kept on this Mac. */
  foldedFolders: ReadonlySet<string>;
  foldFolders: (ids: string[], folded: boolean) => void;
  setLayout: (patch: Partial<Layout>) => void;
  /** Whether the view shown has a right panel (every item), and settings in it (not an
   *  analysis), as it says while shown (`WithInspector`). */
  inspectorHere: boolean;
  setInspectorHere: (here: boolean) => void;
  settingsHere: boolean;
  setSettingsHere: (here: boolean) => void;
  /** The narrowest the window goes now (`minWindowWidth`). */
  minWidth: number;
};

const LayoutContext = React.createContext<LayoutValue | null>(null);

/** The panels' widths as shown: in a narrow window they give room back to the content,
 *  the right panel first, down to their minimum. Their chosen widths come back as it widens.
 *  `here`: whether the right panel shows for the view shown (its note, or settings it has). */
export function fitWidths(
  { sidebar, sidebarWidth, inspector, inspectorWidth }: Omit<Layout, "panel">,
  windowWidth: number,
  here: boolean,
) {
  inspector &&= here;
  let over =
    (sidebar ? sidebarWidth : 0) + (inspector ? inspectorWidth : 0) + minContent(sidebar, inspector) - windowWidth;
  const shrink = (width: number, { min }: Limits) => {
    const cut = Math.max(0, Math.min(over, width - min));
    over -= cut;
    return width - cut;
  };
  const inspectorShown = inspector ? shrink(inspectorWidth, INSPECTOR_WIDTH) : inspectorWidth;
  const sidebarShown = sidebar ? shrink(sidebarWidth, SIDEBAR_WIDTH) : sidebarWidth;
  return { sidebarWidth: sidebarShown, inspectorWidth: inspectorShown };
}

export function LayoutProvider({ children }: { children: React.ReactNode }) {
  const [layout, setState] = React.useState(load);
  const [windowWidth, setWindowWidth] = React.useState(window.innerWidth);
  const [inspectorHere, setInspectorHere] = React.useState(false);
  const [settingsHere, setSettingsHere] = React.useState(false);
  const [openSections, setOpen] = React.useState(readOpen);
  const [foldedTables, setFoldedTables] = React.useState<ReadonlySet<string>>(new Set());
  const [foldedFolders, setFoldedFolders] = React.useState(readFolded);
  const foldFolders = React.useCallback((ids: string[], folded: boolean) => {
    // Other windows fold theirs too: added to what is kept now.
    const others = [...readFolded()].filter((id) => !ids.includes(id));
    const kept = (folded ? [...others, ...ids] : others).slice(-MAX_FOLDED);
    writeStored(FOLDED_KEY, kept);
    setFoldedFolders(new Set(kept));
  }, []);
  const setOpenSections = React.useCallback((open: ReadonlySet<string>) => {
    setOpen(open);
    writeStored(OPEN_KEY, [...open]);
  }, []);
  React.useEffect(() => {
    const onResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  React.useEffect(() => writeStored(KEY, layout), [layout]);
  const setLayout = React.useCallback((patch: Partial<Layout>) => setState((l) => ({ ...l, ...patch })), []);
  // Resizing the window changes the layout only when the panels have to give room back:
  // otherwise the value stays the same object, and nothing redraws.
  // The right panel takes room where it shows: Settings chosen, a view without any shows none.
  const panelShown = inspectorHere && (layout.panel === "notes" || settingsHere);
  const { sidebarWidth, inspectorWidth } = fitWidths(layout, windowWidth, panelShown);
  const minWidth = minWindowWidth(layout.sidebar, layout.inspector && panelShown);
  const value = React.useMemo(
    () => ({
      ...layout,
      sidebarWidth,
      inspectorWidth,
      setLayout,
      inspectorHere,
      setInspectorHere,
      settingsHere,
      setSettingsHere,
      minWidth,
      openSections,
      setOpenSections,
      foldedTables,
      setFoldedTables,
      foldedFolders,
      foldFolders,
    }),
    [
      layout,
      sidebarWidth,
      inspectorWidth,
      setLayout,
      inspectorHere,
      settingsHere,
      minWidth,
      openSections,
      setOpenSections,
      foldedTables,
      foldedFolders,
      foldFolders,
    ],
  );
  return <LayoutContext.Provider value={value}>{children}</LayoutContext.Provider>;
}

export function useLayout(): LayoutValue {
  const value = React.useContext(LayoutContext);
  if (!value) throw new Error("useLayout must be used inside <LayoutProvider>");
  return value;
}
