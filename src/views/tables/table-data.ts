// Pure operations on a table's data. Every edit — typing, pasting, inserting,
// renaming, excluding — returns a new TableData, which makes undo a matter of
// keeping the previous value. Column 0 holds the row titles; data columns start
// at 1 (an XY table's X is column 1).
//
// Only rows and columns that were written are stored; the grid shows empty
// ones beyond them, and writing there extends the table.
//
// Excluded cells ("row,col" keys) follow the cells around: structural edits remap
// them so they stay attached to their values. (Graphs follow on their own: see
// store/references.ts.)
import type { Summary, TableData, TableType } from "../../store/types";
import { columnLetter, heldFor, seriesKeyOf } from "../../lib/columns";
import { isGrouped, leadOf } from "../../lib/dataset";
import { parseCell } from "../../lib/numeric";

type Cell = string | null;

/** An inclusive, normalized block of cells. */
export interface Range {
  r0: number;
  c0: number;
  r1: number;
  c1: number;
}

/** Default name of the `i`-th data column (0-based) for a table type. */
function columnLabel(type: TableType, i: number): string {
  if (type === "xy") return i === 0 ? "X" : `Y${i}`;
  if (type === "survival") return i === 0 ? "Time" : `Group ${columnLetter(i - 1)}`;
  if (type === "multiple") return `Var ${i + 1}`;
  if (type === "contingency") return `Outcome ${columnLetter(i)}`;
  return columnLetter(i);
}

/** The default names of the next `count` columns after `columns` (the Title column
 *  first), each named for its place ("D" for the 4th, as a grouped table's groups are),
 *  or the next one free when that is taken: a renamed column never frees its name for a
 *  new one. A table with an X (its 1st data column, whatever its name) gets Y names after it. */
export function freshColumnNames(columns: string[], type: TableType, count: number): string[] {
  const taken = new Set(columns);
  const names: string[] = [];
  for (let i = columns.length - 1; names.length < count; i++) {
    const name = columnLabel(type, i);
    if (!taken.has(name)) names.push(name);
  }
  return names;
}

const emptyRows = (count: number, width: number): Cell[][] =>
  Array.from({ length: count }, () => Array<Cell>(width).fill(null));

/** A new table: the Title column, then `count` data columns named for `type`. */
export function newTable(type: TableType, count: number): TableData {
  return { columns: ["Title", ...freshColumnNames(["Title"], type, count)], rows: [] };
}

/** The sub-columns of a data set of summaries, in their order. */
export const summaryColumns = (summary: Summary) => ["Mean", summary === "sd" ? "SD" : "SEM", "N"];

/** A grouped table's sub-column names for each group key: "A:Y1", "A:Y2"…, `names` first
 *  (its sub-columns renamed), or a table of summaries' "A:Mean", "A:SD", "A:N". */
const subColumns = (keys: string[], replicates: number, summary?: Summary, names: string[] = []) => {
  const subs = summary ? summaryColumns(summary) : names.slice(0, replicates);
  for (let i = subs.length + 1; subs.length < replicates; i++) if (!subs.includes(`Y${i}`)) subs.push(`Y${i}`);
  return keys.flatMap((key) => subs.map((sub) => `${key}:${sub}`));
};

/** The names of a grouped table's sub-columns, after their group's: its first group's,
 *  which every group shares ("Y1", or a name given). */
export const subColumnNames = (data: TableData, lead = leadOf(data)) => {
  const first = data.columns[lead];
  if (first === undefined) return [];
  const key = seriesKeyOf(first);
  return data.columns.slice(lead).flatMap((n) => (seriesKeyOf(n) === key ? [n.slice(key.length + 1)] : []));
};

/** Renames sub-column `i` of every group of a grouped table (Y1 of A, B…). Refused (the
 *  same data) empty, holding ":" (which parts a group from its sub-column), or named as
 *  another; `renamed` says each column's new name. */
export function renameSubColumn(data: TableData, i: number, name: string) {
  const names = subColumnNames(data);
  if (data.summary || !name || name === names[i] || name.includes(":") || names.includes(name)) {
    return { data, renamed: {} };
  }
  const renamed: Record<string, string> = {};
  const columns = data.columns.map((n, c) => {
    if (c < leadOf(data) || n.slice(seriesKeyOf(n).length + 1) !== names[i]) return n;
    return (renamed[n] = `${seriesKeyOf(n)}:${name}`);
  });
  return { data: { ...data, columns, widths: renamedWidths(data.widths, (n) => heldFor(renamed, n) ?? n) }, renamed };
}

/** A new table of `groups` groups of sub-columns after `lead` (the Title, and an XY table's
 *  X): `replicates` each, or a table of summaries' three. */
export function newGroupedTable(groups: number, replicates: number, lead = ["Title"], summary?: Summary): TableData {
  const keys = Array.from({ length: groups }, (_, g) => columnLetter(g));
  return {
    columns: [...lead, ...subColumns(keys, replicates, summary)],
    rows: [],
    groups,
    replicates,
    ...(summary && { summary }),
  };
}

/** How many rows a table holds at most: a Column table of summaries, one (each data set's
 *  Mean, SD and N); others, any number. */
export const rowLimit = (data: TableData, type: TableType) => (type === "column" && data.summary ? 1 : Infinity);

// ── Annotation remapping ───────────────────────────────────────────────

/** Moves excluded cells through `fn` (null drops a cell). */
function remapExcluded(data: TableData, fn: (r: number, c: number) => [number, number] | null): string[] | undefined {
  const out: string[] = [];
  for (const key of data.excluded ?? []) {
    const [r, c] = key.split(",").map(Number);
    const moved = fn(r, c);
    if (moved) out.push(`${moved[0]},${moved[1]}`);
  }
  return out.length ? out : undefined;
}

/** `data` with `rows` typed over its own. An exclusion is its value's: a value corrected
 *  stays excluded, a cell cleared forgets it, so what is typed there next counts. */
function withRows(data: TableData, rows: Cell[][]): TableData {
  if (!data.excluded) return { ...data, rows };
  const holds = (of: Cell[][], r: number, c: number) => of[r]?.[c] != null;
  const kept = remapExcluded(data, (r, c) => (holds(data.rows, r, c) && holds(rows, r, c) ? [r, c] : null));
  // None gone: the same list, which redraws no row.
  return { ...data, rows, excluded: kept?.length === data.excluded.length ? data.excluded : kept };
}

// ── Cells ──────────────────────────────────────────────────────────────

/** How many columns a block of cells is wide. */
const widthOf = (block: Cell[][]) => block.reduce((w, row) => Math.max(w, row.length), 0);

/**
 * Writes `block` with its top-left corner at (r, c): typing (1×1) and pasting.
 * Adds rows as needed, and columns too unless the table is grouped (whose
 * columns come from its group structure). `type` names any new columns;
 * `excluded`: the block's values to exclude, as "row,col" in it.
 */
export function writeBlock(
  data: TableData,
  r: number,
  c: number,
  cells: Cell[][],
  type: TableType,
  excluded: string[] = [],
): TableData {
  const block = cells.slice(0, Math.max(0, rowLimit(data, type) - r));
  const needCols = isGrouped(data) ? 0 : c + widthOf(block) - data.columns.length;
  const columns = needCols > 0 ? [...data.columns, ...freshColumnNames(data.columns, type, needCols)] : data.columns;
  const width = columns.length;
  const height = Math.max(data.rows.length, r + block.length);
  const rows = Array.from({ length: height }, (_, i) => {
    const src = data.rows[i];
    const line = block[i - r];
    if (!line && (!src || src.length === width)) return src ?? Array<Cell>(width).fill(null);
    const row = [...(src ?? []), ...Array<Cell>(width - (src?.length ?? 0)).fill(null)];
    line?.forEach((value, j) => {
      if (c + j < width) row[c + j] = value === "" ? null : value;
    });
    return row;
  });
  const written = { ...withRows(data, rows), columns };
  const more = excluded.flatMap((key) => {
    const [i, j] = key.split(",").map(Number);
    return c + j > 0 && rows[r + i]?.[c + j] != null ? [`${r + i},${c + j}`] : [];
  });
  return more.length ? { ...written, excluded: [...new Set([...(written.excluded ?? []), ...more])] } : written;
}

/** `block` turned over: its rows become columns and its columns rows (Paste Transposed). */
export function transposed(block: Cell[][]): Cell[][] {
  return Array.from({ length: widthOf(block) }, (_, j) => block.map((row) => row[j] ?? null));
}

/** How many of `block`'s columns, written from column `c`, a grouped table has no room
 *  for (its columns come from its groups: `writeBlock` adds none). */
export function columnsBeyond(data: TableData, c: number, block: Cell[][]): number {
  return isGrouped(data) ? Math.max(0, c + widthOf(block) - data.columns.length) : 0;
}

/** Sets every stored cell of `range` to `value` (null clears). */
export function fillRange(data: TableData, range: Range, value: Cell): TableData {
  const rows = data.rows.map((row, r) =>
    r < range.r0 || r > range.r1 ? row : row.map((cell, c) => (c >= range.c0 && c <= range.c1 ? value : cell)),
  );
  return withRows(data, rows);
}

/** Data cells (column ≥ 1) of `range` that hold a value, as "row,col" keys. */
function valueKeys(data: TableData, range: Range): string[] {
  const keys: string[] = [];
  for (let r = range.r0; r <= Math.min(range.r1, data.rows.length - 1); r++) {
    for (let c = Math.max(1, range.c0); c <= Math.min(range.c1, data.columns.length - 1); c++) {
      if (data.rows[r][c] != null) keys.push(`${r},${c}`);
    }
  }
  return keys;
}

export function isRangeExcluded(data: TableData, range: Range): boolean {
  const excluded = new Set(data.excluded);
  const keys = valueKeys(data, range);
  return keys.length > 0 && keys.every((k) => excluded.has(k));
}

/** Prism's ⌘E: excludes the range's values, or includes them back if all are excluded. */
export function toggleExcluded(data: TableData, range: Range): TableData {
  const keys = valueKeys(data, range);
  const excluded = new Set(data.excluded);
  const include = isRangeExcluded(data, range);
  for (const k of keys) {
    if (include) excluded.delete(k);
    else excluded.add(k);
  }
  return { ...data, excluded: excluded.size ? [...excluded] : undefined };
}

// ── Rows and columns ───────────────────────────────────────────────────

/** Where each row goes when `count` rows are inserted before row `at`. */
export const rowsInserted = (at: number, count: number) => (r: number) => (r >= at ? r + count : r);
/** Where each row goes when `count` rows are deleted from row `at` (null: deleted). */
export const rowsDeleted = (at: number, count: number) => (r: number) =>
  r < at ? r : r >= at + count ? r - count : null;

export function insertRows(data: TableData, at: number, count: number): TableData {
  if (at >= data.rows.length) return data; // the grid already shows empty rows there
  const rows = [...data.rows.slice(0, at), ...emptyRows(count, data.columns.length), ...data.rows.slice(at)];
  const shift = rowsInserted(at, count);
  return { ...data, rows, excluded: remapExcluded(data, (r, c) => [shift(r), c]) };
}

export function deleteRows(data: TableData, at: number, count: number): TableData {
  const rows = data.rows.filter((_, r) => r < at || r >= at + count);
  const shift = rowsDeleted(at, count);
  return {
    ...data,
    rows,
    excluded: remapExcluded(data, (r, c) => (shift(r) === null ? null : [shift(r)!, c])),
  };
}

/** Inserts `count` columns before column `at` (≥ 1), named for `type`. */
export function insertColumns(data: TableData, at: number, count: number, type: TableType): TableData {
  const columns = [...data.columns];
  columns.splice(at, 0, ...freshColumnNames(data.columns, type, count));
  const rows = data.rows.map((row) => {
    const next = [...row];
    next.splice(at, 0, ...Array<Cell>(count).fill(null));
    return next;
  });
  return { ...data, columns, rows, excluded: remapExcluded(data, (r, c) => [r, c >= at ? c + count : c]) };
}

/** The widths of `columns` alone: a column gone takes its width with it. */
function widthsOf(widths: TableData["widths"], columns: string[]): TableData["widths"] {
  const kept = widths && Object.entries(widths).filter(([name]) => columns.includes(name));
  return kept?.length ? Object.fromEntries(kept) : undefined;
}

/** Deletes `count` columns from column `at` (≥ 1); at least one data column remains. */
export function deleteColumns(data: TableData, at: number, count: number): TableData {
  const n = Math.min(count, data.columns.length - 2);
  if (n <= 0) return data;
  const keep = (_: unknown, c: number) => c < at || c >= at + n;
  const columns = data.columns.filter(keep);
  return {
    ...data,
    columns,
    rows: data.rows.map((row) => row.filter(keep)),
    excluded: remapExcluded(data, (r, c) => (c < at ? [r, c] : c >= at + n ? [r, c - n] : null)),
    widths: widthsOf(data.widths, columns),
  };
}

/** The widths, each under its column's new name. */
const renamedWidths = (widths: TableData["widths"], to: (name: string) => string) =>
  widths && Object.fromEntries(Object.entries(widths).map(([name, w]) => [to(name), w]));

/** Renames column `c`, carrying its width over. */
export function renameColumn(data: TableData, c: number, name: string): TableData {
  const old = data.columns[c];
  if (!name || name === old || data.columns.includes(name)) return data;
  return {
    ...data,
    columns: data.columns.map((n, i) => (i === c ? name : n)),
    widths: renamedWidths(data.widths, (n) => (n === old ? name : n)),
  };
}

/** Names pasted onto the columns (Paste Column Names): a copied row or column of `text`,
 *  given in order from column `from` rightwards, one per column (on a grouped table, per
 *  group after its lead columns); an empty one keeps its column's name. Columns are added
 *  for names beyond the last, except on a grouped table, whose groups come from its Groups
 *  panel (`unplaced`). Refused (`problem`, said) where two columns would share a name, or a
 *  group's would hold ":" (which parts a group from its sub-column, "A:Y1"). */
export function pasteNames(
  data: TableData,
  type: TableType,
  from: number,
  text: string,
): { data: TableData; renamed: Record<string, string>; unplaced: number } | { problem: string } {
  const block = parseTSV(text);
  const names = block.length === 1 ? block[0] : block.map((row) => row[0] ?? null);
  // What each name goes to: a column, or a grouped table's group (its key, as "A").
  const grouped = isGrouped(data);
  const lead = grouped ? leadOf(data) : data.columns.length;
  const slots = [...data.columns.slice(0, lead), ...new Set(data.columns.slice(lead).map(seriesKeyOf))];
  const start = from < lead ? from : slots.indexOf(seriesKeyOf(data.columns[from]), lead);
  const room = grouped ? slots.length - start : names.length;
  const given = [...slots];
  names.slice(0, room).forEach((name, i) => (given[start + i] = name ?? given[start + i]));
  const fresh = freshColumnNames(data.columns, type, given.length - slots.length);
  const final = given.map((name, i) => name ?? fresh[i - slots.length]);
  // Lead columns and groups are named apart ("X" and the group "X" make "X" and "X:Y1").
  for (const part of [final.slice(0, lead), final.slice(lead)]) {
    const clash = part.find((name, i) => part.indexOf(name) !== i);
    if (clash !== undefined) return { problem: `Two columns would both be named “${clash}”.` };
  }
  const colon = grouped && final.slice(lead).find((name) => name.includes(":"));
  if (colon) return { problem: `A group's name can't hold “:”, as “${colon}” does.` };
  const renamed = Object.fromEntries(slots.flatMap((old, i) => (final[i] === old ? [] : [[old, final[i]]])));
  const unplaced = Math.max(0, names.length - room);
  if (!Object.keys(renamed).length && final.length === slots.length) return { data, renamed, unplaced };
  const to = (name: string) => heldFor(renamed, name) ?? name;
  const columns = [
    ...data.columns.map((n, c) => (c < lead ? to(n) : to(seriesKeyOf(n)) + n.slice(n.indexOf(":")))),
    ...final.slice(slots.length),
  ];
  const newName = new Map(data.columns.map((n, c) => [n, columns[c]]));
  return {
    data: {
      ...data,
      columns,
      // Added columns start empty.
      rows:
        columns.length > data.columns.length
          ? data.rows.map((row) => [...row, ...Array<Cell>(Math.max(0, columns.length - row.length)).fill(null)])
          : data.rows,
      widths: renamedWidths(data.widths, (n) => newName.get(n) ?? n),
    },
    renamed,
    unplaced,
  };
}

/** Renames a group of a grouped table: its shared prefix across all its sub-columns. */
export function renameGroup(data: TableData, oldKey: string, newKey: string): TableData {
  if (!newKey || newKey === oldKey || newKey.includes(":") || data.columns.some((n) => seriesKeyOf(n) === newKey)) {
    return data;
  }
  const rename = (n: string) => (seriesKeyOf(n) === oldKey && n.includes(":") ? newKey + n.slice(n.indexOf(":")) : n);
  return { ...data, columns: data.columns.map(rename), widths: renamedWidths(data.widths, rename) };
}

/** Changes how many groups and sub-columns a grouped table has. Every value stays
 *  in its group and sub-column (with its exclusion); groups keep their
 *  names; only groups or sub-columns beyond the new counts are dropped. */
export function regroupTable(
  data: TableData,
  groups: number,
  replicates: number,
  type: "grouped" | "xy" = "grouped",
): TableData {
  // An XY table's X stays before its data sets; a table of summaries' have their three.
  const lead = type === "xy" ? 2 : 1;
  const subs = data.summary ? 3 : replicates;
  const keys = [...new Set(data.columns.slice(lead).map(seriesKeyOf))].slice(0, groups);
  // A new group takes the letter of its place (C for the third), or the next free one.
  for (let i = keys.length; keys.length < groups; i++) if (!keys.includes(columnLetter(i))) keys.push(columnLetter(i));
  const columns = [...data.columns.slice(0, lead), ...subColumns(keys, subs, data.summary, subColumnNames(data, lead))];
  // Each value stays in its group, at its place in it (whatever its sub-column's name); a
  // summary in its own sub-column (a file's may miss one: Mean, then N).
  const place = (cols: string[]) => {
    const seen = new Map<string, number>();
    return cols.map((n, c) => {
      if (c < lead || data.summary) return c < lead ? `${c}` : n;
      const key = seriesKeyOf(n);
      seen.set(key, (seen.get(key) ?? -1) + 1);
      return `${key}\u0000${seen.get(key)}`;
    });
  };
  const was = place(data.columns);
  const now = place(columns);
  const from = now.map((p) => was.indexOf(p));
  const to = (c: number) => now.indexOf(was[c]);
  return {
    ...data,
    columns,
    rows: data.rows.map((row) => from.map((c) => (c < 0 ? null : (row[c] ?? null)))),
    groups,
    replicates: subs,
    excluded: remapExcluded(data, (r, c) => (to(c) < 0 ? null : [r, to(c)])),
    widths: widthsOf(data.widths, columns),
  };
}

/** Sets how many replicates each Y data set of an XY table holds: one column each, named
 *  for its data set, or (2 and more) sub-columns "A:Y1", "A:Y2"… under its name. Every
 *  value stays in its data set (the first replicate is the single column). A column still
 *  named as a new one is ("Y2", the second) takes the letter of its place, as a grouped
 *  table's groups do ("B"); a ":" in a name, which would split it, becomes "-" (`renamed`). */
export function replicateXY(data: TableData, replicates: number): { data: TableData; renamed: Record<string, string> } {
  const renamed: Record<string, string> = {};
  if (isGrouped(data)) {
    if (replicates > 1) return { data: regroupTable(data, data.groups!, replicates, "xy"), renamed };
    const one = regroupTable(data, data.groups!, 1, "xy");
    const columns = one.columns.map((n, c) => (c < 2 ? n : seriesKeyOf(n)));
    // Its first sub-column, whatever its name, becomes the data set's (for its points' styles).
    one.columns.forEach((n, c) => c >= 2 && (renamed[n] = columns[c]));
    return {
      data: { ...one, columns, groups: undefined, replicates: undefined, widths: widthsOf(one.widths, columns) },
      renamed,
    };
  }
  if (replicates < 2) return { data, renamed };
  const ys = data.columns.slice(2);
  const names: string[] = [];
  ys.forEach((n, i) => {
    let name = n === columnLabel("xy", i + 1) ? columnLetter(i) : n.replaceAll(":", "-");
    for (let k = i; names.includes(name) || ys.slice(i + 1).includes(name); k++) name = columnLetter(k + 1);
    if (name !== n) renamed[n] = name;
    names.push(name);
  });
  const single = {
    ...data,
    columns: [...data.columns.slice(0, 2), ...subColumns(names, 1)],
    groups: names.length,
    replicates: 1,
  };
  return { data: regroupTable(single, names.length, replicates, "xy"), renamed };
}

/** How many values a table holds: fewer once regrouped, and some would be deleted. */
export const valuesIn = (data: TableData) => data.rows.reduce((n, row) => n + row.slice(1).filter((c) => c).length, 0);

/** Sets the width of columns `cs`, each the one `widthOf` gives it. */
export function setColumnWidths(data: TableData, cs: number[], widthOf: (c: number) => number): TableData {
  return {
    ...data,
    widths: { ...data.widths, ...Object.fromEntries(cs.map((c) => [data.columns[c], Math.round(widthOf(c))])) },
  };
}

/**
 * Where ⌘+arrow lands from (r, c), as in Excel: along the data, to the last filled
 * cell before a gap, or across a gap to the next filled cell — never further than the
 * stored rows and columns.
 */
export function dataEdge(data: TableData, r: number, c: number, dr: number, dc: number): { r: number; c: number } {
  const filled = (r: number, c: number) => data.rows[r]?.[c] != null;
  // From an empty cell beyond the data, the way back to it is open.
  const inside = (r: number, c: number) =>
    r >= 0 && c >= 0 && (dr <= 0 || r < data.rows.length) && (dc <= 0 || c < data.columns.length);
  if (!inside(r + dr, c + dc)) return { r, c };
  const alongData = filled(r, c) && filled(r + dr, c + dc);
  do {
    r += dr;
    c += dc;
  } while (inside(r + dr, c + dc) && (alongData ? filled(r + dr, c + dc) : !filled(r, c)));
  return { r, c };
}

/** The lines of `b` put in `a` before its last ones (none, taken out: the one now there), if any. */
function spliced(a: unknown[], b: unknown[]): [number, number] | null {
  if (a.length === b.length || a.at(-1) !== b.at(-1)) return null;
  const from = b.findIndex((line, i) => line !== a[i]);
  let end = 1;
  while (end < Math.min(a.length, b.length) - from && a.at(-1 - end) === b.at(-1 - end)) end++;
  return from < 0 ? null : [from, Math.max(from, b.length - end - 1)];
}

/** The cells changed from `a` to `b`, if any, for Undo to show: rows or columns put in or taken
 *  out are whole, as is a column renamed. */
export function changedRange(a: TableData, b: TableData): Range | null {
  const cols = spliced(a.columns, b.columns);
  if (cols) return { r0: 0, r1: Infinity, c0: cols[0], c1: cols[1] };
  const rows = spliced(a.rows, b.rows);
  if (rows) return { r0: rows[0], r1: rows[1], c0: 0, c1: Infinity };
  const g: Range = { r0: Infinity, r1: -1, c0: Infinity, c1: -1 };
  const add = (r0: number, c: number, r1 = r0) => {
    g.r0 = Math.min(g.r0, r0);
    g.r1 = Math.max(g.r1, r1);
    g.c0 = Math.min(g.c0, c);
    g.c1 = Math.max(g.c1, c);
  };
  const width = Math.max(a.columns.length, b.columns.length);
  for (let c = 0; c < width; c++) if (a.columns[c] !== b.columns[c]) add(0, c, Infinity);
  for (let r = 0; r < Math.max(a.rows.length, b.rows.length); r++) {
    if (a.rows[r] === b.rows[r]) continue;
    for (let c = 0; c < width; c++) if ((a.rows[r]?.[c] ?? null) !== (b.rows[r]?.[c] ?? null)) add(r, c);
  }
  const [was, now] = [new Set(a.excluded), new Set(b.excluded)];
  for (const key of new Set([...was, ...now])) {
    if (was.has(key) === now.has(key)) continue;
    const [r, c] = key.split(",").map(Number);
    add(r, c);
  }
  return g.r1 < 0 ? null : g;
}

// A number written with separators R doesn't read: a decimal comma ("1,5"), thousands
// separators ("11,316,000.0", "1.234.567,5", "12 500", "12'500": copied from Excel as shown), a
// typographic minus ("−5"), text to Helix until converted. Certain ones decide the others:
// "1,234" (a thousand and more, or one and a bit) is a thousand only in a table holding certain
// thousands, one and a bit only in a table holding certain decimal commas, else left as it is:
// never a value a thousand times off. So is "2.500", a number already, in a table whose
// thousands are certainly points (none of its points a decimal's, as "0.125").
const COMMA_DECIMAL = /^[+-]?\d+,\d+$/;
const EITHER = /^[+-]?[1-9]\d{0,2},\d{3}$/;
const THOUSANDS = /^[+-]?\d{1,3}(,\d{3}){2,}$|^[+-]?\d{1,3}(,\d{3})+\.\d*$/;
const POINT_THOUSAND = /^[+-]?[1-9]\d{0,2}\.\d{3}$/;
const EUROPEAN = /^[+-]?\d{1,3}(\.\d{3}){2,}$|^[+-]?\d{1,3}(\.\d{3})+,\d+$/;
const SPACED = /^[+-]?\d{1,3}([ \u00a0\u2009\u202f'’]\d{3})+([.,]\d*)?$/;

/** A cell with a plain minus, and no space or apostrophe between its thousands. */
function bare(cell: string): string {
  const s = cell.trim().replace(/^[−–](?=[\d.])/, "-");
  return SPACED.test(s) ? s.replace(/[^\d.,+-]/g, "") : s;
}

/** A cell as a plain number ("11316000.0", "1.5"), or null when it is none of these; `comma`:
 *  what a "1,234" is in its table (true a decimal comma, false thousands, undefined unknown),
 *  `points`: whether its thousands are points. */
function plain(cell: string, comma: boolean | undefined, points: boolean): string | null {
  const s = bare(cell);
  if (points && POINT_THOUSAND.test(s)) return s.replace(".", "");
  if (THOUSANDS.test(s)) return s.replaceAll(",", "");
  if (EUROPEAN.test(s)) return s.replaceAll(".", "").replace(",", ".");
  if (EITHER.test(s)) return comma === undefined ? null : comma ? s.replace(",", ".") : s.replace(",", "");
  if (COMMA_DECIMAL.test(s)) return s.replace(",", ".");
  return s !== cell.trim() && parseCell(s) !== null ? s : null;
}

// The few cells that can say so (a comma, two points, a space…), row by row: an edit leaves the
// other rows as they are, so only those it wrote are read again.
const MARK = /,|\..*\.|^\s*[−–]|\d[ \u00a0\u2009\u202f'’]\d/;
const markedCells = new WeakMap<Cell[], string[]>();
function markedIn(row: Cell[]): string[] {
  let marked = markedCells.get(row);
  if (!marked) {
    marked = row.flatMap((c) => (c !== null && MARK.test(c) ? [c] : []));
    markedCells.set(row, marked);
  }
  return marked;
}

const separatorCounts = new WeakMap<TableData, { count: number; comma: boolean | undefined; points: boolean }>();
/** The numbers of a table written with separators: how many can be converted, and what a
 *  "1,234" is in it; counted once per version of the table. */
function separatorsOf(data: TableData) {
  let found = separatorCounts.get(data);
  if (!found) {
    const marked = data.rows.flatMap(markedIn);
    const texts = marked.map(bare);
    const thousands = texts.some((c) => THOUSANDS.test(c));
    const european = texts.some((c) => EUROPEAN.test(c));
    const commas = european || texts.some((c) => COMMA_DECIMAL.test(c) && !EITHER.test(c));
    const comma = thousands === commas ? undefined : commas;
    const cells = european ? data.rows.flat() : marked;
    const decimal = (c: Cell) => c?.includes(".") && parseCell(c) !== null && !POINT_THOUSAND.test(c.trim());
    const points = european && !thousands && !cells.some(decimal);
    const count = cells.filter((c) => c !== null && plain(c, comma, points) !== null).length;
    found = { count, comma, points };
    separatorCounts.set(data, found);
  }
  return found;
}

/** How many of its cells hold a number written with separators ("1,5", "11,316,000.0"). */
export const separatedNumbers = (data: TableData) => separatorsOf(data).count;

/** The table with its numbers written with separators made plain numbers. */
export function convertSeparators(data: TableData): TableData {
  const { count, comma, points } = separatorsOf(data);
  const fix = (cell: Cell) => (cell === null ? cell : (plain(cell, comma, points) ?? cell));
  return count ? { ...data, rows: data.rows.map((row) => row.map(fix)) } : data;
}

// ── Clipboard ──────────────────────────────────────────────────────────

/** Where the excluded values of `range` are in it, as "row,col" (its copy keeps them so). */
export const excludedIn = (data: TableData, range: Range) =>
  valueKeys(data, range).flatMap((key) => {
    const [r, c] = key.split(",").map(Number);
    return data.excluded?.includes(key) ? [`${r - range.r0},${c - range.c0}`] : [];
  });

/** Stored cells of `range` as tab-separated text, the format Excel and Numbers exchange. */
export function toTSV(data: TableData, range: Range): string {
  const lines: string[] = [];
  for (let r = range.r0; r <= Math.min(range.r1, data.rows.length - 1); r++) {
    const cells: string[] = [];
    for (let c = range.c0; c <= Math.min(range.c1, data.columns.length - 1); c++) {
      const v = data.rows[r]?.[c] ?? "";
      cells.push(/[\t\n"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    }
    lines.push(cells.join("\t"));
  }
  // A last row empty is a row still: its line ends too.
  return lines.join("\n") + (lines.length > 1 && !lines.at(-1) ? "\n" : "");
}

// A cell and what ends it: quoted as Excel does (a quote never closed is the text's own), or bare.
const TSV_CELL = /(?:"([^"]*(?:""[^"]*)*)"|([^\t\n]*))(\t|\n|$)/y;

/** Parses tab-separated text, including Excel's quoted cells (with tabs or line breaks inside). */
export function parseTSV(text: string): Cell[][] {
  const s = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
  const rows: Cell[][] = [[]];
  TSV_CELL.lastIndex = 0;
  for (;;) {
    const [, quoted, plain, end] = TSV_CELL.exec(s)!;
    rows.at(-1)!.push((quoted?.replaceAll('""', '"') ?? plain).trim() || null);
    if (!end) return rows;
    if (end === "\n") rows.push([]);
  }
}
