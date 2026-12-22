/// <reference types="node" />
// Checks of .hlx files: opening across versions, never trusted, repaired and said so.
import { deepStrictEqual, notStrictEqual, ok, strictEqual } from "node:assert/strict";
import { fileStamp, serializeProjectFile } from "../../src/store/project-file";
import { DEFAULT_GRAPH_OPTIONS } from "../../src/store/types";
import { NAMED_COLORS } from "../../src/lib/palettes";
import { paintOf } from "../../src/views/graphs/plot/paint";
import { runAnalysis } from "../../src/stats";
import { readFileSync } from "node:fs";
import { check, read, table, payload, fileOf } from "./shared";

check("a file Helix had to repair or bring up to date opens to be saved; a sound one doesn't", () => {
  strictEqual(read(serializeProjectFile(payload)).updated, false);
  strictEqual(read(readFileSync("samples/Helix Sample.hlx", "utf8")).updated, false);
  const repaired = fileOf();
  repaired.project.nodes.g1.graphOptions.lineDash = "zigzag";
  strictEqual(read(JSON.stringify(repaired)).updated, true);
  const older = fileOf(); // from a Helix before the bars' gap
  delete older.project.nodes.g1.graphOptions.barGap;
  strictEqual(read(JSON.stringify(older)).updated, true);
});

check("a heatmap's color legend hidden before 1.1.5 stays hidden", () => {
  const older = fileOf();
  Object.assign(older.project.nodes.g1.graphOptions, { heatmapShowScale: false, showLegend: undefined });
  const options = read(JSON.stringify(older)).project.nodes.g1.graphOptions!;
  deepStrictEqual([options.showLegend, "heatmapShowScale" in options], [false, false]);
});

check("a table's factors are read as named, a blank one or one not a name left out", () => {
  const file = fileOf();
  file.project.nodes.t1.data.Factors = { Groups: " Treatment ", rows: "  " };
  deepStrictEqual(read(JSON.stringify(file)).project.nodes.t1.data!.factors, { groups: "Treatment" });
  file.project.nodes.t1.data.Factors = ["Time"];
  strictEqual(read(JSON.stringify(file)).project.nodes.t1.data!.factors, undefined);
});

check("a table that doesn't hold together is put straight", () => {
  const file = fileOf();
  Object.assign(file.project.nodes.t1.data, {
    columns: ["Title", "A", "B"],
    rows: [
      ["r1", "1"],
      ["r2", "2", "3", "4", null, "5"],
    ],
    excluded: ["0,1", "9,1", "0,7"],
    widths: { A: 80, Gone: 90 },
  });
  const { project, issues, updated } = read(JSON.stringify(file));
  const data = project.nodes.t1.data!;
  deepStrictEqual(
    [data.rows, data.excluded, data.widths],
    [
      [
        ["r1", "1"],
        ["r2", "2", "3"],
      ],
      ["0,1"],
      { A: 80 },
    ],
  );
  ok(issues.some((i) => i.message.startsWith("2 values were left out of table")));
  ok(updated);
  const grouped = fileOf();
  grouped.project.nodes.t1.tableType = "grouped";
  grouped.project.nodes.t1.data = {
    columns: ["Title", "A:Y1", "A:Y2", "B:Y1", "B:Y2"],
    rows: [["r", "1", "2", "3", "4"]],
    groups: 5,
    replicates: 1,
  };
  deepStrictEqual(read(JSON.stringify(grouped)).project.nodes.t1.data, {
    ...grouped.project.nodes.t1.data,
    groups: 2,
    replicates: 2,
  });
  // …and when the file says none.
  Object.assign(grouped.project.nodes.t1.data, { groups: undefined, replicates: undefined });
  strictEqual(read(JSON.stringify(grouped)).project.nodes.t1.data!.replicates, 2);
});

check("a saved project reads back identical", () => {
  const { project, issues } = read(serializeProjectFile(payload));
  deepStrictEqual(project, payload);
  deepStrictEqual(issues, []);
});

check("only the project is saved (no app state, no file path)", () => {
  const withState = { ...payload, filePath: "/Users/someone/secret.hlx", isDirty: true, activeNode: table };
  const file = JSON.parse(serializeProjectFile(withState));
  deepStrictEqual(Object.keys(file.project).sort(), ["activeNodeId", "childOrder", "nodes", "rootOrder"]);
});

check("a table row is written on one line", () => {
  ok(serializeProjectFile(payload).includes(`["a", "1", "2.5"]`.replace(/, /g, ",")));
});

check("names and choices are read whatever their case", () => {
  const text = serializeProjectFile(payload)
    .replace(`"tableType": "xy"`, `"TableType": "XY"`)
    .replace(`"graphOptions"`, `"GRAPHOPTIONS"`)
    .replace(`"center": "mean"`, `"Center": "Median"`)
    .replace(`"app": "helix"`, `"App": "Helix"`)
    .replace(`"title": "My Title"`, `"Title": "My Title"`);
  const { project } = read(text);
  strictEqual(project.nodes.t1.tableType, "xy");
  strictEqual(project.nodes.g1.graphOptions!.center, "median");
  strictEqual(project.nodes.g1.graphOptions!.title, "My Title"); // the user's text keeps its case
  ok(!("GRAPHOPTIONS" in project.nodes.g1));
});

check("fields from a newer version are kept when saving again", () => {
  const file = fileOf();
  file.project.nodes.t1.futureNote = "hello";
  file.project.nodes.t1.data.futureLayout = { a: 1 };
  file.project.nodes.g1.graphOptions.futureOption = true;
  const again = JSON.parse(serializeProjectFile(read(JSON.stringify(file)).project));
  strictEqual(again.project.nodes.t1.futureNote, "hello");
  deepStrictEqual(again.project.nodes.t1.data.futureLayout, { a: 1 });
  strictEqual(again.project.nodes.g1.graphOptions.futureOption, true);
});

check("an older file without newer fields opens with defaults", () => {
  const old = {
    app: "helix",
    schemaVersion: 1,
    project: {
      nodes: {
        t1: {
          id: "t1",
          type: "table",
          name: "T",
          parentId: null,
          tableType: "grouped",
          data: { columns: ["X", "A:Y1"], rows: [[1, 2]], groups: 1, replicates: 1, xColumn: true },
        },
        g1: {
          id: "g1",
          type: "graph",
          name: "G",
          parentId: "t1",
          graphType: "grouped-bars",
          graphOptions: { center: "median" },
        },
      },
      rootOrder: ["t1"],
    },
  };
  const { project } = read(JSON.stringify(old));
  deepStrictEqual(project.childOrder, { t1: ["g1"] });
  strictEqual(project.nodes.g1.graphOptions!.center, "median");
  strictEqual(project.nodes.g1.graphOptions!.width, DEFAULT_GRAPH_OPTIONS.width);
  deepStrictEqual(project.nodes.t1.data!.rows, [["1", "2"]]); // numbers become cell text
});

check("wrong values fall back to their defaults", () => {
  const file = fileOf();
  Object.assign(file.project.nodes.g1.graphOptions, { width: "big", fontSize: null, bars: "yes", yMax: "ten" });
  file.project.nodes.g1.graphOptions.series = {
    Y1: { color: "red", shape: "star" },
    Y2: { Color: "#00ff00", Shape: "Square", Pattern: "Dots", dash: "wavy", glow: 2 },
  };
  file.project.nodes.g1.graphOptions.points = {
    "Y1#0": { color: "pink", size: -2, Shape: "Square", future: 1 },
    "Y1#1": { color: "#ffffff", outline: "thick" },
    "not a point": { color: "#000000" },
  };
  const { project } = read(JSON.stringify(file));
  const o = project.nodes.g1.graphOptions!;
  strictEqual(o.width, DEFAULT_GRAPH_OPTIONS.width);
  strictEqual(o.fontSize, DEFAULT_GRAPH_OPTIONS.fontSize);
  strictEqual(o.bars, DEFAULT_GRAPH_OPTIONS.bars);
  strictEqual(o.yMax, undefined);
  // A style keeps what's unknown of it (glow), not a wrong dash.
  deepStrictEqual(o.series, { Y2: { color: "#00ff00", shape: "square", pattern: "dots", glow: 2 } });
  deepStrictEqual(o.points, { "Y1#0": { shape: "square", size: 1, future: 1 }, "Y1#1": { color: "#ffffff" } });
});

check("a file from Helix 1.0 keeps its colors, now each graph's own", () => {
  const old = {
    app: "helix",
    project: {
      nodes: {
        t1: {
          id: "t1",
          type: "table",
          name: "T",
          parentId: null,
          tableType: "xy",
          data: { columns: ["Title", "X", "Y1", "Y2"], rows: [], seriesColors: { Y2: "Red" } },
        },
        g1: { id: "g1", type: "graph", name: "Plot", parentId: "t1", graphType: "xy-scatter", graphOptions: {} },
        g2: {
          id: "g2",
          type: "graph",
          name: "Heat",
          parentId: "t1",
          graphType: "heatmap",
          graphOptions: { heatmapColorScale: "yellow-red" },
        },
        g3: { id: "g3", type: "graph", name: "Heat 2", parentId: "t1", graphType: "heatmap", graphOptions: {} },
        g4: {
          id: "g4",
          type: "graph",
          name: "Volcano",
          parentId: "t1",
          graphType: "volcano",
          graphOptions: { volcanoColorUp: "green", volcanoPointSize: 8 },
        },
        g5: {
          id: "g5",
          type: "graph",
          name: "Box",
          parentId: "t1",
          graphType: "box-violin",
          graphOptions: { showPoints: true },
        },
        g6: { id: "g6", type: "graph", name: "Pie", parentId: "t1", graphType: "pie", graphOptions: {} },
        g7: {
          id: "g7",
          type: "graph",
          name: "Big",
          parentId: "t1",
          graphType: "volcano",
          graphOptions: { volcanoPointSize: 500 },
        },
      },
    },
  };
  const { project } = read(JSON.stringify(old));
  const { g1, g2, g3, g4, g5, g6 } = project.nodes;
  // The series drew in Helix 1.0's blue, then its red (the table's choice), fills at 50 %.
  const paint = paintOf(g1.graphOptions!, 2);
  strictEqual(paint.color("Y1", 0), NAMED_COLORS.blue);
  strictEqual(paint.fill("Y2", 1), "rgba(248,113,113,0.5)");
  strictEqual(paint.dot("Y2", 1), "rgba(248,113,113,0.5)");
  strictEqual(g1.graphOptions!.palette!.name, "helix");
  // A heatmap keeps its scale as Plotly drew it, or Viridis.
  strictEqual(g2.graphOptions!.palette!.name, "Heat (Helix 1.0)");
  strictEqual(g2.graphOptions!.palette!.colors.length, 256);
  deepStrictEqual([g2.graphOptions!.palette!.colors[0], g2.graphOptions!.palette!.colors[255]], ["#800026", "#FFFFCC"]);
  strictEqual(g3.graphOptions!.palette!.name, "viridis");
  // A volcano keeps its two colors.
  deepStrictEqual(g4.graphOptions!.series, { down: { color: NAMED_COLORS.blue }, up: { color: NAMED_COLORS.green } });
  // Points keep their size and outline: a box's 5 px, a volcano's own size and no outline.
  deepStrictEqual([g1.graphOptions!.pointSize, g1.graphOptions!.pointOutline], [7, 1.5]);
  deepStrictEqual(
    [g4.graphOptions!.pointSize, g4.graphOptions!.pointOutline, g4.graphOptions!.pointFill],
    [8, 0, 0.75],
  );
  strictEqual(project.nodes.g7.graphOptions!.pointSize, 20); // within what Helix offers
  deepStrictEqual([g5.graphOptions!.pointSize, g5.graphOptions!.pointOutline], [5, 1.5]);
  // Shapes keep their outline (a box's 2 px), and a row's bars stay side by side.
  deepStrictEqual([g5.graphOptions!.outline, g1.graphOptions!.barGap], [2, 0]);
  strictEqual(g6.graphOptions!.fill, 1); // slices were solid
  // The old fields are gone once read.
  const again = JSON.parse(serializeProjectFile(project));
  ok(!("seriesColors" in again.project.nodes.t1.data));
  ok(!("heatmapColorScale" in again.project.nodes.g2.graphOptions));
  ok(!("volcanoColorUp" in again.project.nodes.g4.graphOptions));
  ok(!("volcanoPointSize" in again.project.nodes.g4.graphOptions));
});

check("cell colors from older files become their graphs' point colors", () => {
  const file = fileOf();
  file.project.nodes.t1.data.pointColors = { "Y1#1": "Green" };
  const { project } = read(JSON.stringify(file));
  // The graph's own style of a point wins; the cell's color joins the rest.
  deepStrictEqual(project.nodes.g1.graphOptions!.points, {
    "Y1#1": { color: NAMED_COLORS.green },
    "Y1#0": { color: "#0072B2", size: 10 },
  });
  ok(!("pointColors" in JSON.parse(serializeProjectFile(project)).project.nodes.t1.data));
});

check("a dose-response graph from an older Helix becomes a scatter drawing a new analysis's curve", () => {
  const file = fileOf();
  file.project.nodes.g1.graphType = "dose-response";
  Object.assign(file.project.nodes.g1.graphOptions, {
    doseY: "Y1",
    doseModel: "sigmoidal-4pl-logx",
    doseShowCurve: true,
    doseShowEquation: false,
  });
  const { project, issues, updated } = read(JSON.stringify(file));
  const fit = project.nodes.analysis_fit_g1;
  deepStrictEqual(fit.analysisParams, { y: "Y1", model: "sigmoidal-4pl-logx" });
  strictEqual(fit.parentId, "t1");
  const o = project.nodes.g1.graphOptions!;
  strictEqual(project.nodes.g1.graphType, "xy-scatter");
  strictEqual(o.regAnalysisId, "analysis_fit_g1");
  ok(o.regShowLine && !o.regShowEquation && o.xyStyle === "points" && !("doseModel" in o));
  // The fit comes just before its graph, and the project opens to be saved, said nothing else.
  const children = project.childOrder.t1;
  strictEqual(children.indexOf("analysis_fit_g1") + 1, children.indexOf("g1"));
  ok(updated && issues.length === 0);
});

check("a broken item is left out alone, and said so", () => {
  const file = fileOf();
  file.project.nodes.bad = { type: "graph" };
  file.project.nodes.orphan = { id: "orphan", type: "graph", name: "O", parentId: "missing", graphType: "pie" };
  file.project.nodes.t2 = {
    id: "t2",
    type: "table",
    name: "Future",
    parentId: null,
    tableType: "nested",
    data: { columns: ["Title", "A"], rows: [] },
  };
  const { project, issues } = read(JSON.stringify(file));
  deepStrictEqual(Object.keys(project.nodes).sort(), ["a1", "g1", "t1", "t2"]);
  strictEqual(project.nodes.t2.tableType, "column");
  deepStrictEqual(project.rootOrder, ["t1", "t2"]);
  ok(issues.some((i) => i.message.includes("2 unreadable items")));
  ok(issues.some((i) => i.message.includes("Future")));
});

check("a file is never trusted: unknown types, R code in params, a huge graph", async () => {
  const file = fileOf();
  const nodes = file.project.nodes;
  nodes.t1.tableType = "constructor";
  nodes.a1 = { type: "analysis", name: "A", parentId: "t1", analysisType: "constructor" };
  nodes.a2 = {
    type: "analysis",
    name: "B",
    parentId: "t1",
    analysisType: "one-sample-t",
    analysisParams: {
      hypotheticalValue: "0);quit(",
      tails: "LESS",
      gaussian: true,
      y: "Dose (µM)",
      sets: 5,
      datasets: ["A", 3],
    },
  };
  Object.assign(nodes.g1.graphOptions, { width: 1e9, height: -5 });
  const { project, issues } = read(JSON.stringify(file));
  strictEqual(project.nodes.t1.tableType, "column");
  strictEqual(issues.filter((i) => /doesn't know/.test(i.message)).length, 2);
  deepStrictEqual(project.nodes.a2.analysisParams, { tails: "less", gaussian: true, y: "Dose (µM)" });
  const o = project.nodes.g1.graphOptions!;
  deepStrictEqual([o.width, o.height], [2400, 120]);
  ok("error" in (await runAnalysis("constructor" as never, project.nodes.t1.data!)));
});

check("an item can't be named __proto__, and an id names one of the file's own items", () => {
  const file = fileOf();
  file.project.nodes = JSON.parse(
    JSON.stringify(file.project.nodes).replace(
      "{",
      '{"__proto__":{"type":"table","name":"P","data":{"columns":["Title"],"rows":[]}},',
    ),
  );
  file.project.activeNodeId = "constructor";
  file.project.nodes.g1.graphOptions.sigAnalysisId = "toString";
  const { project, issues } = read(JSON.stringify(file));
  strictEqual(Object.getPrototypeOf(project.nodes), Object.prototype);
  deepStrictEqual(Object.keys(project.nodes).sort(), ["a1", "g1", "t1"]);
  strictEqual(project.activeNodeId, "t1");
  ok(issues.some((i) => i.message.includes("1 unreadable item")));
  // An analysis the file doesn't have: the graph forgets it, silently (nothing to do about it).
  strictEqual(project.nodes.g1.graphOptions!.sigAnalysisId, undefined);
  strictEqual(issues.length, 1);
});

check("a file's choices and numbers stay within what Helix offers", () => {
  const file = fileOf();
  const nodes = file.project.nodes;
  Object.assign(nodes.g1.graphOptions, {
    lineDash: "zigzag",
    pointShape: "STAR",
    errorDirection: "Above",
    background: "pink",
    pointSize: 500,
    fill: 3,
    outline: -2,
    lineWidth: 0,
    fontSize: 100,
    volcanoLabelCount: -5,
    barGap: 0.9,
    sigSize: 500,
    sigGap: -99,
    points: { "A#0": { size: 500, fill: 3, outline: 99 } },
  });
  nodes.a3 = {
    type: "analysis",
    name: "C",
    parentId: "t1",
    analysisType: "outliers",
    analysisParams: { q: 500, tails: "three", paired: "yes", posthoc: "magic", model: "line", method: "PEARSON" },
  };
  const { project } = read(JSON.stringify(file));
  const o = project.nodes.g1.graphOptions!;
  const d = DEFAULT_GRAPH_OPTIONS;
  deepStrictEqual(
    [o.lineDash, o.pointShape, o.errorDirection, o.background],
    [d.lineDash, d.pointShape, "above", d.background],
  );
  deepStrictEqual(
    [o.pointSize, o.fill, o.outline, o.lineWidth, o.fontSize, o.volcanoLabelCount, o.barGap, o.sigSize, o.sigGap],
    [20, 1, 0, 0.5, 28, 0, 0.5, 48, -40],
  );
  deepStrictEqual(o.points?.["A#0"], { size: 20, fill: 1, outline: 6 });
  deepStrictEqual(project.nodes.a3.analysisParams, { q: 50, model: "line", method: "pearson" });
});

check("a recovery copy reads as its project, and says which file it is of", () => {
  const saved = serializeProjectFile(payload, "/Users/me/Data.hlx");
  const recovery = { path: "/Users/me/Data.hlx", title: "Data", stamp: fileStamp(saved) };
  const text = serializeProjectFile(payload, recovery.path, recovery);
  // The file's stamp tells it from one saved again, or changed by another program.
  notStrictEqual(
    fileStamp(saved.replace(/"savedAt": "[^"]*"/, '"savedAt": "2026-01-01T00:00:00.000Z"')),
    recovery.stamp,
  );
  notStrictEqual(fileStamp(saved.replace('"2.5"', '"12.5"')), recovery.stamp);
  deepStrictEqual(JSON.parse(text).recovery, recovery);
  const { project, issues, updated } = read(text);
  deepStrictEqual([project, issues, updated], [read(serializeProjectFile(payload)).project, [], false]);
  ok(!("recovery" in JSON.parse(serializeProjectFile(project, recovery.path))));
});

check("a file of a newer Helix says so, one of this version or older doesn't", () => {
  const issuesBy = (helix?: string) => read(JSON.stringify({ ...fileOf(), helix })).issues.map((i) => i.message);
  ok(issuesBy("99.0.0")[0].startsWith("Made with Helix 99.0.0"));
  deepStrictEqual([issuesBy(), issuesBy("1.0.9"), issuesBy(fileOf().helix)], [[], [], []]);
});

check("every drawing is read back, and a value that can't be read is said", () => {
  const file = fileOf();
  const line = { kind: "line", x0: 0, y0: 0, x1: 1, y1: 1 };
  file.project.nodes.g1.graphOptions.drawings = Array(250).fill(line);
  strictEqual(read(JSON.stringify(file)).project.nodes.g1.graphOptions!.drawings!.length, 250);
  file.project.nodes.t1.data.rows = [["a", { v: 1 }, 2.5, "9"], "b"];
  const { project, issues } = read(JSON.stringify(file));
  deepStrictEqual(project.nodes.t1.data!.rows, [["a", null, "2.5"], []]);
  ok(issues[0].message.startsWith("3 values were left out of table “Doses”"));
});
