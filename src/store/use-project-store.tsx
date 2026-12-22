// The project in a window: its reducer (project.ts) and three contexts, so a part redraws only
// with what it reads: the whole project, its actions (which never change), or the outline.
import * as React from "react";
import {
  type ProjectNode,
  type TableData,
  type Summary,
  type TableType,
  type GraphType,
  type GraphOptions,
  type PointStyle,
  type NoteRun,
  type TagColor,
  type Transform,
  type Figure,
} from "./types";
import { TRANSFORM_NAMES, transformTable } from "../lib/transform";
import type { AnalysisParams, AnalysisType } from "../stats/types";
import { TABLES } from "../views/tables";
import { GRAPHS, graphGlyph, newGraphOptions, type GraphGlyph } from "../views/graphs";
import { ANALYSES } from "../stats";
import type { ProjectIssue } from "./project-file";
import { type TableMove } from "./references";
import { type FolderEdit } from "../lib/folders";
import { changedRange } from "../views/tables/table-data";
import { showFound } from "./use-search";
import { newFigure } from "../views/figures/figure";
import {
  genId,
  isEdited,
  listed,
  makeInitialState,
  reducer,
  type LoadedProject,
  type ProjectState,
  type Selector,
} from "./project";
export type { ProjectNode } from "./types";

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
  loadProject: (project: LoadedProject) => void;
  /** Its file now holds `saved`, the project as it was written. */
  markProjectSaved: (filePath: string, saved: ProjectState) => void;
}

interface ProjectContextValue extends ProjectActions {
  nodes: Record<string, ProjectNode>;
  activeNodeId: string | null;
  activeNode: ProjectNode | null;
  activeTableId: string | null;
  selector: Selector | null;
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

  const actions = React.useMemo<ProjectActions>(() => {
    // What changes in the table shown is selected there, and scrolled to, as in Excel.
    const travel = (type: "undo" | "redo") => {
      const { nodes, activeNodeId: id } = latest.current;
      const now = reducer(latest.current, { type });
      dispatch({ type });
      const [before, after] = [nodes[id ?? ""]?.data, now.nodes[id ?? ""]?.data];
      const g = before && after && changedRange(before, after);
      if (g) showFound(id!, { cell: { r: g.r0, c: g.c0 }, to: { r: g.r1, c: g.c1 } });
    };
    return {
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
      undo: () => travel("undo"),
      redo: () => travel("redo"),
      loadProject: (project) => dispatch({ type: "load", ...project }),
      markProjectSaved: (filePath, saved) => dispatch({ type: "markSaved", filePath, saved }),
    };
  }, []);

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
      isDirty: isEdited(state),
      issues: state.issues,
      undoName: state.past.at(-1)?.label,
      redoName: state.future.at(-1)?.label,
    };
  }, [state, actions]);

  // The outline as text: editing what a table or a graph holds leaves it the same, so
  // the outline stays the same object and the sidebar doesn't redraw.
  const { tables, figures } = listed(state);
  const outlineText = JSON.stringify({
    tables: tables.map((n) => ({ ...outlineNode(n), children: childrenOf(state, n.id).map(outlineNode) })),
    figures: figures.map(outlineNode),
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
