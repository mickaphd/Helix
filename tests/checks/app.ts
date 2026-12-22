/// <reference types="node" />
// Checks of Undo and names, notes and tags, and of the app: its menus and recent projects.
import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { readPalette, serializeProjectFile } from "../../src/store/project-file";
import { DEFAULT_GRAPH_OPTIONS, type ProjectNode, type RefLine, type TableData } from "../../src/store/types";
import { isHelixPalette, paletteColor } from "../../src/lib/palettes";
import { deletePalette, keepPalette, loadMyPalettes } from "../../src/store/my-palettes";
import { fitWidths, minWindowWidth } from "../../src/store/use-layout";
import { isEdited, makeInitialState, reducer } from "../../src/store/project";
import { num, titleCase } from "../../src/lib/format";
import { loadRecents } from "../../src/store/recents";
import { parseQuery, searchProject } from "../../src/lib/search";
import { check, analysis, graph, read, fileOf } from "./shared";
import {
  droppedAround,
  droppedBeside,
  entriesOf,
  putIn,
  refolded,
  takeOut,
  type FolderEdit,
} from "../../src/lib/folders";
import { styledRuns } from "../../src/lib/note-runs";
import { newFigure } from "../../src/views/figures/figure";
import { isShortcut } from "../../src/lib/platform";
import { followTable } from "../../src/store/references";
import { readRefLine } from "../../src/views/graphs/plot/ref-source";
import { sd } from "../../src/lib/summary";
import { pointKeysIn } from "../../src/views/tables/grid-menu";

// ── Undo and names ───────────────────────────────────────────────────────

check("Undo and Redo take back and replay every kind of change", () => {
  let s = makeInitialState();
  const tableId = s.rootOrder[0];
  const empty = s.nodes[tableId].data!;
  const filled: TableData = { ...empty, rows: [[null, "1", "2"]] };
  s = reducer(s, { type: "updateTable", id: tableId, data: filled, label: "Typing" });
  s = reducer(s, { type: "rename", id: tableId, name: "Doses" });
  deepStrictEqual(
    s.past.map((step) => step.label),
    ["Typing", "Rename"],
  ); // "Undo Rename" in the Edit menu
  s = reducer(s, { type: "undo" });
  strictEqual(s.future.at(-1)?.label, "Rename"); // "Redo Rename"
  strictEqual(s.nodes[tableId].name, "Table 1");
  strictEqual(s.nodes[tableId].data, filled);
  s = reducer(s, { type: "undo" });
  strictEqual(s.nodes[tableId].data, empty);
  s = reducer(s, { type: "redo" });
  s = reducer(s, { type: "redo" });
  strictEqual(s.nodes[tableId].name, "Doses");
  strictEqual(s.future.length, 0);
});

check("new items are named among the names taken, and only ever in a table", () => {
  let s = makeInitialState(); // "Table 1"
  const table = (id: string): ProjectNode => ({
    id,
    type: "table",
    name: "Table",
    parentId: null,
    tableType: "column",
  });
  s = reducer(s, { type: "create", node: table("t2") });
  s = reducer(s, { type: "create", node: table("t3") });
  s = reducer(s, { type: "remove", id: "t2" });
  s = reducer(s, { type: "create", node: table("t4") });
  deepStrictEqual(
    s.rootOrder.map((id) => s.nodes[id].name),
    ["Table 1", "Table 3", "Table 2"],
  );
  s = reducer(s, { type: "create", node: { ...graph, id: "g2", parentId: "t3" } });
  s = reducer(s, { type: "create", node: { ...graph, id: "g3", parentId: "t3" } });
  deepStrictEqual(
    s.childOrder.t3.map((id) => s.nodes[id].name),
    ["Plot", "Plot 2"],
  );
  strictEqual(reducer(s, { type: "create", node: { ...graph, id: "g4", parentId: "g2" } }), s);
});

check("a graph forgets a deleted analysis it drew, and draws it again with Undo", () => {
  let s = reducer(makeInitialState(), {
    type: "load",
    ...read(serializeProjectFile(fileOf().project)).project,
    filePath: null,
  });
  s = reducer(s, { type: "remove", id: "a1" });
  strictEqual(s.nodes.g1.graphOptions!.regAnalysisId, undefined);
  s = reducer(s, { type: "undo" });
  strictEqual(s.nodes.g1.graphOptions!.regAnalysisId, "a1");
});

check("the item shown deleted, its neighbor in the sidebar shows: its table, else one of its kind and folder", () => {
  const folder = { id: "f", name: "Folder", color: "gray" as const };
  const table = (id: string, inFolder?: boolean): ProjectNode => ({
    id,
    type: "table",
    name: id,
    parentId: null,
    tableType: "column",
    ...(inFolder && { folder }),
  });
  const figure = (id: string): ProjectNode => ({ id, type: "figure", name: id, parentId: null });
  const nodes = {
    a: table("a", true),
    b: table("b", true),
    c: table("c"),
    d: table("d", true),
    g: { ...graph, id: "g", parentId: "c" },
    f1: figure("f1"),
    f2: figure("f2"),
  };
  const load = (activeNodeId: string) =>
    reducer(makeInitialState(), {
      type: "load",
      nodes,
      // Listed: a, b, d (their folder, together), c, then f1, f2.
      rootOrder: ["a", "f1", "b", "c", "f2", "d"],
      childOrder: { c: ["g"] },
      activeNodeId,
      filePath: null,
    });
  strictEqual(reducer(load("g"), { type: "remove", id: "g" }).activeNodeId, "c");
  strictEqual(reducer(load("c"), { type: "remove", id: "c" }).activeNodeId, "d"); // the last table: the one before
  strictEqual(reducer(load("b"), { type: "remove", id: "b" }).activeNodeId, "d"); // of its folder, listed after it
  strictEqual(reducer(load("d"), { type: "remove", id: "d" }).activeNodeId, "b"); // of its folder, not "c" after it
  strictEqual(reducer(load("f1"), { type: "remove", id: "f1" }).activeNodeId, "f2"); // a figure, not a table
});

check("a deleted table comes back with its analyses and graphs", () => {
  let s = makeInitialState();
  const tableId = s.rootOrder[0];
  s = reducer(s, { type: "create", node: { ...analysis, parentId: tableId } });
  s = reducer(s, { type: "remove", id: tableId });
  strictEqual(Object.keys(s.nodes).length, 0);
  s = reducer(s, { type: "undo" });
  deepStrictEqual(Object.keys(s.nodes).sort(), [analysis.id, tableId].sort());
  deepStrictEqual(s.childOrder[tableId], [analysis.id]);
});

check("a copy comes right after its item; a table's with its analyses and graphs, drawing the copies", () => {
  let s = makeInitialState();
  const t = s.rootOrder[0];
  s = reducer(s, { type: "create", node: { ...analysis, parentId: t } });
  const g = { ...graph, parentId: t, graphOptions: { ...graph.graphOptions!, sigAnalysisId: analysis.id } };
  s = reducer(s, { type: "create", node: g });
  s = reducer(s, { type: "create", node: { ...graph, id: "g2", parentId: t } });
  // A graph alone, after itself, in its table.
  s = reducer(s, { type: "duplicate", id: graph.id, copies: { [graph.id]: "gc" } });
  deepStrictEqual(s.childOrder[t], [analysis.id, graph.id, "gc", "g2"]);
  strictEqual(s.nodes.gc.name, `${graph.name} copy`);
  strictEqual(s.activeNodeId, "gc");
  // A table alone, then with its own: their names kept, the graph's stars from the copy's analysis.
  s = reducer(s, { type: "duplicate", id: t, copies: { [t]: "t2" } });
  deepStrictEqual(s.childOrder.t2, []);
  const copies = { [t]: "t3", [analysis.id]: "a3", [graph.id]: "g3" };
  s = reducer(s, { type: "duplicate", id: t, copies });
  deepStrictEqual(s.rootOrder, [t, "t3", "t2"]);
  deepStrictEqual(
    s.rootOrder.map((id) => s.nodes[id].name),
    ["Table 1", "Table 1 copy 2", "Table 1 copy"],
  );
  deepStrictEqual(s.childOrder.t3, ["a3", "g3"]);
  strictEqual(s.nodes.g3.name, graph.name);
  strictEqual(s.nodes.g3.parentId, "t3");
  strictEqual(s.nodes.g3.graphOptions?.sigAnalysisId, "a3");
  strictEqual(s.nodes[graph.id].graphOptions?.sigAnalysisId, analysis.id);
  strictEqual(s.past.at(-1)?.label, "Duplicate");
  s = reducer(s, { type: "undo" });
  strictEqual(s.nodes.t3, undefined);
});

check("a reference line taken from a group is its mean and band, and follows it", () => {
  let s = makeInitialState();
  const [t] = s.rootOrder;
  const naive = (rows: (string | null)[][], more: Partial<TableData> = {}): TableData => ({
    columns: ["Title", "Naive"],
    rows,
    ...more,
  });
  const naiveNode: ProjectNode = { id: "n", type: "table", name: "Naive", parentId: null, tableType: "column" };
  s = reducer(s, {
    type: "create",
    node: {
      ...naiveNode,
      data: naive([
        [null, "1"],
        [null, "2"],
        [null, "3"],
        [null, "90"],
      ]),
    },
  });
  const from = { table: "n", set: "Naive" };
  const refLines: RefLine[] = [{ value: 0, from, band: "sd", dash: "dash", width: 0, label: "Naive" }];
  s = reducer(s, {
    type: "create",
    node: { ...graph, parentId: t, graphOptions: { ...graph.graphOptions!, refLines } },
  });
  const line = () => s.nodes[graph.id].graphOptions!.refLines![0];
  const drawn = () => readRefLine(line(), s.nodes);
  const edit = (data: TableData, move?: object) =>
    (s = reducer(s, { type: "updateTable", id: "n", data, label: "Edit", move }));
  strictEqual(drawn()!.value, 24);
  // A value excluded; then the group renamed, its line and its text with it.
  edit({ ...s.nodes.n.data!, excluded: ["3,1"] });
  deepStrictEqual([drawn()!.value, drawn()!.error], [2, 1]);
  edit({ ...s.nodes.n.data!, columns: ["Title", "Sham"] }, { renamed: { Naive: "Sham" } });
  deepStrictEqual([line().from!.set, line().label, drawn()!.value], ["Sham", "Sham", 2]);
  // Saved and read again.
  const { nodes, rootOrder, childOrder, activeNodeId } = s;
  const back = read(serializeProjectFile({ nodes, rootOrder, childOrder, activeNodeId })).project;
  deepStrictEqual(back.nodes[graph.id].graphOptions!.refLines, [line()]);
  // The SEM, no band with none asked; nothing drawn of a group emptied.
  strictEqual(readRefLine({ ...line(), band: "sem" }, s.nodes)!.error, 1 / Math.sqrt(3));
  strictEqual(readRefLine({ ...line(), band: undefined }, s.nodes)!.error, undefined);
  edit({ ...s.nodes.n.data!, rows: [[null, null]] });
  strictEqual(drawn(), undefined);
  s = reducer(s, { type: "undo" });
  // Its table deleted: typed from then on, where it was.
  s = reducer(s, { type: "remove", id: "n" });
  deepStrictEqual([line().from, line().value, line().error], [undefined, 2, 1]);
  // Means, SDs and Ns typed, on two rows: as their values together (1 2 3, then 4 6).
  const typed: TableData = {
    columns: ["Title", "A:Mean", "A:SD", "A:N"],
    rows: [
      [null, "2", "1", "3"],
      [null, "5", String(Math.SQRT2), "2"],
    ],
    groups: 1,
    replicates: 3,
    summary: "sd",
  };
  const pooled = readRefLine(
    { ...refLines[0], from: { table: "m", set: "A" } },
    {
      m: { ...naiveNode, id: "m", tableType: "grouped", data: typed },
    },
  )!;
  strictEqual(pooled.value, 3.2);
  ok(Math.abs(pooled.error! - sd([1, 2, 3, 4, 6])) < 1e-12);
});

check("quick edits to one graph undo together; a pause starts a new step", () => {
  const start = makeInitialState();
  let s = reducer(start, { type: "create", node: { ...graph, parentId: start.rootOrder[0] } });
  const set = (title: string, at: number) =>
    (s = reducer(s, { type: "updateGraph", id: graph.id, options: { ...DEFAULT_GRAPH_OPTIONS, title }, at }));
  set("T", 1000);
  set("Ti", 1200);
  set("Title", 1400);
  set("Title 2", 5000);
  s = reducer(s, { type: "undo" });
  strictEqual(s.nodes[graph.id].graphOptions!.title, "Title");
  s = reducer(s, { type: "undo" });
  strictEqual(s.nodes[graph.id].graphOptions, graph.graphOptions);
});

check("changes that change nothing, and opening a file, leave no Undo step", () => {
  let s = makeInitialState();
  s = reducer(s, { type: "reorderRoot", order: [...s.rootOrder] });
  strictEqual(s.past.length, 0);
  s = reducer(s, { type: "rename", id: s.rootOrder[0], name: "Table 1" });
  strictEqual(s.past.length, 0);
  s = reducer(s, { type: "rename", id: s.rootOrder[0], name: "Other" });
  s = reducer(s, { type: "load", nodes: {}, rootOrder: [], childOrder: {}, activeNodeId: null, filePath: "/x.hlx" });
  strictEqual(s.past.length, 0);
});

// ── The app ──────────────────────────────────────────────────────────────

check("numbers show 4 significant figures, those under 0.0001 always in e notation", () => {
  deepStrictEqual([1.559e-7, 3.551e-6, 1.5e-7, -2e-5, 0.0003551, 0.0001, 123.456, 42, 0, null, Infinity].map(num), [
    "1.559e-7",
    "3.551e-6",
    "1.5e-7",
    "-2e-5",
    "0.0003551",
    "0.0001",
    "123.5",
    "42",
    "0",
    "—",
    "∞",
  ]);
});

check("menus and pickers name things in title case, as macOS does", () => {
  deepStrictEqual(
    [
      "Compare one group to a value",
      "Multiple t tests",
      "Identify outliers",
      "Chi-square or Fisher's exact test",
      "Two-way ANOVA",
      "Area under the curve",
      "Multiple Variables",
      "XY",
    ].map(titleCase),
    [
      "Compare One Group to a Value",
      "Multiple t Tests",
      "Identify Outliers",
      "Chi-Square or Fisher's Exact Test",
      "Two-Way ANOVA",
      "Area Under the Curve",
      "Multiple Variables",
      "XY",
    ],
  );
});

check("Open Recent reads only a list of paths", () => {
  const stored: Record<string, string> = {};
  const storage = {
    getItem: (k: string) => stored[k] ?? null,
    setItem: (k: string, v: string) => void (stored[k] = v),
  };
  Object.assign(globalThis, { localStorage: storage });
  try {
    for (const bad of ['{"a":1}', "[1, null]", "not json"]) {
      stored["helix.recent"] = bad;
      deepStrictEqual(loadRecents(), []);
    }
    stored["helix.recent"] = '["/a.hlx", 3, "/b.hlx"]';
    deepStrictEqual(loadRecents(), ["/a.hlx", "/b.hlx"]);
  } finally {
    delete (globalThis as { localStorage?: unknown }).localStorage;
  }
});

check("My Palettes keep, replace and delete palettes; a gradient of few colors blends evenly", async () => {
  const stored: Record<string, string> = {};
  const storage = {
    getItem: (k: string) => stored[k] ?? null,
    setItem: (k: string, v: string) => void (stored[k] = v),
  };
  const lab = { name: "Lab", kind: "categorical" as const, colors: ["#111111", "#222222"] };
  const heat = { name: "Heat", kind: "sequential" as const, colors: ["#FFFFFF", "#FF0000"] };
  Object.assign(globalThis, { localStorage: storage });
  try {
    ok((await keepPalette({ ...lab, reversed: true })) && (await keepPalette(heat)));
    deepStrictEqual(await loadMyPalettes(), [lab, heat]); // kept as shown: no `reversed`
    ok(await keepPalette({ ...lab, name: "Lab 2" }, "Lab"));
    deepStrictEqual(
      (await loadMyPalettes()).map((p) => p.name),
      ["Lab 2", "Heat"],
    );
    ok(await deletePalette("Lab 2"));
    deepStrictEqual(await loadMyPalettes(), [heat]);
    // A broken entry is left out, the others kept.
    stored["helix.palettes"] = JSON.stringify([heat, { name: "No colors", colors: [] }, 7]);
    deepStrictEqual(await loadMyPalettes(), [heat]);
  } finally {
    delete (globalThis as { localStorage?: unknown }).localStorage;
  }
  deepStrictEqual(
    [0, 1, 2, 3, 4].map((i) => paletteColor(heat, i, 5)),
    ["#FFFFFF", "#FFBFBF", "#FF8080", "#FF4040", "#FF0000"],
  );
  ok(isHelixPalette("viridis") && isHelixPalette("Okabe-Ito") && !isHelixPalette("Lab"));
  // A gradient of one color, from a broken file, runs from it to itself.
  deepStrictEqual(readPalette({ name: "Red", kind: "sequential", colors: ["#FF0000"] })!.colors, [
    "#FF0000",
    "#FF0000",
  ]);
});

check("a narrow window narrows the sidebar for the inspector only where there is one", () => {
  const layout = { sidebar: true, sidebarWidth: 224, inspector: true, inspectorWidth: 256 };
  deepStrictEqual(fitWidths(layout, 700, true), { sidebarWidth: 180, inspectorWidth: 256 });
  strictEqual(fitWidths(layout, 700, false).sidebarWidth, 224);
  // The window goes as narrow as its panels shown allow, each then at its own narrowest.
  deepStrictEqual(
    [
      minWindowWidth(true, true),
      minWindowWidth(true, false),
      minWindowWidth(false, true),
      minWindowWidth(false, false),
    ],
    [796, 616, 732, 552],
  );
  deepStrictEqual(fitWidths(layout, 796, true), { sidebarWidth: 180, inspectorWidth: 256 });
});

check("a note is kept in the file as text, undone in one step, and gone once emptied", () => {
  const file = fileOf();
  file.project.nodes.t1.notes = "Mouse 7 left out: it died on day 3.";
  file.project.nodes.g1.notes = 42; // not text: no note
  const { project } = read(JSON.stringify(file));
  strictEqual(project.nodes.t1.notes, "Mouse 7 left out: it died on day 3.");
  strictEqual(project.nodes.g1.notes, undefined);
  strictEqual(read(serializeProjectFile(project)).project.nodes.t1.notes, "Mouse 7 left out: it died on day 3.");
  let s = makeInitialState();
  const id = s.rootOrder[0];
  for (const [k, text] of ["M", "Mo", "Mou"].entries())
    s = reducer(s, { type: "setNotes", id, notes: text, at: 1000 + k * 100 });
  strictEqual(s.nodes[id].notes, "Mou");
  strictEqual(s.past.length, 1, "a burst of typing is one Undo step");
  s = reducer(s, { type: "setNotes", id, notes: "", at: 9000 });
  ok(!("notes" in s.nodes[id]), "an emptied note is none");
  s = reducer(s, { type: "undo" });
  strictEqual(s.nodes[id].notes, "Mou");
  s = reducer(s, { type: "undo" });
  strictEqual(s.nodes[id].notes, undefined);
});

check("tags are the Finder's colors, kept in their order, undone, and none once all are taken away", () => {
  const file = fileOf();
  file.project.nodes.t1.tags = ["Blue", "red", "pink", "blue"]; // any case, unknown and repeated left out
  file.project.nodes.g1.tags = "red"; // not a list: no tag
  const { project } = read(JSON.stringify(file));
  deepStrictEqual(project.nodes.t1.tags, ["red", "blue"]);
  strictEqual(project.nodes.g1.tags, undefined);
  deepStrictEqual(read(serializeProjectFile(project)).project.nodes.t1.tags, ["red", "blue"]);
  let s = makeInitialState();
  const id = s.rootOrder[0];
  s = reducer(s, { type: "setTags", id, tags: ["green"] });
  deepStrictEqual(s.nodes[id].tags, ["green"]);
  s = reducer(s, { type: "setTags", id, tags: [] });
  ok(!("tags" in s.nodes[id]));
  s = reducer(s, { type: "undo" });
  deepStrictEqual(s.nodes[id].tags, ["green"]);
});

check("THIRD-PARTY-NOTICES names the versions Helix ships", () => {
  const notices = readFileSync("THIRD-PARTY-NOTICES.md", "utf8");
  const listed = (name: string) => notices.match(new RegExp(`\\[${name}\\][^|]*\\| ([^ |]+) \\|`))?.[1];
  const npm = (pkg: string) => JSON.parse(readFileSync(`node_modules/${pkg}/package.json`, "utf8")).version;
  const lock = readFileSync("src-tauri/Cargo.lock", "utf8");
  const crate = (name: string) => lock.match(new RegExp(`name = "${name}"\\nversion = "([^"]+)"`))?.[1];
  const rPackage = (name: string) =>
    (JSON.parse(readFileSync("src/stats/r-packages.json", "utf8")) as { name: string; version: string }[]).find(
      (p) => p.name === name,
    )?.version;
  // prettier-ignore
  const shipped: [string, string | undefined][] = [
    ["webR", npm("webr")], ["Plotly.js", npm("plotly.js-dist-min")], ["React", npm("react")],
    ["Phosphor Icons", npm("@phosphor-icons/react")], ["Tailwind CSS", npm("tailwindcss")],
    ["survival", rPackage("survival")], ["Matrix", rPackage("Matrix")], ["lattice", rPackage("lattice")],
    ["objc2", crate("objc2")], ["block2", crate("block2")], ["objc2-foundation", crate("objc2-foundation")],
    ["percent-encoding", crate("percent-encoding")], ["serde", crate("serde")], ["serde_json", crate("serde_json")],
    ["Tauri", crate("tauri")?.split(".").slice(0, 2).join(".")],
  ];
  for (const [name, version] of shipped) strictEqual(listed(name), version, name);
});

// ── Search ───────────────────────────────────────────────────────────────

check("the search finds every text of the project, in the sidebar's order, in any case", () => {
  const table: ProjectNode = {
    id: "t",
    type: "table",
    name: "Doses",
    parentId: null,
    tableType: "grouped",
    notes: "Dose in mg",
    data: {
      columns: ["Title", "Sham:Y1", "Sham:Y2", "Drug:Y1"],
      rows: [["Mouse 1", "12.5", "112", "3"]],
      groups: 2,
      replicates: 2,
    },
  };
  const g: ProjectNode = {
    id: "g",
    type: "graph",
    name: "Bars",
    parentId: "t",
    graphType: "grouped-bars",
    graphOptions: {
      ...DEFAULT_GRAPH_OPTIONS,
      yLabel: "Dose (mg)",
      refLines: [{ value: 1, dash: "dash", width: 1, label: "Sham level" }],
      drawings: [{ kind: "text", x0: 0, y0: 0, width: 1, dash: "solid", text: "sham" }],
    },
  };
  const nodes = { t: table, g };
  const found = (q: string) => searchProject(nodes, ["t", "g"], q).map((h) => `${h.nodeId} ${h.where}`);
  deepStrictEqual(found("DOSE"), ["t Name", "t Note", "g Y axis title"]);
  deepStrictEqual(found("sham"), ["t Group", "g Reference line", "g Drawing"]); // a group once
  deepStrictEqual(found("12"), ["t Sham, Y1, row 1", "t Sham, Y2, row 1"]); // as typed
  deepStrictEqual(found(" mouse "), ["t Row 1 title"]);
  deepStrictEqual(searchProject(nodes, ["t", "g"], "sham")[2].target, { drawing: 0 });
  deepStrictEqual(found("  "), []);
  // Filters, typed anywhere, any case: kinds and tags keep items, notes and cells their texts.
  deepStrictEqual(found("#G dose"), ["g Y axis title"]);
  deepStrictEqual(found("dose #t"), ["t Name", "t Note"]);
  deepStrictEqual(found("#n dose"), ["t Note"]);
  deepStrictEqual(found("#c mouse"), []); // a row's title is no cell's value
  deepStrictEqual(found("#c 12"), ["t Sham, Y1, row 1", "t Sham, Y2, row 1"]);
  deepStrictEqual(found("#t #g sham"), ["t Group", "g Reference line", "g Drawing"]);
  // Alone, they list the items they keep, or their notes; a "#" of no filter is text.
  deepStrictEqual(found("#t"), ["t Name"]);
  deepStrictEqual(found("#a"), []);
  deepStrictEqual(found("#n"), ["t Note"]);
  deepStrictEqual(
    searchProject({ ...nodes, g: { ...g, tags: ["red"] } }, ["t", "g"], "#red").map((h) => h.nodeId),
    ["g"],
  );
  deepStrictEqual(found("#1"), []);
  deepStrictEqual(parseQuery("Ki #T  #tag #t"), { text: "Ki #tag", filters: ["t"] });
});

check("a table's Point Style styles its cells' points in every graph of the table, one Undo step", () => {
  let s = makeInitialState();
  const t = s.rootOrder[0];
  const data: TableData = {
    columns: ["Title", "X", "A", "B"],
    rows: [
      ["m1", "1", "2", "3"],
      ["m2", "4", "5", "6"],
    ],
  };
  // A row title's cell stands for its row's points; a value's for its own (X has none).
  deepStrictEqual(pointKeysIn(data, "xy", { r0: 1, r1: 1, c0: 0, c1: 0 }), ["A#1", "B#1"]);
  deepStrictEqual(pointKeysIn(data, "xy", { r0: 0, r1: 1, c0: 3, c1: 3 }), ["B#0", "B#1"]);
  // A replicate's cell also stands for the center of its replicates, which an XY graph may draw.
  const replicates = {
    columns: ["Title", "X", "A:Y1", "A:Y2"],
    rows: [["m1", "1", "2", "3"]],
    groups: 1,
    replicates: 2,
  };
  deepStrictEqual(pointKeysIn(replicates, "xy", { r0: 0, r1: 0, c0: 2, c1: 3 }), ["A:Y1#0", "A#0", "A:Y2#0"]);
  for (const id of ["g1", "g2"]) s = reducer(s, { type: "create", node: { ...graph, id, parentId: t } });
  const steps = s.past.length;
  s = reducer(s, { type: "stylePoints", tableId: t, keys: ["A#1"], style: { color: "#0000ff" } });
  s = reducer(s, { type: "stylePoints", tableId: t, keys: ["A#1"], style: {}, by: 2 });
  for (const id of ["g1", "g2"])
    deepStrictEqual(s.nodes[id].graphOptions?.points?.["A#1"], {
      color: "#0000ff",
      size: DEFAULT_GRAPH_OPTIONS.pointSize + 2,
    });
  strictEqual(s.past.length, steps + 2);
  strictEqual(s.past.at(-1)?.label, "Point Style");
  s = reducer(s, { type: "stylePoints", tableId: t, keys: ["A#1"], style: null });
  strictEqual(s.nodes.g1.graphOptions?.points?.["A#1"], undefined);
});

check("a graph turned over keeps its rows' styles as they are retitled, moved or deleted", () => {
  let s = makeInitialState();
  const id = s.rootOrder[0];
  const red = { color: "#ff0000" };
  const blue = { color: "#0000ff" };
  const rows = (...titles: (string | null)[]): TableData => ({
    columns: ["Title", "A:Y1", "B:Y1"],
    groups: 2,
    replicates: 1,
    rows: titles.map((t, r) => [t, String(r), String(r + 1)]),
  });
  const edit = (data: TableData, move?: object) =>
    (s = reducer(s, { type: "updateTable", id, data, label: "Edit", move }));
  edit(rows("4h", null));
  s = reducer(s, {
    type: "create",
    node: {
      id: "g",
      type: "graph",
      name: "G",
      parentId: id,
      graphType: "grouped-bars",
      graphOptions: { ...DEFAULT_GRAPH_OPTIONS, axisHolds: "groups", series: { "4h": red, "2": blue } },
    },
  });
  const series = () => s.nodes.g.graphOptions!.series;
  edit(rows("4 h", null));
  deepStrictEqual(series(), { "4 h": red, "2": blue });
  // A row inserted above: the untitled one is now the third.
  edit(rows(null, "4 h", null), { rows: (r: number) => r + 1 });
  deepStrictEqual(series(), { "4 h": red, "3": blue });
  // The titled one deleted.
  edit(rows(null, null), { rows: (r: number) => (r === 1 ? null : r > 1 ? r - 1 : r) });
  deepStrictEqual(series(), { "2": blue });
});

check("Undo goes back to the item shown before, and to a project with no changes to save", () => {
  let s = makeInitialState();
  const first = s.rootOrder[0];
  const table = (id: string): ProjectNode => ({
    id,
    type: "table",
    name: "Table",
    parentId: null,
    tableType: "column",
  });
  s = reducer(s, { type: "create", node: table("b") });
  s = reducer(s, { type: "markSaved", filePath: "/a.hlx", saved: s });
  ok(!isEdited(s));
  s = reducer(s, { type: "create", node: { ...graph, id: "g", parentId: "b" } });
  ok(isEdited(s));
  s = reducer(s, { type: "undo" });
  deepStrictEqual([s.activeNodeId, isEdited(s)], ["b", false]); // not the first table
  s = reducer(s, { type: "redo" });
  s = reducer(s, { type: "setActive", id: "g" });
  s = reducer(s, { type: "remove", id: "b" });
  s = reducer(s, { type: "undo" });
  s = reducer(s, { type: "setActive", id: "b" });
  s = reducer(s, { type: "redo" });
  strictEqual(s.activeNodeId === null || !!s.nodes[s.activeNodeId], true);
  // Settings chosen again as they are: nothing to undo, nor to save.
  s = reducer(s, { type: "markSaved", filePath: "/a.hlx", saved: s });
  const before = s;
  s = reducer(s, { type: "setTags", id: first, tags: [] });
  s = reducer(s, { type: "updateTable", id: first, data: s.nodes[first].data!, label: "Edit" });
  strictEqual(s, before);
  // An edit made while the file is written isn't in it; what a new change replaces can't be redone.
  const written = s;
  s = reducer(s, { type: "rename", id: first, name: "Doses" });
  s = reducer(s, { type: "markSaved", filePath: "/a.hlx", saved: written });
  ok(isEdited(s));
  s = reducer(s, { type: "undo" });
  ok(!isEdited(s) && s.future.length === 1);
  s = reducer(s, { type: "rename", id: first, name: "Weights" });
  strictEqual(s.future.length, 0);
  // Opened edited (repaired as it was read), it stays so until it is saved.
  s = reducer(s, { type: "load", ...s, edited: true });
  ok(isEdited(s) && !s.past.length);
});

check("a column can have any name, “constructor” too, when another is renamed", () => {
  const node = { ...graph, graphOptions: { ...graph.graphOptions!, sets: ["constructor", "A"] } };
  deepStrictEqual(followTable(node, { renamed: { A: "B" } }, ["Title", "constructor", "B"]).graphOptions!.sets, [
    "constructor",
    "B",
  ]);
});

check("on a PC, a menu's shortcut is known from its keys, and never from what AltGr types", () => {
  const keys = (key: string, held = "", altGraph = false) => ({
    key,
    ctrlKey: held.includes("C"),
    shiftKey: held.includes("S"),
    altKey: held.includes("A"),
    getModifierState: () => altGraph,
  });
  ok(isShortcut(keys("s", "C"), "CmdOrCtrl+S"));
  ok(!isShortcut(keys("S", "CS"), "CmdOrCtrl+S") && isShortcut(keys("S", "CS"), "CmdOrCtrl+Shift+S"));
  ok(isShortcut(keys("t", "CA"), "CmdOrCtrl+Alt+T") && !isShortcut(keys("t", "CA", true), "CmdOrCtrl+Alt+T"));
  ok(isShortcut(keys("F11"), "F11") && !isShortcut(keys("s"), "CmdOrCtrl+S"));
});

// ── Folders of the sidebar ───────────────────────────────────────────────

check("tables go in folders, out of them and around them, with Undo", () => {
  let s = makeInitialState();
  const add = (id: string) =>
    (s = reducer(s, {
      type: "create",
      node: { id, type: "table", name: "Table", parentId: null, tableType: "column" },
    }));
  const first = s.rootOrder[0];
  ["b", "c", "d"].forEach(add);
  s = reducer(s, {
    type: "create",
    node: { id: "fig", type: "figure", name: "Figure", parentId: null, figure: newFigure() },
  });
  const tables = () => s.rootOrder.map((id) => s.nodes[id]).filter((n) => n.type === "table");
  const edit = (e: FolderEdit, label = "Move") => (s = reducer(s, { type: "setFolders", edit: e, label }));
  // The list as shown: a folder's tables between brackets.
  const shown = () =>
    entriesOf(tables())
      .map((e) => (e.folder ? `${e.folder.name}[${e.tables.map((t) => t.id)}]` : e.tables[0].id))
      .join(" ")
      .replace(first, "a");
  const one = { id: "f1", name: "One" };
  const two = { id: "f2", name: "Two", color: "red" as const };
  edit(putIn(tables(), "b", one), "New Folder");
  strictEqual(shown(), "a One[b] c d");
  edit(putIn(tables(), first, one));
  strictEqual(shown(), "One[b,a] c d");
  edit(putIn(tables(), "d", two));
  edit(droppedBeside(tables(), "c", "b", "after"));
  strictEqual(shown(), "One[b,c,a] Two[d]");
  strictEqual(s.rootOrder.at(-1), "fig"); // the figures after, as they were
  edit(droppedAround(tables(), "f2", "f1", "before"));
  strictEqual(shown(), "Two[d] One[b,c,a]");
  edit(droppedAround(tables(), "c", "f1", "before"));
  strictEqual(shown(), "Two[d] c One[b,a]");
  edit(takeOut(tables(), "b"));
  strictEqual(shown(), "Two[d] c One[a] b");
  const same = s;
  edit(droppedAround(tables(), "f2", "c", "before")); // where it is: nothing to undo
  strictEqual(s, same);
  // Alone in its folder, dropped before it: the folder goes, the table stays.
  edit(droppedAround(tables(), "d", "f2", "before"));
  strictEqual(shown(), "d c One[a] b");

  // Renamed or colored, all its tables say so; removed, they stay.
  edit(putIn(tables(), "b", one));
  edit(refolded(tables(), "f1", { ...one, name: "Uno" }), "Rename");
  deepStrictEqual([s.nodes[first].folder?.name, s.nodes.b.folder?.name], ["Uno", "Uno"]);
  // A new table is made in the folder of the one shown, after its others; a copy beside its own.
  s = reducer(s, { type: "setActive", id: first });
  add("e");
  strictEqual(shown(), "d c Uno[a,b,e]");
  s = reducer(s, { type: "duplicate", id: "b", copies: { b: "b2" } });
  strictEqual(shown(), "d c Uno[a,b,b2,e]");
  edit(refolded(tables(), "f1", null), "Remove Folder");
  strictEqual(shown(), "d c a b b2 e");
  strictEqual(s.past.at(-1)!.label, "Remove Folder");
  // Its tables parted in the order (by an older Helix), they stay where they show.
  const parted = [{ id: "x", folder: one }, { id: "y" }, { id: "z", folder: one }];
  deepStrictEqual(refolded(parted, "f1", null), { folders: { x: null, z: null }, order: ["x", "z", "y"] });
  s = reducer(s, { type: "undo" });
  strictEqual(shown(), "d c Uno[a,b,b2,e]");
});

check("a folder is saved on its tables, read safely, and never on anything else", () => {
  const file = fileOf();
  const nodes = file.project.nodes as Record<string, Record<string, unknown>>;
  const table = Object.values(nodes).find((n) => n.type === "table")!.id as string;
  const opened = (folder: unknown) => {
    nodes[table].folder = folder;
    return read(JSON.stringify(file)).project.nodes[table].folder;
  };
  deepStrictEqual(opened({ id: "f1", name: " Mice ", color: "Blue" }), { id: "f1", name: "Mice", color: "blue" });
  deepStrictEqual(opened({ id: "f1", name: "Mice", color: "pink" }), { id: "f1", name: "Mice" });
  for (const wrong of ["Mice", {}, { id: "f1" }, { id: "f1", name: " " }, { name: "Mice" }, { id: 3, name: "Mice" }])
    strictEqual(opened(wrong), undefined);
  nodes.g1.folder = { id: "f1", name: "Mice" };
  strictEqual(read(JSON.stringify(file)).project.nodes.g1.folder, undefined);
});

// ── Notes with words in a style ──────────────────────────────────────────

check("a note's words keep their style while it is of that very text, plain in an older Helix", () => {
  const runs = styledRuns([
    { text: "Index", style: ["bold"] },
    { text: "" },
    { text: " = ", style: [] },
    { text: "a / b" },
  ]);
  deepStrictEqual(runs, [{ text: "Index", style: ["bold"] }, { text: " = a / b" }]);
  strictEqual(styledRuns([{ text: "plain" }, { text: " words" }]), undefined);
  // Kept with the text, a style alone being a change; gone with it.
  let s = makeInitialState();
  const id = s.rootOrder[0];
  s = reducer(s, { type: "setNotes", id, notes: "Index = a / b", at: 0 });
  s = reducer(s, { type: "setNotes", id, notes: "Index = a / b", runs, at: 5000 });
  deepStrictEqual([s.nodes[id].noteRuns, s.past.length], [runs, 2]);
  strictEqual(reducer(s, { type: "setNotes", id, notes: "Index = a / b", runs, at: 9000 }), s);
  strictEqual(reducer(s, { type: "undo" }).nodes[id].noteRuns, undefined);
  ok(!("noteRuns" in reducer(s, { type: "setNotes", id, notes: "", at: 9000 }).nodes[id]));
  // Read safely; its text edited by an older Helix, which leaves the runs as they were: plain.
  const file = fileOf();
  const opened = (notes: unknown, noteRuns: unknown) => {
    Object.assign(file.project.nodes.t1, { notes, noteRuns });
    return read(JSON.stringify(file)).project.nodes.t1;
  };
  deepStrictEqual(opened("Index = a / b", runs).noteRuns, runs);
  deepStrictEqual(opened("ab", [{ text: "a", style: ["Bold", "big"] }, { text: "b" }]).noteRuns, [
    { text: "a", style: ["bold"] },
    { text: "b" },
  ]);
  for (const wrong of [runs, "bold", [7, null], [{ text: "ab" }]]) {
    const { notes, noteRuns } = opened("ab", wrong);
    deepStrictEqual([notes, noteRuns], ["ab", undefined]);
  }
});

// ── One code for every system ────────────────────────────────────────────

check("React Compiler compiles every view and hook", async () => {
  const { transformAsync } = createRequire(import.meta.url)("@babel/core"); // no types of its own
  const skipped = new Set<string>();
  for (const file of globSync("src/**/{*.tsx,use-*.ts}")) {
    const logEvent = (_: unknown, e: { kind: string }) => e.kind !== "CompileSuccess" && skipped.add(file);
    await transformAsync(readFileSync(file, "utf8"), {
      filename: file,
      configFile: false,
      parserOpts: { plugins: ["typescript", "jsx"] },
      plugins: [["babel-plugin-react-compiler", { logger: { logEvent } }]],
    });
  }
  // What one hook keeps by hand (`usePlotted`): the compiler would take all of a graph's options.
  deepStrictEqual([...skipped], ["src/views/graphs/use-graph-data.ts"]);
});

check("what only the Mac has stays in its place", () => {
  const found = (files: string[], own: RegExp) =>
    files.filter((f) => own.test(readFileSync(f, "utf8").split(/#\[cfg\((all\()?test/)[0]));
  deepStrictEqual(found(globSync("src-tauri/src/*.rs"), /objc2|std::os::|os::unix|NSString/), []);
  // Asking whether ⌘ alone is held, or which system this is.
  const page = globSync("src/**/*.{ts,tsx}").filter((f) => !f.endsWith("platform.ts"));
  deepStrictEqual(found(page, /metaKey(?! \|\| e\.(alt|ctrl)Key| && !e\.ctrlKey)|navigator\.(userAgent|platform)/), []);
});
