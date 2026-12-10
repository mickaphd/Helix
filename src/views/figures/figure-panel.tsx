// A figure's Inspector, as a graph's Format panel (its sections fold the same way): its
// page (size, orientation), then the graphs placed on it, its drawings (as a graph's), its
// images, each in the order drawn: a click picks one (⌘ or ⇧: adds it), a double-click
// opens a graph or looks for an image not found, a right-click shows the menu it has on the
// page; Add Graph… and Add Image… place others at the page's center; then its export.
import type * as React from "react";
import { ChartLineIcon, ExportIcon, FileIcon, ImageIcon, WarningIcon } from "@phosphor-icons/react";
import { ItemRow, Section, useFold } from "../../components/inspector";
import { useProjectStore } from "../../store/use-project-store";
import { PAGES, type Figure, type PageSize } from "../../store/types";
import { imageName } from "./images";
import { Button } from "../../ui/controls";
import { Choice } from "../graphs/panel/panel-controls";
import { DrawingsSection } from "../graphs/panel/drawings-section";
import { ExportRows } from "../graphs/panel/export-rows";
import type { ExportFormat, Resolution } from "../graphs/plot/graph-export";

/** The sections, in their order. */
const SECTIONS = ["Page", "Graphs", "Drawings", "Images", "Export"];

export function FigurePanel({
  figure,
  set,
  picked,
  pick,
  graphs,
  addGraph,
  addImage,
  missing,
  locate,
  menu,
  drawings,
  onSave,
  onCopy,
}: {
  figure: Figure;
  set: (patch: Partial<Figure>) => void;
  picked: ReadonlySet<number>;
  pick: (k: number, add: boolean) => void;
  /** Whether the project has graphs to place. */
  graphs: boolean;
  addGraph: () => void;
  addImage: () => void;
  /** Whether panel `k`'s image can't be found. */
  missing: (k: number) => boolean;
  locate: (k: number) => void;
  /** Panel `k`'s right-click menu (with the others picked, if it is). */
  menu: (k: number) => void;
  /** The page's drawings, the one picked, and what the Drawings section does with them. */
  drawings: Omit<React.ComponentProps<typeof DrawingsSection>, "collapsed" | "onToggle">;
  onSave: (format: ExportFormat, dpi: Resolution) => void;
  onCopy: (dpi: Resolution) => void;
}) {
  const { nodes, setActiveNode } = useProjectStore();
  const fold = useFold(SECTIONS);
  // The graphs, or the images, placed on the page.
  const section = (kind: "graph" | "image") => {
    const ks = figure.panels.flatMap((p, k) => ((kind === "image") === Boolean(p.image) ? [k] : []));
    const title = kind === "image" ? "Images" : "Graphs";
    return (
      <Section
        key={kind}
        title={`${title} (${ks.length})`}
        icon={kind === "image" ? <ImageIcon /> : <ChartLineIcon />}
        {...fold(title)}
      >
        {ks.length > 0 && (
          <div className="flex flex-col gap-0.5">
            {ks.map((k) => {
              const p = figure.panels[k];
              return (
                <ItemRow
                  key={k}
                  icon={p.image ? <ImageIcon /> : <ChartLineIcon />}
                  name={p.image ? imageName(p.image) : (nodes[p.graph ?? ""]?.name ?? "")}
                  picked={picked.has(k)}
                  onClick={(e) => pick(k, e.metaKey || e.shiftKey)}
                  onDoubleClick={() => (p.graph ? setActiveNode(p.graph) : missing(k) && locate(k))}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    menu(k);
                  }}
                />
              );
            })}
          </div>
        )}
        {kind === "graph" ? (
          <Button className="self-start" disabled={!graphs} onClick={addGraph}>
            Add Graph…
          </Button>
        ) : (
          <>
            <p className="flex gap-1.5 text-small text-secondary">
              <span className="flex h-lh shrink-0 items-center">
                <WarningIcon className="size-3.5 text-support-orange" />
              </span>
              The .hlx project file keeps where each image is on this Mac, not the image itself.
            </p>
            <Button className="self-start" onClick={addImage}>
              Add Image…
            </Button>
          </>
        )}
      </Section>
    );
  };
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
      {section("graph")}
      <DrawingsSection {...drawings} {...fold("Drawings")} />
      {section("image")}
      <Section title="Export" icon={<ExportIcon />} {...fold("Export")}>
        <ExportRows disabled={false} onSave={onSave} onCopy={onCopy} />
      </Section>
    </>
  );
}
