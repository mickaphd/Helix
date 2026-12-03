// What a table type offers, as New Table shows it beside the list: what it holds (values, or
// each data set's summaries, for the tables that can: chosen in a popup above), then its
// analyses and its graphs side by side, read from their own lists so it always says what
// Helix does.
import type * as React from "react";
import { ChartLineIcon, SigmaIcon } from "@phosphor-icons/react";
import { SUMMARY_TABLES, type Summary, type TableType } from "../../store/types";
import type { SelectorOption } from "../../components/universal-modal";
import { Select } from "../../ui/controls";
import { analysisOptions } from "../analyses";
import { graphOptions } from "../graphs";

/** What a new table holds: values, or each data set's Mean, SD (or SEM) and N. */
export type Entry = "values" | Summary;

/** What a table of summaries holds on each row, as New Table and its toolbar say it. */
export const SUMMARY_NAMES: Record<Summary, string> = { sd: "Mean, SD and N", sem: "Mean, SEM and N" };

const ENTRIES: SelectorOption<Entry>[] = [
  { value: "values", label: "Individual values" },
  { value: "sd", label: SUMMARY_NAMES.sd },
  { value: "sem", label: SUMMARY_NAMES.sem },
];

/** The summaries a new table of `type` holds, if it holds any. */
export const summaryOf = (type: TableType, entry: Entry) =>
  entry !== "values" && SUMMARY_TABLES.includes(type) ? entry : undefined;

export function TableDetail({ type, entry, onEntry }: { type: TableType; entry: Entry; onEntry: (e: Entry) => void }) {
  const summary = summaryOf(type, entry);
  return (
    <div className="flex flex-col gap-4">
      {SUMMARY_TABLES.includes(type) && (
        <div className="self-start">
          <Select value={entry} onChange={onEntry} options={ENTRIES} />
        </div>
      )}
      {/* A table of values' offers kept under, unseen: the dialog keeps its height. */}
      <div className="grid *:[grid-area:1/1]">
        <Offered type={type} summary={summary} />
        {summary && (
          <div className="invisible" aria-hidden>
            <Offered type={type} />
          </div>
        )}
      </div>
    </div>
  );
}

/** Its analyses and its graphs, side by side. */
function Offered({ type, summary }: { type: TableType; summary?: Summary }) {
  return (
    <div className="grid grid-cols-2 gap-4">
      <Offers title="Analyses" icon={<SigmaIcon />} options={analysisOptions(type, summary)} />
      <Offers title="Graphs" icon={<ChartLineIcon />} options={graphOptions(type, summary)} />
    </div>
  );
}

function Offers({ title, icon, options }: { title: string; icon: React.ReactNode; options: SelectorOption[] }) {
  return (
    <div className="flex flex-col gap-1">
      <h3 className="flex items-center gap-1.5 text-strong [&_svg]:size-4 [&_svg]:text-secondary">
        {icon}
        {title}
      </h3>
      <ul className="list-disc pl-5 text-regular marker:text-secondary">
        {options.map((o) => (
          <li key={o.value}>{o.label}</li>
        ))}
      </ul>
    </div>
  );
}
