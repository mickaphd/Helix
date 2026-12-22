/// <reference types="node" />
// Checks of graphs: each setting drawn, reference lines, series, points, error bars.
import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { serializeProjectFile } from "../../src/store/project-file";
import {
  DEFAULT_GRAPH_OPTIONS,
  GRAPH_LIMITS,
  SAME_AS_FILL,
  type GraphOptions,
  type GraphType,
  type ProjectNode,
  type TableData,
  type Drawing,
} from "../../src/store/types";
import { newGroupedTable, renameGroup, writeBlock } from "../../src/views/tables/table-data";
import { followTable } from "../../src/store/references";
import { pairKey } from "../../src/lib/columns";
import {
  NAMED_COLORS,
  hexOf,
  opacityOf,
  PALETTES,
  paletteNamed,
  paletteOf,
  reversedPalette,
  withOpacity,
  withoutColors,
} from "../../src/lib/palettes";
import { choosableSets, GRAPHS, graphGlyph, graphSeries, newGraphOptions, plotColumns } from "../../src/views/graphs";
import { readTable } from "../../src/lib/dataset";
import type { ComparedCell } from "../../src/stats/types";
import { answersFor, WIZARDS } from "../../src/views/analyses/wizards";
import {
  starsFit,
  takesStars,
  addSignificance,
  compactLetters,
  lettersFit,
} from "../../src/views/graphs/overlays/significance-overlay";
import { undrawable } from "../../src/views/graphs/use-graph-data";
import { addNote, movedText } from "../../src/views/graphs/plot/texts";
import { refLineParts, titleOf, withTitle } from "../../src/views/graphs/plot/layouts";
import type { GraphFigure } from "../../src/views/graphs/plot/plotly";
import { paintOf, visibleOutline } from "../../src/views/graphs/plot/paint";
import { pointsOverAxes, sideBySide, withCaps } from "../../src/views/graphs/plot/traces";
import { drawnStyle, pointLabels } from "../../src/views/graphs/plot/selection";
import { matched, type Matched } from "../../src/views/graphs/panel/match-graph";
import { graphsByTable } from "../../src/views/graphs/graph-menu";
import type { OutlineNode } from "../../src/store/use-project-store";
import { canAlign, toggledStyle } from "../../src/text-menu";
import { drawingParts, previewUpdate } from "../../src/views/graphs/drawings/drawings";
import { check, read, table, figureOf, fileOf, twoColumns, genes, grouped, treatments, volcanoOptions } from "./shared";

check("reference lines are read safely, saved as they are, and drawn on the value axis", () => {
  const file = fileOf();
  const lines = [
    { value: 3, dash: "dot", width: 2, color: "#D55E00", label: "Sham" },
    { value: "3", dash: "dash" }, // not a number: left out
    { value: 1e400 }, // Infinity: left out
    { value: 5, dash: "zigzag", width: 99, color: "red", label: 7 }, // put straight
    ...Array.from({ length: 20 }, (_, i) => ({ value: i })), // ten lines at most
  ];
  file.project.nodes.g1.graphOptions.refLines = lines;
  const read1 = read(JSON.stringify(file)).project;
  const got = read1.nodes.g1.graphOptions!.refLines!;
  strictEqual(got.length, 10);
  deepStrictEqual(got[0], { value: 3, dash: "dot", width: 2, color: "#D55E00", label: "Sham" });
  deepStrictEqual(got[1], { value: 5, dash: "dash", width: GRAPH_LIMITS.lineWidth.max });
  deepStrictEqual(got[2], { value: 0, dash: "dash", width: 1 });
  // Saved and read again: the same lines.
  deepStrictEqual(read(serializeProjectFile(read1)).project.nodes.g1.graphOptions!.refLines, got);
  // Across the plot at Y, its text at its end; vertical at X on horizontal bars; a log
  // axis's text at the value's log10, and no line at 0 or under on it.
  const options = { ...DEFAULT_GRAPH_OPTIONS, refLines: got.slice(0, 2) } as GraphOptions;
  const flat = refLineParts(options, false) as {
    shapes: Record<string, unknown>[];
    annotations: Record<string, unknown>[];
  };
  deepStrictEqual([flat.shapes[0].xref, flat.shapes[0].y0, flat.shapes[0].y1, flat.shapes.length], ["paper", 3, 3, 2]);
  deepStrictEqual([flat.annotations.length, flat.annotations[0].text, flat.annotations[0].y], [1, "Sham", 3]);
  const across = refLineParts(options, true) as typeof flat;
  deepStrictEqual([across.shapes[0].yref, across.shapes[0].x0, across.annotations[0].x], ["paper", 3, 3]);
  const log = refLineParts(
    { ...options, yScale: "log10", refLines: [...got.slice(0, 1), { value: 0, dash: "dash", width: 1 }] },
    false,
  ) as typeof flat;
  deepStrictEqual([log.shapes.length, log.annotations[0].y], [1, Math.log10(3)]);
  // Its text where it's placed (a place Helix doesn't offer: top right): bottom left of a
  // horizontal line is under its left end; top left of a vertical one, left of its top.
  const placed = (labelPlace: unknown, vertical: boolean) =>
    (refLineParts({ ...options, refLines: [{ ...got[0], labelPlace } as (typeof got)[0]] }, vertical) as typeof flat)
      .annotations[0];
  const bottomLeft = placed("bottom-left", false);
  deepStrictEqual([bottomLeft.x, bottomLeft.xanchor, bottomLeft.yanchor], [0, "left", "top"]);
  const topLeft = placed("top-left", true);
  deepStrictEqual([topLeft.y, topLeft.xanchor, topLeft.yanchor], [1, "right", "top"]);
  // A band: the ± typed, under the data; on a log axis, one reaching under 0 goes down to the
  // power of 10 under the smallest value. The line alone left out at a thickness of 0.
  const band = (line: object, o: object = {}) =>
    (refLineParts({ ...options, ...o, refLines: [{ ...got[0], ...line }] }, false, 0.5) as typeof flat).shapes;
  const [rect, line] = band({ error: 2 });
  deepStrictEqual([rect.type, rect.y0, rect.y1, rect.layer, line.type], ["rect", 1, 5, "below", "line"]);
  strictEqual(band({ error: 2, width: 0 }).length, 1);
  strictEqual(band({ error: 4 }, { yScale: "log10" })[0].y0, 0.1);
  // An axis minimum a log axis can't take (typed while it was linear) is left aside.
  strictEqual(band({ error: 4 }, { yScale: "log10", yMin: -5 })[0].y0, 0.1);
  file.project.nodes.g1.graphOptions.refLines = [
    { value: 1, labelPlace: "middle" },
    { value: 2, labelPlace: "Bottom-Left" },
  ];
  const places = read(JSON.stringify(file)).project.nodes.g1.graphOptions!.refLines!.map((l) => l.labelPlace);
  deepStrictEqual(places, [undefined, "bottom-left"]);
});

check("a graph shows the data sets it chose, each in its table color", () => {
  const four = treatments(["A", "B", "C", "D"]);
  const table = readTable(four);
  const options = { ...newGraphOptions("individual"), sets: ["B", "D"] };
  deepStrictEqual(choosableSets("individual", table, "column"), ["A", "B", "C", "D"]);
  deepStrictEqual(
    plotColumns(table, "individual", options, "column").map((c) => c.name),
    ["B", "D"],
  );
  // Each keeps the color of its place in the table, not in the graph.
  const order = graphSeries("individual", four, "column", options);
  const paint = paintOf(options, order.length, order);
  const all = paintOf(newGraphOptions("individual"), order.length);
  deepStrictEqual([paint.color("B", 0), paint.color("D", 1)], [all.color("B", 1), all.color("D", 3)]);
  // A grouped table's groups; an XY table keeps its X; a volcano picks its own columns.
  const numbers = renameGroup(
    writeBlock(newGroupedTable(2, 2), 0, 0, [["r1", "1", "2", "3", "4"]], "grouped"),
    "B",
    "Treated",
  );
  const g = readTable(numbers);
  deepStrictEqual(choosableSets("grouped-bars", g, "grouped"), ["A", "Treated"]);
  const groupedShown = plotColumns(
    g,
    "grouped-bars",
    { ...newGraphOptions("grouped-bars"), sets: ["Treated"] },
    "grouped",
  );
  deepStrictEqual(
    groupedShown.map((c) => c.name),
    ["Treated:Y1", "Treated:Y2"],
  );
  const xyTable = readTable({
    columns: ["Title", "X", "Y1", "Y2"],
    rows: [
      [null, "1", "2", "3"],
      [null, "2", "4", "5"],
    ],
  });
  deepStrictEqual(choosableSets("xy-scatter", xyTable, "xy"), ["Y1", "Y2"]);
  deepStrictEqual(
    plotColumns(xyTable, "xy-scatter", { ...newGraphOptions("xy-scatter"), sets: ["Y2"] }, "xy").map((c) => c.name),
    ["X", "Y2"],
  );
  deepStrictEqual(choosableSets("volcano", readTable(genes), "multiple"), []);
  // Saved, read back, renamed with its table.
  const file = fileOf();
  file.project.nodes.g1.graphOptions.sets = ["A", 3];
  ok(!read(JSON.stringify(file)).project.nodes.g1.graphOptions!.sets); // not all names: left out
  file.project.nodes.g1.graphOptions.sets = ["A"];
  const node = read(JSON.stringify(file)).project.nodes.g1;
  deepStrictEqual(node.graphOptions!.sets, ["A"]);
  deepStrictEqual(followTable(node, { renamed: { A: "Control" } }, []).graphOptions!.sets, ["Control"]);
  // Its stars come only from an analysis of exactly the data sets it shows.
  const analysis = (sets?: string[], type = "anova") =>
    ({
      id: "a",
      type: "analysis",
      name: "",
      parentId: "t",
      analysisType: type,
      analysisParams: sets && { sets },
    }) as ProjectNode;
  const sets4 = ["A", "B", "C", "D"];
  ok(starsFit(analysis(), sets4, sets4));
  ok(!starsFit(analysis(), sets4, ["B", "D"])); // an ANOVA of 4 groups on a graph of 2
  ok(starsFit(analysis(["D", "B"]), sets4, ["B", "D"]));
  ok(!starsFit(analysis(["B", "C", "D"]), sets4, ["B", "D"]));
  ok(starsFit(analysis(undefined, "compare-two-groups"), sets4, ["A", "B"])); // its first two
  ok(!starsFit(analysis(undefined, "compare-two-groups"), sets4, sets4));
  // A new analysis from the graph starts with its data sets.
  // Only the questions its wizard asks: an ANOVA ticks them, a two-group test compares the first two.
  const fourTable = readTable(four);
  deepStrictEqual(answersFor(WIZARDS["compare-many-groups"]!, fourTable, "column", ["B", "C", "D"]), {
    sets: ["B", "C", "D"],
  });
  deepStrictEqual(answersFor(WIZARDS["compare-two-groups"]!, fourTable, "column", ["B", "D"]), {
    set1: "B",
    set2: "D",
  });
  deepStrictEqual(answersFor(WIZARDS["compare-many-groups"]!, fourTable, "column", undefined), {});
});

check("palettes keep their authors' colors, in their order and number", () => {
  const counts = Object.fromEntries(PALETTES.map((p) => [p.name, p.colors.length]));
  // prettier-ignore
  deepStrictEqual(counts, {
    "okabe-ito": 8, "tol-bright": 7, "tol-muted": 9, "tableau-10": 10, grayscale: 5, helix: 6,
    viridis: 256, cividis: 256, magma: 256, batlow: 256,
    coolwarm: 256, fast: 256, vik: 256, vlag: 256, rdbu: 11,
  });
  ok(PALETTES.every((p) => p.colors.every((c) => /^#[0-9A-F]{6}$/.test(c))));
  deepStrictEqual(paletteNamed("okabe-ito")!.colors, [
    "#000000",
    "#E69F00",
    "#56B4E9",
    "#009E73",
    "#F0E442",
    "#0072B2",
    "#D55E00",
    "#CC79A7",
  ]);
});

check("bars and points have their own fill; new bars under points start half-opaque", () => {
  const fills = (options: GraphOptions) => {
    const [bar, , , points] = figureOf("individual", table.data!, options).data as {
      marker: { color: string | string[] };
    }[];
    return [
      (bar.marker.color as string).match(/,([\d.]+)\)$/)![1],
      (points.marker.color as string[])[0].match(/,([\d.]+)\)$/)![1],
    ];
  };
  const fresh = { ...newGraphOptions("individual"), bars: true };
  deepStrictEqual(fills(fresh), ["0.5", "1"]);
  deepStrictEqual(fills({ ...fresh, fill: 0.2, pointFill: 0.7 }), ["0.2", "0.7"]);
  strictEqual(newGraphOptions("grouped-bars").fill, 1);
});

check("every graph with a legend says so, Show legend hides it, and it has no background", () => {
  const col = {
    columns: ["Title", "A", "B"],
    rows: [
      [null, "1", "2"],
      [null, "2", "3"],
      [null, "3", "5"],
    ],
  };
  const xy = {
    columns: ["Title", "X", "A", "B"],
    rows: [
      [null, "1", "1", "0"],
      [null, "2", "0", "1"],
      [null, "3", "1", "1"],
    ],
  };
  const gr = {
    columns: ["Title", "A:Y1", "A:Y2", "B:Y1", "B:Y2"],
    groups: 2,
    replicates: 2,
    rows: [
      ["r1", "1", "2", "3", "4"],
      ["r2", "2", "3", "4", "6"],
    ],
  };
  type Drawn = { layout: { showlegend?: boolean; legend?: { bgcolor?: string } }; data: { showscale?: boolean }[] };
  const shown = (f: Drawn) => f.layout.showlegend === true || f.data.some((t) => t.showscale === true);
  for (const type of Object.keys(GRAPHS) as GraphType[]) {
    const { family, legend } = GRAPHS[type];
    const data = family === "xy" ? xy : family === "grouped" || family === "heatmap" ? gr : col;
    const fresh = newGraphOptions(type);
    const drawn = figureOf(type, data, fresh) as Drawn;
    strictEqual(shown(drawn), !!legend, type);
    if (legend) strictEqual(drawn.layout.legend?.bgcolor, "rgba(0,0,0,0)", type);
    // Moved, or above the plot beside a right Y axis, still none.
    const moved = figureOf(type, data, { ...fresh, legend: { x: 0.1, y: 0.1 } }) as Drawn;
    if (legend) strictEqual(moved.layout.legend?.bgcolor, "rgba(0,0,0,0)", type);
    ok(!shown(figureOf(type, data, { ...fresh, showLegend: false }) as Drawn), type);
  }
});

check("a grouped graph can hold its groups along its axis, each row a series, every point and star its own", () => {
  const data: TableData = {
    columns: ["Title", "Ctrl:Y1", "Ctrl:Y2", "Drug:Y1", "Drug:Y2"],
    groups: 2,
    replicates: 2,
    rows: [
      ["4h", "4", "6", "7", "9"],
      ["8h", "5", "5", "10", "12"],
    ],
  };
  type Trace = { type: string; name?: string; x: unknown[]; y: number[]; customdata?: string[] };
  const turned = (type: GraphType) => ({ ...newGraphOptions(type), axisHolds: "groups" as const });
  strictEqual(graphSeries("grouped-bars", data, "grouped", turned("grouped-bars")).join(), "4h,8h");
  // Bars: one series per row, at each group, its mean.
  const bars = figureOf("grouped-bars", data, turned("grouped-bars")).data as Trace[];
  deepStrictEqual(
    bars.map((b) => [b.name, b.x, b.y]),
    [
      ["4h", ["Ctrl", "Drug"], [5, 8]],
      ["8h", ["Ctrl", "Drug"], [5, 11]],
    ],
  );
  // Points keep their own cells' keys, so their styles follow them.
  const scatter = figureOf("grouped-scatter", data, turned("grouped-scatter")).data as Trace[];
  deepStrictEqual(scatter.find((t) => t.name === "4h")!.customdata, [
    "Ctrl:Y1#0",
    "Ctrl:Y2#0",
    "Drug:Y1#0",
    "Drug:Y2#0",
  ]);
  // A comparison of Ctrl and Drug at 4h is bracketed between them, in 4h's place at each.
  const options = { ...turned("grouped-scatter"), sigAnalysisId: "a", sigPairs: ["k"] };
  const fig = figureOf("grouped-scatter", data, options);
  const cells: [ComparedCell, ComparedCell] = [
    { group: "Ctrl", row: 0 },
    { group: "Drug", row: 0 },
  ];
  addSignificance(
    fig,
    readTable(data).numeric,
    "grouped-scatter",
    options,
    [{ key: "k", group1: "Ctrl", group2: "Drug", p: 0.01, cells }],
    ["4h", "8h"],
  );
  const ends = (fig.layout.shapes as { x0: number; x1: number }[]).flatMap((s) => [s.x0, s.x1]);
  deepStrictEqual([Math.min(...ends), Math.max(...ends)], [-0.2, 0.8]);
  // Every grouped graph draws so, its legend naming the rows.
  for (const type of ["grouped-stacked", "grouped-hbars", "grouped-lines", "grouped-box"] as GraphType[]) {
    const names = (figureOf(type, data, turned(type)).data as Trace[]).map((t) => t.name).filter(Boolean);
    deepStrictEqual([...new Set(names)], ["4h", "8h"], type);
  }
});

check("horizontal bars draw their stars right of the bars, as upright bars draw them above", () => {
  const data: TableData = {
    columns: ["Title", "Ctrl:Y1", "Ctrl:Y2", "Drug:Y1", "Drug:Y2"],
    groups: 2,
    replicates: 2,
    rows: [
      ["r1", "4", "6", "7", "9"],
      ["r2", "5", "5", "10", "12"],
    ],
  };
  const cell = (group: string, row: number) => ({ group, row });
  const comparisons = [0, 1].map((r) => ({
    key: `k${r}`,
    group1: "Ctrl",
    group2: "Drug",
    p: 0.01,
    cells: [cell("Ctrl", r), cell("Drug", r)] as [ComparedCell, ComparedCell],
  }));
  type Part = Record<string, unknown>;
  const drawn = (type: GraphType) => {
    const options = { ...newGraphOptions(type), sigAnalysisId: "a", sigPairs: ["k0", "k1"] };
    const fig = figureOf(type, data, options);
    addSignificance(fig, readTable(data).numeric, type, options, comparisons, ["r1", "r2"]);
    return fig.layout as { shapes: Part[]; annotations: Part[]; xaxis: Part; yaxis: Part };
  };
  const up = drawn("grouped-bars");
  const across = drawn("grouped-hbars");
  // The same brackets, X and Y swapped; their texts right of them, the X range taking them in.
  deepStrictEqual(
    across.shapes.map((s) => [s.y0, s.y1, s.x0, s.x1]),
    up.shapes.map((s) => [s.x0, s.x1, s.y0, s.y1]),
  );
  deepStrictEqual(
    across.annotations.map((a) => [a.y, a.x, a.xanchor, a.text]),
    up.annotations.map((a) => [a.x, a.y, "left", a.text]),
  );
  deepStrictEqual(across.xaxis.autorangeoptions, up.yaxis.autorangeoptions);
});

check("a Column table's horizontal bars are its upright bars turned, their stars too", () => {
  const data = treatments(["Vehicle", "Low", "High"]);
  const comparisons = [{ key: "k", group1: "Vehicle", group2: "High", p: 0.001 }];
  type Part = Record<string, unknown>;
  const drawn = (type: GraphType) => {
    const options = { ...newGraphOptions(type), sigAnalysisId: "a", sigPairs: ["k"] };
    const fig = figureOf(type, data, options);
    addSignificance(fig, readTable(data).numeric, type, options, comparisons);
    const layout = fig.layout as { shapes: Part[]; xaxis: Part; yaxis: Part };
    return { bars: fig.data as Part[], ...layout };
  };
  const up = drawn("mean-error");
  const across = drawn("column-hbars");
  deepStrictEqual(
    across.bars.map((b) => [b.y, b.x, (b.error_x as Part).array]),
    up.bars.map((b) => [b.x, b.y, (b.error_y as Part).array]),
  );
  deepStrictEqual(across.yaxis.ticktext, up.xaxis.ticktext);
  deepStrictEqual(
    across.shapes.map((s) => [s.y0, s.y1, s.x0, s.x1]),
    up.shapes.map((s) => [s.x0, s.x1, s.y0, s.y1]),
  );
});

check("horizontal bars can show their points, each over its own bar", () => {
  type Trace = { type: string; x: number[]; y: number[]; orientation?: string };
  const column = treatments(["Vehicle", "Low", "High"]);
  const fresh = newGraphOptions("column-hbars");
  ok(!(figureOf("column-hbars", column, fresh).data as Trace[]).some((t) => t.type === "scatter"));
  const traces = figureOf("column-hbars", column, { ...fresh, showPoints: true }).data as Trace[];
  const points = traces.filter((t) => t.type === "scatter");
  // Each column's values along X, around its bar's place on Y.
  deepStrictEqual(
    points.map((p) => p.x),
    [0, 1, 2].map((c) => [1, 2, 3].map((r) => r + c)),
  );
  ok(points.every((p, i) => p.y.every((y) => Math.abs(y - i) < 0.3)));
  const groupedData: TableData = {
    columns: ["Title", "A:Y1", "A:Y2", "B:Y1", "B:Y2"],
    groups: 2,
    replicates: 2,
    rows: [
      ["r1", "1", "3", "5", "7"],
      ["r2", "2", "4", "6", "8"],
    ],
  };
  const fig = figureOf("grouped-hbars", groupedData, { ...newGraphOptions("grouped-hbars"), showPoints: true });
  const bars = (fig.data as Trace[]).filter((t) => t.type === "bar");
  const dots = (fig.data as Trace[]).filter((t) => t.type === "scatter");
  // The rows numbered (their names as ticks), each group's points near its bar's center.
  deepStrictEqual(bars[0].y, [0, 1]);
  deepStrictEqual((fig.layout.yaxis as { ticktext: string[] }).ticktext, ["r1", "r2"]);
  ok(dots[0].y.every((y) => [-0.2, 0.8].some((at) => Math.abs(y - at) < 0.1)));
  ok(dots[1].y.every((y) => [0.2, 1.2].some((at) => Math.abs(y - at) < 0.1)));
});

check("an interleaved scatter can draw its bars behind its points", () => {
  type Trace = { type: string; x: number[]; y: number[] };
  const data: TableData = {
    columns: ["Title", "A:Y1", "A:Y2", "B:Y1", "B:Y2"],
    groups: 2,
    replicates: 2,
    rows: [
      ["r1", "1", "3", "5", "7"],
      ["r2", "2", "4", null, null],
    ],
  };
  const fresh = newGraphOptions("grouped-scatter");
  ok(!(figureOf("grouped-scatter", data, fresh).data as Trace[]).some((t) => t.type === "bar"));
  const traces = figureOf("grouped-scatter", data, { ...fresh, bars: true }).data as Trace[];
  const bars = traces.filter((t) => t.type === "bar");
  // One bar per group and row holding values, at the mean, drawn before (under) its points.
  deepStrictEqual(
    bars.map((b) => b.y),
    [[2, 3], [6]],
  );
  const pointsA = traces.find((t) => t.type !== "bar")!;
  ok(traces.indexOf(bars[0]) < traces.indexOf(pointsA));
  deepStrictEqual(bars[0].x, [0 - 0.2, 1 - 0.2]);
  // Whatever the number of groups, a row's bars never reach the next row's.
  for (const groups of [2, 3, 5]) {
    const t = newGroupedTable(groups, 1);
    const filled = {
      ...t,
      rows: [
        ["r1", ...Array(groups).fill("1")],
        ["r2", ...Array(groups).fill("1")],
      ],
    };
    const shown = figureOf("grouped-scatter", filled, { ...fresh, bars: true }).data as (Trace & { width: number })[];
    const edges = shown.filter((b) => b.type === "bar").map((b) => b.x[0] + b.width / 2);
    ok(Math.max(...edges) < 1 - Math.max(...edges), `${groups} groups`);
  }
  strictEqual(graphGlyph("grouped-scatter", { bars: true }), "bars");
  strictEqual(graphGlyph("grouped-scatter", {}), "points");
});

check("outlines take the color of what they outline, or the one chosen", () => {
  const data = twoColumns;
  // Each column's bar, then its points: the traces with an outline.
  const outlines = (options: GraphOptions) =>
    (
      figureOf("individual", data, options).data as {
        marker?: { line?: { color: unknown; width: unknown } };
      }[]
    ).flatMap((t) => (t.marker?.line ? [t.marker.line] : []));
  const fresh: GraphOptions = {
    ...newGraphOptions("individual"),
    bars: true,
    series: { A: { color: "#CC79A7" } }, // not Okabe-Ito's first color, black
    points: { "A#1": { outlineColor: SAME_AS_FILL }, "B#0": { outlineColor: "#808080" } },
  };
  const [barA, pointsA, barB, pointsB] = outlines(fresh);
  const color = paintOf(fresh, 2).color;
  deepStrictEqual(
    [barA, barB].map((l) => [l.color, l.width]),
    [
      [color("A", 0), 1.5],
      [color("B", 1), 1.5],
    ],
  );
  deepStrictEqual(
    [pointsA.color, pointsB.color],
    [
      [color("A", 0), color("A", 0)],
      ["#808080", color("B", 1)],
    ],
  );
  const black = outlines({ ...fresh, outline: 3, outlineColor: "#000000", pointOutlineColor: "#000000" });
  deepStrictEqual([black[0].color, black[0].width], ["#000000", 3]);
  deepStrictEqual(black[1].color, ["#000000", "#CC79A7"]); // a point's own choice wins
  strictEqual(newGraphOptions("pie").outlineColor, "#FFFFFF"); // slices apart in white
  // A color given to an outline of none (a volcano's) comes with a thickness, so it shows.
  deepStrictEqual(
    [visibleOutline(0, "#000000"), visibleOutline(0, SAME_AS_FILL), visibleOutline(2, "#000000")],
    [1.5, undefined, undefined],
  );
  // A row's bars stand apart on a new graph, so their outlines never overlap.
  const bars = figureOf("grouped-bars", grouped(), newGraphOptions("grouped-bars"));
  strictEqual(bars.layout.bargroupgap, 0.1);
  const xyData = { columns: ["Title", "X", "Y1", "Y2"], rows: [[null, "1", "2", "3"]] };
  strictEqual(figureOf("xy-bar", xyData, newGraphOptions("xy-bar")).layout.bargroupgap, 0.1);
  // A series' own marker (a mean drawn as a point) takes the points' outline color too.
  const means = { ...newGraphOptions("mean-error"), shape: "point" as const, pointOutlineColor: "#808080" };
  const meanTraces = figureOf("mean-error", data, means).data as {
    marker?: { line?: { color: string } };
  }[];
  ok(meanTraces.some((t) => t.marker?.line?.color === "#808080"));
  // Selected, a point shows its own color, not its half-opaque fill nor its outline.
  const half = { ...fresh, pointFill: 0.5, pointOutlineColor: "#000000" };
  strictEqual(drawnStyle(figureOf("individual", data, half).data, "A#0")!.color, color("A", 0));
});

check("letters: groups sharing one don't differ, “a” the highest, and only when every pair is compared", () => {
  // A > B > C > D; A differs from C and D, B from D (Piepho's insert-absorb).
  const letters = compactLetters(
    ["A", "B", "C", "D"],
    [
      ["A", "C"],
      ["A", "D"],
      ["B", "D"],
    ],
  );
  deepStrictEqual([...letters.values()], ["a", "ab", "bc", "c"]);
  deepStrictEqual([...compactLetters(["A", "B"], []).values()], ["a", "a"]);
  deepStrictEqual([...compactLetters(["A", "B"], [["B", "A"]]).values()], ["a", "b"]);
  const pair = (a: string, b: string, p: number) => ({ key: pairKey(a, b), group1: a, group2: b, p });
  ok(lettersFit([pair("A", "B", 0.5), pair("A", "C", 0.01), pair("B", "C", 0.2)]));
  ok(!lettersFit([pair("B", "A", 0.5), pair("C", "A", 0.01)]), "Dunnett's: against a control alone");
  // Drawn over each column, from the drawn centers: C (3 to 5) highest, then B, then A.
  const fig: GraphFigure = { data: [], layout: {} };
  addSignificance(
    fig,
    readTable(treatments(["A", "B", "C"])).columns,
    "individual",
    { ...newGraphOptions("individual"), sigDisplay: "letters" },
    [pair("A", "B", 0.5), pair("A", "C", 0.01), pair("B", "C", 0.2)],
  );
  deepStrictEqual(
    (fig.layout.annotations as { x: number; text: string }[]).map((a) => [a.x, a.text]),
    [
      [2, "a"],
      [1, "ab"],
      [0, "b"],
    ],
  );
  // Labels follow the graph's text size: letters and P values a point above it, stars 1.8 times it.
  // Until a size is chosen (sigSize), then that size; raised by sigGap px.
  const labels = (sigDisplay: GraphOptions["sigDisplay"], fontSize: number, more: Partial<GraphOptions> = {}) => {
    const f: GraphFigure = { data: [], layout: {} };
    const options = { ...newGraphOptions("individual"), sigDisplay, fontSize, sigPairs: [pairKey("A", "C")], ...more };
    addSignificance(f, readTable(treatments(["A", "B", "C"])).columns, "individual", options, [pair("A", "C", 0.01)]);
    return f.layout.annotations as { font: { size: number }; yshift: number }[];
  };
  const sizes = (...args: Parameters<typeof labels>) => labels(...args).map((a) => a.font.size);
  deepStrictEqual(
    [sizes("stars", 13), sizes("stars", 20), sizes("pvalue", 20), sizes("letters", 20)[0]],
    [[23], [36], [21], 21],
  );
  deepStrictEqual([sizes("stars", 13, { sigSize: 30 }), sizes("letters", 13, { sigSize: 30 })[0]], [[30], 30]);
  // Stars come down to sit snug on their bar (asterisks stand high in their line).
  deepStrictEqual([labels("stars", 13)[0].yshift, labels("pvalue", 13, { sigGap: -4 })[0].yshift], [-23 * 0.45, -4]);
});

check("100 % stacked bars: each row's segments make 100", () => {
  const counts = writeBlock(
    newGroupedTable(2, 1),
    0,
    0,
    [
      ["Arm 1", "3", "1"],
      ["Arm 2", "2", "6"],
    ],
    "grouped",
  );
  const options = { ...newGraphOptions("grouped-stacked"), stackAs: "percent" as const };
  const fig = figureOf("grouped-stacked", counts, options);
  // Group A holds 3 and 2, B 1 and 6: in each arm, their shares.
  deepStrictEqual(
    (fig.data as { y: (number | null)[] }[]).map((b) => b.y),
    [
      [75, 25],
      [25, 75],
    ],
  );
  strictEqual((fig.layout.yaxis as { title: { text: string } }).title.text, "Percent of total");
});

check("error bars, the center line drawn with them, and lines take their own style", () => {
  const data = {
    columns: ["Title", "A", "B"],
    rows: [
      [null, "1", "2"],
      [null, "3", "5"],
    ],
  };
  const options: GraphOptions = {
    ...newGraphOptions("individual"),
    series: { A: { color: "#CC79A7" } },
    errorWidth: 3,
    errorCaps: 0,
    errorDirection: "above",
  };
  type Trace = { mode?: string; line?: { color: string; width: number }; error_y?: Record<string, unknown> };
  const traces = figureOf("individual", data, options).data as Trace[];
  const [center, whiskers] = traces.filter((t) => t.mode === "lines" || t.error_y);
  deepStrictEqual(center.line, { color: "#CC79A7", width: 3 });
  deepStrictEqual(whiskers.error_y, {
    type: "data",
    array: [1],
    symmetric: false,
    arrayminus: [0],
    color: "#CC79A7",
    thickness: 3,
    width: 0,
  });
  // A color chosen for them all, and every series line's thickness.
  const black = { ...options, errorColor: "#000000", lineWidth: 4 };
  const blackTraces = figureOf("individual", data, black).data as Trace[];
  ok(
    blackTraces
      .filter((t) => t.mode === "lines" || t.error_y)
      .every((t) => (t.line?.color ?? t.error_y!.color) === "#000000"),
  );
  const groupedData = {
    columns: ["Title", "A:Y1", "B:Y1"],
    groups: 2,
    replicates: 1,
    rows: [
      [null, "1", "2"],
      [null, "3", "4"],
    ],
  };
  const lines = figureOf("grouped-lines", groupedData, black).data as Trace[];
  deepStrictEqual(
    lines.map((t) => t.line!.width),
    [4, 4],
  );
});

check("series take their own dashes and patterns, and a palette can be reversed", () => {
  type Trace = {
    line?: { dash: string };
    marker?: { color: string; pattern?: Record<string, unknown> };
    fillpattern?: { shape: string };
  };
  const grouped = {
    columns: ["Title", "A:Y1", "B:Y1"],
    groups: 2,
    replicates: 1,
    rows: [
      [null, "1", "2"],
      [null, "3", "4"],
    ],
  };
  const options: GraphOptions = {
    ...newGraphOptions("grouped-lines"),
    lineDash: "dot",
    series: { B: { dash: "dash" }, A: { pattern: "diagonal" } },
  };
  const paint = paintOf(options, 2);
  const lines = figureOf("grouped-lines", grouped, options).data as Trace[];
  deepStrictEqual(
    lines.map((t) => t.line!.dash),
    ["dot", "dash"],
  );
  const [a, b] = figureOf("grouped-bars", grouped, options).data as Trace[];
  // Its lines in its color, over a light tint of it, so they show even on a solid fill.
  deepStrictEqual(a.marker!.pattern, {
    shape: "/",
    fgcolor: paint.color("A", 0),
    bgcolor: withOpacity(paint.color("A", 0), 0.4),
    fillmode: "replace",
    size: 8,
    solidity: 0.3,
  });
  ok(!("pattern" in b.marker!));
  const xy = {
    columns: ["Title", "X", "A"],
    rows: [
      [null, "1", "2"],
      [null, "2", "3"],
    ],
  };
  const [area] = figureOf("xy-area", xy, options).data as Trace[];
  strictEqual(area.fillpattern!.shape, "/");
  const column = { columns: ["Title", "A", "B"], rows: [[null, "1", "2"]] };
  const [slices] = figureOf("pie", column, options).data as {
    marker: { pattern: { shape: string[] } };
  }[];
  deepStrictEqual(slices.marker.pattern.shape, ["/", ""]);
  // A new or reversed palette drops only the colors picked by hand.
  deepStrictEqual(withoutColors({ A: { color: "#000000" }, B: { color: "#FFFFFF", dash: "dot" } }), {
    B: { dash: "dot" },
  });
  const okabe = paletteOf(options);
  const reversed = reversedPalette(okabe);
  deepStrictEqual([reversed.colors[0], reversed.reversed], [okabe.colors.at(-1), true]);
  deepStrictEqual(reversedPalette(reversed), okabe);
  const file = fileOf();
  file.project.nodes.g1.graphOptions.palette = reversed;
  deepStrictEqual(read(JSON.stringify(file)).project.nodes.g1.graphOptions!.palette, reversed);
});

check("Match Another Graph… takes only what is ticked, series in order", () => {
  const graph = (type: GraphType, table: string, series: string[], over: Partial<GraphOptions>): Matched => ({
    type,
    table,
    series,
    options: { ...newGraphOptions(type), ...over },
  });
  const example = graph("mean-error", "t1", ["Vehicle", "Low", "High"], {
    pointSize: 12,
    yMax: 100,
    title: "Example",
    series: { Vehicle: { color: "#000000", shape: "diamond" }, High: { color: "#FF0000" } },
    points: { "Vehicle#0": { size: 15 } },
  });
  const target = graph("box-violin", "t2", ["A", "B"], { series: { A: { color: "#00FF00", dash: "dot" } } });
  const options = matched(target, example, ["points", "colors", "styled"]);
  // Its brackets' look, when ticked: stars or P values, with or without their ends.
  const brackets = matched(
    target,
    { ...example, options: { ...example.options, sigDisplay: "pvalue", sigEnds: false } },
    ["significance"],
  );
  deepStrictEqual([brackets.sigDisplay, brackets.sigEnds], ["pvalue", false]);
  strictEqual(options.sigEnds, true); // unticked: its own
  strictEqual(options.pointSize, 12);
  deepStrictEqual(options.palette, example.options.palette);
  // By order: A takes Vehicle's color, B none (Low has none); A keeps its own dash.
  deepStrictEqual(options.series, { A: { color: "#000000", dash: "dot" } });
  // Unticked or out of reach: ranges, titles, and points styled in another table.
  deepStrictEqual([options.yMax, options.title, options.points], [undefined, "", undefined]);
  ok(matched({ ...target, table: "t1" }, example, ["styled"]).points);
  // Its layout (Draw as, Show bars…), from a graph of its own type only.
  const bars = graph("individual", "t2", ["A"], { bars: true, showPoints: false });
  const dots = graph("individual", "t1", ["Vehicle"], {});
  const laid = matched(dots, bars, ["layout"]);
  deepStrictEqual([laid.bars, laid.showPoints], [true, false]);
  strictEqual(
    matched(target, { ...example, options: { ...example.options, kind: "violin" } }, ["layout"]).kind,
    target.options.kind,
  );
  // A heatmap keeps its gradient when the example's palette is categorical.
  const heat = graph("heatmap", "t2", [], {});
  deepStrictEqual(matched(heat, example, ["colors"]).palette, heat.options.palette);
  // The examples: the other graphs Helix can draw, not one from a newer Helix.
  const child = (id: string): OutlineNode => ({ id, type: "graph", name: id, parentId: "t" });
  const tables = [
    { id: "t", type: "table" as const, name: "T", parentId: null, children: ["g1", "g2", "g3"].map(child) },
  ];
  const nodes = {
    g1: { ...child("g1"), graphType: "box-violin" },
    g2: { ...child("g2"), graphType: "mean-error" },
    g3: { ...child("g3"), graphType: "sankey" as GraphType }, // from a newer Helix
  } as Record<string, ProjectNode>;
  deepStrictEqual(graphsByTable(tables, nodes, "g1"), [{ table: "T", graphs: [child("g2")] }]);
});

check("a column graph's bars stand at their column, even with one-way error bars", () => {
  const table = {
    columns: ["Title", "A", "B", "C"],
    rows: [
      [null, "1", "2", "3"],
      [null, "2", "3", "4"],
    ],
  };
  for (const errorDirection of ["above", "both"] as const) {
    const options: GraphOptions = { ...newGraphOptions("mean-error"), errorDirection };
    const { data } = figureOf("mean-error", table, options);
    // One offset group for every bar (and its caps' twin): Plotly sets none aside.
    deepStrictEqual(
      new Set(withCaps(data, options).map((t) => (t as { offsetgroup?: string }).offsetgroup)),
      new Set(["column"]),
    );
  }
});

check("error bars that go one way have no foot: their caps are at their tips alone", () => {
  type Trace = {
    type: string;
    y: number[];
    offsetgroup?: string;
    mode?: string;
    error_y?: { array: number[]; width: number };
  };
  const grouped = {
    columns: ["Title", "A:Y1", "A:Y2", "B:Y1", "B:Y2"],
    groups: 2,
    replicates: 2,
    rows: [[null, "1", "3", "2", "6"]],
  };
  const above: GraphOptions = { ...newGraphOptions("grouped-bars"), errorDirection: "above", errorCaps: 8 };
  const built = figureOf("grouped-bars", grouped, above).data;
  const [barA, capA, barB] = withCaps(built, above) as Trace[];
  strictEqual(barA.error_y!.width, 0); // the stem alone
  deepStrictEqual(
    [capA.type, capA.offsetgroup, barA.offsetgroup, capA.y, capA.error_y!.array, capA.error_y!.width],
    ["bar", "0", "0", [3], [0], 8],
  );
  strictEqual(barB.offsetgroup, "1");
  // Points' error bars get a twin of points; error bars both ways keep their caps.
  const points = { ...newGraphOptions("grouped-lines"), errorDirection: "above" as const };
  const [, twin] = withCaps(figureOf("grouped-lines", grouped, points).data, points) as Trace[];
  strictEqual(twin.mode, "markers");
  const both = newGraphOptions("grouped-bars");
  const plain = figureOf("grouped-bars", grouped, both).data;
  deepStrictEqual(withCaps(plain, both), plain);
  strictEqual((plain[0] as Trace).error_y!.width, 6);
});

check("a series' shape wins over the graph's, on every point it draws", () => {
  const options: GraphOptions = {
    ...newGraphOptions("individual"),
    pointShape: "diamond",
    series: { B: { shape: "square" } },
  };
  const traces = figureOf("individual", twoColumns, options).data as {
    marker?: { symbol?: string[] };
  }[];
  deepStrictEqual(traces.map((t) => t.marker?.symbol?.[0]).filter(Boolean), ["diamond", "square"]);
});

check("a box's points are drawn over it, each with its own color", () => {
  const options: GraphOptions = { ...newGraphOptions("box-violin"), showPoints: true };
  const data = {
    columns: ["Title", "A"],
    rows: [
      [null, "1"],
      [null, "3"],
    ],
  };
  options.points = { "A#0": { color: NAMED_COLORS.green } };
  const [box, points] = figureOf("box-violin", data, options).data as {
    type: string;
    boxpoints?: boolean;
    marker?: { line: { color: string[] } };
  }[];
  deepStrictEqual([box.type, box.boxpoints, points.type], ["box", false, "scatter"]);
  strictEqual(points.marker!.line.color[0], NAMED_COLORS.green);
});

check("a point's own color, size, shape, fill and outline reach its marker", () => {
  const options: GraphOptions = {
    ...newGraphOptions("individual"),
    pointFill: 0.5,
    points: { "A#1": { color: "#000000", size: 12, shape: "triangle-up", fill: 0.3, outline: 3 } },
  };
  const data = {
    columns: ["Title", "A"],
    rows: [
      [null, "1"],
      [null, "3"],
    ],
  };
  const traces = figureOf("individual", data, options).data;
  const m = (
    traces as {
      marker?: { color: string[]; size: number[]; symbol: string[]; line: { color: string[]; width: number[] } };
    }[]
  ).find((t) => Array.isArray(t.marker?.size))!.marker!;
  deepStrictEqual(
    [m.size, m.symbol, m.line.width, m.line.color[1]],
    [[7, 12], ["circle", "triangle-up"], [1.5, 3], "#000000"],
  );
  deepStrictEqual(
    [m.color[1], drawnStyle(traces, "A#0")!.fill, drawnStyle(traces, "A#1")!.fill],
    ["rgba(0,0,0,0.3)", 0.5, 0.3],
  );
  // In the file, a fill is brought within 0 to 1.
  const file = fileOf();
  file.project.nodes.g1.graphOptions.points = { "Y1#0": { fill: 0 }, "Y1#1": { fill: 1.5 } };
  deepStrictEqual(read(JSON.stringify(file)).project.nodes.g1.graphOptions!.points, {
    "Y1#0": { fill: 0 },
    "Y1#1": { fill: 1 },
  });
});

check("a Mean & error line takes the graph's dashes", () => {
  const options: GraphOptions = { ...newGraphOptions("mean-error"), shape: "line", lineDash: "dot" };
  const [line] = figureOf("mean-error", twoColumns, options).data as {
    line: { dash: string };
  }[];
  strictEqual(line.line.dash, "dot");
});

check("a survival curve runs on to the last subject followed", () => {
  const options = newGraphOptions("survival");
  // Deaths at 1 and 2, then one subject censored at 5.
  const data = {
    columns: ["Title", "X", "A"],
    rows: [
      [null, "1", "1"],
      [null, "2", "1"],
      [null, "5", "0"],
    ],
  };
  const [curve] = figureOf("survival", data, options).data as {
    x: number[];
    y: number[];
  }[];
  // The last step, at the level of the last death.
  deepStrictEqual([curve.x.slice(-2), curve.y.at(-1)], [[2, 5], curve.y.at(-2)]);
});

check("texts moved by hand stay where they were dropped", () => {
  // What Plotly reports of a move: the legend, a color legend, a named text; a
  // significance label has no name, so it isn't one.
  deepStrictEqual(movedText({ "legend.x": 0.8, "legend.y": 0.1 }, []), { name: "legend", at: { x: 0.8, y: 0.1 } });
  deepStrictEqual(movedText({ "colorbar.x": 0.7, "colorbar.y": 0.3 }, []), { name: "legend", at: { x: 0.7, y: 0.3 } });
  deepStrictEqual(movedText({ "annotations[1].ax": 40, "annotations[1].ay": -20 }, ["note", "A#1"]), {
    name: "A#1",
    at: { x: 40, y: -20 },
  });
  strictEqual(movedText({ "annotations[0].ax": 5, "annotations[0].ay": 5 }, [undefined]), null);
  // Kept to 6 figures, finer than a pixel: a file holds 0.136429, not 0.13642857142857143.
  deepStrictEqual(movedText({ "legend.x": 0.13642857142857143, "legend.y": 0.5 }, [])!.at, { x: 0.136429, y: 0.5 });
  // Drawn there: the legend, a heatmap's color legend, the note, a point's or a gene's name.
  const xy = { columns: ["Title", "X", "Y1", "Y2"], rows: [[null, "1", "2", "3"]] };
  const moved: GraphOptions = { ...newGraphOptions("xy-scatter"), legend: { x: 0.5, y: 0.2 }, note: { x: 30, y: 40 } };
  deepStrictEqual(figureOf("xy-scatter", xy, moved).layout.legend, {
    bgcolor: "rgba(0,0,0,0)",
    x: 0.5,
    y: 0.2,
    xanchor: "left",
    traceorder: "normal",
  });
  const heat = GRAPHS.heatmap.build(readTable(xy).numeric, moved, paintOf(moved, 0)).data[0] as { colorbar?: object };
  deepStrictEqual(heat.colorbar, { exponentformat: "none", x: 0.5, y: 0.2 });
  const fig: GraphFigure = { data: [], layout: {} };
  addNote(fig, "Y = X", moved);
  const [note] = fig.layout.annotations as { name: string; ax: number; ay: number }[];
  deepStrictEqual([note.name, note.ax, note.ay], ["note", 30, 40]);
  const labelled: GraphOptions = {
    ...newGraphOptions("individual"),
    points: { "A#0": { label: true, labelOffset: { x: -25, y: 15 } }, "A#1": { label: true } },
  };
  const data = {
    columns: ["Title", "A"],
    rows: [
      ["Mouse 1", "1"],
      [null, "3"],
    ],
  };
  const names = pointLabels(figureOf("individual", data, labelled).data, labelled.points, ["Mouse 1"], 13);
  deepStrictEqual(
    names.map((n) => [n.name, n.ax, n.ay]),
    [
      ["A#0", -25, 15],
      ["A#1", names[1].ax, 0],
    ],
  );
  ok(names[1].ax > 0); // right of its point
  const gene = { ...volcanoOptions, volcanoLabelCount: 5, points: { "#2": { labelOffset: { x: -30, y: 10 } } } };
  const geneNames = figureOf("volcano", genes, gene).layout.annotations as {
    name: string;
    ax: number;
    ay: number;
  }[];
  deepStrictEqual(
    geneNames.map((n) => [n.name, n.ax, n.ay]),
    [["#2", -30, 10]],
  );
  // Read back from a file; a place that isn't two numbers is left out.
  const file = fileOf();
  Object.assign(file.project.nodes.g1.graphOptions, { legend: { x: 0.9, y: 0.4 }, note: { x: "far" } });
  file.project.nodes.g1.graphOptions.points = { "Y1#0": { labelOffset: { x: 12, y: -8 } } };
  const o = read(JSON.stringify(file)).project.nodes.g1.graphOptions!;
  deepStrictEqual(
    [o.legend, o.note, o.points],
    [{ x: 0.9, y: 0.4 }, undefined, { "Y1#0": { labelOffset: { x: 12, y: -8 } } }],
  );
});

check(
  "a significance bracket moved by hand stays there, follows renames, is read safely, with or without its ends",
  () => {
    const key = pairKey("A", "B");
    const draw = (sigShifts?: Record<string, number>, sigEnds = true) => {
      const fig: GraphFigure = { data: [], layout: {} };
      const options = { ...newGraphOptions("individual"), sigPairs: [key], sigShifts, sigEnds };
      addSignificance(fig, readTable(treatments(["A", "B"])).columns, "individual", options, [
        { key, group1: "A", group2: "B", p: 0.01 },
      ]);
      const [bar] = fig.layout.shapes as { y0: number; name: string }[];
      const [label] = fig.layout.annotations as { y: number; name: string; unit: number }[];
      return { bar, label, lines: (fig.layout.shapes as unknown[]).length };
    };
    const still = draw();
    const moved = draw({ [key]: 2 });
    // Two of the brackets' steps up, on a linear axis as on a log one.
    const step = still.label.unit;
    deepStrictEqual([moved.bar.y0 - still.bar.y0, moved.label.y - still.label.y], [2 * step, 2 * step]);
    strictEqual(moved.bar.name, moved.label.name); // picked by either, moved together
    deepStrictEqual([still.lines, draw(undefined, false).lines], [3, 1]); // its ends, or its bar alone
    // In the file: numbers by key, the rest left out; a renamed group carries it.
    const file = fileOf();
    file.project.nodes.g1.graphOptions.sigShifts = { [key]: 1.5, other: "up" };
    const node = read(JSON.stringify(file)).project.nodes.g1;
    deepStrictEqual(node.graphOptions!.sigShifts, { [key]: 1.5 });
    deepStrictEqual(followTable(node, { renamed: { A: "Control" } }, []).graphOptions!.sigShifts, {
      [pairKey("Control", "B")]: 1.5,
    });
  },
);

check("a right Y axis takes the data sets ticked, its own settings, and the color of its one data set", () => {
  const xy = {
    columns: ["Title", "Hours", "Plasma", "Occupancy", "Other"],
    rows: [
      [null, "0", "90", "0", "5"],
      [null, "2", "30", "80", "6"],
      [null, "4", "10", "60", "7"],
    ],
  };
  type Fig = { data: { name?: string; yaxis?: string; offsetgroup?: string }[]; layout: Record<string, any> };
  const draw = (type: GraphType, over: Partial<GraphOptions>) =>
    figureOf(type, xy, { ...newGraphOptions(type), ...over }) as unknown as Fig;
  // None ticked: no right axis.
  ok(!draw("xy-scatter", {}).layout.yaxis2);
  const fig = draw("xy-scatter", { y2Sets: ["Occupancy"], y2Label: "Occupancy (%)", y2Max: 100, y2Scale: "linear" });
  deepStrictEqual(
    fig.data.map((t) => [t.name, t.yaxis ?? "y"]),
    [
      ["Plasma", "y"],
      ["Occupancy", "y2"],
      ["Other", "y"],
    ],
  );
  const right = fig.layout.yaxis2;
  deepStrictEqual(
    [right.overlaying, right.side, right.tickmode, right.title.text],
    ["y", "right", "auto", "Occupancy (%)"],
  );
  deepStrictEqual(right.autorangeoptions, { maxallowed: 100 });
  // Its one data set's color on the right; two on the left keep the axes' ink.
  const paint = paintOf(newGraphOptions("xy-scatter"), 3);
  deepStrictEqual([right.linecolor, right.tickfont.color], [paint.color("Occupancy", 1), paint.color("Occupancy", 1)]);
  strictEqual(fig.layout.yaxis.linecolor, "#111827");
  // The legend goes above the plot, unless moved by hand.
  strictEqual(fig.layout.legend.orientation, "h");
  strictEqual(
    draw("xy-scatter", { y2Sets: ["Occupancy"], legend: { x: 0.8, y: 0.9 } }).layout.legend.orientation,
    undefined,
  );
  // A log right axis; bars side by side across both axes, X ranged to hold them all.
  strictEqual(draw("xy-scatter", { y2Sets: ["Occupancy"], y2Scale: "log10" }).layout.yaxis2.type, "log");
  const bars = draw("xy-bar", { y2Sets: ["Occupancy"] });
  deepStrictEqual(
    bars.data.map((t) => t.offsetgroup),
    ["0", "1", "2"],
  );
  deepStrictEqual(bars.layout.xaxis.range, [-1, 5]);
  // A graph without one ignores a file's right axis.
  ok(!draw("qq-plot", { y2Sets: ["Occupancy"] }).layout.yaxis2);
  // In the file: names only, and renamed with their column.
  const file = fileOf();
  Object.assign(file.project.nodes.g1.graphOptions, { y2Sets: ["Y1", 3], y2Scale: "ln", y2TitleGap: 99 });
  const read1 = read(JSON.stringify(file)).project.nodes.g1;
  deepStrictEqual(
    [read1.graphOptions!.y2Sets, read1.graphOptions!.y2Scale, read1.graphOptions!.y2TitleGap],
    [undefined, "linear", 40],
  );
  file.project.nodes.g1.graphOptions.y2Sets = ["Y1"];
  const node = read(JSON.stringify(file)).project.nodes.g1;
  deepStrictEqual(followTable(node, { renamed: { Y1: "Dose" } }, []).graphOptions!.y2Sets, ["Dose"]);
});

check("points are drawn whole over the axes; one beyond a range typed isn't drawn", () => {
  const fig = {
    data: [
      { type: "scatter", mode: "markers", x: [0, 1, 2], y: [0, 100, 120] },
      { type: "scatter", mode: "lines", x: [0, 2], y: [0, 120] },
    ],
    layout: { xaxis: {}, yaxis: { range: [0, 100], autorange: false } } as Record<string, unknown>,
  };
  pointsOverAxes(fig);
  const [points, line] = fig.data as { cliponaxis?: boolean; y: (number | null)[] }[];
  deepStrictEqual([points.cliponaxis, points.y, line.cliponaxis], [false, [0, 100, null], undefined]);
  strictEqual((fig.layout.yaxis as { layer?: string }).layer, "below traces");
  // Bars keep their baseline over them.
  const bars = { data: [{ type: "bar", x: [0], y: [1] }, ...fig.data], layout: { yaxis: {} } };
  pointsOverAxes(bars);
  strictEqual((bars.layout.yaxis as { layer?: string }).layer, undefined);
  // A line still goes to its hidden point, cut at the edge: one legend item for both.
  const both = {
    data: [{ type: "scatter", mode: "lines+markers", name: "A", x: [0, 1, 2], y: [0, 120, 50] }],
    layout: { yaxis: { range: [0, 100] } } as Record<string, unknown>,
  };
  pointsOverAxes(both);
  deepStrictEqual(
    (both.data as unknown as Record<string, unknown>[]).map((t) => [t.mode, t.y, t.showlegend, t.legendgroup]),
    [
      ["lines", [0, 120, 50], false, "A"],
      ["markers", [0, null, 50], false, "A"],
      ["lines+markers", [null], undefined, "A"],
    ],
  );
});

check(
  "what a graph can't draw for what it is, it says; a contingency table's “Stage: I” is a column of its own",
  () => {
    const column = (values: string[]): TableData => ({
      columns: ["Title", "T", "B"],
      rows: values.map((v) => [null, "1", v]),
    });
    const said = (type: GraphType, data: TableData, options: Partial<GraphOptions> = {}) =>
      undrawable(type, { ...newGraphOptions(type), ...options }, readTable(data).columns);
    ok(said("survival", column(["0", "2"]))!.startsWith("“B” holds 2: "));
    strictEqual(said("survival", column(["9", "7"]), { survivalMode: "counts" }), undefined);
    ok(said("pie", column(["1", "-5"]))!.startsWith("The values of “B” add up to less than 0"));
    strictEqual(said("pie", column(["8", "-5"])), undefined);
    ok(said("grouped-stacked", column(["1", "-5"]), { stackAs: "percent" })!.startsWith("“B” holds -5"));
    deepStrictEqual(
      figureOf(
        "grouped-bars",
        { columns: ["Title", "Stage: I", "Stage: II"], rows: [["r", "1", "2"]] },
        newGraphOptions("grouped-bars"),
      ).data.map((t) => (t as { name: string }).name),
      ["Stage: I", "Stage: II"],
    );
  },
);

check("error bands stop at a gap; bars without errors, or one value's, get no cap", () => {
  const data: TableData = {
    columns: ["Title", "A:Y1", "A:Y2"],
    rows: [["1", "1", "3"], ["2", "2", "6"], ["3", "4", null], ["4", "5", "7"], ["5", "5", "9"]], // prettier-ignore
    groups: 1,
    replicates: 2,
  };
  const options: GraphOptions = { ...newGraphOptions("grouped-lines"), error: "sd", errorStyle: "band" };
  const band = figureOf("grouped-lines", data, options).data as { fill?: string; y: (number | null)[] }[];
  strictEqual(band.filter((t) => t.fill === "tonexty").length, 2);
  ok(band.slice(0, -1).every((t) => t.y.length === 2 && t.y.every((v) => v !== null)));
  const above: GraphOptions = { ...newGraphOptions("grouped-bars"), errorDirection: "above", errorCaps: 8 };
  const [, caps] = withCaps(figureOf("grouped-bars", data, above).data, above) as { y: (number | null)[] }[];
  ok(Number.isNaN(caps.y[2]));
  withCaps([{ type: "scatter", x: [1], y: [1], error_y: { visible: false } }], above);
});

check("a graph wholly on its right axis has no empty left one; stars go where places are groups", () => {
  const xy: TableData = { columns: ["Title", "X", "Y1"], rows: [[null, "1", "2"], [null, "2", "4"]] }; // prettier-ignore
  const { layout } = figureOf("xy-scatter", xy, { ...newGraphOptions("xy-scatter"), y2Sets: ["Y1"] });
  strictEqual((layout.yaxis as { visible?: boolean }).visible, false);
  deepStrictEqual((["mean-error", "grouped-box", "qq-plot", "xy-scatter"] as GraphType[]).map(takesStars), [
    true,
    true,
    false,
    false,
  ]);
});

check("equal values stand side by side, centered; the others keep their jitter", () => {
  const across = sideBySide([0, 5, 0, 0, 100, 100], [0.1, 0.11, 0.12, 0.13, 0.14, -0.1]);
  deepStrictEqual(
    across.map((d) => +d.toFixed(3)),
    [-0.07, 0.11, 0, 0.07, -0.035, 0.035],
  );
  // Many stay within the place's room.
  ok(sideBySide(Array(20).fill(1), Array(20).fill(0), 0.06).every((d) => Math.abs(d) <= 0.06 + 1e-12));
});

check("an axis titled by default shows its title until it is deleted", () => {
  const o = { ...DEFAULT_GRAPH_OPTIONS };
  strictEqual(titleOf(o, "y", "Volume"), "Volume");
  const deleted = { ...o, ...withTitle(o, "y", "") };
  deepStrictEqual([titleOf(deleted, "y", "Volume"), deleted.noTitles], ["", ["y"]]);
  const typed = { ...deleted, ...withTitle(deleted, "y", "Size") };
  deepStrictEqual([titleOf(typed, "y", "Volume"), typed.noTitles], ["Size", undefined]);
});

check("a fit's line and band take Style's Fit settings, else their data set's color", () => {
  const plain = paintOf({ ...DEFAULT_GRAPH_OPTIONS }, 1, ["A"]);
  const own = paintOf(
    { ...DEFAULT_GRAPH_OPTIONS, fitWidth: 3, fitDash: "dot", fitColor: "#ff0000", bandFill: 0.2 },
    1,
    ["A"],
  );
  deepStrictEqual(plain.fit("A", 0, "dash"), { color: plain.color("A", 0), width: 1.5, dash: "dash" });
  deepStrictEqual(own.fit("A", 0, "dash"), { color: "#ff0000", width: 3, dash: "dot" });
  strictEqual(own.band("A", 0), "rgba(255,0,0,0.2)");
});

check("the sidebar's icon of a graph says what it draws", () => {
  strictEqual(graphGlyph("individual", {}), "points");
  strictEqual(graphGlyph("individual", { bars: true }), "bars");
  strictEqual(graphGlyph("mean-error", { shape: "line" }), "lines");
  strictEqual(graphGlyph("xy-scatter", { xyStyle: "points+line" }), "lines");
  strictEqual(graphGlyph("xy-scatter", {}), "points");
  strictEqual(graphGlyph("grouped-hbars"), "hbars");
  strictEqual(graphGlyph("column-hbars"), "hbars");
  strictEqual(graphGlyph("box-violin"), "box");
  strictEqual(graphGlyph("heatmap"), "cells");
  for (const type of Object.keys(GRAPHS) as GraphType[]) ok(graphGlyph(type, newGraphOptions(type)), type);
});

check("error bands: around the centers, filled at the band's Fill, on every graph that offers one", () => {
  type Trace = { name: string; y: (number | null)[]; fill?: string; fillcolor?: string; error_y?: object };
  const xy = {
    columns: ["Title", "X", "A:Y1", "A:Y2"],
    rows: [
      [null, "1", "1", "3"],
      [null, "2", "2", "6"],
    ],
    groups: 1,
    replicates: 2,
  };
  const gr = {
    columns: ["Title", "A:Y1", "A:Y2"],
    groups: 1,
    replicates: 2,
    rows: [
      ["r1", "1", "3"],
      ["r2", "2", "6"],
    ],
  };
  for (const [type, data] of [
    ["xy-scatter", xy],
    ["grouped-lines", gr],
  ] as const) {
    const options = { ...newGraphOptions(type), xyReplicates: "mean" as const, error: "sd" as const };
    const bars = figureOf(type, data, options).data as Trace[];
    ok(bars.length === 1 && bars[0].error_y, type);
    const [lower, upper, line] = figureOf(type, data, { ...options, errorStyle: "band", errorFill: 0.3 })
      .data as Trace[];
    const sd = [Math.SQRT2, 2 * Math.SQRT2];
    deepStrictEqual(
      [lower.y, upper.y, line.y],
      [
        [2 - sd[0], 4 - sd[1]],
        [2 + sd[0], 4 + sd[1]],
        [2, 4],
      ],
      type,
    );
    deepStrictEqual([upper.fill, opacityOf(upper.fillcolor!), line.error_y], ["tonexty", 0.3, undefined], type);
  }
  // A survival curve's 95% band too: no transparency is fixed.
  const surv = readTable({ columns: ["Title", "Days", "A"], rows: [1, 2, 3, 4].map((d) => [null, `${d}`, "1"]) });
  const options = { ...newGraphOptions("survival"), survivalShowBand: true, errorFill: 0.45 };
  const band = (GRAPHS.survival.build(surv.numeric, options, paintOf(options, 1)).data as Trace[]).find((t) => t.fill);
  strictEqual(opacityOf(band!.fillcolor!), 0.45);
});

check("Connected lines show their points or not; before 1.1.5 they always did", () => {
  const gr = { columns: ["Title", "A:Y1"], groups: 1, replicates: 1, rows: [["r1", "1"]] };
  const modes = [true, false].map(
    (showPoints) =>
      (figureOf("grouped-lines", gr, { ...newGraphOptions("grouped-lines"), showPoints }).data[0] as { mode: string })
        .mode,
  );
  deepStrictEqual(modes, ["lines+markers", "lines"]);
  const older = fileOf();
  older.project.nodes.g1.graphType = "grouped-lines";
  Object.assign(older.project.nodes.g1.graphOptions, { showPoints: false, errorStyle: undefined });
  strictEqual(read(JSON.stringify(older)).project.nodes.g1.graphOptions!.showPoints, true);
});

check("nothing drawn keeps a fixed look: brackets, guide lines, censored ticks, whiskers, line colors", () => {
  type Shape = { line: { width: number; dash?: string; color: string } };
  type Trace = { line?: { color: string }; fillcolor?: string; marker?: { size: number; line: { width: number } } };
  // A bracket's thickness.
  const key = pairKey("A", "B");
  const sig = { ...newGraphOptions("individual"), sigPairs: [key], sigWidth: 2.5 };
  const fig: GraphFigure = { data: [], layout: {} };
  addSignificance(fig, readTable(treatments(["A", "B"])).columns, "individual", sig, [
    { key, group1: "A", group2: "B", p: 0.01 },
  ]);
  ok((fig.layout.shapes as Shape[]).every((s) => s.line.width === 2.5));
  // A residual plot's line at 0 and a QQ plot's line: the Fit's.
  const fit = { fitWidth: 3, fitDash: "dashdot" as const, fitColor: "#FF0000" };
  const xy = { columns: ["Title", "X", "Y"], rows: [1, 2, 3, 4].map((x) => [null, `${x}`, `${x * x}`]) };
  const zero = (figureOf("residuals", xy, { ...newGraphOptions("residuals"), ...fit }).layout.shapes as Shape[])[0];
  deepStrictEqual(zero.line, { color: "#FF0000", width: 3, dash: "dashdot" });
  const qq = figureOf("qq-plot", twoColumns, { ...newGraphOptions("qq-plot"), ...fit }).data[1] as Shape;
  deepStrictEqual(qq.line, { color: "#FF0000", width: 3, dash: "dashdot" });
  // A volcano's cutoff lines: its Lines.
  const lines = { lineWidth: 2.5, lineDash: "dot" as const, lineColor: "#00FF00" };
  const volcano = figureOf("volcano", genes, { ...volcanoOptions, ...lines }).layout.shapes as Shape[];
  ok(
    volcano.length && volcano.every((s) => s.line.width === 2.5 && s.line.dash === "dot" && s.line.color === "#00FF00"),
  );
  // Its genes not significant: gray, or their color.
  const nsColors = (options: object) =>
    new Set(
      (figureOf("volcano", genes, { ...volcanoOptions, ...options }).data as { marker: { color: string[] } }[]).flatMap(
        (t) => t.marker.color.map(hexOf),
      ),
    );
  ok(nsColors({}).has("#B8BEC9") && nsColors({ series: { ns: { color: "#FF00FF" } } }).has("#FF00FF"));
  // Every line's color, a series' or the one chosen; the mean line of Mean and error too.
  const two = {
    columns: ["Title", "A:Y1", "B:Y1"],
    groups: 2,
    replicates: 1,
    rows: [
      ["r1", "1", "2"],
      ["r2", "3", "4"],
    ],
  };
  const series = figureOf("grouped-lines", two, { ...newGraphOptions("grouped-lines"), lineColor: "#00FF00" });
  deepStrictEqual(
    (series.data as Trace[]).map((t) => t.line?.color),
    ["#00FF00", "#00FF00"],
  );
  const mean = { ...newGraphOptions("mean-error"), shape: "line" as const, error: "sd" as const };
  strictEqual(
    (figureOf("mean-error", treatments(["A", "B"]), { ...mean, lineColor: "#00FF00" }).data[0] as Trace).line!.color,
    "#00FF00",
  );
  // ... whose error can be a band too, in the error bars' color.
  const banded = figureOf("mean-error", treatments(["A", "B"]), { ...mean, errorStyle: "band", errorColor: "#0000FF" });
  strictEqual(hexOf((banded.data as Trace[])[1].fillcolor!), "#0000FF");
  // A survival curve's censored ticks.
  const surv = readTable({
    columns: ["Title", "Days", "A"],
    rows: [
      [null, "1", "1"],
      [null, "2", "0"],
      [null, "3", "1"],
    ],
  });
  const options = { ...newGraphOptions("survival"), pointSize: 14, pointOutline: 3 };
  const ticks = (GRAPHS.survival.build(surv.numeric, options, paintOf(options, 1)).data as Trace[]).find(
    (t) => t.marker,
  );
  deepStrictEqual([ticks!.marker!.size, ticks!.marker!.line.width], [14, 3]);
  // A box's whisker caps.
  const box = figureOf("box-violin", twoColumns, { ...newGraphOptions("box-violin"), whiskerWidth: 0.8 }).data[0];
  strictEqual((box as { whiskerwidth: number }).whiskerwidth, 0.8);
});

check("a graph from before 1.1.5 looks as it did then", () => {
  const older = (type: string, options: object) => {
    const file = fileOf();
    file.project.nodes.g1.graphType = type;
    Object.assign(file.project.nodes.g1.graphOptions, { errorStyle: undefined, ...options });
    return read(JSON.stringify(file)).project.nodes.g1.graphOptions!;
  };
  const was = (type: string, options: object, keys: string[]) =>
    keys.map((k) => (older(type, options) as unknown as Record<string, unknown>)[k]);
  deepStrictEqual(was("volcano", { lineWidth: 2, lineDash: "solid" }, ["lineWidth", "lineDash"]), [1, "dash"]);
  deepStrictEqual(was("survival", { pointSize: 7 }, ["pointSize", "pointOutline"]), [9, 1.5]);
  deepStrictEqual(was("qq-plot", { lineWidth: 3 }, ["fitWidth"]), [3]);
  deepStrictEqual(was("residuals", {}, ["fitWidth", "sigWidth"]), [1, 1.2]);
});

check("a drawing's words are set left or right: in a text's box, at a shape's side, at a line's end", () => {
  const file = fileOf();
  const words = { text: "a\nb", width: 1, dash: "solid" };
  Object.assign(file.project.nodes.g1.graphOptions, {
    drawings: [
      { kind: "text", x0: 1, y0: 2, ...words, align: "Left" },
      { kind: "rect", x0: 0, y0: 0, x1: 1, y1: 1, ...words, align: "right" },
      { kind: "line", x0: 5, y0: 0, x1: 1, y1: 1, ...words, align: "left" },
      { kind: "ellipse", x0: 1, y0: 1, x1: 100, y1: 11, ...words, align: "left" },
      { kind: "text", x0: 1, y0: 2, ...words, align: "center" }, // as none
      { kind: "text", x0: 1, y0: 2, ...words, align: "justify" },
    ],
  });
  const { drawings } = read(JSON.stringify(file)).project.nodes.g1.graphOptions!;
  deepStrictEqual(
    drawings!.map((d) => d.align),
    ["left", "right", "left", "left", undefined, undefined],
  );
  type Shape = {
    name: string;
    x0: number;
    x1: number;
    y0: number;
    label?: { textposition?: string; xanchor?: string };
  };
  const { shapes, annotations } = drawingParts(drawings!, { x: true, y: false }, 12) as {
    shapes: Shape[];
    annotations: { align?: string }[];
  };
  deepStrictEqual(
    annotations.map((a) => a.align),
    ["left", undefined, undefined],
  );
  // The line was drawn from right to left: its left end is its last.
  deepStrictEqual(
    shapes.map((s) => [s.label?.textposition, s.label?.xanchor]),
    [
      ["middle right", undefined],
      ["end", "left"],
      [undefined, undefined],
      ["middle left", undefined],
    ],
  );
  // An ellipse's words are in the rectangle inside it, as drawn (here on a log X axis).
  const share = (1 - Math.SQRT1_2) / 2;
  ok(Math.abs(Math.log10(shapes[3].x0) - 2 * share) < 1e-12 && Math.abs(shapes[3].y0 - (1 + 10 * share)) < 1e-12);
  // A drag moves both; a line turned round keeps its words at its left.
  const moved = previewUpdate({ shapes }, 3, { ...drawings![3], x1: 1000 }, { x: true, y: false }, 12);
  ok(moved["shapes[2].x1"] === 1000 && moved["shapes[3].x1"] !== undefined);
  const turned = previewUpdate({ shapes }, 2, { ...drawings![2], x1: 9 }, { x: true, y: false }, 12);
  strictEqual(turned["shapes[1].label.textposition"], "start");
  // A text on one line has nothing to align.
  deepStrictEqual([canAlign(drawings![0]), canAlign({ ...drawings![0], text: "a" })], [true, false]);
});

check("titles and drawn texts are written bold, italic or underlined, read safely, switched one by one", () => {
  // Read: the styles Helix knows, in their order, any case; the rest left out.
  const file = fileOf();
  Object.assign(file.project.nodes.g1.graphOptions, {
    titleStyle: ["Italic", "bold", "bold", "shadow"],
    yTitleStyle: "bold", // not a list: none
    xTitleStyle: [],
    drawings: [{ kind: "text", x0: 1, y0: 2, text: "n = 6", textStyle: ["underline", 7] }],
  });
  const opened = read(JSON.stringify(file)).project.nodes.g1.graphOptions!;
  deepStrictEqual(
    [opened.titleStyle, opened.yTitleStyle, opened.xTitleStyle, opened.drawings![0].textStyle],
    [["bold", "italic"], undefined, undefined, ["underline"]],
  );
  // Drawn: Plotly's font weight, style and line, on the graph's title and each axis title.
  const options = {
    ...DEFAULT_GRAPH_OPTIONS,
    title: "Lesion",
    xLabel: "Day",
    yLabel: "Volume",
    titleStyle: ["bold"],
    xTitleStyle: ["italic", "underline"],
  } as GraphOptions;
  const { layout } = figureOf("individual", twoColumns, options);
  const font = (k: string) => (layout[k] as { title: { font: Record<string, unknown> } }).title.font;
  const title = (layout.title as { font: Record<string, unknown> }).font;
  deepStrictEqual([title.weight, title.size], ["bold", options.fontSize + 3]);
  deepStrictEqual(
    [font("xaxis").style, font("xaxis").lineposition, font("xaxis").weight],
    ["italic", "under", undefined],
  );
  strictEqual((layout.yaxis as { title: { font?: object } }).title.font, undefined);
  // A drawing's words, as a text or a shape's label.
  const [text, line] = [
    opened.drawings![0],
    { kind: "line", x0: 0, y0: 0, x1: 1, y1: 1, width: 1, dash: "solid", text: "a", textStyle: ["bold"] } as Drawing,
  ];
  const parts = drawingParts([text, line], { x: false, y: false }, 12) as {
    shapes: { label: { font: Record<string, unknown> } }[];
    annotations: { font: Record<string, unknown> }[];
  };
  deepStrictEqual([parts.annotations[0].font.lineposition, parts.shapes[0].label.font.weight], ["under", "bold"]);
  // A style switched on joins the others in their order; the last switched off leaves none.
  deepStrictEqual(toggledStyle(["underline"], "bold"), ["bold", "underline"]);
  strictEqual(toggledStyle(["italic"], "italic"), undefined);
});
