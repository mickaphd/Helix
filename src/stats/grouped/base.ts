// Shared reading for Grouped-table tests. A column "A:Y1" belongs to group "A"
// (see `groupsOf`); the row is the table's other, implicit factor. Unlike the
// Column-table tests (one column = one independent group), these need every
// observation tagged by BOTH its group and its row.
import type { Column } from "../types";
import type { Factors } from "../../store/types";
import { groupsOf, valuesAt } from "../../lib/dataset";
import { seriesKeyOf } from "../../lib/columns";
import { identical, rVec } from "../column/base";
import { summaryAt } from "../column/summaries";

const rowCount = (columns: Column[]) => columns[0]?.byRow.length ?? 0;

/** A row's name in results: its title, as in Prism, or "Row n" when it has none. */
export const rowName = (titles: (string | null)[], r: number) => titles[r]?.trim() || `Row ${r + 1}`;

/** The rows where `columns` hold data, by the names results give them. */
export const dataRows = (columns: Column[], titles: (string | null)[]) =>
  titles.flatMap((_, r) => (columns.some((c) => c.byRow[r] != null) ? [rowName(titles, r)] : []));

/** A grouped table's two factors, headings: as the user named them, else "Groups" and "Rows". */
export const factorNames = (factors?: Factors) => ({
  groups: factors?.groups ?? "Groups",
  rows: factors?.rows ?? "Rows",
});

/** The factors inside a sentence: each, one of it and several ("each Time", "Treatment within";
 *  "each row", "groups within"). */
export const factorWords = (factors?: Factors) => ({
  groups: { one: factors?.groups ?? "group", many: factors?.groups ?? "groups" },
  rows: { one: factors?.rows ?? "row", many: factors?.rows ?? "rows" },
});

/** Every replicate observation, tagged by column-group and row position — the
 *  (Group × Row) shape a two-way ANOVA needs. */
export function flattenGrouped(columns: Column[]): { values: number[]; group: string[]; row: string[] } {
  const values: number[] = [];
  const group: string[] = [];
  const row: string[] = [];
  for (const g of groupsOf(columns)) {
    for (let r = 0; r < rowCount(columns); r++) {
      for (const v of valuesAt(g.columns, r)) {
        values.push(v);
        group.push(g.name);
        row.push(`R${r + 1}`);
      }
    }
  }
  return { values, group, row };
}

/** Each group's rows, each holding that row's own replicate values — what
 *  per-row comparisons (Multiple t tests) run against. */
export function groupRows(columns: Column[]): Map<string, number[][]> {
  return new Map(
    groupsOf(columns).map((g) => [g.name, Array.from({ length: rowCount(columns) }, (_, r) => valuesAt(g.columns, r))]),
  );
}

/** R: `st(x)`, a cell's values as the tests read a cell: `c(mean, variance, n)`. */
export const R_CELL = "st<-function(x)c(mean(x),var(x),length(x))";

/** A cell (a group at a row) as the tests read it: R's `c(mean, variance, n)` (`r`, after
 *  `R_CELL`), its n, and whether it has no scatter. */
export interface Cell {
  r: string;
  n: number;
  flat: boolean;
}

/** Each group's cells at each row (none where empty): of its values, or a table of
 *  summaries' mean, SD and N (else what one lacks). */
export function cellRows(columns: Column[], titles: (string | null)[] = []): Map<string, (Cell | null)[]> | string {
  if (!columns.some((c) => c.spread))
    return new Map(
      [...groupRows(columns)].map(([name, rows]) => [
        name,
        rows.map((v) => (v.length ? { r: `st(${rVec(v)})`, n: v.length, flat: v.length < 2 || identical(v) } : null)),
      ]),
    );
  const cells = new Map<string, (Cell | null)[]>();
  for (const c of columns.filter((c) => c.spread)) {
    const row: (Cell | null)[] = [];
    for (let r = 0; r < c.byRow.length; r++) {
      const s = summaryAt(c, r, `${c.name} (${rowName(titles, r)})`);
      if (typeof s === "string") return s;
      row.push(s ? { r: `c(${s.mean},${s.sd ** 2},${s.n})`, n: s.n, flat: s.sd === 0 } : null);
    }
    cells.set(c.name, row);
  }
  return cells;
}

/** Two groups' rows, paired by replicate column position (the i-th column of
 *  group A with the i-th column of group B) — what a paired per-row test needs,
 *  unlike `groupRows` (which filters each row's blanks independently per group,
 *  losing column identity). `undefined` unless the table has exactly 2 groups. */
export function pairedGroupRows(
  columns: Column[],
): { name1: string; name2: string; rowsA: number[][]; rowsB: number[][] } | undefined {
  const groups = groupsOf(columns);
  if (groups.length !== 2) return undefined;
  const [a, b] = groups;
  const n = Math.min(a.columns.length, b.columns.length);
  const rowsA: number[][] = [];
  const rowsB: number[][] = [];
  for (let r = 0; r < rowCount(columns); r++) {
    rowsA.push([]);
    rowsB.push([]);
    for (let k = 0; k < n; k++) {
      const va = a.columns[k].byRow[r];
      const vb = b.columns[k].byRow[r];
      if (va != null && vb != null) {
        rowsA[r].push(va);
        rowsB[r].push(vb);
      }
    }
  }
  return { name1: a.name, name2: b.name, rowsA, rowsB };
}

/** The subjects of a repeated-measures (row-matched) two-way ANOVA: each replicate
 *  column is one subject, measured at every row within its group. Those missing a row are
 *  left out whole (`dropped` counts them), as the Friedman test leaves out incomplete rows.
 *  Only the rows holding a value count: an empty row is no row of the design. */
export function completeSubjects(columns: Column[]): { subjects: Column[]; rows: number[]; dropped: number } {
  const rows = Array.from({ length: rowCount(columns) }, (_, r) => r).filter((r) =>
    columns.some((c) => c.byRow[r] != null),
  );
  const all = groupsOf(columns).flatMap((g) => g.columns);
  const subjects = all.filter((c) => rows.every((r) => c.byRow[r] != null));
  return { subjects, rows, dropped: all.length - subjects.length };
}

/** Flattened (Group × Row × Subject) observations of the complete subjects, subject by
 *  subject, rows in order. */
export function flattenRepeated(columns: Column[]): {
  values: number[];
  group: string[];
  row: string[];
  subject: string[];
  dropped: number;
} {
  const { subjects, rows, dropped } = completeSubjects(columns);
  const values: number[] = [];
  const group: string[] = [];
  const row: string[] = [];
  const subject: string[] = [];
  for (const col of subjects) {
    const g = seriesKeyOf(col.name);
    rows.forEach((r) => {
      values.push(col.byRow[r]!);
      group.push(g);
      row.push(`R${r + 1}`);
      subject.push(`${g}:${col.name}`);
    });
  }
  return { values, group, row, subject, dropped };
}
