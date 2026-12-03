// The table types (Prism's data tables). All share one grid; a type decides
// its default columns and how new columns are named (see table-data.ts).
import type { Summary, TableData, TableType } from "../../store/types";
import { newGroupedTable, newTable } from "./table-data";

interface TableModule {
  label: string;
  /** A new table: of values, or (`summary`, the tables in SUMMARY_TABLES) of summaries,
   *  four data sets of Mean, SD (or SEM) and N. */
  defaultData: (summary?: Summary) => TableData;
}

export const TABLES: Record<TableType, TableModule> = {
  // Each column is a group, each row a replicate.
  column: {
    label: "Column",
    defaultData: (summary) => (summary ? newGroupedTable(4, 3, ["Title"], summary) : newTable("column", 15)),
  },
  // X, then Y series.
  xy: {
    label: "XY",
    defaultData: (summary) => (summary ? newGroupedTable(4, 3, ["Title", "X"], summary) : newTable("xy", 16)),
  },
  // Groups (A, B…) of replicate sub-columns ("A:Y1"…), nested headers.
  grouped: { label: "Grouped", defaultData: (summary) => newGroupedTable(4, 3, ["Title"], summary) },
  // Each column is a variable, each row a subject.
  multiple: { label: "Multiple Variables", defaultData: () => newTable("multiple", 15) },
  // Counts: row categories × outcomes.
  contingency: { label: "Contingency", defaultData: () => newTable("contingency", 15) },
  // One subject per row: its time, then 1 (event) or 0 (censored) in its group's column.
  survival: { label: "Survival", defaultData: () => newTable("survival", 4) },
};

export const TABLE_TYPE_OPTIONS = (Object.keys(TABLES) as TableType[]).map((value) => ({
  value,
  label: TABLES[value].label,
}));
