// The project in a window: its tables, analyses, graphs and figures (`nodes`), their order in the
// sidebar, the item shown, and project-wide Undo (the content before each change). A pure
// reducer (`reducer`, driven directly by the tests) and three contexts, so a part redraws only
// with what it reads: the whole project, its actions (which never change), or the outline.
import * as React from "react";

import {
  DEFAULT_GRAPH_OPTIONS,
  NODE_NAMES,
  type NodeType,
  type ProjectNode,
  type TableData,
  type Summary,
  type TableType,
  type GraphType,
  type GraphOptions,
  type PointStyle,
  type NoteRun,
  type TableFolder,
  type TagColor,
  type Transform,
  type Figure,
} from "./types";
import { TRANSFORM_NAMES, transformTable } from "../lib/transform";
import type { AnalysisParams, AnalysisPickerValue, AnalysisType } from "../stats/types";
import { TABLES } from "../views/tables";
import { GRAPHS, graphGlyph, newGraphOptions, type GraphGlyph } from "../views/graphs";
import { growPoints, stylePoints } from "../views/graphs/plot/selection";
import { typedRefLine } from "../views/graphs/plot/ref-source";
import { ANALYSES } from "../stats";
import type { ProjectIssue } from "../lib/project-file";
import { followControl, followRefLines, followRows, followTable, type TableMove } from "./references";
import { entriesOf, type FolderEdit } from "../lib/folders";
import { newFigure } from "../views/figures/figure";

export type { ProjectNode } from "./types";

/** What the universal selector is currently choosing. */
type Selector =
  | { kind: "new-table" }
  | { kind: "new-analysis"; tableId: string; forGraph?: ForGraph }
  | { kind: "analysis-params"; tableId: string; testType: AnalysisPickerValue; forGraph?: ForGraph }
  | { kind: "new-graph"; tableId: string };

/** An analysis made for a graph's stars: of the data sets it shows (its wizard's data set
 *  questions answered with them), then chosen for it, the graph staying in front. */
export interface ForGraph {
  id: string;
  sets: string[];
}

/** The project's content: what a file holds, and what Undo brings back. */
interface Content {
  nodes: Record<string, ProjectNode>;
  /** The tables and figures, in sidebar order. */
  rootOrder: string[];
  /** Each table's analyses and graphs, in sidebar order. */
  childOrder: Record<string, string[]>;
}

interface ProjectState extends Content {
  activeNodeId: string | null;
  selector: Selector | null;
  /** Path of the `.hlx` file this project was opened from / last saved to. */
  filePath: string | null;
  /** True if there are changes since the last save. Drives the close-button dot. */
  isDirty: boolean;
  /** What of its file couldn't be read as it was (`Warnings`), until it is saved. */
  issues: ProjectIssue[];
  /** Monotonic content-revision counter, bumped on every mutating action. A save
   *  snapshots it before writing and only clears `isDirty` if it hasn't changed
   *  by the time the (async) write resolves — so an edit made mid-save is never
   *  silently marked "saved". */
  revision: number;
  /** Undo and Redo: the content before each change (newest last), and after each undo,
   *  each with the change's name for the Edit menu ("Undo Paste"). */
  past: Step[];
  future: Step[];
  /** The last change, so quick edits to the same graph (typing a title) undo together. */
  lastChange: { key: string; at: number } | null;
}

type Step = { label: string; content: Content };

const MAX_UNDO = 100;
// Changes to one graph closer together than this undo as one.
const MERGE_MS = 1000;

type Action =
  | { type: "create"; node: ProjectNode }
  | { type: "setActive"; id: string | null }
  | { type: "rename"; id: string; name: string }
  | { type: "remove"; id: string }
  /** A copy of an item, after it: `copies` gives each item copied its copy's id (a table's
   *  analyses and graphs too, when they are copied with it). */
  | { type: "duplicate"; id: string; copies: Record<string, string> }
  /** `label` names the edit in the Edit menu; `move`: what it renamed or moved. */
  | { type: "updateTable"; id: string; data: TableData; label: string; move?: TableMove }
  | { type: "updateGraph"; id: string; options: GraphOptions; at: number }
  | { type: "updateFigure"; id: string; figure: Figure; at: number }
  | { type: "stylePoints"; tableId: string; keys: string[]; style: PointStyle | null; by?: number }
  | { type: "setNotes"; id: string; notes: string; runs?: NoteRun[]; at: number }
  | { type: "setTags"; id: string; tags: TagColor[] }
  /** Tables put in folders, out of them, or moved with them; `label` names it for Undo. */
  | { type: "setFolders"; edit: FolderEdit; label: string }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "openSelector"; selector: Selector }
  | { type: "closeSelector" }
  | { type: "reorderRoot"; order: string[] }
  | { type: "reorderChildren"; parentId: string; order: string[] }
  | {
      type: "load";
      nodes: Record<string, ProjectNode>;
      rootOrder: string[];
      childOrder: Record<string, string[]>;
      activeNodeId: string | null;
      filePath: string | null;
      /** Changed as it was read (repaired, or from an older Helix): to be saved. */
      edited?: boolean;
      /** What couldn't be read as it was. */
      issues?: ProjectIssue[];
    }
  | { type: "markSaved"; filePath: string; savedRevision: number };

function nextName(prefix: string, taken: string[]): string {
  const used = new Set<number>();
  const re = new RegExp(`^${prefix} (\\d+)$`);
  for (const n of taken) {
    const m = n.match(re);
    if (m) used.add(parseInt(m[1], 10));
  }
  let i = 1;
  while (used.has(i)) i++;
  return `${prefix} ${i}`;
}

/** `base`, or `base 2`, `base 3`… when a sibling already has it. */
function uniqueName(base: string, taken: string[]): string {
  let name = base;
  for (let i = 2; taken.includes(name); i++) name = `${base} ${i}`;
  return name;
}

/** A new folder, its name to be typed. */
export const newFolder = (): TableFolder => ({ id: genId("folder"), name: "New Folder" });

function genId(type: NodeType | "folder"): string {
  return `${type}_${Math.random().toString(36).slice(2, 10)}`;
}

export function makeInitialState(): ProjectState {
  const first: ProjectNode = {
    id: genId("table"),
    type: "table",
    name: "Table 1",
    parentId: null,
    tableType: "column",
    data: TABLES.column.defaultData(),
  };
  return {
    nodes: { [first.id]: first },
    rootOrder: [first.id],
    childOrder: { [first.id]: [] },
    activeNodeId: first.id,
    selector: null,
    filePath: null,
    isDirty: false,
    issues: [],
    revision: 0,
    past: [],
    future: [],
    lastChange: null,
  };
}

function arraysEqual(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function applyAction(state: ProjectState, action: Action): ProjectState {
  switch (action.type) {
    case "create": {
      const pid = action.node.parentId;
      if (pid !== null && state.nodes[pid]?.type !== "table") return state;
      // Named among the names taken now: a table "Table N" (the smallest free N), an
      // analysis or a graph what it is, with " 2" when a sibling has the name.
      const taken = (pid === null ? state.rootOrder : (state.childOrder[pid] ?? [])).map(
        (id) => state.nodes[id]?.name ?? "",
      );
      const from = action.node.transform?.from;
      const name = pid === null && !from ? nextName(action.node.name, taken) : uniqueName(action.node.name, taken);
      // A table is made in the folder of the one it is computed from, right after it, or of
      // the one shown (or whose analysis or graph is), after the folder's others.
      const shown = state.nodes[state.activeNodeId ?? ""];
      const folder =
        action.node.type === "table" ? state.nodes[from ?? shown?.parentId ?? shown?.id ?? ""]?.folder : undefined;
      const node = { ...action.node, name, ...(folder && { folder }) };
      const nodes = { ...state.nodes, [node.id]: node };
      const before = from ?? (folder && state.rootOrder.findLast((id) => state.nodes[id]?.folder?.id === folder.id));
      const after = before ? state.rootOrder.indexOf(before) + 1 : state.rootOrder.length;
      const rootOrder =
        pid === null ? [...state.rootOrder.slice(0, after), node.id, ...state.rootOrder.slice(after)] : state.rootOrder;
      const childOrder =
        pid !== null
          ? { ...state.childOrder, [pid]: [...(state.childOrder[pid] ?? []), node.id] }
          : node.type === "table"
            ? { ...state.childOrder, [node.id]: [] } // a new table starts empty
            : state.childOrder;
      return { ...state, nodes, rootOrder, childOrder, activeNodeId: node.id, isDirty: true };
    }
    case "setActive":
      return { ...state, activeNodeId: action.id };
    case "rename": {
      const node = state.nodes[action.id];
      if (!node || node.name === action.name) return state;
      return {
        ...state,
        nodes: { ...state.nodes, [action.id]: { ...node, name: action.name } },
        isDirty: true,
      };
    }
    case "remove": {
      const remove = new Set<string>([action.id]);
      for (const n of Object.values(state.nodes)) if (n.parentId === action.id) remove.add(n.id);
      const nodes: Record<string, ProjectNode> = {};
      for (const [id, n] of Object.entries(state.nodes)) {
        if (remove.has(id)) continue;
        // A table computed from the one removed keeps its values, which can be typed from then on.
        if (n.transform && remove.has(n.transform.from)) {
          const { transform: _, ...rest } = n;
          nodes[id] = rest;
        } else if (n.figure?.panels.some((p) => remove.has(p.graph ?? ""))) {
          // A figure leaves out the graphs removed.
          nodes[id] = {
            ...n,
            figure: { ...n.figure, panels: n.figure.panels.filter((p) => !remove.has(p.graph ?? "")) },
          };
        } else if (remove.has(n.graphOptions?.sigAnalysisId ?? "") || remove.has(n.graphOptions?.regAnalysisId ?? "")) {
          // A graph forgets the analysis removed whose stars or fit it drew (Undo brings both back).
          const o = { ...n.graphOptions! };
          if (remove.has(o.sigAnalysisId ?? "")) Object.assign(o, { sigAnalysisId: undefined, sigPairs: [] });
          if (remove.has(o.regAnalysisId ?? "")) o.regAnalysisId = undefined;
          nodes[id] = { ...n, graphOptions: o };
        } else if (n.graphOptions?.refLines?.some((l) => l.from && remove.has(l.from.table))) {
          // A reference line taken from the table removed stays where it was.
          const refLines = n.graphOptions.refLines.map((l) =>
            l.from && remove.has(l.from.table) ? typedRefLine(l, state.nodes) : l,
          );
          nodes[id] = { ...n, graphOptions: { ...n.graphOptions, refLines } };
        } else nodes[id] = n;
      }
      const rootOrder = state.rootOrder.filter((id) => !remove.has(id));
      // Drop removed tables' order lists, and removed children from surviving lists.
      const childOrder: Record<string, string[]> = {};
      for (const [pid, ids] of Object.entries(state.childOrder)) {
        if (remove.has(pid)) continue;
        childOrder[pid] = ids.filter((id) => !remove.has(id));
      }
      // If the active node was removed, fall back to a surviving table rather
      // than dropping to the empty state while other tables still exist.
      const activeNodeId =
        state.activeNodeId && remove.has(state.activeNodeId) ? (rootOrder[0] ?? null) : state.activeNodeId;
      return { ...state, nodes, rootOrder, childOrder, activeNodeId, isDirty: true };
    }
    case "duplicate": {
      const source = state.nodes[action.id];
      const id = action.copies[action.id];
      if (!source || !id) return state;
      const pid = source.parentId;
      const siblings = pid === null ? state.rootOrder : (state.childOrder[pid] ?? []);
      // "Tumor volume copy", "Tumor volume copy 2"…, as the Finder names copies.
      const taken = siblings.map((s) => state.nodes[s]?.name ?? "");
      const nodes = { ...state.nodes, [id]: { ...source, id, name: uniqueName(`${source.name} copy`, taken) } };
      const after = siblings.indexOf(source.id) + 1;
      const placed = [...siblings.slice(0, after), id, ...siblings.slice(after)];
      if (pid !== null)
        return { ...state, nodes, childOrder: { ...state.childOrder, [pid]: placed }, activeNodeId: id, isDirty: true };
      if (source.type !== "table") return { ...state, nodes, rootOrder: placed, activeNodeId: id, isDirty: true };
      // A table's analyses and graphs copied with it keep their names; its graphs draw the
      // copies' analyses (their stars, their fits), so of the copy's data.
      const children = (state.childOrder[source.id] ?? []).filter((c) => action.copies[c]);
      const copyOf = (c: string | undefined) => (c === undefined ? undefined : (action.copies[c] ?? c));
      for (const c of children) {
        const child = state.nodes[c];
        const o = child.graphOptions;
        nodes[action.copies[c]] = {
          ...child,
          id: action.copies[c],
          parentId: id,
          ...(o && {
            graphOptions: {
              ...o,
              sigAnalysisId: copyOf(o.sigAnalysisId),
              regAnalysisId: copyOf(o.regAnalysisId),
              // Its reference lines, those taken from the table copied.
              refLines: o.refLines?.map((l) =>
                l.from ? { ...l, from: { ...l.from, table: copyOf(l.from.table)! } } : l,
              ),
            },
          }),
        };
      }
      return {
        ...state,
        nodes,
        rootOrder: placed,
        childOrder: { ...state.childOrder, [id]: children.map((c) => action.copies[c]) },
        activeNodeId: id,
        isDirty: true,
      };
    }
    case "updateTable": {
      const node = state.nodes[action.id];
      if (!node || node.type !== "table") return state;
      const nodes = { ...state.nodes };
      // The table, then the tables computed from it (and from those) take their new values.
      const update = (id: string, data: TableData) => {
        const before = nodes[id];
        nodes[id] = { ...before, data };
        // Its analyses and graphs follow its renamed columns and groups, its moved rows and
        // its deleted columns.
        if (action.move || data.columns.join("\n") !== before.data?.columns.join("\n")) {
          for (const child of Object.values(nodes)) {
            if (child.parentId === id) nodes[child.id] = followTable(child, action.move ?? {}, data.columns);
            if (action.move) nodes[child.id] = followRefLines(nodes[child.id], id, action.move);
          }
        }
        // A graph turned over has the rows for series: their styles follow them.
        for (const child of Object.values(nodes))
          if (child.parentId === id && before.data)
            nodes[child.id] = followRows(child, before.data, data, action.move?.rows);
        // Its values changed, not only a column's width: the tables computed from it follow.
        const old = before.data;
        const same = (k: "rows" | "columns" | "excluded" | "groups" | "replicates") => old?.[k] === data[k];
        if (same("rows") && same("columns") && same("excluded") && same("groups") && same("replicates")) return;
        for (const t of Object.values(nodes)) {
          if (t.transform?.from !== id) continue;
          const transform = followControl(t.transform, action.move);
          nodes[t.id] = { ...t, transform };
          update(t.id, transformTable(data, t.tableType!, transform, t.data));
        }
      };
      update(action.id, action.data);
      return { ...state, nodes, isDirty: true };
    }
    case "updateGraph": {
      const node = state.nodes[action.id];
      if (!node || node.type !== "graph") return state;
      return {
        ...state,
        nodes: { ...state.nodes, [action.id]: { ...node, graphOptions: action.options } },
        isDirty: true,
      };
    }
    case "updateFigure": {
      const node = state.nodes[action.id];
      if (!node || node.type !== "figure") return state;
      return { ...state, nodes: { ...state.nodes, [action.id]: { ...node, figure: action.figure } }, isDirty: true };
    }
    case "stylePoints": {
      // The points of `keys` styled (or grown `by` pixels) in every graph of the table.
      const graphs = (state.childOrder[action.tableId] ?? []).filter((id) => state.nodes[id]?.type === "graph");
      if (!graphs.length || !action.keys.length) return state;
      const nodes = { ...state.nodes };
      for (const id of graphs) {
        const options = { ...DEFAULT_GRAPH_OPTIONS, ...nodes[id].graphOptions };
        const points = action.by
          ? growPoints(options.points, action.keys, action.by, options.pointSize)
          : stylePoints(options.points, action.keys, action.style);
        nodes[id] = { ...nodes[id], graphOptions: { ...options, points } };
      }
      return { ...state, nodes, isDirty: true };
    }
    case "setNotes": {
      const node = state.nodes[action.id];
      if (!node) return state;
      const { notes, noteRuns, ...rest } = node;
      const { runs } = action;
      if ((notes ?? "") === action.notes && JSON.stringify(noteRuns) === JSON.stringify(runs)) return state;
      const next = action.notes ? { ...rest, notes: action.notes, ...(runs && { noteRuns: runs }) } : rest;
      return { ...state, nodes: { ...state.nodes, [action.id]: next }, isDirty: true };
    }
    case "setTags": {
      const node = state.nodes[action.id];
      if (!node) return state;
      const { tags: _, ...rest } = node;
      return {
        ...state,
        nodes: { ...state.nodes, [action.id]: action.tags.length ? { ...rest, tags: action.tags } : rest },
        isDirty: true,
      };
    }
    case "setFolders": {
      const { folders, order } = action.edit;
      const nodes = { ...state.nodes };
      for (const [id, folder] of Object.entries(folders)) {
        const { folder: _, ...rest } = nodes[id];
        nodes[id] = folder ? { ...rest, folder } : rest;
      }
      // The tables in their new order, then the figures in theirs.
      const rootOrder = order ? [...order, ...state.rootOrder.filter((id) => !order.includes(id))] : state.rootOrder;
      const same =
        arraysEqual(rootOrder, state.rootOrder) &&
        Object.keys(folders).every((id) => JSON.stringify(nodes[id].folder) === JSON.stringify(state.nodes[id].folder));
      return same ? state : { ...state, nodes, rootOrder, isDirty: true };
    }
    case "openSelector":
      return { ...state, selector: action.selector };
    case "closeSelector":
      return { ...state, selector: null };
    case "reorderRoot":
      if (arraysEqual(state.rootOrder, action.order)) return state; // no-op drop — don't dirty
      return { ...state, rootOrder: action.order, isDirty: true };
    case "reorderChildren":
      if (arraysEqual(state.childOrder[action.parentId] ?? [], action.order)) return state;
      return {
        ...state,
        childOrder: { ...state.childOrder, [action.parentId]: action.order },
        isDirty: true,
      };
    case "undo":
    case "redo": {
      const undo = action.type === "undo";
      const stack = undo ? state.past : state.future;
      const restored = stack.at(-1);
      if (!restored) return state;
      const current = {
        label: restored.label,
        content: { nodes: state.nodes, rootOrder: state.rootOrder, childOrder: state.childOrder },
      };
      const rest = stack.slice(0, -1);
      const history = undo
        ? { past: rest, future: [...state.future, current] }
        : { past: [...state.past, current], future: rest };
      // Stay on the item shown, unless the change being undone created it.
      const activeNodeId =
        state.activeNodeId && restored.content.nodes[state.activeNodeId]
          ? state.activeNodeId
          : (restored.content.rootOrder[0] ?? null);
      return { ...state, ...restored.content, ...history, activeNodeId, lastChange: null, isDirty: true };
    }
    case "load":
      return {
        nodes: action.nodes,
        rootOrder: action.rootOrder,
        childOrder: action.childOrder,
        activeNodeId: action.activeNodeId,
        selector: null,
        filePath: action.filePath,
        isDirty: action.edited ?? false,
        issues: action.issues ?? [],
        revision: state.revision, // bumped by the reducer wrapper (load is a MUTATING action)
        past: [],
        future: [],
        lastChange: null,
      };
    case "markSaved":
      // Clear the dirty flag only if nothing changed while the write was in
      // flight; otherwise the mid-save edit stays unsaved (and prompts on close).
      return {
        ...state,
        filePath: action.filePath,
        isDirty: state.revision !== action.savedRevision,
        issues: [], // the file now holds the project as it is
      };
  }
}

// The changes Undo can take back. With undo, redo and load, they bump
// `revision`; a no-op (the same state back, e.g. a reorder that moved nothing) does not.
const UNDOABLE = new Set<Action["type"]>([
  "create",
  "rename",
  "remove",
  "duplicate",
  "updateTable",
  "updateGraph",
  "updateFigure",
  "stylePoints",
  "setNotes",
  "setTags",
  "setFolders",
  "reorderRoot",
  "reorderChildren",
]);
const MUTATING = new Set<Action["type"]>([...UNDOABLE, "undo", "redo", "load"]);

/** What a change is called in the Edit menu ("Undo Rename"). */
function changeName(action: Action): string {
  switch (action.type) {
    case "create":
      return `New ${NODE_NAMES[action.node.type]}`;
    case "rename":
      return "Rename";
    case "remove":
      return "Delete";
    case "duplicate":
      return "Duplicate";
    case "updateTable":
      return action.label;
    case "updateGraph":
      return "Format Change";
    case "updateFigure":
      return "Figure Change";
    case "stylePoints":
      return "Point Style";
    case "setNotes":
      return "Notes";
    case "setTags":
      return "Tags";
    case "setFolders":
      return action.label;
    default:
      return "Move";
  }
}

/** The project's state machine: pure, so the tests (tests/checks.ts) drive it directly. */
export function reducer(state: ProjectState, action: Action): ProjectState {
  const next = applyAction(state, action);
  if (next === state || !MUTATING.has(action.type)) return next;
  const revision = state.revision + 1;
  if (!UNDOABLE.has(action.type)) return { ...next, revision };

  // Quick edits to one graph's format or one figure, or to one item's note, undo together.
  const change =
    action.type === "updateGraph" || action.type === "updateFigure"
      ? { key: `${action.type} ${action.id}`, at: action.at }
      : action.type === "setNotes"
        ? { key: `notes ${action.id}`, at: action.at }
        : null;
  const merged = change && state.lastChange?.key === change.key && change.at - state.lastChange.at < MERGE_MS;
  const before = {
    label: changeName(action),
    content: { nodes: state.nodes, rootOrder: state.rootOrder, childOrder: state.childOrder },
  };
  return {
    ...next,
    revision,
    past: merged ? state.past : [...state.past, before].slice(-MAX_UNDO),
    future: [],
    lastChange: change,
  };
}

/** What changes the project. These functions never change, so what only acts on the
 *  project (`useProjectActions`) doesn't redraw with it. */
interface ProjectActions {
  /** The project as it is now, for an action to look at (never to draw from). */
  get: () => ProjectState;
  /** A new table of `tableType`: of values, or of `summary`s. */
  createTable: (tableType: TableType, summary?: Summary) => void;
  /** A table computed from `from`'s values (Transform or Normalize). */
  createTransformed: (from: string, transform: Omit<Transform, "from">) => void;
  /** Returns the new analysis's id. */
  createAnalysis: (parentId: string, analysisType: AnalysisType, analysisParams?: AnalysisParams) => string;
  createGraph: (parentId: string, graphType: GraphType) => void;
  /** A new figure: an empty page. */
  createFigure: () => void;
  setActiveNode: (id: string | null) => void;
  renameNode: (id: string, name: string) => void;
  /** A copy of an item, right after it; a table's with its analyses and graphs if `withChildren`. */
  duplicateNode: (id: string, withChildren?: boolean) => void;
  removeNode: (id: string) => void;
  /** `label` names the edit for Undo ("Paste"); `move`: the columns or groups it renamed
   *  and the rows it moved, which the table's analyses and graphs then follow. */
  updateTable: (id: string, data: TableData, label: string, move?: TableMove) => void;
  updateGraph: (id: string, options: GraphOptions) => void;
  updateFigure: (id: string, figure: Figure) => void;
  /** Styles the points of `keys` (or grows them `by` pixels) in every graph of table `tableId`. */
  stylePoints: (tableId: string, keys: string[], style: PointStyle | null, by?: number) => void;
  /** An item's note (empty: none), in runs when some of its words have a style. */
  setNotes: (id: string, notes: string, runs?: NoteRun[]) => void;
  /** An item's tags (none: no tag). */
  setTags: (id: string, tags: TagColor[]) => void;
  /** Keeps an edit of the sidebar's folders, named `label` for Undo. */
  setFolders: (edit: FolderEdit, label: string) => void;
  openSelector: (selector: Selector) => void;
  closeSelector: () => void;
  /** The tables and figures in this order. */
  reorderRoot: (order: string[]) => void;
  reorderChildren: (parentId: string, order: string[]) => void;
  undo: () => void;
  redo: () => void;
  loadProject: (payload: {
    nodes: Record<string, ProjectNode>;
    rootOrder: string[];
    childOrder: Record<string, string[]>;
    activeNodeId: string | null;
    /** null: a project not saved anywhere yet (the sample project). */
    filePath: string | null;
    /** Changed as it was read: it opens edited, so saving keeps it as it is now. */
    edited?: boolean;
    /** What couldn't be read as it was. */
    issues?: ProjectIssue[];
  }) => void;
  markProjectSaved: (filePath: string, savedRevision: number) => void;
}

interface ProjectContextValue extends ProjectActions {
  nodes: Record<string, ProjectNode>;
  activeNodeId: string | null;
  activeNode: ProjectNode | null;
  activeTableId: string | null;
  selector: ProjectState["selector"];
  filePath: string | null;
  isDirty: boolean;
  issues: ProjectIssue[];
  /** What Undo and Redo would take back or replay ("Paste"), if anything. */
  undoName?: string;
  redoName?: string;
}

/** An item as the sidebar shows it. */
export type OutlineNode = Pick<ProjectNode, "id" | "type" | "name" | "parentId" | "tags" | "folder"> & {
  /** A graph's: what it draws. */
  glyph?: GraphGlyph;
};
/** What the sidebar shows: the tables in order (a folder's together), each with its analyses and
 *  graphs, then the figures. */
interface Outline {
  tables: (OutlineNode & { children: OutlineNode[] })[];
  figures: OutlineNode[];
  activeNodeId: string | null;
}

/** What a graph's icon says it draws, in the sidebar and on a figure. */
export const nodeGlyph = ({ graphType, graphOptions }: ProjectNode) => graphType && graphGlyph(graphType, graphOptions);

const outlineNode = (node: ProjectNode): OutlineNode => ({
  id: node.id,
  type: node.type,
  name: node.name,
  parentId: node.parentId,
  tags: node.tags,
  folder: node.folder,
  glyph: nodeGlyph(node),
});

/** A table's analyses and graphs, in sidebar order. */
const childrenOf = ({ nodes, childOrder }: ProjectState, tableId: string) =>
  (childOrder[tableId] ?? []).flatMap((id) => (nodes[id] ? [nodes[id]] : []));

const ProjectContext = React.createContext<ProjectContextValue | null>(null);
const ActionsContext = React.createContext<ProjectActions | null>(null);
const OutlineContext = React.createContext<Outline | null>(null);

export function ProjectProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = React.useReducer(reducer, undefined, makeInitialState);
  const latest = React.useRef(state);
  React.useLayoutEffect(() => {
    latest.current = state;
  });

  const actions = React.useMemo<ProjectActions>(
    () => ({
      get: () => latest.current,
      createTable: (tableType, summary) =>
        dispatch({
          type: "create",
          node: {
            id: genId("table"),
            type: "table",
            name: "Table",
            parentId: null,
            tableType,
            data: TABLES[tableType].defaultData(summary),
          },
        }),
      createTransformed: (from, how) => {
        const source = latest.current.nodes[from];
        if (!source?.data || !source.tableType) return;
        const transform = { from, ...how };
        dispatch({
          type: "create",
          node: {
            id: genId("table"),
            type: "table",
            name: `${source.name}, ${TRANSFORM_NAMES[how.kind]}`,
            parentId: null,
            tableType: source.tableType,
            data: transformTable(source.data, source.tableType, transform),
            transform,
          },
        });
      },
      // Named for the test it runs, as in Prism.
      createAnalysis: (parentId, analysisType, analysisParams) => {
        const { label, name } = ANALYSES[analysisType];
        const id = genId("analysis");
        dispatch({
          type: "create",
          node: {
            id,
            type: "analysis",
            name: name?.(analysisParams) ?? label,
            parentId,
            analysisType,
            analysisParams,
          },
        });
        return id;
      },
      createGraph: (parentId, graphType) =>
        dispatch({
          type: "create",
          node: {
            id: genId("graph"),
            type: "graph",
            name: GRAPHS[graphType].label,
            parentId,
            graphType,
            graphOptions: newGraphOptions(graphType),
          },
        }),
      createFigure: () =>
        dispatch({
          type: "create",
          node: { id: genId("figure"), type: "figure", name: "Figure", parentId: null, figure: newFigure() },
        }),
      setActiveNode: (id) => dispatch({ type: "setActive", id }),
      renameNode: (id, name) => dispatch({ type: "rename", id, name }),
      removeNode: (id) => dispatch({ type: "remove", id }),
      duplicateNode: (id, withChildren) => {
        const { nodes, childOrder } = latest.current;
        const copied = [id, ...(withChildren ? (childOrder[id] ?? []) : [])].filter((c) => nodes[c]);
        dispatch({ type: "duplicate", id, copies: Object.fromEntries(copied.map((c) => [c, genId(nodes[c].type)])) });
      },
      updateTable: (id, data, label, move) => dispatch({ type: "updateTable", id, data, label, move }),
      updateGraph: (id, options) => dispatch({ type: "updateGraph", id, options, at: Date.now() }),
      updateFigure: (id, figure) => dispatch({ type: "updateFigure", id, figure, at: Date.now() }),
      stylePoints: (tableId, keys, style, by) => dispatch({ type: "stylePoints", tableId, keys, style, by }),
      setNotes: (id, notes, runs) => dispatch({ type: "setNotes", id, notes, runs, at: Date.now() }),
      setTags: (id, tags) => dispatch({ type: "setTags", id, tags }),
      setFolders: (edit, label) => dispatch({ type: "setFolders", edit, label }),
      openSelector: (selector) => dispatch({ type: "openSelector", selector }),
      closeSelector: () => dispatch({ type: "closeSelector" }),
      reorderRoot: (order) => dispatch({ type: "reorderRoot", order }),
      reorderChildren: (parentId, order) => dispatch({ type: "reorderChildren", parentId, order }),
      undo: () => dispatch({ type: "undo" }),
      redo: () => dispatch({ type: "redo" }),
      loadProject: (payload) => dispatch({ type: "load", ...payload }),
      markProjectSaved: (filePath, savedRevision) => dispatch({ type: "markSaved", filePath, savedRevision }),
    }),
    [],
  );

  const value = React.useMemo<ProjectContextValue>(() => {
    const activeNode = state.activeNodeId ? (state.nodes[state.activeNodeId] ?? null) : null;
    const activeTableId = !activeNode ? null : activeNode.type === "table" ? activeNode.id : activeNode.parentId;

    return {
      ...actions,
      nodes: state.nodes,
      activeNodeId: state.activeNodeId,
      activeNode,
      activeTableId,
      selector: state.selector,
      filePath: state.filePath,
      isDirty: state.isDirty,
      issues: state.issues,
      undoName: state.past.at(-1)?.label,
      redoName: state.future.at(-1)?.label,
    };
  }, [state, actions]);

  // The outline as text: editing what a table or a graph holds leaves it the same, so
  // the outline stays the same object and the sidebar doesn't redraw.
  const roots = state.rootOrder.flatMap((id) => (state.nodes[id] ? [state.nodes[id]] : []));
  const outlineText = JSON.stringify({
    tables: entriesOf(roots.filter((n) => n.type === "table"))
      .flatMap((e) => e.tables)
      .map((n) => ({ ...outlineNode(n), children: childrenOf(state, n.id).map(outlineNode) })),
    figures: roots.filter((n) => n.type === "figure").map(outlineNode),
  });
  const outline = React.useMemo<Outline>(
    () => ({ ...JSON.parse(outlineText), activeNodeId: state.activeNodeId }),
    [outlineText, state.activeNodeId],
  );

  return (
    <ActionsContext.Provider value={actions}>
      <OutlineContext.Provider value={outline}>
        <ProjectContext.Provider value={value}>{children}</ProjectContext.Provider>
      </OutlineContext.Provider>
    </ActionsContext.Provider>
  );
}

function useProjectContext<T>(context: React.Context<T | null>): T {
  const value = React.useContext(context);
  if (!value) throw new Error("The project's hooks must be used inside <ProjectProvider>");
  return value;
}

/** The whole project: redraws with any change to it. */
export const useProjectStore = () => useProjectContext(ProjectContext);
/** What changes the project, and a look at it: never redraws. */
export const useProjectActions = () => useProjectContext(ActionsContext);
/** The sidebar's outline: redraws when a name, the order, what a graph draws or the selection changes. */
export const useOutline = () => useProjectContext(OutlineContext);
