// The right panel's Notes: an item's note, saved in the project as it is typed (one Undo step
// for a burst of typing; ⌘Z in it is its own). Its words are made bold, italic or underlined
// by a right-click, as a graph's texts; what is pasted comes as plain text.
import * as React from "react";
import { runsIn, styledRuns, textOf, writeRuns } from "../lib/note-runs";
import { TEXT_STYLES, type ProjectNode } from "../store/types";
import { useProjectActions } from "../store/use-project-store";
import { fieldMenu, styleItems } from "../text-menu";

export function Notes({ node }: { node: ProjectNode }) {
  const { setNotes } = useProjectActions();
  const field = React.useRef<HTMLDivElement>(null);
  const { id, notes = "", noteRuns } = node;
  // Written again only when it changed elsewhere (another item, Undo): never under the caret.
  React.useLayoutEffect(() => {
    const el = field.current!;
    const shown = runsIn(el);
    const kept = noteRuns ?? [{ text: notes }];
    if (textOf(shown) !== notes || JSON.stringify(styledRuns(shown)) !== JSON.stringify(noteRuns)) writeRuns(el, kept);
  }, [id, notes, noteRuns]);
  const keep = () => {
    const runs = runsIn(field.current!);
    setNotes(id, textOf(runs), styledRuns(runs));
  };
  const menu = (e: React.MouseEvent) => {
    e.preventDefault();
    const on = TEXT_STYLES.filter((s) => document.queryCommandState(s));
    const items = styleItems(on, (style = []) =>
      TEXT_STYLES.filter((s) => on.includes(s) !== style.includes(s)).forEach((s) => document.execCommand(s)),
    );
    fieldMenu(field.current!, items);
  };
  return (
    <div className="relative flex min-h-full flex-col text-regular">
      {!notes && <p className="pointer-events-none absolute px-3 py-2 text-secondary">Write a note…</p>}
      <div
        ref={field}
        contentEditable
        role="textbox"
        aria-multiline
        aria-label="Notes"
        onInput={keep}
        onContextMenu={menu}
        onPaste={(e) => {
          e.preventDefault();
          document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
        }}
        onDrop={(e) => e.preventDefault()}
        className="flex-1 px-3 py-2 break-words whitespace-pre-wrap outline-none"
      />
    </div>
  );
}
