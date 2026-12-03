// The rows of a grouped table, as its graphs draw them: their labels or values, each
// group's center and error at each row, and where each group stands.
import type { GraphOptions } from "../../../store/types";
import { valuesAt, type Column, type DataSet } from "../../../lib/dataset";
import { parseCell } from "../../../lib/numeric";
import { centerOf, errorOf, jitter, sideBySide, spreadError } from "./traces";
import { pointKeyOf } from "../../../lib/columns";

// A grouped table stores `groups × replicates` sub-columns ("A:Y1", "A:Y2", "B:Y1", …);
// rows are the X categories and each group is a legend series (see `groupsOf`).

/** Number of data rows (X categories) — the last row (1-based) holding a number
 *  in any column, so the axis stops at the real data. */
export const rowCountOf = (columns: Column[]) => Math.max(0, ...columns.map((c) => (c.rows.at(-1) ?? -1) + 1));

/** The rows' labels on the category axis: each row's title, as in Prism, or its
 *  number when it has none. A repeated title stays a separate category. */
export function rowLabels(rows: number, titles: (string | null)[] = []): string[] {
  const seen = new Map<string, number>();
  return Array.from({ length: rows }, (_, i) => {
    const label = titles[i]?.trim() || String(i + 1);
    const repeat = seen.get(label) ?? 0;
    seen.set(label, repeat + 1);
    return label + "​".repeat(repeat); // an invisible mark keeps repeats apart
  });
}

/** Where each row stands on a numeric X axis: its title's number, when every row holding
 *  a value is titled by one (times, doses); a row without values, nowhere (null). */
export function rowValues(columns: Column[], titles: (string | null)[] = []): (number | null)[] | undefined {
  const held = new Set(columns.flatMap((c) => c.rows));
  const at = Array.from({ length: rowCountOf(columns) }, (_, r) => parseCell(titles[r] ?? null));
  return held.size && at.every((v, r) => v != null || !held.has(r)) ? at : undefined;
}

/** Per-row center (mean/median) and optional error (SD/SEM) for one group.
 *  `center[r]` is null where the group has no data in that row (leaves a gap);
 *  `error[r]` where it has a single value (no error bar, as in Prism). */
export function perRowStats(
  cols: Column[],
  rows: number,
  center: GraphOptions["center"],
  error: GraphOptions["error"],
): { center: (number | null)[]; error: (number | null)[] | null } {
  const c: (number | null)[] = [];
  const e: (number | null)[] | null = error === "none" ? null : [];
  for (let r = 0; r < rows; r++) {
    // A table of summaries' data set: the mean typed, its error from the SD and N.
    if (cols[0]?.spread) {
      c.push(cols[0].byRow[r] ?? null);
      if (e) e.push(c[r] == null ? null : spreadError(cols[0], r, error));
      continue;
    }
    const v = valuesAt(cols, r);
    if (v.length === 0) {
      c.push(null);
      if (e) e.push(null);
      continue;
    }
    c.push(centerOf(v, center));
    if (e) e.push(v.length < 2 ? null : errorOf(v, error));
  }
  return { center: c, error: e };
}

/** A data set as one column: on each row, the center (mean or median) of its values.
 *  A set of one column is that column. */
export function centerColumn({ name, columns }: DataSet, center: GraphOptions["center"]): Column {
  if (columns.length === 1 && columns[0].name === name) return columns[0];
  const byRow = perRowStats(columns, rowCountOf(columns), center, "none").center;
  const rows = byRow.flatMap((v, r) => (v == null ? [] : [r]));
  return {
    name,
    cells: byRow.map((v) => (v == null ? null : String(v))),
    byRow,
    values: rows.map((r) => byRow[r]!),
    rows,
  };
}

/** Horizontal offset of group `g` within a row's slot, so interleaved scatter
 *  points fan out per group across [-0.28, 0.28] (bars use Plotly's own barmode). */
export const groupOffset = (g: number, total: number) => (total <= 1 ? 0 : -0.28 + (0.56 * g) / (total - 1));

export interface SeparatedAxis {
  posOf: (group: number, row: number) => number;
  tickvals: number[];
  ticktext: string[];
  range: [number, number];
}

/** Category positions for the "Separated" arrangement: each group gets its own
 *  block of `rows` slots (with a 1-slot gap between blocks) instead of sharing
 *  a slot per row, so groups sit side by side rather than interleaved. Ticks
 *  repeat the row labels once per block. */
export function separatedPositions(groups: number, labels: string[]): SeparatedAxis {
  const gap = 1;
  const rows = labels.length;
  const blockWidth = rows + gap;
  const tickvals: number[] = [];
  const ticktext: string[] = [];
  for (let g = 0; g < groups; g++) {
    for (let r = 0; r < rows; r++) {
      tickvals.push(g * blockWidth + r);
      ticktext.push(labels[r]);
    }
  }
  return {
    posOf: (g, r) => g * blockWidth + r,
    tickvals,
    ticktext,
    range: [-0.5, groups * blockWidth - gap - 0.5],
  };
}

/** A grouped table's data set `gi` as Interleaved scatter draws its points: each value at
 *  its row's place (`at`, `place(r)`), spread across it (`x`: `sideBySide`), with its key,
 *  so a point keeps its place from one graph to another. */
export function groupPoints(set: DataSet, gi: number, rows: number, place: (r: number) => number) {
  const at: number[] = [];
  const x: number[] = [];
  const y: number[] = [];
  const keys: string[] = [];
  for (let r = 0; r < rows; r++) {
    const held = set.columns.flatMap((c, ci) => (c.byRow[r] == null ? [] : [{ c, ci, v: c.byRow[r]! }]));
    const across = sideBySide(
      held.map((h) => h.v),
      held.map((h) => jitter(gi, r * 10 + h.ci) * 0.4),
      0.06,
    );
    held.forEach(({ c, v }, i) => {
      at.push(place(r));
      x.push(place(r) + across[i]);
      y.push(v);
      keys.push(pointKeyOf(c.name, r));
    });
  }
  return { at, x, y, keys };
}
