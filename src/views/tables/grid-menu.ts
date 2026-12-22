// The grid's right-click menu (a native macOS menu). What it offers depends
// on where the click landed: a cell, a row number, or a column header.
// Deleting rows or columns is only offered from their own header, so a stray
// right-click on a cell can't lose data.
import { hasXColumn, type TableData, type TableType } from "../../store/types";
import type { TableMove } from "../../store/references";
import type { MenuItems } from "../../native";
import { isGrouped, leadOf } from "../../lib/dataset";
import { pointKeyOf, seriesKeyOf } from "../../lib/columns";
import {
  convertSeparators,
  deleteColumns,
  deleteRows,
  separatedNumbers,
  insertColumns,
  insertRows,
  isRangeExcluded,
  rowsDeleted,
  rowLimit,
  rowsInserted,
  toggleExcluded,
  type Range,
} from "./table-data";

export type MenuZone = "cell" | "row" | "column";

/** The keys of the points the cells of `range` are, as the graphs key them: a value's cell
 *  its point, and its group's center on its row (`centerKey`); a row title's (or an XY
 *  table's X) the points of its row. */
export function pointKeysIn(data: TableData, type: TableType, range: Range): string[] {
  const lead = hasXColumn(type) ? 2 : 1;
  const grouped = isGrouped(data);
  const keys = new Set<string>();
  for (let r = range.r0; r <= range.r1; r++)
    data.columns.forEach((name, c) => {
      if (c >= lead && (range.c0 < lead || (c >= range.c0 && c <= range.c1))) {
        keys.add(pointKeyOf(name, r));
        if (grouped) keys.add(pointKeyOf(seriesKeyOf(name), r));
      }
    });
  return [...keys];
}

type Item = MenuItems[number];

const SEPARATOR = { item: "Separator" } as const;

const plural = (n: number, word: string) => (n > 1 ? `${n} ${word}s` : word);

interface MenuContext {
  data: TableData;
  type: TableType;
  zone: MenuZone;
  range: Range;
  /** Applies an edit, named for Undo. */
  update: (next: TableData, label: string, move?: TableMove) => void;
  /** Renames a column, a group, or (`sub`) a sub-column in every group. */
  rename: (column: number, sub?: boolean) => void;
  /** Pastes the clipboard's values turned over (rows ↔ columns) from the cell clicked;
   *  none when the clipboard holds no values. */
  pasteTransposed?: () => void;
  /** Names the columns from the clipboard's text, from this one rightwards. */
  pasteNames: (column: number) => void;
  /** Shows a grouped table's Groups panel. */
  showGroups: () => void;
  /** A table computed from another: copying alone. */
  locked?: boolean;
  /** The style of the selected cells' points in the table's graphs (a submenu). */
  pointStyle: Item;
}

export function gridMenu({
  data,
  type,
  zone,
  range,
  update,
  rename,
  pasteNames,
  pasteTransposed,
  showGroups,
  locked,
  pointStyle,
}: MenuContext): MenuItems {
  if (locked) return [{ item: "Copy" }];
  const grouped = isGrouped(data);
  const rows = range.r1 - range.r0 + 1;
  const cols = range.c1 - range.c0 + 1;
  // Row titles (and an X column) stay first: nothing is inserted before them or deletes them.
  const firstData = Math.max(hasXColumn(type) ? 2 : 1, range.c0);
  // Column actions need a stored column: the empty ones shown beyond have nothing to act on.
  const onCells = zone !== "row" && range.c0 < data.columns.length;
  const exclude = isRangeExcluded(data, range) ? "Include in Analysis" : "Exclude from Analysis";
  const items: Item[] = [
    { text: exclude, accelerator: "CmdOrCtrl+E", action: () => update(toggleExcluded(data, range), exclude) },
    SEPARATOR,
    { item: "Cut" },
    { item: "Copy" },
    { item: "Paste" },
    // What was copied or cut, turned over: a column of values becomes a row, and back.
    ...(pasteTransposed ? [{ text: "Paste Transposed", accelerator: "CmdOrCtrl+T", action: pasteTransposed }] : []),
    SEPARATOR,
    pointStyle,
  ];

  // A table of one row (a Column table of summaries) takes no other.
  if (zone !== "column" && rowLimit(data, type) === Infinity) {
    items.push(
      SEPARATOR,
      {
        text: `Insert ${plural(rows, "Row")} Above`,
        action: () =>
          update(insertRows(data, range.r0, rows), `Insert ${plural(rows, "Row")}`, {
            rows: rowsInserted(range.r0, rows),
          }),
      },
      {
        text: `Insert ${plural(rows, "Row")} Below`,
        action: () =>
          update(insertRows(data, range.r1 + 1, rows), `Insert ${plural(rows, "Row")}`, {
            rows: rowsInserted(range.r1 + 1, rows),
          }),
      },
    );
  }

  if (onCells && !grouped) {
    items.push(
      SEPARATOR,
      {
        text: `Insert ${plural(cols, "Column")} Left`,
        action: () => update(insertColumns(data, firstData, cols, type), `Insert ${plural(cols, "Column")}`),
      },
      {
        text: `Insert ${plural(cols, "Column")} Right`,
        action: () =>
          update(
            insertColumns(data, Math.max(firstData, range.c1 + 1), cols, type),
            `Insert ${plural(cols, "Column")}`,
          ),
      },
    );
  }

  if (onCells) {
    const what = grouped && range.c0 >= leadOf(data) ? (type === "xy" ? "Data Set" : "Group") : "Column";
    items.push(SEPARATOR, { text: `Rename ${what}`, action: () => rename(range.c0) });
    if (zone === "column" && grouped && range.c0 >= leadOf(data) && !data.summary)
      items.push({ text: "Rename Sub-column", action: () => rename(range.c0, true) });
    if (zone === "column") items.push({ text: `Paste ${what} Names`, action: () => pasteNames(range.c0) });
  }

  if (zone === "column" && range.c0 === 0) {
    items.push(SEPARATOR, {
      text: "Keep Visible When Scrolling",
      checked: Boolean(data.freezeTitle),
      action: () => update({ ...data, freezeTitle: data.freezeTitle ? undefined : true }, "Keep Visible"),
    });
  }

  if (grouped || type === "xy")
    items.push(SEPARATOR, { text: type === "xy" ? "Show Replicates" : "Show Groups", action: showGroups });

  if (zone === "row") {
    const text = `Delete ${plural(rows, "Row")}`;
    items.push(SEPARATOR, {
      text,
      action: () => update(deleteRows(data, range.r0, rows), text, { rows: rowsDeleted(range.r0, rows) }),
    });
  }
  // One data column at least stays.
  const count = Math.min(Math.min(range.c1, data.columns.length - 1) - firstData + 1, data.columns.length - 2);
  if (zone === "column" && !grouped && onCells && count > 0) {
    items.push(SEPARATOR, {
      text: `Delete ${plural(count, "Column")}`,
      action: () => update(deleteColumns(data, firstData, count), `Delete ${plural(count, "Column")}`),
    });
  }
  if (separatedNumbers(data)) {
    const text = "Convert to Plain Numbers";
    items.push(SEPARATOR, { text, action: () => update(convertSeparators(data), text) });
  }
  return items;
}
