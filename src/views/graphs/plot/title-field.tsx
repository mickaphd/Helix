// A title typed in place: a field over the title clicked, along it, Return or a click
// elsewhere keeping its words, Escape leaving them as they were; its right-click menu
// switches its style, at once. A double-click on the title types it too, its settings shown.
import * as React from "react";
import { composing } from "../../../lib/typing";
import { FONT } from "./texts";
import { INK } from "./paint";
import type { TitleOf } from "./plotly";
import type { TextStyle } from "../../../store/types";
import { fieldMenu, styleItems } from "../../../text-menu";

/** Where the title lies, in px of the sheet (unzoomed), its words and their size as drawn. */
export type TitleTyping = { of: TitleOf; x: number; y: number; text: string; size: string };

export function TitleField({
  typing,
  style,
  onStyle,
  onSettings,
  done,
}: {
  typing: TitleTyping;
  style: TextStyle[] | undefined;
  onStyle: (style: TextStyle[] | undefined) => void;
  /** Shows its settings. */
  onSettings: () => void;
  /** Its words, or null when left as they were. */
  done: (text: string | null) => void;
}) {
  const ended = React.useRef(false);
  const end = (text: string | null) => {
    if (ended.current) return;
    ended.current = true;
    done(text);
  };
  const [text, setText] = React.useState(typing.text);
  // The second press of the double-click that opened it comes to the field.
  const opening = React.useRef(true);
  return (
    <div
      // As wide as its words, those drawn under it covered.
      className="absolute z-20 grid rounded-sm bg-white px-1 text-center whitespace-pre outline-2 outline-accent *:col-start-1 *:row-start-1"
      style={{
        left: typing.x,
        top: typing.y,
        // Centered on the title, upright along a Y axis as the title is.
        transform: `translate(-50%, -50%)${typing.of === "y" || typing.of === "y2" ? " rotate(-90deg)" : ""}`,
        font: `${typing.size} ${FONT}`,
        fontWeight: style?.includes("bold") ? "bold" : undefined,
        fontStyle: style?.includes("italic") ? "italic" : undefined,
        color: INK,
      }}
    >
      <span className="invisible">{typing.text}</span>
      <span className="invisible min-w-[1ch]">{text}</span>
      <input
        autoFocus
        value={text}
        aria-label="Title"
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setText(e.currentTarget.value)}
        onMouseDown={(e) => {
          if (opening.current && e.detail === 2) {
            e.preventDefault(); // all of it stays selected
            onSettings();
          }
          opening.current = false;
        }}
        onBlur={() => end(text)}
        onKeyDown={(e) => {
          if (composing(e)) return;
          if (e.key === "Enter") end(text);
          else if (e.key === "Escape") end(null);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          fieldMenu(e.currentTarget, styleItems(style, onStyle));
        }}
        className="w-0 min-w-full bg-transparent text-center outline-none"
        style={{ textDecoration: style?.includes("underline") ? "underline" : undefined }}
      />
    </div>
  );
}
