/// <reference types="node" />
// Checks of tables: edits keeping every value where it belongs, renamed columns and moved
// rows followed by analyses and graphs, names pasted, tables computed from another.
import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { serializeProjectFile } from "../../src/store/project-file";
import {
  DEFAULT_GRAPH_OPTIONS,
  type GraphOptions,
  type GraphType,
  type ProjectNode,
  type TableType,
  type TableData,
} from "../../src/store/types";
import { TABLES } from "../../src/views/tables";
import { graphOptions, newGraphOptions } from "../../src/views/graphs";
import { analysisOptions } from "../../src/views/analyses";
import { tCrit95 } from "../../src/lib/student-t";
import {
  columnsBeyond,
  separatedNumbers,
  convertSeparators,
  deleteColumns,
  fillRange,
  freshColumnNames,
  newGroupedTable,
  valuesIn,
  changedRange,
  dataEdge,
  parseTSV,
  toTSV,
  excludedIn,
  regroupTable,
  setColumnWidths,
  renameSubColumn,
  replicateXY,
  rowsDeleted,
  rowsInserted,
  transposed,
  writeBlock,
  pasteNames,
} from "../../src/views/tables/table-data";
import { followTable } from "../../src/store/references";
import { pairKey } from "../../src/lib/columns";
import { readTable, splitXY, xyPoints } from "../../src/lib/dataset";
import { makeInitialState, reducer } from "../../src/store/project";
import { transformTable } from "../../src/lib/transform";
import { check, read, table, analysis, graph, fileOf, figureOf, grouped, treatments } from "./shared";

check("fewer sub-columns keep each value in its group", () => {
  const t = regroupTable(grouped(), 2, 2);
  deepStrictEqual(t.columns, ["Title", "A:Y1", "A:Y2", "Treated:Y1", "Treated:Y2"]);
  deepStrictEqual(t.rows[0], ["r1", "a1", "a2", "b1", "b2"]);
  deepStrictEqual(t.excluded, ["0,3"]);
});

check("an exclusion is its value's: kept when corrected, gone when cleared", () => {
  const t = {
    columns: ["Title", "A", "B"],
    rows: [
      ["r1", "1", "2"],
      ["r2", "900", "4"],
    ],
    excluded: ["1,1", "0,2"],
  };
  const at = (r: number, c: number) => ({ r0: r, r1: r, c0: c, c1: c });
  const type = (d: TableData, v: string | null) => writeBlock(d, 1, 1, [[v]], "column");
  deepStrictEqual(type(t, "90").excluded, ["1,1", "0,2"]);
  for (const cleared of [fillRange(t, at(1, 1), null), type(t, null), type(t, "")]) {
    deepStrictEqual(cleared.excluded, ["0,2"]);
    const again = type(cleared, "9");
    deepStrictEqual([again.rows[1][1], again.excluded], ["9", ["0,2"]]);
  }
  // A cell left empty and excluded by an older Helix: what is typed there counts too.
  deepStrictEqual(type({ ...t, rows: [t.rows[0], ["r2", null, "4"]] }, "9").excluded, ["0,2"]);
  deepStrictEqual(fillRange(t, { r0: 0, r1: 1, c0: 1, c1: 2 }, null).excluded, undefined);

  // Undo brings the value back, excluded.
  let s = reducer(makeInitialState(), { type: "load", ...read(JSON.stringify(fileOf())).project, filePath: null });
  const id = Object.values(s.nodes).find((n) => n.data?.excluded)!.id;
  const before = s.nodes[id].data!;
  const [r, c] = before.excluded![0].split(",").map(Number);
  s = reducer(s, { type: "updateTable", id, data: fillRange(before, at(r, c), null), label: "Clear" });
  ok(!s.nodes[id].data!.excluded?.includes(`${r},${c}`));
  deepStrictEqual(reducer(s, { type: "undo" }).nodes[id].data, before);
});

check("more groups and sub-columns add empty ones after the data", () => {
  const t = regroupTable(grouped(), 3, 4);
  deepStrictEqual(t.columns.slice(1, 5), ["A:Y1", "A:Y2", "A:Y3", "A:Y4"]);
  deepStrictEqual(t.columns.slice(-4), ["C:Y1", "C:Y2", "C:Y3", "C:Y4"]);
  deepStrictEqual(t.rows[0].slice(5, 9), ["b1", "b2", "b3", null]);
});

check("a sub-column renamed is renamed in every group, and keeps its name and values", () => {
  const { data, renamed } = renameSubColumn(grouped(), 0, "Mouse 1");
  deepStrictEqual(data.columns, ["Title", "A:Mouse 1", "A:Y2", "A:Y3", "Treated:Mouse 1", "Treated:Y2", "Treated:Y3"]);
  deepStrictEqual(renamed, { "A:Y1": "A:Mouse 1", "Treated:Y1": "Treated:Mouse 1" });
  const t = grouped();
  for (const name of ["", "Y2", "a:b", "Y1"]) strictEqual(renameSubColumn(t, 0, name).data, t); // refused
  // More groups and sub-columns: every group takes the names, a new sub-column a free Y.
  const more = regroupTable(renameSubColumn(t, 0, "Y5").data, 3, 5);
  deepStrictEqual(more.columns.slice(-5), ["C:Y5", "C:Y2", "C:Y3", "C:Y4", "C:Y6"]);
  deepStrictEqual(more.rows[0].slice(6, 11), ["b1", "b2", "b3", null, null]);
  const fewer = regroupTable(data, 2, 2);
  deepStrictEqual(fewer.columns, ["Title", "A:Mouse 1", "A:Y2", "Treated:Mouse 1", "Treated:Y2"]);
  deepStrictEqual(fewer.rows[0], ["r1", "a1", "a2", "b1", "b2"]);
  deepStrictEqual(fewer.excluded, ["0,3"]);
});

check("fewer groups or sub-columns ask first only when they hold values", () => {
  const t = regroupTable(grouped(), 3, 4); // C and every Y4 are empty
  ok(valuesIn(regroupTable(t, 2, 4)) === valuesIn(t));
  ok(valuesIn(regroupTable(t, 3, 3)) === valuesIn(t));
  ok(valuesIn(regroupTable(t, 1, 4)) < valuesIn(t)); // Treated
  ok(valuesIn(regroupTable(t, 3, 2)) < valuesIn(t)); // A:Y3, Treated:Y3
  ok(valuesIn(regroupTable(t, 3, 5)) === valuesIn(t));
});

check("a column gone takes its width with it: a new one of its name starts at the default", () => {
  const wide = { columns: ["Title", "A", "B", "C"], rows: [], widths: { A: 200, C: 150 } };
  deepStrictEqual(deleteColumns(wide, 3, 1).widths, { A: 200 });
  strictEqual(deleteColumns(wide, 1, 1).widths?.A, undefined);
  const t = { ...regroupTable(grouped(), 2, 3), widths: { "A:Y3": 120, "A:Y1": 90 } };
  deepStrictEqual(regroupTable(t, 2, 2).widths, { "A:Y1": 90 });
});

check("an XY table takes replicates and gives them back, every value in its data set", () => {
  const single: TableData = {
    columns: ["Title", "Dose", "Ctl", "Dose: 5"],
    rows: [
      ["a", "1", "10", "20"],
      ["b", "2", "11", null],
    ],
    excluded: ["1,2"],
  };
  const { data: three, renamed } = replicateXY(single, 3);
  deepStrictEqual(three.columns, [
    "Title",
    "Dose",
    "Ctl:Y1",
    "Ctl:Y2",
    "Ctl:Y3",
    "Dose- 5:Y1",
    "Dose- 5:Y2",
    "Dose- 5:Y3",
  ]);
  deepStrictEqual(renamed, { "Dose: 5": "Dose- 5" });
  deepStrictEqual([three.groups, three.replicates], [2, 3]);
  deepStrictEqual(three.rows[0], ["a", "1", "10", null, null, "20", null, null]);
  deepStrictEqual(three.excluded, ["1,2"]);
  // Read: X, then each data set with its replicates.
  const typed = writeBlock(three, 0, 3, [["12", "14"]], "xy");
  const { x, ys } = splitXY(readTable(typed).columns);
  deepStrictEqual([x?.name, ys.map((s) => s.name)], ["Dose", ["Ctl", "Dose- 5"]]);
  deepStrictEqual(xyPoints(x!, ys[0]), {
    x: [1, 1, 1],
    y: [10, 12, 14],
    rows: [0, 0, 0],
    columns: ["Ctl:Y1", "Ctl:Y2", "Ctl:Y3"],
  });
  // More data sets are named as an XY table's are; one replicate gives the plain columns back.
  deepStrictEqual(regroupTable(three, 3, 3, "xy").columns.slice(-3), ["C:Y1", "C:Y2", "C:Y3"]);
  // A column still named as a new one takes the letter of its place.
  const fresh = replicateXY({ columns: ["Title", "X", "Y1", "Dose", "Y3"], rows: [] }, 2);
  deepStrictEqual(fresh.data.columns, ["Title", "X", "A:Y1", "A:Y2", "Dose:Y1", "Dose:Y2", "C:Y1", "C:Y2"]);
  deepStrictEqual(fresh.renamed, { Y1: "A", Y3: "C" });
  const back = replicateXY(typed, 1).data;
  deepStrictEqual(back.columns, ["Title", "Dose", "Ctl", "Dose- 5"]);
  deepStrictEqual([back.groups, back.replicates, back.rows[0]], [undefined, undefined, ["a", "1", "10", "20"]]);
  // A file keeps an XY table's replicates after its X, and puts wrong counts straight.
  const file = fileOf();
  file.project.nodes.t1.data = { ...three, groups: 7 };
  deepStrictEqual(read(JSON.stringify(file)).project.nodes.t1.data, JSON.parse(JSON.stringify(three)));
});

check("an XY table with a renamed X gets Y columns, not a second X", () => {
  deepStrictEqual(freshColumnNames(["Title", "Dose", "Y1"], "xy", 2), ["Y2", "Y3"]);
  deepStrictEqual(freshColumnNames(["Title"], "xy", 2), ["X", "Y1"]);
});

check("a new column is named for its place: a renamed one never frees its name", () => {
  deepStrictEqual(freshColumnNames(["Title", "Control", "B", "C"], "column", 2), ["D", "E"]);
  deepStrictEqual(freshColumnNames(["Title", "A", "C"], "column", 2), ["D", "E"]); // C, the 3rd's, is taken
  deepStrictEqual(freshColumnNames(["Title", "Time", "Vehicle"], "survival", 1), ["Group B"]);
});

check("too large a number to be one is text", () => {
  deepStrictEqual(
    readTable({
      columns: ["Title", "A"],
      rows: [
        [null, "1e999"],
        [null, "1e300"],
      ],
    }).columns[0].values,
    [1e300],
  );
});

// ── Renamed columns and moved rows ───────────────────────────────────────

check("a column whose name holds ':' keeps its points' styles when renamed", () => {
  const node: ProjectNode = {
    id: "g",
    type: "graph",
    name: "G",
    parentId: "t",
    graphType: "individual",
    graphOptions: { ...DEFAULT_GRAPH_OPTIONS, points: { "Dose: 5#0": { color: "#ff0000" } } },
  };
  const o = followTable(node, { renamed: { "Dose: 5": "Low" } }, ["Title", "Low"]).graphOptions!;
  deepStrictEqual(o.points, { "Low#0": { color: "#ff0000" } });
  const kept = followTable(node, { renamed: { Dose: "X" } }, ["Title", "Dose: 5", "X"]).graphOptions!;
  deepStrictEqual(kept.points, { "Dose: 5#0": { color: "#ff0000" } });
});

check("a paste wider than a grouped table says how many columns didn't fit", () => {
  const grouped = newGroupedTable(2, 2); // Title + 4 sub-columns
  strictEqual(columnsBeyond(grouped, 3, [["1", "2", "3", "4"]]), 2);
  strictEqual(columnsBeyond(grouped, 1, [["1", "2"]]), 0);
  strictEqual(columnsBeyond({ columns: ["Title", "A"], rows: [] }, 1, [["1", "2", "3"]]), 0);
});

check("analyses follow renamed columns", () => {
  const regression = followTable(analysis, { renamed: { Y1: "Response" } }, []);
  deepStrictEqual(regression.analysisParams, { y: "Response", forceOrigin: true });
  const multiple = followTable(
    {
      ...analysis,
      analysisType: "multiple-regression",
      analysisParams: { dependent: "Y1", predictors: ["Age", "BMI"] },
    },
    { renamed: { BMI: "Body mass" } },
    [],
  );
  deepStrictEqual(multiple.analysisParams, { dependent: "Y1", predictors: ["Age", "Body mass"] });
  const chosen = followTable(
    { ...analysis, analysisType: "anova", analysisParams: { posthoc: "tukey", sets: ["Control", "A", "B"] } },
    { renamed: { A: "Treated" } },
    [],
  );
  deepStrictEqual(chosen.analysisParams, { posthoc: "tukey", sets: ["Control", "Treated", "B"] });
});

check("graphs follow renamed columns, groups, compared pairs and colors", () => {
  const node: ProjectNode = {
    ...graph,
    graphOptions: {
      ...DEFAULT_GRAPH_OPTIONS,
      xVariable: "Y1",
      volcanoGroupA: "A",
      sigPairs: [pairKey("Y1", "Y2"), pairKey("Y2", "Y3")],
      title: "Y1",
      series: { Y1: { color: "#D55E00" }, Y2: { color: "#0072B2" } },
    },
  };
  const o = followTable(node, { renamed: { Y1: "Drug", A: "Control" } }, ["Title", "Drug", "Y2", "Y3"]).graphOptions!;
  strictEqual(o.xVariable, "Drug");
  strictEqual(o.volcanoGroupA, "Control");
  deepStrictEqual(o.sigPairs, [pairKey("Drug", "Y2"), pairKey("Y2", "Y3")]);
  deepStrictEqual(o.series, { Drug: { color: "#D55E00" }, Y2: { color: "#0072B2" } });
  strictEqual(o.title, "Y1"); // the user's text is left alone
});

check("styled points follow moved rows, renamed columns and groups, and leave with their column", () => {
  const styled = (
    points: Record<string, { size: number }>,
    columns: string[],
    move: Parameters<typeof followTable>[1],
  ) => followTable({ ...graph, graphOptions: { ...graph.graphOptions!, points } }, move, columns).graphOptions!.points;
  const points = { "Y1#0": { size: 1 }, "Y1#3": { size: 2 } };
  deepStrictEqual(styled(points, ["Title", "Y1"], { rows: rowsInserted(1, 2) }), {
    "Y1#0": { size: 1 },
    "Y1#5": { size: 2 },
  });
  deepStrictEqual(styled(points, ["Title", "Y1"], { rows: rowsDeleted(0, 1) }), { "Y1#2": { size: 2 } });
  deepStrictEqual(styled(points, ["Title", "Dose"], { renamed: { Y1: "Dose" } }), {
    "Dose#0": { size: 1 },
    "Dose#3": { size: 2 },
  });
  deepStrictEqual(styled({ "A:Y1#1": { size: 3 } }, ["Title", "Ctrl:Y1"], { renamed: { A: "Ctrl" } }), {
    "Ctrl:Y1#1": { size: 3 },
  });
  strictEqual(styled(points, ["Title", "Y2"], {}), undefined); // its column was deleted
  // A center of replicates ("A#1") follows its group; a column given replicates styles their center.
  deepStrictEqual(styled({ "A#1": { size: 3 } }, ["Title", "Ctrl:Y1"], { renamed: { A: "Ctrl" } }), {
    "Ctrl#1": { size: 3 },
  });
  deepStrictEqual(styled(points, ["Title", "Y1:Y1", "Y1:Y2"], {}), points);
  deepStrictEqual(styled({ "Y1:Y1#0": { size: 1 } }, ["Title", "Y1"], {}), { "Y1#0": { size: 1 } });
});

check("deleting a column drops its points' styles, even with no move given", () => {
  let s = makeInitialState();
  const tableId = s.rootOrder[0];
  const data: TableData = { columns: ["Title", "A", "B"], rows: [[null, "1", "2"]] };
  s = reducer(s, { type: "updateTable", id: tableId, data, label: "Typing" });
  const g = {
    ...graph,
    id: "g9",
    parentId: tableId,
    graphOptions: { ...graph.graphOptions!, points: { "A#0": { size: 9 }, "B#0": { size: 9 } } },
  };
  s = reducer(s, { type: "create", node: g });
  s = reducer(s, {
    type: "updateTable",
    id: tableId,
    data: { columns: ["Title", "A"], rows: [[null, "1"]] },
    label: "Delete Column",
  });
  deepStrictEqual(s.nodes.g9.graphOptions!.points, { "A#0": { size: 9 } });
});

// ── Tables computed from another ────────────────────────────────────────

const cellsOf = (data: TableData) => data.rows.map((row) => row.slice(1));

check("a transformed table transforms each value, its X, titles and exclusions kept", () => {
  const column: TableData = {
    columns: ["Title", "Ctrl", "Drug"],
    rows: [
      ["a", "10", "100"],
      ["b", "0", "text"],
      ["c", "1000", "-1"],
      ["d", "100", "50"],
    ],
    excluded: ["3,1"], // Ctrl's 100: transformed, still excluded, in no mean
  };
  const t = (kind: string, more = {}) =>
    transformTable(column, "column", { from: "t", kind, ...more } as Parameters<typeof transformTable>[2]);
  deepStrictEqual(cellsOf(t("log10")), [
    ["1", "2"],
    [null, null],
    ["3", null],
    ["2", "1.698970004"],
  ]);
  deepStrictEqual(
    t("log10").rows.map((r) => r[0]),
    ["a", "b", "c", "d"],
  );
  deepStrictEqual(t("log10").excluded, ["3,1"]);
  // Ctrl: 0 to 1000 (its 100 excluded); Drug: −1 to 100.
  deepStrictEqual(cellsOf(t("normalize")), [
    ["1", "100"],
    ["0", null],
    ["100", "0"],
    ["10", "50.4950495"],
  ]);
  // Of Ctrl's mean, (10 + 0 + 1000) / 3.
  deepStrictEqual(cellsOf(t("percent-of-control", { control: "Ctrl" }))[0], ["2.97029703", "29.7029703"]);
  const z = cellsOf(t("z-score", { within: "set" }));
  strictEqual(z[1][0], "-0.5860318449"); // (0 − 336.67) / 574.48
  // A row's z-scores are of its own values; one value has none.
  deepStrictEqual(cellsOf(t("z-score", { within: "row" }))[0], ["-0.7071067812", "0.7071067812"]);
  deepStrictEqual(cellsOf(t("z-score", { within: "row" }))[1], [null, null]);

  const xy: TableData = {
    columns: ["Title", "X", "A", "B"],
    rows: [
      [null, "0", "2", "4"],
      [null, "-1", "3", "9"],
    ],
  };
  const percent = transformTable(xy, "xy", { from: "t", kind: "percent-of-control", control: "A" });
  deepStrictEqual(cellsOf(percent), [
    ["0", "100", "200"],
    ["-1", "100", "300"],
  ]); // X kept, A's row by row
  const g = grouped(); // A: a1 a2 a3, Treated: (b1 excluded) b2 b3 — none numbers
  deepStrictEqual(cellsOf(transformTable(g, "grouped", { from: "t", kind: "log2" })), [
    [null, null, null, null, null, null],
  ]);
  deepStrictEqual(transformTable(g, "grouped", { from: "t", kind: "log2" }).groups, g.groups);
});

check("a transformed table follows its table, renames reach its analyses, and it outlives it", () => {
  let s = makeInitialState();
  const source = s.rootOrder[0];
  s = reducer(s, { type: "updateTable", id: source, data: treatments(["A", "B"]), label: "Typing" });
  const derived = (id: string, from: string, kind: string): ProjectNode => ({
    id,
    type: "table",
    name: `x (${kind})`,
    parentId: null,
    tableType: "column",
    transform: { from, kind } as ProjectNode["transform"],
    data: transformTable(s.nodes[from].data!, "column", { from, kind } as NonNullable<ProjectNode["transform"]>),
  });
  s = reducer(s, { type: "create", node: { ...table, id: "other", tableType: "column", data: treatments(["Q"]) } });
  s = reducer(s, { type: "create", node: derived("log", source, "log10") });
  deepStrictEqual(s.rootOrder, [source, "log", "other"]); // right after its table
  strictEqual(s.nodes.log.name, "x (log10)"); // no "Table N" numbering
  s = reducer(s, { type: "create", node: derived("z", "log", "normalize") }); // of the transformed one
  s = reducer(s, {
    type: "create",
    node: { ...graph, id: "gz", parentId: "z", graphOptions: { ...graph.graphOptions!, sets: ["A"] } },
  });
  s = reducer(s, {
    type: "updateTable",
    id: source,
    data: {
      columns: ["Title", "Ctrl", "B"],
      rows: [
        [null, "10", "1000"],
        [null, "100", "10"],
      ],
    },
    label: "Rename Column",
    move: { renamed: { A: "Ctrl" } },
  });
  deepStrictEqual(cellsOf(s.nodes.log.data!), [
    ["1", "3"],
    ["2", "1"],
  ]);
  deepStrictEqual(cellsOf(s.nodes.z.data!), [
    ["0", "100"],
    ["100", "0"],
  ]);
  deepStrictEqual(s.nodes.gz.graphOptions!.sets, ["Ctrl"]);
  s = reducer(s, { type: "remove", id: source });
  strictEqual(s.nodes.log.transform, undefined); // its values stay, typed from now on
  deepStrictEqual(cellsOf(s.nodes.log.data!), [
    ["1", "3"],
    ["2", "1"],
  ]);
  ok(s.nodes.z.transform);
  s = reducer(s, { type: "undo" });
  ok(s.nodes.log.transform);
});

check("a percent of control follows its control renamed, through a chain, and Undo", () => {
  let s = makeInitialState();
  const source = s.rootOrder[0];
  const data = treatments(["A", "B"]);
  s = reducer(s, { type: "updateTable", id: source, data, label: "Typing" });
  for (const [id, from] of [
    ["p", source],
    ["pp", "p"],
  ]) {
    const transform = { from, kind: "percent-of-control", control: "A" } as const;
    const computed = transformTable(s.nodes[from].data!, "column", transform);
    const node: ProjectNode = { ...table, id, tableType: "column", transform, data: computed };
    s = reducer(s, { type: "create", node });
  }
  const before = ["p", "pp"].map((id) => cellsOf(s.nodes[id].data!));
  ok(before.flat(2).every((cell) => cell !== null));
  const columns = data.columns.map((name) => (name === "A" ? "Vehicle" : name));
  const move = { renamed: { A: "Vehicle" } };
  s = reducer(s, { type: "updateTable", id: source, data: { ...data, columns }, label: "Rename Column", move });
  deepStrictEqual(
    ["p", "pp"].map((id) => cellsOf(s.nodes[id].data!)),
    before,
  );
  deepStrictEqual([s.nodes.p.transform!.control, s.nodes.pp.transform!.control], ["Vehicle", "Vehicle"]);
  s = reducer(s, { type: "undo" });
  strictEqual(s.nodes.p.transform!.control, "A");
});

check("a transformed table's file is read safely and computed again from its table", () => {
  const file = fileOf();
  const nodes = file.project.nodes;
  const t1 = nodes.t1;
  nodes.d1 = { ...t1, id: "d1", name: "Log", transform: { from: "t1", kind: "LOG10" }, data: { ...t1.data } };
  nodes.d2 = { ...t1, id: "d2", name: "Gone", transform: { from: "nowhere", kind: "ln" } };
  nodes.d3 = { ...t1, id: "d3", name: "Loop", transform: { from: "d4", kind: "ln" } };
  nodes.d4 = { ...t1, id: "d4", name: "Loop 2", transform: { from: "d3", kind: "ln" } };
  nodes.d5 = { ...t1, id: "d5", name: "No control", transform: { from: "t1", kind: "percent-of-control" } };
  nodes.d6 = { ...t1, id: "d6", name: "Z", transform: { from: "t1", kind: "z-score", within: "cols" } };
  nodes.g1.transform = { from: "t1", kind: "ln" }; // a table's alone
  const { project, updated } = read(JSON.stringify(file));
  const n = project.nodes;
  deepStrictEqual(n.d1.transform, { from: "t1", kind: "log10" });
  deepStrictEqual(n.d1.data, transformTable(n.t1.data!, "xy", n.d1.transform!));
  strictEqual(n.d2.transform, undefined);
  ok(Boolean(n.d3.transform) !== Boolean(n.d4.transform)); // the loop is cut once
  strictEqual(n.d5.transform, undefined);
  deepStrictEqual(n.d6.transform, { from: "t1", kind: "z-score", within: "set" });
  strictEqual(n.g1.transform, undefined);
  ok(updated);
  const again = read(serializeProjectFile(project));
  strictEqual(again.updated, false);
});

check("names pasted onto the columns, from a row or a column, rename them in one edit", () => {
  const data: TableData = {
    columns: ["Title", "A", "B", "C"],
    rows: [["r1", "1", "2", "3"]],
    widths: { B: 90 },
  };
  const paste = (text: string, from = 1, on = data, type: TableType = "column") => pasteNames(on, type, from, text);
  const ok = (r: ReturnType<typeof paste>) => {
    if ("problem" in r) throw new Error(r.problem);
    return r;
  };
  // A row, a column (Excel's line ending), from the column clicked; an empty cell keeps its name.
  deepStrictEqual(ok(paste("Ctrl\tLow\tHigh\n")).data.columns, ["Title", "Ctrl", "Low", "High"]);
  deepStrictEqual(ok(paste("Low\r\nHigh\r\n", 2)).data.columns, ["Title", "A", "Low", "High"]);
  const kept = ok(paste("Ctrl\t\tHigh"));
  deepStrictEqual([kept.data.columns, kept.renamed], [["Title", "Ctrl", "B", "High"], { A: "Ctrl", C: "High" }]);
  deepStrictEqual(ok(paste("Low")).data.widths, { B: 90 });
  deepStrictEqual(ok(paste("x\tLow")).data.widths, { Low: 90 });
  // Swapping two names works; two columns sharing one doesn't.
  deepStrictEqual(ok(paste("B\tA")).data.columns, ["Title", "B", "A", "C"]);
  deepStrictEqual(paste("C"), { problem: "Two columns would both be named “C”." });
  // Names beyond the last column add columns, empty (a gap named as a new column would be).
  const more = ok(paste("Ctrl\tLow\tHigh\tMax", 1));
  deepStrictEqual([more.data.columns.at(-1), more.data.rows[0]], ["Max", ["r1", "1", "2", "3", null]]);
  // Nothing new: the table itself, untouched.
  strictEqual(ok(paste("A\tB")).data, data);
  // A grouped table's names go to its groups, from the group clicked (any of its columns).
  const grouped = newGroupedTable(3, 2);
  const named = ok(paste("Ctl\tTx\tExtra\tMore", grouped.columns.indexOf("B:Y2"), grouped, "grouped"));
  deepStrictEqual(
    [named.data.columns.slice(1), named.renamed, named.unplaced],
    [["A:Y1", "A:Y2", "Ctl:Y1", "Ctl:Y2", "Tx:Y1", "Tx:Y2"], { B: "Ctl", C: "Tx" }, 2],
  );
  // A group's name can't hold the ":" that parts it from its sub-columns.
  strictEqual("problem" in paste("Ctl:1", 1, grouped, "grouped"), true);
});

check("Paste Transposed writes what was copied turned over: a column becomes a row, and back", () => {
  // Copied as a column (one value a line), even ragged, comes back a row; and the reverse.
  deepStrictEqual(transposed([["1"], ["2"], ["3"]]), [["1", "2", "3"]]);
  deepStrictEqual(transposed([["a", "b", "c"], ["d"]]), [
    ["a", "d"],
    ["b", null],
    ["c", null],
  ]);
  deepStrictEqual(
    transposed(
      transposed([
        ["a", "b"],
        ["c", "d"],
      ]),
    ),
    [
      ["a", "b"],
      ["c", "d"],
    ],
  );
  // Pasted from a cell as any paste: columns added to the right as needed.
  const pasted = writeBlock({ columns: ["Title", "A"], rows: [] }, 0, 1, transposed([["1"], ["2"], ["3"]]), "column");
  deepStrictEqual([pasted.columns, pasted.rows], [["Title", "A", "B", "C"], [[null, "1", "2", "3"]]]);
});

check("Tables of summaries: each data set's Mean, SD or SEM and N, drawn and kept in files", () => {
  // A Column table: one row, its data sets' Mean, SD and N; a paste beyond it is cut.
  let column = TABLES.column.defaultData("sd");
  deepStrictEqual(column.columns.slice(0, 4), ["Title", "A:Mean", "A:SD", "A:N"]);
  column = writeBlock(column, 0, 1, [["12", "2", "8", "18", "3", "8"], ["99"]], "column");
  strictEqual(column.rows.length, 1);
  const read1 = readTable(column);
  deepStrictEqual(
    read1.numeric.map((c) => [c.name, c.values, c.spread]),
    [
      ["A", [12], { sd: [2], n: [8] }],
      ["B", [18], { sd: [3], n: [8] }],
    ],
  );
  // Its error bars: the SD, SEM or 95% CI from the SD and N typed.
  const bars = (data: TableData, type: GraphType, error: GraphOptions["error"]) =>
    (figureOf(type, data, { ...newGraphOptions(type), error }).data as { error_y?: { array: number[] } }[])
      .flatMap((t) => t.error_y?.array ?? [])
      .map((v) => Number(v.toFixed(6)));
  deepStrictEqual(bars(column, "mean-error", "sd"), [2, 3]);
  deepStrictEqual(
    bars(column, "mean-error", "sem"),
    [2, 3].map((s) => Number((s / Math.sqrt(8)).toFixed(6))),
  );
  deepStrictEqual(
    bars(column, "mean-error", "ci"),
    [2, 3].map((s) => Number(((tCrit95(7) * s) / Math.sqrt(8)).toFixed(6))),
  );
  // A SEM typed: the SD is SEM × √N.
  const sem = writeBlock(TABLES.column.defaultData("sem"), 0, 1, [["10", "1", "9"]], "column");
  deepStrictEqual(bars(sem, "mean-error", "sd"), [3]);
  deepStrictEqual(bars(sem, "mean-error", "sem"), [1]);
  // A Grouped table: each group's mean and error on each row; adding a group keeps its three.
  let grouped = TABLES.grouped.defaultData("sd");
  grouped = writeBlock(
    grouped,
    0,
    0,
    [
      ["r1", "5", "1", "4", "7", "2", "4"],
      ["r2", "6", "1", "4", "", "", ""],
    ],
    "grouped",
  );
  const fig = figureOf("grouped-bars", grouped, { ...newGraphOptions("grouped-bars"), error: "sd" });
  deepStrictEqual(
    (fig.data as { y: unknown[]; error_y: { array: unknown[] } }[]).map((t) => [t.y, t.error_y.array]),
    [
      [
        [5, 6],
        [1, 1],
      ],
      [
        [7, null],
        [2, NaN],
      ],
    ],
  );
  deepStrictEqual(regroupTable(grouped, 5, 3).columns.slice(-3), ["E:Mean", "E:SD", "E:N"]);
  // An XY table: each X's mean and its error.
  const xy = writeBlock(
    TABLES.xy.defaultData("sem"),
    0,
    1,
    [
      ["0", "1", "0.5", "4"],
      ["1", "3", "1", "4"],
    ],
    "xy",
  );
  const scatter = figureOf("xy-scatter", xy, { ...newGraphOptions("xy-scatter"), error: "sd" }).data[0] as {
    x: number[];
    y: number[];
    error_y: { array: number[] };
  };
  deepStrictEqual(
    [scatter.x, scatter.y, scatter.error_y.array],
    [
      [0, 1],
      [1, 3],
      [1, 2],
    ],
  );
  // Only the graphs of a mean and its error, and the tests computed from summaries.
  deepStrictEqual(
    graphOptions("column", "sd").map((o) => o.value),
    ["mean-error", "column-hbars"],
  );
  deepStrictEqual(
    (["column", "grouped", "xy"] as const).map((t) => analysisOptions(t, "sem").map((o) => o.value)),
    [
      ["descriptive-statistics", "compare-two-groups", "compare-many-groups"],
      ["two-way-anova", "multiple-t-tests"],
      ["correlation", "linear-regression", "area-under-curve", "nonlinear-regression", "interpolate"],
    ],
  );
  // In a file: kept, in any case; a sub-column missing, put back; dropped (the columns kept
  // as values) where a data set's aren't its Mean, SD and N.
  const file = fileOf();
  Object.assign(file.project.nodes.t1, { tableType: "column", data: { ...column, summary: "SD" } });
  strictEqual(read(JSON.stringify(file)).project.nodes.t1.data!.summary, "sd");
  file.project.nodes.t1.data = { ...column, columns: column.columns.slice(0, 3), summary: "sd" };
  const repaired = read(JSON.stringify(file)).project.nodes.t1.data!;
  deepStrictEqual([repaired.columns, repaired.replicates], [["Title", "A:Mean", "A:SD", "A:N"], 3]);
  file.project.nodes.t1.data = {
    columns: ["Title", "A:Y1", "A:Y2", "A:Y3"],
    rows: [],
    groups: 1,
    replicates: 3,
    summary: "sd",
  };
  const values = read(JSON.stringify(file)).project.nodes.t1.data!;
  deepStrictEqual([values.summary, values.groups, values.columns.length], [undefined, undefined, 4]);
  // Values announced as summaries, in groups that don't match their counts: kept as values.
  file.project.nodes.t1 = { ...file.project.nodes.t1, tableType: "grouped" };
  file.project.nodes.t1.data = {
    columns: ["Title", "A:Y1", "A:Y2", "B:Y1"],
    rows: [["", "1", "2", "3"]],
    groups: 3,
    replicates: 3,
    summary: "sd",
  };
  const kept = read(JSON.stringify(file)).project.nodes.t1.data!;
  deepStrictEqual(
    [kept.summary, kept.columns.slice(0, 4), kept.rows[0].slice(0, 4)],
    [undefined, ["Title", "A:Y1", "A:Y2", "B:Y1"], [null, "1", "2", "3"]],
  );
  // A Column table of summaries holds one row: those beyond are left out, and said.
  file.project.nodes.t1 = { ...file.project.nodes.t1, tableType: "column" };
  file.project.nodes.t1.data = {
    ...column,
    rows: [
      ["", "5", "1", "3"],
      ["", "6", "1", "3"],
    ],
    summary: "sd",
  };
  const one = read(JSON.stringify(file));
  deepStrictEqual([one.project.nodes.t1.data!.rows.length, one.issues.length > 0], [1, true]);
});

check("numbers written with separators are counted, then made plain numbers", () => {
  const data: TableData = {
    columns: ["Title", "A", "B"],
    rows: [
      ["1,5", "1,5", "-2,25"],
      [null, "1,234.5", "x,1"],
    ],
  };
  strictEqual(separatedNumbers(data), 4); // a row title too, never "x,1"
  const fixed = convertSeparators(data);
  deepStrictEqual(
    [fixed.rows, separatedNumbers(fixed)],
    [
      [
        ["1.5", "1.5", "-2.25"],
        [null, "1234.5", "x,1"],
      ],
      0,
    ],
  );
  // "1,234" may be a thousand and more: a decimal comma only beside a certain one.
  const thousands: TableData = { columns: ["Title", "A"], rows: [[null, "1,234"]] };
  strictEqual(separatedNumbers(thousands), 0);
  strictEqual(convertSeparators(thousands), thousands);
  const french: TableData = {
    columns: ["Title", "A"],
    rows: [
      [null, "1,234"],
      [null, "0,125"],
    ],
  };
  deepStrictEqual(convertSeparators(french).rows, [
    [null, "1.234"],
    [null, "0.125"],
  ]);
  // Copied from Excel as shown: thousands, then "1,234" beside them is a thousand and more.
  const excel: TableData = {
    columns: ["Title", "A"],
    rows: [
      [null, "11,316,000.0"],
      [null, "-1,234"],
      [null, "9,955,200"],
    ],
  };
  deepStrictEqual(convertSeparators(excel).rows.flat(), [null, "11316000.0", null, "-1234", null, "9955200"]);
  const european: TableData = {
    columns: ["Title", "A"],
    rows: [
      [null, "1.234.567,5"],
      [null, "1,234"],
      [null, "2.500"],
    ],
  };
  deepStrictEqual(convertSeparators(european).rows.flat(), [null, "1234567.5", null, "1.234", null, "2500"]);
  // Both kinds certain: a "1,234" stays as it is.
  const both: TableData = {
    columns: ["Title", "A"],
    rows: [
      [null, "1,234,567"],
      [null, "2,5"],
      [null, "1,234"],
    ],
  };
  deepStrictEqual(
    [separatedNumbers(both), convertSeparators(both).rows.flat()],
    [2, [null, "1234567", null, "2.5", null, "1,234"]],
  );
});

check("numbers with spaces or apostrophes between thousands, or a typographic minus, are seen", () => {
  const one = (...cells: string[]): TableData => ({ columns: ["Title", "A"], rows: cells.map((c) => [null, c]) });
  const convert = (...cells: string[]) => convertSeparators(one(...cells)).rows.map((r) => r[1]);
  deepStrictEqual(convert("1 020", "12\u202f500,5", "1\u00a0234,567", "1'020.5", "−5.2", "–.5"), [
    "1020",
    "12500.5",
    "1234.567",
    "1020.5",
    "-5.2",
    "-.5",
  ]);
  // Not numbers: a range, a phone, a date.
  for (const text of ["5–6", "06 12 34", "12 May", "1 20"]) strictEqual(separatedNumbers(one(text)), 0);
  // "0.125" says that its table's points are decimal: "1.250" stays one and a quarter.
  deepStrictEqual(convert("1.234.567", "1.250", "0.125"), ["1234567", "1.250", "0.125"]);
});

check("cells copied are pasted as they were: a last blank, quotes, excluded values", () => {
  const data: TableData = {
    columns: ["Title", "A", "B"],
    rows: [
      ["x", "1", "2"],
      ["y", 'say "a\tb"', null],
      ["z", null, null],
    ],
    excluded: ["0,2"],
  };
  const range = { r0: 0, r1: 2, c0: 1, c1: 1 };
  deepStrictEqual(parseTSV(toTSV(data, range)), [["1"], ['say "a\tb"'], [null]]);
  // A quote never closed is the text's own: the rows after it stay rows.
  deepStrictEqual(parseTSV('"open\t1\nb\t"two\nlines"\n'), [
    ['"open', "1"],
    ["b", "two\nlines"],
  ]);
  const whole = { r0: 0, r1: 0, c0: 1, c1: 2 };
  const block = parseTSV(toTSV(data, whole));
  const pasted = writeBlock(data, 1, 1, block, "column", excludedIn(data, whole));
  deepStrictEqual(
    [pasted.rows[1], pasted.excluded],
    [
      ["y", "1", "2"],
      ["0,2", "1,2"],
    ],
  );
});

check("⌘ and an arrow come back to the data from beyond it", () => {
  const data: TableData = {
    columns: ["Title", "A"],
    rows: [
      [null, "1"],
      [null, "2"],
    ],
  };
  deepStrictEqual(dataEdge(data, 40, 1, -1, 0), { r: 1, c: 1 });
  deepStrictEqual(dataEdge(data, 0, 9, 0, -1), { r: 0, c: 1 });
  deepStrictEqual(dataEdge(data, 1, 1, 1, 0), { r: 1, c: 1 });
});

check("Undo knows the cells a change touched", () => {
  const row = (...cells: (string | null)[]) => cells;
  const [a, b, c] = [row(null, "1", "2"), row(null, "3", "4"), row(null, "5", "6")];
  const t: TableData = { columns: ["Title", "A", "B"], rows: [a, b, c] };
  strictEqual(changedRange(t, { ...t, widths: { A: 200 } }), null);
  deepStrictEqual(changedRange(t, { ...t, rows: [a, row(null, "3", "9"), c] }), { r0: 1, r1: 1, c0: 2, c1: 2 });
  deepStrictEqual(changedRange(t, { ...t, excluded: ["0,1", "2,2"] }), { r0: 0, r1: 2, c0: 1, c1: 2 });
  // A blank cell beyond the stored rows is the same blank.
  deepStrictEqual(changedRange(t, { ...t, rows: [a, b, c, row(null, null, "7")] }), { r0: 3, r1: 3, c0: 2, c1: 2 });
  deepStrictEqual(changedRange(t, { ...t, rows: [a, c] }), { r0: 1, r1: 1, c0: 0, c1: Infinity });
  deepStrictEqual(changedRange({ ...t, rows: [a, c] }, t), { r0: 1, r1: 1, c0: 0, c1: Infinity });
  deepStrictEqual(changedRange({ ...t, rows: [a, a] }, { ...t, rows: [a, a, a] }), {
    r0: 2,
    r1: 2,
    c0: 0,
    c1: Infinity,
  });
  deepStrictEqual(changedRange(t, { ...t, columns: ["Title", "B"] }), { r0: 0, r1: Infinity, c0: 1, c1: 1 });
  deepStrictEqual(changedRange(t, { ...t, columns: ["Title", "Z", "B"] }), { r0: 0, r1: Infinity, c0: 1, c1: 1 });
});

check("columns are resized together, each to its own width or all to one", () => {
  const t = { columns: ["Title", "A", "B", "C"], rows: [], widths: { A: 200, C: 150 } };
  deepStrictEqual(setColumnWidths(t, [1, 2], () => 90.4).widths, { A: 90, B: 90, C: 150 });
  deepStrictEqual(setColumnWidths(t, [0, 3], (c) => 50 + c).widths, { Title: 50, A: 200, C: 53 });
});
