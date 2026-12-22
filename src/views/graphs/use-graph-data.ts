// What a graph draws of its table, worked out from the table and the graph's options alone:
// the columns it plots (a grouped volcano's genes computed), its series, its axes, and what
// it can't draw (values a log axis leaves out, a column gone), said in its Format panel.
import * as React from "react";
import { hasXColumn, type GraphOptions, type GraphType, type ProjectNode } from "../../store/types";
import { groupsOf, isGrouped, readTable, xyProblem, type Column } from "../../lib/dataset";
import { seriesKeyOf } from "../../lib/columns";
import { num } from "../../lib/format";
import { minOf } from "../../lib/summary";
import { computeGroupedDEG } from "../../lib/deg";
import { tooManyBins } from "../../lib/histogram";
import { axisKind, choosableSets, GRAPHS, graphSeries, plotColumns } from ".";
import { arranged, rowValues } from "./plot/rows";
import { volcanoAxes, volcanoPair } from "./types/volcano";

/** Values that a graph of this type can't show for what they are, if any, said. */
export function undrawable(type: GraphType, options: GraphOptions, columns: Column[]): string | undefined {
  const holding = (cols: Column[], bad: (v: number) => boolean) => {
    for (const c of cols) {
      const v = c.values.find(bad);
      if (v !== undefined) return `“${c.name}” holds ${num(v)}`;
    }
  };
  if (type === "survival" && options.survivalMode !== "counts") {
    const found = holding(columns.slice(1), (v) => v !== 0 && v !== 1);
    return found && `${found}: each cell must be 1 (event) or 0 (censored), or choose survivor counts in Data.`;
  }
  if (GRAPHS[type].family === "pie") {
    const c = columns.find((c) => c.values.reduce((a, b) => a + b, 0) < 0);
    return c && `The values of “${c.name}” add up to less than 0: a slice can't show it.`;
  }
  if (type === "grouped-stacked" && options.stackAs === "percent") {
    const found = holding(columns, (v) => v < 0);
    return found && `${found}: parts of a total can't be under 0.`;
  }
}

/** The columns a graph draws, worked out again only when what they are made of changes. A
 *  volcano on a grouped table draws genes that Helix computes between two of its groups
 *  (per-row Welch t test + BH FDR), read like any other table; `volcanoLeftOut`: the rows
 *  holding values of the two groups that gave no gene. */
function usePlotted(type: GraphType, options: GraphOptions, parent: ProjectNode | undefined) {
  const data = parent?.data;
  const dataset = data ? readTable(data) : null;
  const columns = React.useMemo(
    () => (dataset && parent?.tableType ? plotColumns(dataset, type, options, parent.tableType) : []),
    [dataset, type, options.center, options.xVariable, options.yVariable, options.sets?.join("\n"), parent?.tableType],
  );
  const volcanoGroups =
    GRAPHS[type].family === "volcano" && parent?.tableType === "grouped" && dataset
      ? groupsOf(dataset.numeric).map((g) => g.name)
      : undefined;
  const genes = React.useMemo(() => {
    if (!volcanoGroups || !data) return { volcanoColumns: columns, volcanoLeftOut: 0 };
    const [a, b] = volcanoPair(volcanoGroups, options);
    const deg = a && b && a !== b ? computeGroupedDEG(data, a, b, options.volcanoEffect) : [];
    // One row per table row, so a gene keeps its row's number (its key, see volcano.ts).
    const rows: (string | null)[][] = data.rows.map(() => []);
    for (const d of deg) rows[d.row] = [null, d.label, String(d.log2FC), String(d.p), String(d.padj)];
    const held = groupsOf(readTable(data).numeric).filter((g) => g.name === a || g.name === b);
    return {
      volcanoColumns: readTable({ columns: ["Title", "Gene", "Log2 FC", "P", "FDR"], rows }).columns,
      volcanoLeftOut: new Set(held.flatMap((g) => g.columns.flatMap((c) => c.rows))).size - deg.length,
    };
  }, [columns, data, volcanoGroups?.join("\n"), options.volcanoGroupA, options.volcanoGroupB, options.volcanoEffect]);
  return { data, dataset, columns, volcanoGroups, ...genes };
}

export function useGraphData(type: GraphType, options: GraphOptions, parent: ProjectNode | undefined) {
  const family = GRAPHS[type].family;
  const { data, dataset, columns, volcanoGroups, volcanoColumns, volcanoLeftOut } = usePlotted(type, options, parent);
  // A graph of a table with an X needs numbers in X and in a Y column, and says which it lacks;
  // a survival curve, one column per group (each row a subject, or a count), never replicates.
  const xyLack =
    type === "survival" && parent?.data && isGrouped(parent.data)
      ? "Each group needs one column of event codes or survivor counts, not replicates."
      : family === "xy" && parent?.tableType && hasXColumn(parent.tableType) && dataset
        ? xyProblem(dataset.columns)
        : undefined;

  // The table's series, whose places give their colors, and those shown (the data sets the
  // graph chose), one row each in the Series section.
  const choosable = dataset && parent?.tableType ? choosableSets(type, dataset, parent.tableType) : [];
  const shownSets = choosable.length ? options.sets : undefined;
  const allSeries = data && parent?.tableType ? graphSeries(type, data, parent.tableType, options) : [];
  // Turned over (`axisHolds`), its series are the rows holding values of the groups shown.
  const turned = family === "grouped" && options.axisHolds === "groups";
  const drawn = turned ? arranged(columns, options, dataset?.titles) : { columns, titles: dataset?.titles };
  const seriesNames = turned
    ? groupsOf(drawn.columns).map((g) => g.name)
    : shownSets
      ? allSeries.filter((n) => shownSets.includes(n))
      : allSeries;
  // The data sets it shows that are left in the table: none, and it says so.
  const setsGone = shownSets && !shownSets.some((n) => choosable.includes(n));

  // The grouped volcano maps the computed DEG columns (P values) onto its axes; an XY
  // table's X is its X column.
  const buildOptions = volcanoGroups
    ? {
        ...options,
        volcanoLabel: "Gene",
        volcanoX: "Log2 FC",
        volcanoY: options.volcanoSignificance === "fdr" ? "FDR" : "P",
        volcanoYIsPValue: true,
      }
    : family === "volcano" && parent?.tableType === "xy"
      ? { ...options, volcanoX: dataset?.columns[0]?.name }
      : options;
  // Its axes: connected lines' rows can stand at their titles' values when all are numbers.
  const rowsAt = GRAPHS[type].placesRows ? rowValues(drawn.columns, drawn.titles) : undefined;
  const atValues = !!rowsAt;
  const { horizontal } = GRAPHS[type];
  const scaled = {
    x: axisKind(type, options, "x", atValues) === "scale",
    y: axisKind(type, options, "y", atValues) === "scale",
  };
  // Which axes, as drawn, are on a log scale (horizontal bars draw their y keys across).
  const logKeys = { x: scaled.x && options.xScale !== "linear", y: scaled.y && options.yScale !== "linear" };
  const logDrawn = horizontal ? { x: logKeys.y, y: logKeys.x } : logKeys;
  // What a graph can't draw, said in its Format panel: values at or under 0 on a log axis
  // (X: only a numeric one, an XY table's first column or the rows' values), a volcano's P
  // values under 0.
  const atOrUnder0 = (cols: Column[]) => cols.reduce((n, c) => n + c.values.filter((v) => v <= 0).length, 0);
  // Each Y axis counts its own data sets' (a right one's: those of `y2Sets`).
  const ys = family === "xy" ? columns.slice(1) : columns;
  const onRightAxis = (c: Column) =>
    !!GRAPHS[type].rightAxis?.(options) && !!options.y2Sets?.includes(c.set ?? seriesKeyOf(c.name));
  // The smallest value a log Y axis shows (the left one; a histogram's counts start at 1):
  // asked for by a reference line's band alone, so counted then.
  const leftYs = ys.filter((c) => !onRightAxis(c));
  const smallestY = () => (family === "histogram" ? 1 : minOf(leftYs.flatMap((c) => c.values.filter((v) => v > 0))));
  const logLeftOut = {
    x: logKeys.x ? (rowsAt ? rowsAt.filter((v) => v != null && v <= 0).length : atOrUnder0(columns.slice(0, 1))) : 0,
    // A histogram's Y counts values: an empty bin is simply not drawn.
    // A survival curve's are codes, or counts, drawn as percents.
    y: logKeys.y && family !== "histogram" && type !== "survival" ? atOrUnder0(leftYs) : 0,
    y2: options.y2Scale !== "linear" ? atOrUnder0(ys.filter(onRightAxis)) : 0,
  };
  const binsTooMany =
    family === "histogram" &&
    tooManyBins(
      columns.flatMap((c) => c.values),
      options.binWidth,
    );
  const volcanoY =
    family === "volcano" && !volcanoGroups
      ? volcanoAxes(
          volcanoColumns.filter((c) => c.values.length > 0),
          volcanoColumns,
          buildOptions,
        ).y
      : undefined;
  const volcanoBelowZero = volcanoY?.values.filter((p) => p < 0).length ?? 0;
  // A volcano whose chosen column is gone says so, and draws no other in its place.
  const gone = family === "volcano" ? volcanoAxes([], volcanoColumns, buildOptions).gone : undefined;
  const lack =
    xyLack ??
    (gone !== undefined
      ? `The column “${gone}” is no longer in the table.`
      : setsGone
        ? "None of the data sets this graph shows is left in the table: choose some in its Data section."
        : undrawable(type, options, columns));
  const hasData = !lack && columns.some((c) => c.values.length > 0);
  return {
    dataset,
    columns,
    volcanoGroups,
    volcanoColumns,
    volcanoLeftOut,
    choosable,
    shownSets,
    allSeries,
    seriesNames,
    buildOptions,
    atValues,
    horizontal,
    scaled,
    logDrawn,
    logLeftOut,
    smallestY,
    binsTooMany,
    volcanoBelowZero,
    lack,
    hasData,
  };
}
