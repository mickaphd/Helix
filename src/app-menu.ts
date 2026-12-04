// The native menu bar of a project window, set by the window in front (the bar is
// the app's, not a window's) and set again when what it shows changes (active table
// type, selection, unsaved state, recent files, theme) or another window comes to
// the front. Its project-free parts are in menus.ts.
import { WIZARDS } from "./views/analyses/wizards";
import * as React from "react";
import { isNative, onFocusChange, setTheme, type Theme } from "./native";
import { readStored, writeStored } from "./lib/stored";
import { projectItems, separator as sep, setMenuBar } from "./menus";
import { useProjectStore } from "./store/use-project-store";
import { useLayout } from "./store/use-layout";
import { removeWithConfirm, type DocumentActions } from "./store/use-document";
import { NODE_NAMES, type GraphType, type NodeType } from "./store/types";
import { TABLE_TYPE_OPTIONS } from "./views/tables";
import { analysisOptions } from "./views/analyses";
import { graphOptions } from "./views/graphs";
import { useStartAnalysis } from "./views/analyses/use-analysis-launcher";
import { SECTIONS } from "./views/graphs/panel/format-panel";

const THEME_KEY = "helix.theme";

/** The appearance chosen in View ▸ Appearance, which every window shares. */
const savedTheme = (): Theme =>
  readStored(THEME_KEY, (theme) => (theme === "light" || theme === "dark" ? theme : undefined)) ?? "system";

/** Text-editing commands go to a focused text field natively, everything else to the
 *  table grid (whose idle input, marked `data-grid-idle`, doesn't count as a text field).
 *  Undo and Redo go to the field being typed in, else to the project (the store). */
export type EditCommand =
  "paste-transposed" | "delete" | "select-all" | "fill-down" | "exclude" | "find" | "find-next" | "find-previous";
const TEXT_COMMANDS: EditCommand[] = ["delete", "select-all"];

/** Where the keyboard is: a text field, the data grid, or elsewhere. */
function focusKind(): "text" | "grid" | null {
  const el = document.activeElement;
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return null;
  return el.hasAttribute("data-grid-idle") ? "grid" : "text";
}

function edit(command: EditCommand) {
  if (focusKind() === "text" && TEXT_COMMANDS.includes(command)) {
    document.execCommand(command === "select-all" ? "selectAll" : command);
  } else {
    window.dispatchEvent(new CustomEvent<EditCommand>("helix:edit", { detail: command }));
  }
}

// Edit ▸ Special Characters: superscripts and subscripts are Unicode's own characters
// (mm³, CO₂), so they read the same everywhere (grid, menus, graphs, files); a character
// without one stays as it is.
const SUPERSCRIPTS = pairs(
  "0123456789+-−=()abcdefghijklmnoprstuvwxyzABDEGHIJKLMNOPRTUVW",
  "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁻⁼⁽⁾ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖʳˢᵗᵘᵛʷˣʸᶻᴬᴮᴰᴱᴳᴴᴵᴶᴷᴸᴹᴺᴼᴾᴿᵀᵁⱽᵂ",
);
const SUBSCRIPTS = pairs("0123456789+-−=()aehijklmnoprstuvx", "₀₁₂₃₄₅₆₇₈₉₊₋₋₌₍₎ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ");
function pairs(from: string, to: string): Record<string, string> {
  const into = [...to];
  return Object.fromEntries([...from].map((c, i) => [c, into[i]]));
}
// The Greek letters science writes most, then its symbols (µ, the micro sign units take),
// each with its name.
// prettier-ignore
const GREEK = [
  ["α", "Alpha"], ["β", "Beta"], ["γ", "Gamma"], ["δ", "Delta"], ["ε", "Epsilon"], ["η", "Eta"],
  ["θ", "Theta"], ["κ", "Kappa"], ["λ", "Lambda"], ["π", "Pi"], ["ρ", "Rho"], ["σ", "Sigma"],
  ["τ", "Tau"], ["φ", "Phi"], ["χ", "Chi"], ["ψ", "Psi"], ["ω", "Omega"],
  null, ["Δ", "Capital Delta"], ["Σ", "Capital Sigma"], ["Ω", "Capital Omega"],
] as const;
// prettier-ignore
const SYMBOLS = [
  ["µ", "Micro"], ["±", "Plus or Minus"], ["×", "Times"], ["°", "Degree"],
  ["≤", "Less Than or Equal To"], ["≥", "Greater Than or Equal To"],
] as const;

/** The text field typed in (a grid cell too: its idle field starts typing), if any. */
const textField = () => {
  const el = document.activeElement;
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el : null;
};
/** Types `text` in the text field, as the keyboard would (its Undo, its edit). */
const insert = (text: string) => textField() && document.execCommand("insertText", false, text);
/** A menu line typing character `c`, named. */
const character = ([c, name]: readonly [string, string]) => ({ text: `${c}\t${name}`, action: () => insert(c) });
/** The selected characters as superscripts or subscripts, selected still. */
function retype(map: Record<string, string>) {
  const field = textField();
  const [from, to] = [field?.selectionStart ?? 0, field?.selectionEnd ?? 0];
  if (!field || from === to) return;
  const text = [...field.value.slice(from, to)].map((c) => map[c] ?? c).join("");
  document.execCommand("insertText", false, text);
  field.setSelectionRange(from, from + text.length);
}

export function useAppMenu(doc: DocumentActions) {
  const store = useProjectStore();
  const startAnalysis = useStartAnalysis();
  const { sidebar, inspector, panel, inspectorHere, settingsHere, setLayout, setOpenSections, setFoldedTables } =
    useLayout();
  // What the right panel shows, if shown: the note, or the settings (none shown where there
  // are none: a note opens only when asked for).
  const shown = !inspector ? null : panel === "notes" ? "notes" : settingsHere ? "settings" : null;
  const panelItem = (view: "notes" | "settings", label: string, accelerator: string, enabled: boolean) => ({
    text: `${shown === view ? "Hide" : "Show"} ${label}`,
    accelerator,
    enabled,
    action: () => setLayout(shown === view ? { inspector: false } : { inspector: true, panel: view }),
  });
  const [theme, setThemeState] = React.useState(savedTheme);

  // Menu actions run long after the menu was built: read everything through this ref.
  const latest = React.useRef({ store, doc, startAnalysis });
  React.useEffect(() => {
    latest.current = { store, doc, startAnalysis };
  });

  React.useEffect(() => {
    setTheme(theme);
    writeStored(THEME_KEY, theme);
  }, [theme]);

  // Only the window in front sets the menu; it reads the theme again, which another window may have changed.
  const [focused, setFocused] = React.useState(false);
  React.useEffect(
    () =>
      onFocusChange((focus) => {
        setFocused(focus);
        if (focus) setThemeState(savedTheme());
      }),
    [],
  );

  const { activeTableId, activeNode, isDirty, nodes, undoName, redoName } = store;

  // A text field being typed in has its own Undo, so the menu follows the focus.
  const [typing, setTyping] = React.useState(false);
  React.useEffect(() => {
    const update = () => setTimeout(() => setTyping(focusKind() === "text"));
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", update);
    return () => {
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", update);
    };
  }, []);
  const tableType = activeTableId ? nodes[activeTableId]?.tableType : undefined;
  const summary = activeTableId ? nodes[activeTableId]?.data?.summary : undefined;
  const hasTable = activeTableId !== null;
  const tableCount = Object.values(nodes).filter((n) => n.type === "table").length;
  // A graph's Format panel shown, whose sections the View menu folds.
  const formatShown = activeNode?.type === "graph" && shown === "settings";

  React.useEffect(() => {
    if (!isNative || !focused) return;
    const run = (fn: (l: typeof latest.current, tableId: string) => void) => () => {
      const tableId = latest.current.store.activeTableId;
      if (tableId) fn(latest.current, tableId);
    };

    // Each menu duplicates what it makes, the item selected when it is of its kind: a table
    // alone, or with its analyses and graphs.
    const duplicateItem = (type: NodeType) => {
      const enabled = activeNode?.type === type;
      const duplicate = (withChildren: boolean) => () => {
        const { activeNode, duplicateNode } = latest.current.store;
        if (activeNode?.type === type) duplicateNode(activeNode.id, withChildren);
      };
      return type === "table"
        ? {
            text: `Duplicate ${NODE_NAMES.table}`,
            enabled,
            items: [
              { text: "Table Only", action: duplicate(false) },
              { text: "Table, Analyses and Graphs", action: duplicate(true) },
            ],
          }
        : { text: `Duplicate ${NODE_NAMES[type]}`, enabled, action: duplicate(false) };
    };

    // Each menu deletes what it makes: the item selected, when it is of its kind (the last
    // table stays, so a project is never empty). ⌘⌫ goes to the one that can.
    const deleteItem = (type: NodeType) => {
      const enabled = activeNode?.type === type && (type !== "table" || tableCount > 1);
      return {
        text: `Delete ${NODE_NAMES[type]}…`,
        ...(activeNode?.type === type ? { accelerator: "CmdOrCtrl+Backspace" } : {}),
        enabled,
        action: () => {
          // In the grid ⌘⌫ clears the selected cells; it never deletes the table from there.
          const focus = focusKind();
          if (focus === "grid") edit("delete");
          if (focus) return;
          const { activeNode, removeNode } = latest.current.store;
          if (activeNode?.type === type) void removeWithConfirm(activeNode, removeNode);
        },
      };
    };

    const themeItem = (value: Theme, text: string) => ({
      text,
      checked: theme === value,
      action: () => setThemeState(value),
    });

    void setMenuBar([
      {
        text: "File",
        items: [
          ...projectItems(
            doc.recents,
            (path) => latest.current.doc.forgetRecent(path),
            () => latest.current.doc.clearRecents(),
          ),
          sep,
          { text: "Save", accelerator: "CmdOrCtrl+S", enabled: isDirty, action: () => latest.current.doc.save() },
          { text: "Save As…", accelerator: "CmdOrCtrl+Shift+S", action: () => latest.current.doc.save(true) },
          sep,
          { item: "CloseWindow" },
        ],
      },
      {
        // Cut/Copy/Paste are native: WebKit turns them into DOM events the grid handles.
        text: "Edit",
        items: [
          {
            text: typing || !undoName ? "Undo" : `Undo ${undoName}`,
            accelerator: "CmdOrCtrl+Z",
            enabled: typing || Boolean(undoName),
            action: () => (focusKind() === "text" ? document.execCommand("undo") : latest.current.store.undo()),
          },
          {
            text: typing || !redoName ? "Redo" : `Redo ${redoName}`,
            accelerator: "CmdOrCtrl+Shift+Z",
            enabled: typing || Boolean(redoName),
            action: () => (focusKind() === "text" ? document.execCommand("redo") : latest.current.store.redo()),
          },
          sep,
          { item: "Cut" },
          { item: "Copy" },
          { item: "Paste" },
          {
            text: "Paste Transposed",
            accelerator: "CmdOrCtrl+T",
            enabled: hasTable,
            action: () => edit("paste-transposed"),
          },
          sep,
          { text: "Delete", enabled: hasTable, action: () => edit("delete") },
          { text: "Select All", accelerator: "CmdOrCtrl+A", action: () => edit("select-all") },
          { text: "Fill Down", accelerator: "CmdOrCtrl+D", enabled: hasTable, action: () => edit("fill-down") },
          sep,
          { text: "Exclude / Include", accelerator: "CmdOrCtrl+E", enabled: hasTable, action: () => edit("exclude") },
          sep,
          {
            text: "Special Characters",
            items: [
              { text: "Superscript", accelerator: "Ctrl+CmdOrCtrl+=", action: () => retype(SUPERSCRIPTS) },
              { text: "Subscript", accelerator: "Ctrl+CmdOrCtrl+-", action: () => retype(SUBSCRIPTS) },
              sep,
              { text: "Greek Letters", items: GREEK.map((c) => (c ? character(c) : sep)) },
              { text: "Symbols", items: SYMBOLS.map(character) },
            ],
          },
          sep,
          { text: "Find…", accelerator: "CmdOrCtrl+F", action: () => edit("find") },
          { text: "Find Next", accelerator: "CmdOrCtrl+G", action: () => edit("find-next") },
          {
            text: "Find Previous",
            accelerator: "CmdOrCtrl+Shift+G",
            action: () => edit("find-previous"),
          },
        ],
      },
      {
        text: "Table",
        items: [
          {
            text: "New Table…",
            accelerator: "CmdOrCtrl+Alt+T",
            action: () => latest.current.store.openSelector({ kind: "new-table" }),
          },
          sep,
          ...TABLE_TYPE_OPTIONS.map((o) => ({
            text: o.label,
            action: () => latest.current.store.createTable(o.value),
          })),
          sep,
          duplicateItem("table"),
          deleteItem("table"),
        ],
      },
      {
        text: "Analysis",
        items: [
          {
            text: "New Analysis…",
            accelerator: "CmdOrCtrl+Alt+A",
            enabled: hasTable,
            action: run((l, id) => l.store.openSelector({ kind: "new-analysis", tableId: id })),
          },
          sep,
          // A test with questions asks before running: "…".
          ...(tableType ? analysisOptions(tableType, summary) : []).map((o) => ({
            text: o.value === "transform" || WIZARDS[o.value] ? `${o.label}…` : o.label,
            action: run((l, id) => l.startAnalysis(id, o.value)),
          })),
          sep,
          duplicateItem("analysis"),
          deleteItem("analysis"),
        ],
      },
      {
        text: "Graph",
        items: [
          {
            text: "New Graph…",
            accelerator: "CmdOrCtrl+Alt+G",
            enabled: hasTable,
            action: run((l, id) => l.store.openSelector({ kind: "new-graph", tableId: id })),
          },
          sep,
          ...(tableType ? graphOptions(tableType, summary) : []).map((o) => ({
            text: o.label,
            action: run((l, id) => l.store.createGraph(id, o.value as GraphType)),
          })),
          sep,
          duplicateItem("graph"),
          deleteItem("graph"),
        ],
      },
      {
        text: "Figure",
        items: [
          {
            text: "New Figure",
            accelerator: "CmdOrCtrl+Alt+F",
            action: () => latest.current.store.createFigure(),
          },
          sep,
          duplicateItem("figure"),
          deleteItem("figure"),
        ],
      },
      {
        text: "View",
        items: [
          {
            text: sidebar ? "Hide Sidebar" : "Show Sidebar",
            accelerator: "CmdOrCtrl+B",
            action: () => setLayout({ sidebar: !sidebar }),
          },
          panelItem("notes", "Notes", "CmdOrCtrl+Alt+N", inspectorHere),
          panelItem("settings", "Inspector", "CmdOrCtrl+Alt+I", settingsHere),
          sep,
          // Every table, or every section of a graph's Format panel, at once (⌥ on a triangle too).
          { text: "Expand All Tables", enabled: tableCount > 0, action: () => setFoldedTables(new Set()) },
          {
            text: "Collapse All Tables",
            enabled: tableCount > 0,
            action: () =>
              setFoldedTables(
                new Set(
                  Object.values(latest.current.store.nodes)
                    .filter((n) => n.type === "table")
                    .map((n) => n.id),
                ),
              ),
          },
          { text: "Expand All Sections", enabled: formatShown, action: () => setOpenSections(new Set(SECTIONS)) },
          { text: "Collapse All Sections", enabled: formatShown, action: () => setOpenSections(new Set()) },
          sep,
          {
            text: "Appearance",
            items: [themeItem("system", "Automatic"), themeItem("light", "Light"), themeItem("dark", "Dark")],
          },
          sep,
          { item: "Fullscreen" },
        ],
      },
    ]);
  }, [
    focused,
    tableType,
    summary,
    hasTable,
    activeNode?.type,
    tableCount,
    formatShown,
    inspectorHere,
    settingsHere,
    shown,
    isDirty,
    doc.recents,
    theme,
    sidebar,
    typing,
    undoName,
    redoName,
  ]);
}
