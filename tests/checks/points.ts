/// <reference types="node" />
// Checks of points picked on a graph and styled one by one, and of the volcano plot.
import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { SAME_AS_FILL, type GraphOptions, type GraphType, type TableData, type TableType } from "../../src/store/types";
import { rowsInserted } from "../../src/views/tables/table-data";
import { pointKeysIn } from "../../src/views/tables/grid-menu";
import { followTable } from "../../src/store/references";
import { GRAPHS, newGraphOptions, plotColumns } from "../../src/views/graphs";
import { readTable } from "../../src/lib/dataset";
import { paintOf, seriesMarker, seriesPoints } from "../../src/views/graphs/plot/paint";
import { legendOfSeries, vectorTraces } from "../../src/views/graphs/plot/traces";
import {
  drawnKeys,
  drawnStyle,
  keysOf,
  picked,
  pointLabels,
  resizePoints,
  selectionRing,
  stylePoints,
  withoutSelection,
} from "../../src/views/graphs/plot/selection";
import { cutoffAsP, cutoffOfP, genesNamed } from "../../src/views/graphs/types/volcano";
import { computeGroupedDEG } from "../../src/lib/deg";
import { check, read, graph, figureOf, fileOf, genes, volcanoOptions } from "./shared";

// ── Selected points ──────────────────────────────────────────────────────

check("the selection ring circles exactly the selected points, and is never exported", () => {
  const options = newGraphOptions("individual");
  const data = {
    columns: ["Title", "A"],
    rows: [
      [null, "1"],
      [null, "3"],
      [null, "5"],
    ],
  };
  const fig = figureOf("individual", data, options).data;
  deepStrictEqual(selectionRing(fig, new Set(), "#FF0000"), []);
  const rings = selectionRing(fig, new Set(["A#2", "B#0"]), "#FF0000"); // B#0 isn't drawn
  const [ring] = rings as { x: number[]; y: number[]; yaxis: string }[];
  const points = fig.find((t) => (t as { customdata?: unknown }).customdata) as { x: number[]; y: number[] };
  deepStrictEqual([rings.length, ring.x, ring.y, ring.yaxis], [1, [points.x[2]], [5], "y"]);
  deepStrictEqual(withoutSelection([...fig, ...rings]), fig);
  deepStrictEqual([...drawnKeys(fig)], ["A#0", "A#1", "A#2"]);
});

check("a table's cells style every point its graphs draw, centers of replicates included", () => {
  const data: TableData = {
    columns: ["Title", "X", "A:Y1", "A:Y2", "B:Y1", "B:Y2"],
    groups: 2,
    replicates: 2,
    rows: [
      ["r1", "1", "2", "3", "5", "7"],
      ["r2", "2", "4", "4", "6", "9"],
      ["r3", "3", "7", "6", "8", "8"],
    ],
  };
  const drawn = (type: GraphType, tableType: TableType, given: TableData, own: Partial<GraphOptions> = {}) => {
    const options = { ...newGraphOptions(type), ...own };
    const columns = plotColumns(readTable(given), type, options, tableType);
    const cells = new Set(pointKeysIn(given, tableType, { r0: 0, r1: 2, c0: 0, c1: 9 }));
    const keys = drawnKeys(GRAPHS[type].build(columns, options, paintOf(options, 2), ["r1", "r2", "r3"]).data);
    ok(keys.size && [...keys].every((key) => cells.has(key)), `${type}: ${[...keys]}`);
    return keys.size;
  };
  strictEqual(drawn("xy-scatter", "xy", data), 6); // three centers of each
  strictEqual(drawn("xy-scatter", "xy", data, { xyReplicates: "each" }), 12);
  strictEqual(drawn("residuals", "xy", data), 12);
  strictEqual(drawn("residuals", "xy", data, { residualsAs: "qq" }), 12);
  const grouped = { ...data, columns: data.columns.toSpliced(1, 1), rows: data.rows.map((r) => r.toSpliced(1, 1)) };
  strictEqual(drawn("grouped-lines", "grouped", grouped), 6);
  strictEqual(drawn("grouped-lines", "grouped", grouped, { axisHolds: "groups" }), 6);
  strictEqual(drawn("grouped-scatter", "grouped", grouped), 12);
  const column = { columns: ["Title", "A", "B"], rows: data.rows.map((r) => [r[0], r[2], r[4]]) };
  strictEqual(drawn("qq-plot", "column", column), 6);
  strictEqual(drawn("individual", "column", column), 6);
});

check("a first point styled on its own leaves its series' legend as it was", () => {
  const options = { ...newGraphOptions("xy-scatter"), points: { "A#0": { color: "#ff0000" } } };
  const paint = paintOf(options, 2, ["A", "B"]);
  const of = (name: string) => ({
    name,
    x: [1, 2],
    y: [3, 4],
    ...seriesPoints(paint, name, 0, [`${name}#0`, `${name}#1`]),
  });
  const [a, entry, b] = legendOfSeries([of("A"), of("B")], ["A", "B"], options, paint) as Record<string, unknown>[];
  deepStrictEqual([a.showlegend, a.legendgroup, entry.legendgroup, entry.x], [false, "A", "A", [null]]);
  deepStrictEqual(entry.marker, seriesMarker(paint, "A", 0));
  deepStrictEqual(b, of("B"));
});

check("a drag picks the points it covers, alone or added to the selection", () => {
  const reported = [{ customdata: "A#1" }, { customdata: undefined }, { customdata: "B#0" }]; // a bar has no key
  deepStrictEqual(keysOf(reported), ["A#1", "B#0"]);
  deepStrictEqual([...picked(new Set(["A#0"]), ["A#1"], false)], ["A#1"]);
  deepStrictEqual([...picked(new Set(["A#0", "A#1"]), ["A#1", "B#0"], true)], ["A#0", "A#1", "B#0"]);
});

check("styling selected points touches only them; Reset and unset fields leave no trace", () => {
  const points = { "A#0": { size: 9 }, "A#1": { color: "#000000" } };
  deepStrictEqual(stylePoints(points, ["A#1", "A#2"], { label: true }), {
    "A#0": { size: 9 },
    "A#1": { color: "#000000", label: true },
    "A#2": { label: true },
  });
  deepStrictEqual(stylePoints(points, ["A#1"], null), { "A#0": { size: 9 } });
  deepStrictEqual(stylePoints({ "A#0": { label: true } }, ["A#0"], { label: undefined }), undefined);
});

check("Bigger and Smaller change each point from its own size, within the sizes allowed", () => {
  const points = { "A#1": { size: 11, color: "#000000" }, "A#2": { size: 20 } };
  const options: GraphOptions = { ...newGraphOptions("individual"), points };
  const data = {
    columns: ["Title", "A"],
    rows: [
      [null, "1"],
      [null, "3"],
      [null, "5"],
    ],
  };
  const fig = figureOf("individual", data, options).data;
  deepStrictEqual(resizePoints(points, fig, ["A#0", "A#1", "A#2", "B#0"], 1), {
    "A#0": { size: 8 },
    "A#1": { size: 12, color: "#000000" },
    "A#2": { size: 20 },
  });
  deepStrictEqual(resizePoints(undefined, fig, ["A#0"], -6), { "A#0": { size: 1 } });
});

check("a point shows its row's title as its name, else its row number", () => {
  const options: GraphOptions = {
    ...newGraphOptions("individual"),
    points: { "A#0": { label: true }, "A#1": { label: true } },
  };
  const data = {
    columns: ["Title", "A"],
    rows: [
      ["Mouse 1", "1"],
      [null, "3"],
    ],
  };
  const fig = figureOf("individual", data, options).data;
  deepStrictEqual(
    pointLabels(fig, options.points, ["Mouse 1", null], 13).map((l) => l.text),
    ["Mouse 1", "Row 2"],
  );
  const file = fileOf();
  file.project.nodes.g1.graphOptions.points = { "Y1#0": { label: true }, "Y1#1": { label: "yes" } };
  deepStrictEqual(read(JSON.stringify(file)).project.nodes.g1.graphOptions!.points, { "Y1#0": { label: true } });
  // Outline colors: a hex, or a point's "fill"; anything else is left out.
  Object.assign(file.project.nodes.g1.graphOptions, {
    outlineColor: "black",
    pointOutlineColor: "#00FF00",
    errorColor: "red",
  });
  file.project.nodes.g1.graphOptions.points = { "Y1#0": { outlineColor: "FILL" }, "Y1#1": { outlineColor: "red" } };
  const o = read(JSON.stringify(file)).project.nodes.g1.graphOptions!;
  deepStrictEqual(
    [o.outlineColor, o.pointOutlineColor, o.errorColor, o.points],
    [undefined, "#00FF00", undefined, { "Y1#0": { outlineColor: SAME_AS_FILL } }],
  );
});

// ── Volcano ──────────────────────────────────────────────────────────────

check("a volcano plots its first two columns of numbers and a P of 0 on top, never another column for one gone", () => {
  // As DESeq2 exports: the genes' names first. The second gene's P is 0, the last has none.
  const data: TableData = {
    columns: ["Title", "Gene", "log2FoldChange", "padj"],
    rows: [[null, "A", "2", "0.001"], [null, "B", "-3", "0"], [null, "C", "0.2", "0.5"], [null, "D", "1", null]], // prettier-ignore
  };
  const options = newGraphOptions("volcano");
  const draw = (o: GraphOptions) => {
    const fig = GRAPHS.volcano.build(plotColumns(readTable(data), "volcano", o, "multiple"), o, paintOf(o, 2));
    const [points] = fig.data as { x: number[]; y: number[]; text: string[] }[];
    return { fig, points };
  };
  const { fig, points } = draw(options);
  deepStrictEqual(points.x, [2, -3, 0.2]);
  // P = 0.001 is at 3; P = 0 one unit above the most significant of the others.
  deepStrictEqual(points.y, [3, 4, -Math.log10(0.5)]);
  ok(points.text[1].endsWith("padj: 0"));
  strictEqual((fig.layout.yaxis as { title: { text: string } }).title.text, "-log10(padj)");
  strictEqual(draw({ ...options, volcanoY: "Gone" }).fig.data.length, 0);
  // The cutoff is kept on the plotted scale, and typed as a P value: 0.05, as new graphs take.
  strictEqual(cutoffAsP(options.volcanoPThreshold), 0.05);
  strictEqual(cutoffAsP(cutoffOfP(0.001)), 0.001);
  // A graph of Helix 1.0.7 keeps its line where it was, 1.3: a P of 0.0501.
  strictEqual(cutoffAsP(1.3), 0.0501);
});

check("a volcano gene is its row: its own style wins over up / down, and it can show its name", () => {
  const options: GraphOptions = {
    ...volcanoOptions,
    volcanoLabelCount: 0,
    points: { "#1": { color: "#000000", shape: "diamond", label: true } },
  };
  const fig = figureOf("volcano", genes, options);
  // The styled gene is drawn over the others.
  const traces = fig.data as { customdata: string[]; marker: { color: string[] } }[];
  deepStrictEqual(
    traces.map((t) => t.customdata),
    [["#2"], ["#1"]],
  );
  strictEqual(traces[1].marker.color[0], "rgba(0,0,0,0.75)"); // filled as the graph's points are
  deepStrictEqual(drawnStyle(fig.data, "#1"), { color: "#000000", size: 5, shape: "diamond", fill: 0.75, outline: 0 });
  deepStrictEqual(
    (fig.layout.annotations as { text: string }[]).map((a) => a.text),
    ["B2"],
  );
});

check("genes are found by their whole name, in any case, several at once", () => {
  const columns = readTable(genes).columns;
  deepStrictEqual(genesNamed(columns, volcanoOptions, " C3, b2 ,Nope"), { keys: ["#2", "#1"], missing: ["Nope"] });
  deepStrictEqual(genesNamed(columns, volcanoOptions, "b"), { keys: [], missing: ["b"] });
});

check("a grouped volcano's genes keep their table rows, and follow them", () => {
  const data = {
    columns: ["Title", "A:Y1", "A:Y2", "B:Y1", "B:Y2"],
    groups: 2,
    replicates: 2,
    rows: [
      ["g1", "1", "", "2", "3"],
      ["g2", "1", "2", "3", "4"],
      ["g3", "2", "3", "5", "6"],
    ],
  };
  deepStrictEqual(
    computeGroupedDEG(data, "A", "B", "log2ratio").map((d) => [d.row, d.label]),
    [
      [1, "g2"],
      [2, "g3"],
    ],
  );
  const v = { ...graph, graphOptions: { ...graph.graphOptions!, points: { "#2": { size: 9 } } } };
  deepStrictEqual(followTable(v, { rows: rowsInserted(0, 1) }, data.columns).graphOptions!.points, {
    "#3": { size: 9 },
  });
});

check("a huge volcano names its genes, and thousands of genes resize at once", () => {
  const volcanoOf = (n: number) => {
    const columns = readTable({
      columns: ["Title", "Gene", "LFC", "P"],
      rows: Array.from({ length: n }, (_, r) => [
        null,
        r < 3 ? `G${r}` : null,
        String((r % 200) / 50 - 2),
        String(((r % 997) + 1) / 1000),
      ]),
    }).columns;
    const options: GraphOptions = { ...volcanoOptions, volcanoLabelCount: 3 };
    return GRAPHS.volcano.build(columns, options, paintOf(options, 2));
  };
  strictEqual((volcanoOf(1_000_000).layout.annotations as unknown[]).length, 3);
  // 20,000 genes, all selected: milliseconds, never seconds, whatever the machine.
  const fig = volcanoOf(20_000);
  const keys = Array.from({ length: 20_000 }, (_, r) => `#${r}`);
  const start = performance.now();
  const sized = resizePoints(undefined, fig.data, keys, 1)!;
  ok(performance.now() - start < 1000, "resizing took over a second");
  strictEqual(Object.keys(sized).length, 20_000);
});

check("an exported volcano draws its genes as shapes, sharp at any resolution", () => {
  const columns = readTable({
    columns: ["Title", "Gene", "LFC", "P"],
    rows: [
      [null, "A", "2", "0.001"],
      [null, "B", "-1", "0.5"],
    ],
  }).columns;
  const options: GraphOptions = { ...volcanoOptions, points: { "#0": { size: 12 } } };
  const drawn = GRAPHS.volcano.build(columns, options, paintOf(options, 2)).data as { type: string; marker: unknown }[];
  deepStrictEqual(
    drawn.map((t) => t.type),
    ["scattergl", "scattergl"],
  ); // on screen: WebGL, fast
  const exported = vectorTraces(drawn) as typeof drawn;
  deepStrictEqual(
    exported.map((t) => t.type),
    ["scatter", "scatter"],
  );
  deepStrictEqual(
    exported.map((t) => t.marker),
    drawn.map((t) => t.marker),
  );
});
