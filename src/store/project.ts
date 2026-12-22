// The project: its tables, analyses, graphs and figures (`nodes`), their order in the sidebar,
// the item shown, and project-wide Undo (the content before each change). A pure reducer,
// which the tests drive directly; use-project-store.tsx gives it to the window.
import {
  DEFAULT_GRAPH_OPTIONS,
  NODE_NAMES,
  type NodeType,
  type ProjectNode,
  type TableData,
  type GraphOptions,
  type PointStyle,
  type NoteRun,
  type TableFolder,
  type TagColor,
  type Figure,
} from "./types";
import { transformTable } from "../lib/transform";
import type { AnalysisPickerValue } from "../stats/types";
import { TABLES } from "../views/tables";
import { growPoints, stylePoints } from "../views/graphs/plot/selection";
import { typedRefLine } from "../views/graphs/plot/ref-source";
import type { ProjectIssue } from "./project-file";
import { followControl, followRefLines, followRows, followTable, type TableMove } from "./references";
import { entriesOf, type FolderEdit } from "../lib/folders";

/** What the universal selector is currently choosing. */
export type Selector =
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
export interface Content {
  nodes: Record<string, ProjectNode>;
  /** The tables and figures, in sidebar order. */
  rootOrder: string[];
  /** Each table's analyses and graphs, in sidebar order. */
  childOrder: Record<string, string[]>;
}

/** A project as it is opened. */
export interface LoadedProject extends Content {
  activeNodeId: string | null;
  /** null: a project not saved anywhere yet (the sample project). */
  filePath: string | null;
  /** Changed as it was read (repaired, or from an older Helix): it opens edited, so saving
   *  keeps it as it is now. */
  edited?: boolean;
  /** What couldn't be read as it was. */
  issues?: ProjectIssue[];
}

export interface ProjectState extends Content {
  activeNodeId: string | null;
  selector: Selector | null;
  /** Path of the `.hlx` file this project was opened from / last saved to. */
  filePath: string | null;
  /** The content as its file holds it (none: opened edited): any other is unsaved changes
   *  (`isEdited`), so an Undo back to it leaves none. */
  saved: Content | null;
  /** What of its file couldn't be read as it was (`Warnings`), until it is saved. */
  issues: ProjectIssue[];
  /** Undo and Redo: the content before each change (newest last), and after each undo,
   *  each with the change's name for the Edit menu ("Undo Paste"). */
  past: Step[];
  future: Step[];
  /** The last change, so quick edits to the same graph (typing a title) undo together. */
  lastChange: { key: string; at: number } | null;
}

/** A content to come back to: the change it was before (or after), and the item then shown. */
type Step = { label: string; content: Content; shown: string | null };

const contentOf = ({ nodes, rootOrder, childOrder }: Content): Content => ({ nodes, rootOrder, childOrder });
/** Whether two contents are one: every change makes new objects, so by reference. */
export const sameContent = (a: Content | null, b: Content | null) =>
  a?.nodes === b?.nodes && a?.rootOrder === b?.rootOrder && a?.childOrder === b?.childOrder;
/** Whether the project has changes its file doesn't hold. */
export const isEdited = (state: ProjectState) => !sameContent(state, state.saved);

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
  | ({ type: "load" } & LoadedProject)
  /** `saved`: what was written, which an edit made meanwhile isn't in. */
  | { type: "markSaved"; filePath: string; saved: Content };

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

export function genId(type: NodeType | "folder"): string {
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
  return opened({
    nodes: { [first.id]: first },
    rootOrder: [first.id],
    childOrder: { [first.id]: [] },
    activeNodeId: first.id,
    filePath: null,
  });
}

const opened = ({ activeNodeId, filePath, edited, issues = [], ...project }: LoadedProject): ProjectState => ({
  ...contentOf(project),
  activeNodeId,
  selector: null,
  filePath,
  saved: edited ? null : contentOf(project),
  issues,
  past: [],
  future: [],
  lastChange: null,
});

/** Whether a setting is chosen again as it is: no change, so no Undo step. */
const alike = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function arraysEqual(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/** The roots as the sidebar lists them: tables (each folder's together), then figures. */
export function listed({ rootOrder, nodes }: ProjectState) {
  const roots = rootOrder.flatMap((id) => (nodes[id] ? [nodes[id]] : []));
  return {
    tables: entriesOf(roots.filter((n) => n.type === "table")).flatMap((e) => e.tables),
    figures: roots.filter((n) => n.type === "figure"),
  };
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
      return { ...state, nodes, rootOrder, childOrder, activeNodeId: node.id };
    }
    case "setActive":
      return { ...state, activeNodeId: action.id };
    case "rename": {
      const node = state.nodes[action.id];
      if (!node || node.name === action.name) return state;
      return {
        ...state,
        nodes: { ...state.nodes, [action.id]: { ...node, name: action.name } },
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
      // The item shown removed, its neighbor in the sidebar shows, as in the Finder: an
      // analysis's or graph's table, else the next item (the one before at the end) of its kind
      // (table, figure) and of its folder first, so no folder opens nor the list jumps elsewhere.
      const neighbor = () => {
        const gone = state.nodes[action.id];
        const { tables, figures } = listed(state);
        const ids = [...tables, ...figures].map((n) => n.id);
        const at = ids.indexOf(action.id);
        const near = [...ids.slice(at + 1), ...ids.slice(0, at).reverse()].filter((id) => !remove.has(id));
        const alike = (id: string) => nodes[id].type === gone.type;
        return (
          gone.parentId ??
          near.find((id) => alike(id) && nodes[id].folder?.id === gone.folder?.id) ??
          near.find(alike) ??
          near[0] ??
          null
        );
      };
      const activeNodeId = state.activeNodeId && remove.has(state.activeNodeId) ? neighbor() : state.activeNodeId;
      return { ...state, nodes, rootOrder, childOrder, activeNodeId };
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
        return { ...state, nodes, childOrder: { ...state.childOrder, [pid]: placed }, activeNodeId: id };
      if (source.type !== "table") return { ...state, nodes, rootOrder: placed, activeNodeId: id };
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
      };
    }
    case "updateTable": {
      const node = state.nodes[action.id];
      if (!node || node.type !== "table" || node.data === action.data) return state;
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
        const values = ["rows", "columns", "excluded", "groups", "replicates", "factors"] as const;
        if (values.every((k) => before.data?.[k] === data[k])) return;
        for (const t of Object.values(nodes)) {
          if (t.transform?.from !== id) continue;
          const transform = followControl(t.transform, action.move);
          nodes[t.id] = { ...t, transform };
          update(t.id, transformTable(data, t.tableType!, transform, t.data));
        }
      };
      update(action.id, action.data);
      return { ...state, nodes };
    }
    case "updateGraph": {
      const node = state.nodes[action.id];
      const whole = (options?: Partial<GraphOptions>) => ({ ...DEFAULT_GRAPH_OPTIONS, ...options });
      if (!node || node.type !== "graph" || alike(whole(node.graphOptions), whole(action.options))) return state;
      return {
        ...state,
        nodes: { ...state.nodes, [action.id]: { ...node, graphOptions: action.options } },
      };
    }
    case "updateFigure": {
      const node = state.nodes[action.id];
      if (!node || node.type !== "figure" || alike(node.figure, action.figure)) return state;
      return { ...state, nodes: { ...state.nodes, [action.id]: { ...node, figure: action.figure } } };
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
      return { ...state, nodes };
    }
    case "setNotes": {
      const node = state.nodes[action.id];
      if (!node) return state;
      const { notes, noteRuns, ...rest } = node;
      const { runs } = action;
      if ((notes ?? "") === action.notes && alike(noteRuns, runs)) return state;
      const next = action.notes ? { ...rest, notes: action.notes, ...(runs && { noteRuns: runs }) } : rest;
      return { ...state, nodes: { ...state.nodes, [action.id]: next } };
    }
    case "setTags": {
      const node = state.nodes[action.id];
      if (!node || alike(node.tags ?? [], action.tags)) return state;
      const { tags: _, ...rest } = node;
      return {
        ...state,
        nodes: { ...state.nodes, [action.id]: action.tags.length ? { ...rest, tags: action.tags } : rest },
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
        Object.keys(folders).every((id) => alike(nodes[id].folder, state.nodes[id].folder));
      return same ? state : { ...state, nodes, rootOrder };
    }
    case "openSelector":
      return { ...state, selector: action.selector };
    case "closeSelector":
      return { ...state, selector: null };
    case "reorderRoot":
      if (arraysEqual(state.rootOrder, action.order)) return state;
      return { ...state, rootOrder: action.order };
    case "reorderChildren":
      if (arraysEqual(state.childOrder[action.parentId] ?? [], action.order)) return state;
      return {
        ...state,
        childOrder: { ...state.childOrder, [action.parentId]: action.order },
      };
    case "undo":
    case "redo": {
      const undo = action.type === "undo";
      const stack = undo ? state.past : state.future;
      const restored = stack.at(-1);
      if (!restored) return state;
      const current = { label: restored.label, content: contentOf(state), shown: state.activeNodeId };
      const rest = stack.slice(0, -1);
      const history = undo
        ? { past: rest, future: [...state.future, current] }
        : { past: [...state.past, current], future: rest };
      // Stay on the item shown, unless it leaves with the change: then the one shown before.
      const stays = restored.content.nodes[state.activeNodeId ?? ""];
      const activeNodeId = stays ? state.activeNodeId : restored.shown;
      return { ...state, ...restored.content, ...history, activeNodeId, lastChange: null };
    }
    case "load":
      return opened(action);
    case "markSaved":
      return { ...state, filePath: action.filePath, saved: contentOf(action.saved), issues: [] };
  }
}

// The changes Undo can take back, once they change something.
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
  if (next === state || !UNDOABLE.has(action.type)) return next;

  // Quick edits to one graph's format or one figure, or to one item's note, undo together.
  const change =
    action.type === "updateGraph" || action.type === "updateFigure"
      ? { key: `${action.type} ${action.id}`, at: action.at }
      : action.type === "setNotes"
        ? { key: `notes ${action.id}`, at: action.at }
        : null;
  const merged = change && state.lastChange?.key === change.key && change.at - state.lastChange.at < MERGE_MS;
  const before = { label: changeName(action), content: contentOf(state), shown: state.activeNodeId };
  return {
    ...next,
    past: merged ? state.past : [...state.past, before].slice(-MAX_UNDO),
    future: [],
    lastChange: change,
  };
}
