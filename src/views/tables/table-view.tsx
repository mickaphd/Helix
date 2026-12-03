// A data table: the grid, and (grouped tables) the Groups panel. Every edit goes to
// the project store, which keeps the Undo history for the whole project.
import { GROUPED_LIMITS, type ProjectNode, type TableData, type TableType } from "../../store/types";
import type { TableMove } from "../../store/references";
import { useOutline, useProjectActions } from "../../store/use-project-store";
import { Section, Stepper, WithInspector } from "../../components/inspector";
import { useLayout } from "../../store/use-layout";
import { ColumnsIcon } from "@phosphor-icons/react";
import { Grid } from "./grid";
import { SUMMARY_NAMES } from "./table-detail";
import { regroupLoses, regroupTable, replicateXY } from "./table-data";
import { isGrouped } from "../../lib/dataset";
import { seriesKeyOf } from "../../lib/columns";
import { confirmDelete } from "../../native";
import { TABLES } from ".";
import { transformSentence } from "../../lib/transform";

export function TableView({ node }: { node: ProjectNode }) {
  const data = node.data!;
  const { updateTable } = useProjectActions();
  const { tables } = useOutline();
  const update = (next: TableData, label: string, move?: TableMove) => {
    if (next !== data) updateTable(node.id, next, label, move);
  };
  const { setLayout } = useLayout();
  const type = node.tableType ?? "column";
  // What it is, and what a table of summaries holds on each row.
  const tags = [TABLES[type].label, ...(data.summary ? [SUMMARY_NAMES[data.summary]] : [])];
  // A table computed from another says from which and how; its grid can't be typed in.
  if (node.transform) {
    const from = tables.find((t) => t.id === node.transform!.from)?.name ?? "";
    return (
      <WithInspector title={node.name} tags={tags} node={node}>
        <p className="border-b border-separator px-4 py-2 text-small text-secondary">
          {transformSentence(node.transform, type, from)}
        </p>
        <Grid id={node.id} data={data} type={type} update={update} showGroups={() => {}} locked />
      </WithInspector>
    );
  }
  // A grouped table has settings of its own, its groups; an XY table, its replicates; a
  // table of summaries, its data sets.
  const settings =
    data.summary || (isGrouped(data) && type !== "xy") ? (
      <GroupsPanel data={data} update={update} type={type} />
    ) : type === "xy" ? (
      <ReplicatesPanel data={data} update={update} />
    ) : undefined;
  return (
    <WithInspector title={node.name} tags={tags} node={node} settings={settings}>
      <Grid
        id={node.id}
        data={data}
        type={type}
        update={update}
        showGroups={() => setLayout({ inspector: true, panel: "settings" })}
      />
    </WithInspector>
  );
}

/** A grouped table's structure: groups and sub-columns per group, each change at once; a
 *  table of summaries', its data sets (groups, on a Grouped table) alone, each of its three
 *  sub-columns. Taking away a group or sub-column that holds values asks first (Undo brings
 *  it back). */
function GroupsPanel({
  data,
  update,
  type,
}: {
  data: TableData;
  update: (next: TableData, label: string) => void;
  type: TableType;
}) {
  const groups = data.groups!;
  const replicates = data.replicates!;
  // Its words: a Grouped table's groups, the other tables' data sets.
  const [one, many, edit] =
    type === "grouped" ? ["group", "Groups", "Change Groups"] : ["data set", "Data sets", "Change Data Sets"];
  const lead = type === "xy" ? "xy" : "grouped";
  const regroup = async (g: number, r: number) => {
    if (regroupLoses(data, g, r, lead)) {
      const [what, its] =
        g < groups
          ? [`${one} “${seriesKeyOf(data.columns.at(-1)!)}”`, "Its"]
          : [`sub-column ${replicates} of each group`, "Their"];
      if (!(await confirmDelete(`Delete ${what}?`, `${its} values will be deleted too. You can undo this.`))) return;
    }
    update(regroupTable(data, g, r, lead), edit);
  };
  return (
    <Section title={many} icon={<ColumnsIcon />}>
      <Stepper
        label={many}
        value={groups}
        {...GROUPED_LIMITS.groups}
        step={1}
        onChange={(g) => void regroup(g, replicates)}
      />
      {!data.summary && (
        <Stepper
          label="Sub-columns"
          help="How many replicate values each group holds at a row, side by side."
          value={replicates}
          {...GROUPED_LIMITS.replicates}
          step={1}
          onChange={(r) => void regroup(groups, r)}
        />
      )}
    </Section>
  );
}

const DELETED = "The values will be deleted too. You can undo this.";

/** How many values a table holds. */
const valuesIn = (data: TableData) => data.rows.reduce((n, row) => n + row.slice(1).filter((c) => c).length, 0);

/** An XY table's replicates: how many each Y data set holds (1: one column each) and, with
 *  replicates, how many data sets. Taking away one that holds values asks first (Undo
 *  brings it back). */
function ReplicatesPanel({
  data,
  update,
}: {
  data: TableData;
  update: (next: TableData, label: string, move?: TableMove) => void;
}) {
  const replicates = data.replicates ?? 1;
  const change = async (next: TableData, label: string, what: string, renamed?: Record<string, string>) => {
    if (valuesIn(next) < valuesIn(data) && !(await confirmDelete(`Delete ${what}?`, DELETED))) return;
    update(next, label, renamed && Object.keys(renamed).length ? { renamed } : undefined);
  };
  const replicate = (r: number) => {
    const { data: next, renamed } = replicateXY(data, r);
    void change(
      next,
      "Change Replicates",
      r === 1 ? "every replicate but the first" : `replicate ${replicates} of each data set`,
      renamed,
    );
  };
  return (
    <Section title="Replicates" icon={<ColumnsIcon />}>
      <Stepper
        label="Replicates"
        help="How many Y values each data set holds at an X: 1, a column each; more, its replicates side by side."
        value={replicates}
        {...GROUPED_LIMITS.replicates}
        step={1}
        onChange={replicate}
      />
      {isGrouped(data) && (
        <Stepper
          label="Data sets"
          value={data.groups!}
          {...GROUPED_LIMITS.groups}
          step={1}
          onChange={(g) =>
            void change(
              regroupTable(data, g, replicates, "xy"),
              "Change Data Sets",
              `data set “${seriesKeyOf(data.columns.at(-1)!)}”`,
            )
          }
        />
      )}
    </Section>
  );
}
