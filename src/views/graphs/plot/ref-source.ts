// A reference line taken from a data set of the project (a naive group, a sham…): its mean,
// and its band's SD, SEM or 95% CI, read from the table at each draw, so it follows it.
import { hasXColumn, type ProjectNode, type RefLine } from "../../../store/types";
import { placed } from "../../../lib/format";
import { readTable, type DataSet } from "../../../lib/dataset";
import { mean } from "../../../lib/summary";
import { errorOf, spreadError } from "./traces";

/** The data sets a line can come from: those of measures holding numbers (no X, no event
 *  codes, no counts), table by table, the graph's own (`first`) at the top. */
export function refSources(nodes: Record<string, ProjectNode>, first: string | null) {
  return Object.values(nodes)
    .filter((n) => n.data && n.tableType !== "survival" && n.tableType !== "contingency")
    .sort((a, b) => Number(b.id === first) - Number(a.id === first))
    .flatMap((n) =>
      readTable(n.data!)
        .sets.filter((s, i) => !(i === 0 && hasXColumn(n.tableType!)) && s.columns.some((c) => c.values.length))
        .map((s) => ({ table: n.id, tableName: n.name, set: s.name })),
    );
}

/** The mean of all a data set's values, and its error; of a table of summaries, from its
 *  means, SDs and Ns (several rows: pooled, as if their values were there). */
function measure({ columns }: DataSet, kind: NonNullable<RefLine["band"]>): { value: number; error?: number } {
  const [c] = columns;
  if (!c.spread) {
    const values = columns.flatMap((col) => col.values);
    return { value: mean(values), error: errorOf(values, kind) ?? undefined };
  }
  const { sd, n } = c.spread;
  if (c.rows.length === 1) return { value: c.values[0], error: spreadError(c, c.rows[0], kind) ?? undefined };
  if (c.rows.some((r) => !n[r])) return { value: mean(c.values) };
  const sum = (of: (r: number) => number) => c.rows.reduce((total, r) => total + of(r), 0);
  const N = sum((r) => n[r]!);
  const value = sum((r) => n[r]! * c.byRow[r]!) / N;
  if (N < 2 || c.rows.some((r) => sd[r] == null && n[r]! > 1)) return { value };
  const ss = sum((r) => (n[r]! - 1) * (sd[r] ?? 0) ** 2 + n[r]! * (c.byRow[r]! - value) ** 2);
  const pooled = { ...c, spread: { sd: [Math.sqrt(ss / (N - 1))], n: [N] } };
  return { value, error: spreadError(pooled, 0, kind) ?? undefined };
}

/** A line with its value and the half-height of its band (`error`) as its data set gives them
 *  now; as typed without one; undefined when its data set is gone or holds no number. */
export function readRefLine(line: RefLine, nodes: Record<string, ProjectNode>): RefLine | undefined {
  if (!line.from) return line;
  const { table, set } = line.from;
  const data = nodes[table]?.data;
  const found = data && readTable(data).sets.find((s) => s.name === set);
  if (!found?.columns.some((c) => c.values.length)) return undefined;
  const { value, error } = measure(found, line.band ?? "sd");
  return { ...line, value, error: line.band && error };
}

/** A line no longer taken from its data set, left where it was drawn, its band too. */
export function typedRefLine(line: RefLine, nodes: Record<string, ProjectNode>): RefLine {
  const { value, error } = readRefLine(line, nodes) ?? line;
  return { ...line, from: undefined, band: undefined, value: placed(value), error: error && placed(error) };
}
