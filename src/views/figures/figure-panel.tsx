// A figure's Inspector, as a graph's Format panel (its sections fold the same way): its
// page (size, orientation), then the graphs placed on it, its drawings (as a graph's), its
// images, each in the order drawn: a click picks one (⌘: adds it; ⇧: all from the last one
// picked to it, through the sections unfolded), a double-click opens a graph or looks for an
// image not found, a right-click shows the menu it has on the
// page; Add Graph… and Add Image… place others at the page's center; then its export.
import type * as React from "react";
import { ChartLineIcon, ExportIcon, FileIcon, ImageIcon, WarningIcon } from "@phosphor-icons/react";
import { useFold } from "../../components/inspector";
import { Hint, ItemRow, Section } from "../../ui/settings";
import { NodeIcon } from "../../components/project-search";
import { nodeGlyph, useProjectStore } from "../../store/use-project-store";
import { PAGES, type Figure, type PageSize } from "../../store/types";
import { through } from "./figure";
import { imageName } from "./images";
import { Button } from "../../ui/controls";
import { Choice } from "../graphs/panel/panel-controls";
import { DrawingsSection } from "../graphs/panel/drawings-section";
import { ExportRows } from "../graphs/panel/export-rows";
import type { ExportFormat, Resolution } from "../graphs/plot/graph-export";
import { withCommand } from "../../lib/platform";

/** The sections, in their order. */
const SECTIONS = ["Page", "Graphs", "Drawings", "Images", "Export"];

export function FigurePanel({
  figure,
  set,
  picked,
  pick,
  pickAll,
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
  /** What is picked, the last one last: graphs and images by their place, drawings as `~k`. */
  picked: number[];
  pick: (k: number, add?: boolean) => void;
  pickAll: (ks: number[]) => void;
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
  onCopy: (dpi: Resolution) => Promise<boolean>;
}) {
  const { nodes, setActiveNode } = useProjectStore();
  const fold = useFold(SECTIONS);
  // The graphs, or the images, placed on the page.
  const placed = (kind: "graph" | "image") =>
    figure.panels.flatMap((p, k) => ((kind === "image") === Boolean(p.image) ? [k] : []));
  // Every row in sight, from top to bottom.
  const rows = [
    ...(fold("Graphs").collapsed ? [] : placed("graph")),
    ...(fold("Drawings").collapsed ? [] : drawings.drawings.map((_, k) => ~k)),
    ...(fold("Images").collapsed ? [] : placed("image")),
  ];
  const press = (k: number, e?: React.MouseEvent) =>
    e?.shiftKey ? pickAll(through(rows, picked, k)) : pick(k, e && withCommand(e));
  const section = (kind: "graph" | "image") => {
    const ks = placed(kind);
    const title = kind === "image" ? "Images" : "Graphs";
    return (
      <Section
        key={kind}
        title={`${title} (${ks.length})`}
        icon={kind === "image" ? <ImageIcon /> : <ChartLineIcon />}
        {...fold(title)}
      >
        {ks.length > 0 && (
          <div className="-mx-3">
            {ks.map((k) => {
              const p = figure.panels[k];
              const graph = nodes[p.graph ?? ""];
              return (
                <ItemRow
                  key={k}
                  icon={graph ? <NodeIcon type="graph" glyph={nodeGlyph(graph)} /> : <ImageIcon />}
                  name={p.image ? imageName(p.image) : (graph?.name ?? "")}
                  picked={picked.includes(k)}
                  onClick={(e) => press(k, e)}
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
          <Button disabled={!graphs} onClick={addGraph}>
            Add Graph…
          </Button>
        ) : (
          <>
            {ks.length > 0 && (
              <Hint>
                <span className="flex gap-1.5">
                  <span className="flex h-lh shrink-0 items-center">
                    <WarningIcon className="size-3.5" />
                  </span>
                  The .hlx project file keeps where each image is on this computer, not the image itself.
                </span>
              </Hint>
            )}
            <Button onClick={addImage}>Add Image…</Button>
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
      <DrawingsSection {...drawings} choose={(k, e) => press(~k, e)} {...fold("Drawings")} />
      {section("image")}
      <Section title="Export" icon={<ExportIcon />} {...fold("Export")}>
        <ExportRows disabled={false} onSave={onSave} onCopy={onCopy} />
      </Section>
    </>
  );
}
