// The window's layout: the sidebar and the right panel (each item's note, or a graph's or a
// grouped table's settings), each shown or not, and its width; which one the right panel
// shows. It belongs to this Mac, not to the project: kept in local storage, never in the
// .hlx file.
import * as React from "react";
import { clamp, type Limits } from "./types";
import { readStored, texts, writeStored } from "../lib/stored";

type Width = Limits & { initial: number };
export const SIDEBAR_WIDTH: Width = { min: 180, max: 400, initial: 224 };
export const INSPECTOR_WIDTH: Width = { min: 220, max: 480, initial: 256 };
// The least room left between the panels for the table, analysis or graph.
const MIN_CONTENT = 360;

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

// The sections open in a graph's Format panel and a figure's Inspector, kept for every one
// and launch (Statistics, Page and Graphs at first).
const OPEN_KEY = "helix.graph.openSections";
const readOpen = (): ReadonlySet<string> => new Set(readStored(OPEN_KEY, texts) ?? ["Statistics", "Page", "Graphs"]);

/** The layout, with the panels' widths as shown (see `fitWidths`). */
type LayoutValue = Layout & {
  /** The Format panel's sections open (this Mac's), and the sidebar's tables folded (this
   *  window's): each one by its triangle, all at once by ⌥ or the View menu. */
  openSections: ReadonlySet<string>;
  setOpenSections: (open: ReadonlySet<string>) => void;
  foldedTables: ReadonlySet<string>;
  setFoldedTables: (folded: ReadonlySet<string>) => void;
  setLayout: (patch: Partial<Layout>) => void;
  /** Whether the view shown has a right panel (every item), and settings in it (a graph, a
   *  grouped or XY table), as it says while shown (`WithInspector`). */
  inspectorHere: boolean;
  setInspectorHere: (here: boolean) => void;
  settingsHere: boolean;
  setSettingsHere: (here: boolean) => void;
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
  let over = (sidebar ? sidebarWidth : 0) + (inspector ? inspectorWidth : 0) + MIN_CONTENT - windowWidth;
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
      openSections,
      setOpenSections,
      foldedTables,
      setFoldedTables,
    }),
    [
      layout,
      sidebarWidth,
      inspectorWidth,
      setLayout,
      inspectorHere,
      settingsHere,
      openSections,
      setOpenSections,
      foldedTables,
    ],
  );
  return <LayoutContext.Provider value={value}>{children}</LayoutContext.Provider>;
}

export function useLayout(): LayoutValue {
  const value = React.useContext(LayoutContext);
  if (!value) throw new Error("useLayout must be used inside <LayoutProvider>");
  return value;
}
