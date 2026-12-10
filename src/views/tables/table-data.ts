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
import { seriesKeyOf } from "../../lib/columns";
import { isGrouped, leadOf } from "../../lib/dataset";

type Cell = string | null;

/** An inclusive, normalized block of cells. */
export interface Range {
  r0: number;
  c0: number;
  r1: number;
  c1: number;
}

/** Spreadsheet-style letter for a 0-based index: 0→A, 25→Z, 26→AA… */
function columnLetter(index: number): string {
  let s = "";
  for (let n = index; n >= 0; n = Math.floor(n / 26) - 1) s = String.fromCharCode(65 + (n % 26)) + s;
  return s;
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

/** A grouped table's sub-column names for each group key: "A:Y1", "A:Y2"…, or a table of
 *  summaries' "A:Mean", "A:SD", "A:N". */
const subColumns = (keys: string[], replicates: number, summary?: Summary) =>
  keys.flatMap((key) =>
    (summary ? summaryColumns(summary) : Array.from({ length: replicates }, (_, r) => `Y${r + 1}`)).map(
      (sub) => `${key}:${sub}`,
    ),
  );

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

// ── Cells ──────────────────────────────────────────────────────────────

/**
 * Writes `block` with its top-left corner at (r, c): typing (1×1) and pasting.
 * Adds rows as needed, and columns too unless the table is grouped (whose
 * columns come from its group structure). `type` names any new columns.
 */
export function writeBlock(data: TableData, r: number, c: number, cells: Cell[][], type: TableType): TableData {
  const block = cells.slice(0, Math.max(0, rowLimit(data, type) - r));
  const blockWidth = block.reduce((w, row) => Math.max(w, row.length), 0);
  const needCols = isGrouped(data) ? 0 : c + blockWidth - data.columns.length;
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
  return { ...data, columns, rows };
}

/** `block` turned over: its rows become columns and its columns rows (Paste Transposed). */
export function transposed(block: Cell[][]): Cell[][] {
  const width = block.reduce((w, row) => Math.max(w, row.length), 0);
  return Array.from({ length: width }, (_, j) => block.map((row) => row[j] ?? null));
}

/** How many of `block`'s columns, written from column `c`, a grouped table has no room
 *  for (its columns come from its groups: `writeBlock` adds none). */
export function columnsBeyond(data: TableData, c: number, block: Cell[][]): number {
  const width = block.reduce((w, row) => Math.max(w, row.length), 0);
  return isGrouped(data) ? Math.max(0, c + width - data.columns.length) : 0;
}

/** Sets every stored cell of `range` to `value` (null clears). */
export function fillRange(data: TableData, range: Range, value: Cell): TableData {
  const rows = data.rows.map((row, r) =>
    r < range.r0 || r > range.r1 ? row : row.map((cell, c) => (c >= range.c0 && c <= range.c1 ? value : cell)),
  );
  return { ...data, rows };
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

/** Moves `map[from]` to `map[to]` (widths are keyed by column name). */
function renameKey<T>(map: Record<string, T> | undefined, from: string, to: string): Record<string, T> | undefined {
  if (!map || map[from] === undefined) return map;
  const { [from]: value, ...rest } = map;
  return { ...rest, [to]: value };
}

/** Renames column `c`, carrying its width over. */
export function renameColumn(data: TableData, c: number, name: string): TableData {
  const old = data.columns[c];
  if (!name || name === old || data.columns.includes(name)) return data;
  return {
    ...data,
    columns: data.columns.map((n, i) => (i === c ? name : n)),
    widths: renameKey(data.widths, old, name),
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
  const to = (name: string) => renamed[name] ?? name;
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
      widths: data.widths && Object.fromEntries(Object.entries(data.widths).map(([n, w]) => [newName.get(n) ?? n, w])),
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
  const widths = data.widths && Object.fromEntries(Object.entries(data.widths).map(([n, w]) => [rename(n), w]));
  return {
    ...data,
    columns: data.columns.map(rename),
    widths,
  };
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
  const columns = [...data.columns.slice(0, lead), ...subColumns(keys, subs, data.summary)];
  const from = columns.map((name, c) => (c < lead ? c : data.columns.indexOf(name)));
  const to = (c: number) => (c < lead ? c : columns.indexOf(data.columns[c]));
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

/** Whether regrouping to these counts deletes a value (a group or sub-column beyond them holding one). */
export function regroupLoses(
  data: TableData,
  groups: number,
  replicates: number,
  type: "grouped" | "xy" = "grouped",
): boolean {
  const kept = new Set(regroupTable(data, groups, replicates, type).columns);
  return data.columns.some((name, c) => !kept.has(name) && data.rows.some((row) => row[c]));
}

/** Sets column `c`'s width, or (undefined) lets it fit its content again. */
export function setColumnWidth(data: TableData, c: number, width: number | undefined): TableData {
  const { [data.columns[c]]: _, ...widths } = data.widths ?? {};
  if (width !== undefined) widths[data.columns[c]] = Math.round(width);
  return { ...data, widths: Object.keys(widths).length ? widths : undefined };
}

/**
 * Where ⌘+arrow lands from (r, c), as in Excel: along the data, to the last filled
 * cell before a gap, or across a gap to the next filled cell — never past the
 * stored rows and columns.
 */
export function dataEdge(data: TableData, r: number, c: number, dr: number, dc: number): { r: number; c: number } {
  const filled = (r: number, c: number) => data.rows[r]?.[c] != null;
  const inside = (r: number, c: number) => r >= 0 && c >= 0 && r < data.rows.length && c < data.columns.length;
  if (!inside(r + dr, c + dc)) return { r, c };
  const alongData = filled(r, c) && filled(r + dr, c + dc);
  do {
    r += dr;
    c += dc;
  } while (inside(r + dr, c + dc) && (alongData ? filled(r + dr, c + dc) : !filled(r, c)));
  return { r, c };
}

// A number written with a decimal comma ("1,23"): R only understands ".". One that could be
// a thousands separator ("1,234") is taken as a decimal comma only in a table holding a
// certain one ("2,5", "0,125"): it is never turned into a value a thousand times smaller.
const COMMA_DECIMAL = /^-?\d+,\d+$/;
const THOUSANDS = /^-?[1-9]\d{0,2},\d{3}$/;

const commaCounts = new WeakMap<TableData, { count: number; sure: boolean }>();
/** The numbers of a table written with a decimal comma: how many (text to Helix), and
 *  whether one is certain; counted once per version of the table. */
function commasOf(data: TableData) {
  let found = commaCounts.get(data);
  if (!found) {
    found = { count: 0, sure: false };
    for (const row of data.rows)
      for (const cell of row)
        if (cell !== null && COMMA_DECIMAL.test(cell)) {
          found.count++;
          found.sure ||= !THOUSANDS.test(cell);
        }
    commaCounts.set(data, found);
  }
  return found;
}

/** How many of its cells hold a number written with a decimal comma ("1,5"). */
export const commaDecimals = (data: TableData) => {
  const { count, sure } = commasOf(data);
  return sure ? count : 0;
};

export function convertCommaDecimals(data: TableData): TableData {
  const fix = (cell: Cell) => (cell !== null && COMMA_DECIMAL.test(cell) ? cell.replace(",", ".") : cell);
  return commaDecimals(data) ? { ...data, rows: data.rows.map((row) => row.map(fix)) } : data;
}

// ── Clipboard ──────────────────────────────────────────────────────────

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
  return lines.join("\n");
}

/** Parses tab-separated text, including Excel's quoted cells (with tabs or line breaks inside). */
export function parseTSV(text: string): Cell[][] {
  const s = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
  const rows: Cell[][] = [];
  let row: Cell[] = [];
  let cell = "";
  let quoted = false;
  const endCell = () => {
    row.push(cell.trim() || null);
    cell = "";
  };
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (s[i + 1] === '"')
        cell += s[++i]; // "" is an escaped quote
      else quoted = false;
    } else if (ch === '"' && cell === "") {
      quoted = true;
    } else if (ch === "\t") {
      endCell();
    } else if (ch === "\n") {
      endCell();
      rows.push(row);
      row = [];
    } else {
      cell += ch;
    }
  }
  endCell();
  rows.push(row);
  return rows;
}
