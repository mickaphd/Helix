// Keys that tie cells, series, points and compared pairs of a table together.
// Reading the data itself is lib/dataset.ts.

/** Spreadsheet-style letter for a 0-based index: 0→A, 25→Z, 26→AA… */
export function columnLetter(index: number): string {
  let s = "";
  for (let n = index; n >= 0; n = Math.floor(n / 26) - 1) s = String.fromCharCode(65 + (n % 26)) + s;
  return s;
}

/** What `record`, keyed by columns' names, holds for one (any can be: "constructor" too). */
export const heldFor = <T>(record: Record<string, T> | undefined, name: string): T | undefined =>
  record && Object.hasOwn(record, name) ? record[name] : undefined;

/** Key of an excluded cell: full-grid coords (col 0 = row titles, never excluded). */
export function excludedKey(row: number, col: number): string {
  return `${row},${col}`;
}

/** Series identity key for a column name: the group prefix before ":" for a
 *  Grouped table's "A:Y1"-style sub-columns, or the name itself otherwise. This
 *  is what a graph's hand-picked series colors are keyed by. */
export function seriesKeyOf(name: string): string {
  const sep = name.indexOf(":");
  return sep >= 0 ? name.slice(0, sep) : name;
}

/** Identity key for one data point (one cell): its exact column name + 0-based row
 *  index. This is what a graph's points styled one by one (`points`) are keyed by —
 *  distinct from `seriesKeyOf`, which collapses a Grouped table's replicate
 *  sub-columns down to their shared group prefix. */
export function pointKeyOf(column: string, row: number): string {
  return `${column}#${row}`;
}

/** Splits a point's key back into its column name and row index. */
export function parsePointKey(key: string): { column: string; row: number } {
  const i = key.lastIndexOf("#");
  return { column: key.slice(0, i), row: Number(key.slice(i + 1)) };
}

/** Key of a compared pair of columns (a graph's significance brackets). NUL-joined, so
 *  any column name is safe in it. */
export const pairKey = (a: string, b: string) => `${a}\u0000${b}`;
/** The two column names of a `pairKey`. */
export const pairOf = (key: string) => key.split("\u0000") as [string, string];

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
