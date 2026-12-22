// Analyses and graphs name the columns and groups they use: the data sets an analysis
// runs on, a regression's X and Y, a multiple regression's variables, a scatter's variables, a
// volcano's columns or groups, the comparisons drawn as stars, the
// series styled by hand, and the points styled one by one (by column and row); a computed
// table, its control. When a table edit renames a column or group, or moves rows, they
// follow, so they keep working on the same data.
import type { AnalysisParams } from "../stats/types";
import type { GraphOptions, ProjectNode, TableData, Transform } from "./types";
import { heldFor, pairKey, pairOf, parsePointKey, pointKeyOf, rowLabels, seriesKeyOf } from "../lib/columns";

/** What a table edit moved: the columns or groups it renamed (old → new), and where
 *  each row went (`rows(r)`; null when it was deleted). */
export interface TableMove {
  renamed?: Record<string, string>;
  rows?: (row: number) => number | null;
}

// The params and options holding names (a name, or a list of names); the pairs chosen
// (`compared`, `sigPairs`) hold two each.
export const PARAM_NAMES = [
  "x",
  "y",
  "ys",
  "dependent",
  "reference",
  "control",
  "compareWith",
  "predictors",
  "datasets",
  "sets",
] as const;
// prettier-ignore
const OPTION_NAMES = [
  "xVariable", "yVariable", "volcanoX", "volcanoY", "volcanoLabel", "volcanoGroupA", "volcanoGroupB", "sets", "y2Sets",
] as const;

/** `node` following a table edit's `move`; `columns`: the table's columns after it (a
 *  point in a column that is gone loses its style). */
export function followTable(node: ProjectNode, { renamed = {}, rows }: TableMove, columns: string[]): ProjectNode {
  const to = (name: string) => heldFor(renamed, name) ?? name;
  const rename = (v: unknown) => (typeof v === "string" ? to(v) : Array.isArray(v) ? v.map(to) : v);
  const withNames = <T extends object>(obj: T, keys: readonly string[]) => {
    const out = { ...obj } as Record<string, unknown>;
    for (const k of keys) if (out[k] !== undefined) out[k] = rename(out[k]);
    return out as T;
  };

  const renamePair = (key: string) => {
    const [a, b] = pairOf(key);
    return pairKey(to(a), to(b));
  };
  if (node.analysisParams) {
    const params = withNames<AnalysisParams>(node.analysisParams, PARAM_NAMES) as AnalysisParams & {
      compared?: string[];
    };
    if (params.compared) params.compared = params.compared.map(renamePair);
    return { ...node, analysisParams: params };
  }
  if (node.graphOptions) {
    const options = withNames<GraphOptions>(node.graphOptions, OPTION_NAMES);
    options.sigPairs = options.sigPairs?.map(renamePair);
    if (options.sigShifts)
      options.sigShifts = Object.fromEntries(Object.entries(options.sigShifts).map(([k, v]) => [renamePair(k), v]));
    if (options.series) options.series = Object.fromEntries(Object.entries(options.series).map(([k, v]) => [to(k), v]));
    if (options.points) options.points = movePoints(options.points, to, rows, columns);
    return { ...node, graphOptions: options };
  }
  return node;
}

/** A grouped graph turned over (`axisHolds`), whose series are the rows of its table: their
 *  styles following the rows from `before` to `after`, retitled, moved (`rows`) or deleted. */
export function followRows(node: ProjectNode, before: TableData, after: TableData, rows?: TableMove["rows"]) {
  const options = node.graphOptions;
  if (options?.axisHolds !== "groups" || !options.series || before.rows === after.rows) return node;
  const labels = (data: TableData) =>
    rowLabels(
      data.rows.length,
      data.rows.map((r) => r[0]),
    );
  const now = labels(after);
  const at = new Map(labels(before).map((label, r) => [label, rows ? rows(r) : r]));
  const series = Object.fromEntries(
    Object.entries(options.series).flatMap(([key, style]) => {
      if (!at.has(key)) return [[key, style]];
      const label = now[at.get(key) ?? -1];
      return label === undefined ? [] : [[label, style]];
    }),
  );
  return { ...node, graphOptions: { ...options, series } };
}

/** A graph whose reference lines come from the data sets of `table`, following those renamed
 *  (the line's text too, when it is the data set's name). */
export function followRefLines(node: ProjectNode, table: string, { renamed = {} }: TableMove): ProjectNode {
  const { refLines } = node.graphOptions ?? {};
  if (!refLines?.some((l) => l.from?.table === table && heldFor(renamed, l.from.set))) return node;
  const followed = refLines.map((l) => {
    const set = l.from?.table === table ? heldFor(renamed, l.from.set) : undefined;
    return set ? { ...l, from: { table, set }, label: l.label === l.from!.set ? set : l.label } : l;
  });
  return { ...node, graphOptions: { ...node.graphOptions!, refLines: followed } };
}

/** A computed table's `transform`, the data set its percents are of (`control`) renamed with it. */
export function followControl(transform: Transform, { renamed = {} }: TableMove = {}): Transform {
  const control = heldFor(renamed, transform.control ?? "");
  return control ? { ...transform, control } : transform;
}

/** Point styles under their new keys: a renamed column, or a grouped table's column
 *  in a renamed group ("A:Y1" when A is renamed), whichever the table has (a column of
 *  another table may hold ":" too: "Dose: 5"), and a moved row. Those of a deleted row
 *  or column go. A key with no column names a whole row (a volcano's gene). */
function movePoints<T>(
  points: Record<string, T>,
  to: (name: string) => string,
  rows: ((row: number) => number | null) | undefined,
  columns: string[],
) {
  const moved: Record<string, T> = {};
  for (const [key, style] of Object.entries(points)) {
    const { column, row } = parsePointKey(key);
    const group = seriesKeyOf(column);
    // A group's own name: its centers (`centerKey`), as an XY table's column once it is given
    // replicates; without them again, its first replicate is the column.
    const name =
      column === ""
        ? ""
        : [to(column), to(group) + column.slice(group.length), ...(column === `${group}:Y1` ? [to(group)] : [])].find(
            (n) => columns.some((c) => c === n || c.startsWith(`${n}:`)),
          );
    const at = rows ? rows(row) : row;
    if (at !== null && name !== undefined) moved[pointKeyOf(name, at)] = style;
  }
  return Object.keys(moved).length ? moved : undefined;
}
