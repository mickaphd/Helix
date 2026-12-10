// The Format panel's Drawings section: the graph's drawings, in the order drawn, each by
// its tool's icon, its words (else its kind and number: "Arrow 2") and its color. A click
// picks it on the graph (and a drawing picked there is the row shown picked), a
// double-click asks for its words, ⌫ deletes the one picked (as on the graph), and a
// right-click offers Bring to Front, Send to Back (the list's order is the order drawn, the
// last on top), Behind Data (a graph's line, rectangle or ellipse), Delete and Delete All
// Drawings…. Left out while there are none.
import { ShapesIcon } from "@phosphor-icons/react";
import { ItemRow, Section } from "../../../components/inspector";
import { separator } from "../../../menus";
import { confirmDelete, popupMenu } from "../../../native";
import type { Drawing } from "../../../store/types";
import { TOOLS } from "../drawings/drawing-bar";
import { INK } from "../plot/paint";

/** Each drawing's name: its words, else its kind and its number among drawings of that kind. */
export function drawingNames(drawings: Drawing[]): string[] {
  const counts: Record<string, number> = {};
  return drawings.map((d) => {
    counts[d.kind] = (counts[d.kind] ?? 0) + 1;
    return d.text?.replace(/\s+/g, " ").trim() || `${TOOLS.find((t) => t.tool === d.kind)!.label} ${counts[d.kind]}`;
  });
}

/** What the drawings' section and right-click menu do with them. */
type DrawingActions = {
  drawings: Drawing[];
  chosen: number | null;
  choose: (k: number) => void;
  /** Asks for drawing `k`'s words, as a double-click on the graph does. */
  editText: (k: number) => void;
  /** Deletes the drawings at these places. */
  remove: (ks: number[]) => void;
  /** Draws drawing `k` over the others (`front`), or under them. */
  restack: (k: number, front: boolean) => void;
  /** Draws drawing `k` under the data or over it (a graph's: none on a figure). */
  setBehind?: (k: number, on: boolean) => void;
};

/** Drawing `k`'s right-click menu, in the section and on the plot: it is picked first. */
export function drawingMenu({ drawings, choose, remove, restack, setBehind }: DrawingActions, k: number) {
  choose(k);
  void popupMenu([
    { text: "Bring to Front", enabled: k < drawings.length - 1, action: () => restack(k, true) },
    { text: "Send to Back", enabled: k > 0, action: () => restack(k, false) },
    ...(setBehind && drawings[k].kind !== "text" && drawings[k].kind !== "arrow"
      ? [{ text: "Behind Data", checked: drawings[k].behind === true, action: () => setBehind(k, !drawings[k].behind) }]
      : []),
    separator,
    { text: "Delete", action: () => remove([k]) },
    {
      text: "Delete All Drawings…",
      action: async () => {
        if (await confirmDelete("Delete all the drawings?", "Undo brings them back."))
          remove(drawings.map((_, i) => i));
      },
    },
  ]);
}

export function DrawingsSection({
  collapsed,
  onToggle,
  ...props
}: DrawingActions & { collapsed: boolean; onToggle: (all: boolean) => void }) {
  const { drawings, chosen, choose, editText } = props;
  if (!drawings.length) return null;
  const fold = { collapsed, onToggle };
  const names = drawingNames(drawings);
  return (
    <Section title={`Drawings (${drawings.length})`} icon={<ShapesIcon />} {...fold}>
      <div className="flex flex-col gap-0.5">
        {drawings.map((d, k) => (
          <ItemRow
            key={k}
            icon={TOOLS.find((t) => t.tool === d.kind)!.icon}
            name={names[k]}
            picked={k === chosen}
            onClick={() => choose(k)}
            onDoubleClick={() => editText(k)}
            onContextMenu={(e) => {
              e.preventDefault();
              drawingMenu(props, k);
            }}
            after={
              <span
                className="size-3 shrink-0 rounded-full border border-edge"
                style={{ background: (d.kind === "text" ? (d.textColor ?? d.color) : d.color) ?? INK }}
              />
            }
          />
        ))}
      </div>
    </Section>
  );
}
