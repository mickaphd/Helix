/// <reference types="node" />
// What every check shares: the list they join (`check`), reading a file, drawing a graph as
// the app does, and the project, tables and options several of them start from.
import { parseProjectFile, serializeProjectFile, type ProjectFilePayload } from "../../src/store/project-file";
import type { GraphOptions, GraphType, ProjectNode, TableData, TableType } from "../../src/store/types";
import { newGroupedTable, renameGroup, writeBlock } from "../../src/views/tables/table-data";
import { GRAPHS, graphSeries, newGraphOptions, plotColumns } from "../../src/views/graphs";
import type { GraphFigure } from "../../src/views/graphs/plot/plotly";
import { paintOf } from "../../src/views/graphs/plot/paint";
import { readTable } from "../../src/lib/dataset";

export const checks: [string, () => void | Promise<void>][] = [];
export const check = (name: string, fn: () => void | Promise<void>) => checks.push([name, fn]);

export const read = (text: string) => {
  const result = parseProjectFile(JSON.parse(text));
  if ("error" in result) throw new Error(result.error);
  return result;
};

export const table: ProjectNode = {
  id: "t1",
  type: "table",
  name: "Doses",
  parentId: null,
  tableType: "xy",
  data: {
    columns: ["Title", "X", "Y1"],
    rows: [
      ["a", "1", "2.5"],
      [null, "2", null],
    ],
    excluded: ["0,2"],
  },
};
export const analysis: ProjectNode = {
  id: "a1",
  type: "analysis",
  name: "Fit",
  parentId: "t1",
  analysisType: "linear-regression",
  analysisParams: { y: "Y1", forceOrigin: true },
};
export const graph: ProjectNode = {
  id: "g1",
  type: "graph",
  name: "Plot",
  parentId: "t1",
  graphType: "xy-scatter",
  graphOptions: {
    ...newGraphOptions("xy-scatter"),
    title: "My Title",
    yMax: 10,
    regAnalysisId: "a1",
    series: { Y1: { color: "#D55E00" } },
    points: { "Y1#0": { color: "#0072B2", size: 10 } },
  },
};
/** `data` drawn as a graph of `type`, as the app draws it: the columns it plots, each
 *  series in its color, the rows' titles. */
export function figureOf(type: GraphType, data: TableData, options: GraphOptions): GraphFigure {
  const { family } = GRAPHS[type];
  const tableType: TableType = family === "xy" ? "xy" : family === "grouped" ? "grouped" : "column";
  const table = readTable(data);
  const paint = paintOf(options, graphSeries(type, data, tableType, options).length);
  return GRAPHS[type].build(plotColumns(table, type, options, tableType), options, paint, table.titles);
}

export const payload: ProjectFilePayload = {
  nodes: { t1: table, a1: analysis, g1: graph },
  rootOrder: ["t1"],
  childOrder: { t1: ["g1", "a1"] },
  activeNodeId: "g1",
};

/** The project as a file's JSON, to change before reading it. */
export const fileOf = () => JSON.parse(serializeProjectFile(payload));

// Two columns, A and B, of two values each.
export const twoColumns: TableData = {
  columns: ["Title", "A", "B"],
  rows: [
    [null, "1", "2"],
    [null, "3", "4"],
  ],
};

// A volcano's genes, one per row; the first has no P value, so it isn't drawn.
export const genes = {
  columns: ["Title", "Gene", "LFC", "P"],
  rows: [
    [null, "A1", "2", ""],
    [null, "B2", "0.1", "0.5"],
    [null, "C3", "-3", "0.001"],
  ],
};

export const volcanoOptions: GraphOptions = {
  ...newGraphOptions("volcano"),
  volcanoX: "LFC",
  volcanoY: "P",
  volcanoLabel: "Gene",
  volcanoYIsPValue: true,
};

export const grouped = (): TableData => {
  let t = newGroupedTable(2, 3); // A:Y1 A:Y2 A:Y3 B:Y1 B:Y2 B:Y3
  t = writeBlock(t, 0, 0, [["r1", "a1", "a2", "a3", "b1", "b2", "b3"]], "grouped");
  t = renameGroup(t, "B", "Treated");
  return { ...t, excluded: ["0,4"] }; // Treated:Y1
};

export const treatments = (columns: string[]): TableData => ({
  columns: ["Title", ...columns],
  rows: [1, 2, 3].map((r) => [null, ...columns.map((_, c) => String(r + c))]),
});
