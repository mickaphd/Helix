// The Format panel's Drawings section: the graph's drawings, in the order drawn, each by
// its tool's icon, its words (else its kind and number: "Arrow 2") and its color. A click
// picks it on the graph (and a drawing picked there is the row shown picked), a
// double-click asks for its words, ⌫ deletes the one picked (as on the graph), and a
// right-click offers Bring to Front, Send to Back (the list's order is the order drawn, the
// last on top), Behind Data (a graph's line, rectangle or ellipse), its words' style (Bold,
// Italic, Underline), Delete and Delete All Drawings…. Left out while there are none.
import type * as React from "react";
import { ShapesIcon } from "@phosphor-icons/react";
import { ItemRow, Section } from "../../../components/inspector";
import { separator } from "../../../menus";
import { confirmDelete, popupMenu } from "../../../native";
import type { Drawing } from "../../../store/types";
import { ColorDot } from "./panel-controls";
import { TOOLS } from "../drawings/drawing-bar";
import { wordsItems } from "../../../text-menu";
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
  picked: ReadonlySet<number>;
  /** Picks drawing `k`; on a figure, the click `e` may pick others with it (⌘, ⇧). */
  choose: (k: number, e?: React.MouseEvent) => void;
  /** Asks for drawing `k`'s words, as a double-click on the graph does. */
  editText: (k: number) => void;
  /** Deletes the drawings at these places. */
  remove: (ks: number[]) => void;
  /** Draws drawing `k` over the others (`front`), or under them. */
  restack: (k: number, front: boolean) => void;
  /** Changes how drawing `k`'s words are written: their style, where they are set. */
  setWords: (k: number, patch: Pick<Drawing, "textStyle" | "align">) => void;
  /** Draws drawing `k` under the data or over it (a graph's: none on a figure). */
  setBehind?: (k: number, on: boolean) => void;
  /** Drawing `k`'s right-click menu, where it isn't `drawingMenu` (one of several picked on a figure). */
  menu?: (k: number) => void;
};

/** Drawing `k`'s right-click menu, in the section and on the plot: it is picked first. */
export function drawingMenu({ drawings, choose, remove, restack, setWords, setBehind }: DrawingActions, k: number) {
  choose(k);
  const d = drawings[k];
  void popupMenu([
    { item: "Cut" },
    { item: "Copy" },
    { item: "Paste" },
    separator,
    { text: "Bring to Front", enabled: k < drawings.length - 1, action: () => restack(k, true) },
    { text: "Send to Back", enabled: k > 0, action: () => restack(k, false) },
    ...(setBehind && d.kind !== "text" && d.kind !== "arrow"
      ? [{ text: "Behind Data", checked: d.behind === true, action: () => setBehind(k, !d.behind) }]
      : []),
    ...(d.text ? [separator, ...wordsItems(d, (patch) => setWords(k, patch))] : []),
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
  const { drawings, picked, choose, editText, menu = (k) => drawingMenu(props, k) } = props;
  if (!drawings.length) return null;
  const fold = { collapsed, onToggle };
  const names = drawingNames(drawings);
  return (
    <Section title={`Drawings (${drawings.length})`} icon={<ShapesIcon />} {...fold}>
      <div className="-mx-3">
        {drawings.map((d, k) => (
          <ItemRow
            key={k}
            icon={TOOLS.find((t) => t.tool === d.kind)!.icon}
            name={names[k]}
            picked={picked.has(k)}
            onClick={(e) => choose(k, e)}
            onDoubleClick={() => editText(k)}
            onContextMenu={(e) => {
              e.preventDefault();
              menu(k);
            }}
            after={
              <ColorDot color={(d.kind === "text" ? (d.textColor ?? d.color) : d.color) ?? INK} className="size-4" />
            }
          />
        ))}
      </div>
    </Section>
  );
}
