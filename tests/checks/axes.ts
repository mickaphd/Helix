/// <reference types="node" />
// Checks of axes on every graph: what each offers changes the figure, labels never overlap,
// log axes.
import { deepStrictEqual, strictEqual, ok } from "node:assert/strict";
import type { GraphOptions, GraphType, TableType, TableData } from "../../src/store/types";
import { GRAPH_OPTIONS_BY_TABLE, GRAPHS, newGraphOptions, plotColumns } from "../../src/views/graphs";
import { readTable } from "../../src/lib/dataset";
import { fitLabels, curveXs } from "../../src/views/graphs/plot/layouts";
import type { GraphFigure } from "../../src/views/graphs/plot/plotly";
import { paintOf } from "../../src/views/graphs/plot/paint";
import { matched, type Matched } from "../../src/views/graphs/panel/match-graph";
import { pairKey } from "../../src/lib/columns";
import { addSignificance } from "../../src/views/graphs/overlays/significance-overlay";
import { check, figureOf, fileOf, treatments, read } from "./shared";

/** A table of each type, rows titled by numbers (times), each graph type drawn on one. */
const AXIS_TABLES: Record<string, [TableType, TableData]> = {
  column: [
    "column",
    {
      columns: ["Title", "A", "B"],
      rows: [
        [null, "1", "4"],
        [null, "2", "5"],
        [null, "3", "7"],
      ],
    },
  ],
  xy: [
    "xy",
    {
      columns: ["Title", "X", "Y"],
      rows: [
        [null, "1", "2"],
        [null, "2", "3"],
        [null, "4", "7"],
      ],
    },
  ],
  survival: [
    "survival",
    {
      columns: ["Title", "Days", "A"],
      rows: [
        [null, "5", "1"],
        [null, "8", "0"],
        [null, "12", "1"],
      ],
    },
  ],
  grouped: [
    "grouped",
    {
      columns: ["Title", "A:Y1", "A:Y2", "B:Y1", "B:Y2"],
      groups: 2,
      replicates: 2,
      rows: [
        ["0", "1", "2", "3", "4"],
        ["5", "2", "3", "5", "6"],
        ["30", "4", "5", "6", "8"],
      ],
    },
  ],
  multiple: [
    "multiple",
    {
      columns: ["Title", "Gene", "Log2 FC", "P"],
      rows: [
        [null, "g1", "1.5", "0.01"],
        [null, "g2", "-2", "0.2"],
        [null, "g3", "0.3", "0.5"],
      ],
    },
  ],
};
const tableOf = (type: GraphType) =>
  type === "survival"
    ? AXIS_TABLES.survival
    : type === "volcano"
      ? AXIS_TABLES.multiple
      : (Object.values(AXIS_TABLES).find(([t]) => GRAPH_OPTIONS_BY_TABLE[t].some((o) => o.value === type)) ??
        AXIS_TABLES.column);

/** A graph's axes as drawn with these options: X's then Y's layout. */
function axesDrawn(type: GraphType, options: GraphOptions) {
  const [tableType, data] = tableOf(type);
  const dataset = readTable(data);
  const columns = plotColumns(dataset, type, options, tableType);
  const { layout } = GRAPHS[type].build(columns, options, paintOf(options, 2), dataset.titles);
  return JSON.stringify([layout.xaxis, layout.yaxis]);
}

check("every axis setting the Format panel offers changes the graph, and no other does", () => {
  const volcano = { volcanoX: "Log2 FC", volcanoY: "P", volcanoLabel: "Gene" };
  for (const type of Object.keys(GRAPHS) as GraphType[]) {
    for (const rowsAt of ["order", "values"] as const) {
      const options = { ...newGraphOptions(type), ...volcano, rowsAt };
      const { axes, horizontal } = GRAPHS[type];
      const drawn = axesDrawn(type, options);
      for (const shown of ["x", "y"] as const) {
        const kind = axes(options, true)[shown];
        const k = (shown === "x") === !horizontal ? "x" : "y";
        const changes = (patch: Partial<GraphOptions>) => axesDrawn(type, { ...options, ...patch }) !== drawn;
        const what = `${type} (${rowsAt}) ${shown.toUpperCase()}`;
        strictEqual(changes({ [`${k}Scale`]: "log10" }), kind === "scale", `${what}: its scale`);
        strictEqual(
          changes({ [`${k}Min`]: 0.5, [`${k}Max`]: 40 }),
          kind === "scale" || kind === "range",
          `${what}: its range`,
        );
        strictEqual(changes({ [`${k}Step`]: 2 }), kind === "scale" || kind === "range", `${what}: its step`);
        strictEqual(changes({ [`${k}Numbers`]: "e" }), kind === "scale" || kind === "range", `${what}: its numbers`);
      }
    }
  }
});

check("Match takes an axis's range only from an axis of the same kind, a right one's from a right one", () => {
  const graph = (type: GraphType, options: Partial<GraphOptions>): Matched => ({
    type,
    table: "t1",
    options: { ...newGraphOptions(type), ...options },
    series: [],
  });
  const xy = graph("xy-scatter", { xStep: 10, yMax: 50, y2Max: 8 });
  const taken = matched(graph("individual", {}), xy, ["ranges"]);
  deepStrictEqual([taken.xStep, taken.yMax, taken.y2Max], [undefined, 50, undefined]);
  // Horizontal bars' value axis is any graph's Y.
  strictEqual(matched(graph("grouped-hbars", {}), xy, ["ranges"]).yMax, 50);
  // A right Y axis's, only between two graphs that have one.
  strictEqual(matched(graph("xy-bar", {}), xy, ["ranges"]).y2Max, 8);
});

check("connected lines stand their rows at their titles' values, when every row holding data has one", () => {
  const [, data] = AXIS_TABLES.grouped;
  const options = { ...newGraphOptions("grouped-lines"), rowsAt: "values" as const };
  const lines = (table: TableData) => {
    const dataset = readTable(table);
    return GRAPHS["grouped-lines"].build(dataset.columns, options, paintOf(options, 2), dataset.titles);
  };
  const { data: traces, layout } = lines(data);
  deepStrictEqual((traces[0] as { x: number[] }).x, [0, 5, 30]);
  strictEqual((layout.xaxis as { tickmode?: string }).tickmode, undefined); // a numeric axis
  // A row of data titled by a word: the rows stay in order, one label each.
  const worded = { ...data, rows: data.rows.map((r, i) => (i === 1 ? ["Day 5", ...r.slice(1)] : r)) };
  deepStrictEqual((lines(worded).data[0] as { x: number[] }).x, [0, 1, 2]);
  // A row without values needs no number.
  const gap = { ...data, rows: [...data.rows.slice(0, 2), [null, null, null, null, null], data.rows[2]] };
  deepStrictEqual((lines(gap).data[0] as { x: (number | null)[] }).x, [0, 5, null, 30]);
});

check("labels that would overlap are spaced on every axis, at Plotly's own spacing for categories", () => {
  const labels = Array.from({ length: 40 }, (_, i) => `Day ${i}`);
  const layout = { xaxis: { tickmode: "array", tickvals: labels.map((_, i) => i), ticktext: labels } };
  const ticks = (at: number[], text = at.map(String)) => at.map((x, i) => ({ x, text: text[i] }));
  // 40 categories on 200 px: 5 px each, against 14 px (1.2 × 12) for a label: one in 3.
  const drawn = { xaxis: { _length: 200, range: [-0.5, 39.5], _vals: ticks(layout.xaxis.tickvals, labels) } };
  const thinned = fitLabels(layout, drawn, 12)!;
  deepStrictEqual(thinned["xaxis.tickvals"], [0, 3, 6, 9, 12, 15, 18, 21, 24, 27, 30, 33, 36, 39]);
  strictEqual((thinned["xaxis.ticktext"] as string[])[1], "Day 3");
  strictEqual(fitLabels(layout, { xaxis: { ...drawn.xaxis, _length: 800 } }, 12), null);
  // A log axis's powers, from 1 to 1000000 on 60 px: every other one, at its value.
  const log = { yaxis: { type: "log", _length: 60, range: [0, 6], _vals: ticks([0, 1, 2, 3, 4, 5, 6]) } };
  deepStrictEqual(fitLabels({ yaxis: { tickvals: [] } }, log, 12)!["yaxis.tickvals"], [1, 100, 10000, 1000000]);
  // A step typed too small for its axis (1 on 0 to 4000, 300 px, labels 187 apart at
  // least): its smallest round multiple that fits, 200; 0.25 makes 250.
  const typed = { yaxis: { _length: 300, range: [0, 4000], _vals: ticks([0, 1, 2]) } };
  deepStrictEqual(fitLabels({ yaxis: { dtick: 1 } }, typed, 12), { "yaxis.dtick": 200 });
  const quarter = { yaxis: { ...typed.yaxis, _vals: ticks([0, 0.25, 0.5]) } };
  deepStrictEqual(fitLabels({ yaxis: { dtick: 0.25 } }, quarter, 12), { "yaxis.dtick": 250 });
});

check("a log axis: ticks at the powers, a range typed in values, curves drawn evenly in log", () => {
  type Axis = { type: string; tickvals: number[]; ticktext: string[]; range?: number[]; dtick?: number };
  const xy = treatments(["X", "Y"]);
  const draw = (o: Partial<GraphOptions>) => {
    const options = { ...newGraphOptions("xy-scatter"), ...o };
    const fig = figureOf("xy-scatter", xy, options);
    return fig.layout as { xaxis: Axis; yaxis: Axis };
  };
  strictEqual(draw({}).yaxis.type, undefined); // linear, as before
  const log10 = draw({ yScale: "log10", yMin: 1, yMax: 1000, yStep: 5 }).yaxis;
  strictEqual(log10.type, "log");
  deepStrictEqual(log10.range, [0, 3]);
  strictEqual(log10.dtick, undefined); // no step on a log axis
  ok(log10.tickvals.includes(0.01) && log10.ticktext[log10.tickvals.indexOf(0.01)] === "0.01");
  strictEqual(log10.ticktext[log10.tickvals.indexOf(1e6)], "1000000");
  strictEqual(log10.ticktext[log10.tickvals.indexOf(1e7)], "10<sup>7</sup>");
  const log2 = draw({ xScale: "log2" }).xaxis;
  strictEqual(log2.type, "log");
  strictEqual(log2.ticktext[log2.tickvals.indexOf(8)], "8");
  // A curve on a log X: from its smallest X above 0, evenly in log.
  deepStrictEqual(curveXs([0, 1, 100], "log10", 2), [1, 10, 100]);
  deepStrictEqual(curveXs([0, 1, 100], "linear", 2), [0, 50, 100]);
  // A file's unknown scale is read as linear.
  const file = fileOf();
  file.project.nodes.g1.graphOptions.yScale = "ln";
  strictEqual(read(JSON.stringify(file)).project.nodes.g1.graphOptions!.yScale, "linear");
});

check("on a log axis, the stars' brackets take values and their labels log10 values", () => {
  const data = treatments(["A", "B"]); // A: 1, 2, 3; B: 2, 3, 4
  const key = pairKey("A", "B");
  const options = {
    ...newGraphOptions("individual"),
    yScale: "log10" as const,
    sigPairs: [key],
    error: "none" as const,
  };
  const fig: GraphFigure = { data: [], layout: {} };
  addSignificance(fig, readTable(data).columns, "individual", options, [{ key, group1: "A", group2: "B", p: 0.01 }]);
  const [bracket] = fig.layout.shapes as { y0: number }[];
  const [label] = fig.layout.annotations as { y: number }[];
  ok(bracket.y0 > 4, "the bracket sits above the highest value, 4");
  ok(Math.abs(label.y - Math.log10(bracket.y0)) < 0.05, "its label at the log10 of the bracket");
});
