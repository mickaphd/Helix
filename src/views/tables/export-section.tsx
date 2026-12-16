// A table's Export section, the last of its Inspector as a graph's: an Excel workbook (this
// table, or every table of the project, a sheet each) or a CSV file. The choices are this
// Mac's, never the project's.
import * as React from "react";
import { ExportIcon } from "@phosphor-icons/react";
import { Section } from "../../components/inspector";
import { useOutline, useProjectStore } from "../../store/use-project-store";
import type { ProjectNode } from "../../store/types";
import { fileTitle } from "../../lib/paths";
import { saveExport } from "../../lib/save-export";
import { readStored, writeStored } from "../../lib/stored";
import { csvOf, xlsxOf } from "../../lib/table-file";
import { Button } from "../../ui/controls";
import { Choice } from "../graphs/panel/panel-controls";

const EXPORT_KEY = "helix.table.export";
type ExportChoice = { format: "xlsx" | "csv"; tables: "one" | "all"; excluded: boolean };
function readExport(): ExportChoice {
  const saved = readStored(EXPORT_KEY, (kept) => kept as Partial<ExportChoice> | null) ?? {};
  return {
    format: saved.format === "csv" ? "csv" : "xlsx",
    tables: saved.tables === "all" ? "all" : "one",
    excluded: saved.excluded === true,
  };
}

export function ExportSection({
  node,
  ...fold
}: {
  node: ProjectNode;
  collapsed: boolean;
  onToggle: (all: boolean) => void;
}) {
  const { tables } = useOutline();
  const { nodes, filePath } = useProjectStore();
  const [choice, setChoice] = React.useState(readExport);
  const choose = (patch: Partial<ExportChoice>) => {
    const next = { ...choice, ...patch };
    setChoice(next);
    writeStored(EXPORT_KEY, next);
  };
  const { format, excluded } = choice;
  const several = format === "xlsx" && tables.length > 1;
  const all = several && choice.tables === "all";
  const exported = (all ? tables : [node]).map(({ id, name }) => ({ name, data: nodes[id].data! }));
  const empty = !exported.some(({ data }) => data.rows.some((row) => row.some((cell) => cell?.trim())));
  const exclusions = exported.reduce((n, { data }) => n + (data.excluded?.length ?? 0), 0);
  const save = () => {
    if (format === "csv") return saveExport("Table", node.name, "csv", () => csvOf(node.data!, excluded));
    const name = !all ? node.name : filePath ? fileTitle(filePath) : "Tables";
    return saveExport(all ? "Tables" : "Table", name, "xlsx", () => xlsxOf(exported, excluded));
  };
  return (
    <Section title="Export" icon={<ExportIcon />} {...fold}>
      <Choice
        label="Format"
        help="Excel to share with others; CSV for R, Python and other software."
        value={format}
        onChange={(format) => choose({ format })}
        items={[
          { value: "xlsx", label: "Excel" },
          { value: "csv", label: "CSV" },
        ]}
      />
      {several && (
        <Choice
          label="Tables"
          help="All: one file holding every table of the project, a sheet each."
          value={choice.tables}
          onChange={(tables) => choose({ tables })}
          items={[
            { value: "one", label: "This One" },
            { value: "all", label: `All (${tables.length})` },
          ]}
        />
      )}
      {exclusions > 0 && (
        <Choice
          label={`Excluded values (${exclusions})`}
          help="Whether their cells are left empty, or exported too, in blue italics in Excel."
          value={excluded ? "in" : "out"}
          onChange={(value) => choose({ excluded: value === "in" })}
          items={[
            { value: "out", label: "Leave Out" },
            { value: "in", label: "Include" },
          ]}
        />
      )}
      <Button variant="accent" className="mt-1.5" disabled={empty} onClick={() => void save()}>
        Save…
      </Button>
    </Section>
  );
}
