// A figure's Inspector, as a graph's Format panel (its sections fold the same way): its
// page (size, orientation), then the graphs placed on it, in the order drawn: a click picks
// one (⌘ or ⇧: adds it), a double-click opens it, its right-click menu takes off those
// picked; Add Graph… places another at the page's center; then its drawings, as a graph's;
// then its export, as a graph's.
import type * as React from "react";
import { ChartLineIcon, ExportIcon, FileIcon } from "@phosphor-icons/react";
import { ItemRow, Section, useFold } from "../../components/inspector";
import { popupMenu } from "../../native";
import { useOutline, useProjectStore } from "../../store/use-project-store";
import { PAGES, type Figure, type PageSize, type ProjectNode } from "../../store/types";
import { Button } from "../../ui/controls";
import { Choice } from "../graphs/panel/panel-controls";
import { chooseGraph, graphsByTable } from "../graphs/graph-menu";
import { DrawingsSection } from "../graphs/panel/drawings-section";
import { ExportRows } from "../graphs/panel/export-rows";
import type { ExportFormat, Resolution } from "../graphs/plot/graph-export";

/** The sections, in their order. */
const SECTIONS = ["Page", "Graphs", "Drawings", "Export"];

export function FigurePanel({
  figure,
  set,
  picked,
  pick,
  add,
  remove,
  drawings,
  onSave,
  onCopy,
}: {
  figure: Figure;
  set: (patch: Partial<Figure>) => void;
  picked: ReadonlySet<number>;
  pick: (k: number, add: boolean) => void;
  add: (graph: ProjectNode) => void;
  remove: (ks: number[]) => void;
  /** The page's drawings, the one picked, and what the Drawings section does with them. */
  drawings: Omit<React.ComponentProps<typeof DrawingsSection>, "collapsed" | "onToggle">;
  onSave: (format: ExportFormat, dpi: Resolution) => void;
  onCopy: (dpi: Resolution) => void;
}) {
  const { nodes, setActiveNode } = useProjectStore();
  const { tables } = useOutline();
  const graphs = graphsByTable(tables, nodes);
  const fold = useFold(SECTIONS);
  return (
    <>
      <Section title="Page" icon={<FileIcon />} {...fold("Page")}>
        <Choice
          label="Size"
          value={figure.page}
          onChange={(page: PageSize) => set({ page })}
          items={(Object.keys(PAGES) as PageSize[]).map((value) => ({ value, label: PAGES[value].label }))}
        />
        <Choice
          label="Orientation"
          value={figure.landscape ? "landscape" : "portrait"}
          onChange={(v) => set({ landscape: v === "landscape" })}
          items={[
            { value: "portrait", label: "Portrait" },
            { value: "landscape", label: "Landscape" },
          ]}
        />
      </Section>
      <Section title={`Graphs (${figure.panels.length})`} icon={<ChartLineIcon />} {...fold("Graphs")}>
        <div className="flex flex-col gap-0.5">
          {figure.panels.map((p, k) => (
            <ItemRow
              key={k}
              icon={<ChartLineIcon />}
              name={nodes[p.graph]?.name ?? ""}
              picked={picked.has(k)}
              onClick={(e) => pick(k, e.metaKey || e.shiftKey)}
              onDoubleClick={() => setActiveNode(p.graph)}
              onContextMenu={(e) => {
                e.preventDefault();
                const ks = picked.has(k) ? [...picked] : [k];
                if (!picked.has(k)) pick(k, false);
                void popupMenu([
                  { text: "Open Graph", enabled: ks.length === 1, action: () => setActiveNode(p.graph) },
                  { text: "Remove from Figure", action: () => remove(ks) },
                ]);
              }}
            />
          ))}
        </div>
        <Button
          className="self-start"
          disabled={!graphs.length}
          onClick={() => void chooseGraph(graphs, (id) => add(nodes[id]))}
        >
          Add Graph…
        </Button>
      </Section>
      <DrawingsSection {...drawings} {...fold("Drawings")} />
      <Section title="Export" icon={<ExportIcon />} {...fold("Export")}>
        <ExportRows disabled={false} onSave={onSave} onCopy={onCopy} />
      </Section>
    </>
  );
}
