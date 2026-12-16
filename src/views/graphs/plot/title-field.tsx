// A title typed in place: a field over the title clicked, along it, Return or a click
// elsewhere keeping its words, Escape leaving them as they were; its right-click menu
// switches its style, at once.
import * as React from "react";
import { FONT } from "./texts";
import { INK } from "./paint";
import type { TitleOf } from "./plotly";
import type { TextStyle } from "../../../store/types";
import { fieldMenu, styleItems } from "../../../text-menu";

/** Where the title lies, in px of the sheet (unzoomed), and its words as drawn. */
export type TitleTyping = { of: TitleOf; x: number; y: number; width: number; text: string };

export function TitleField({
  typing,
  fontSize,
  style,
  onStyle,
  done,
}: {
  typing: TitleTyping;
  fontSize: number;
  style: TextStyle[] | undefined;
  onStyle: (style: TextStyle[] | undefined) => void;
  /** Its words, or null when left as they were. */
  done: (text: string | null) => void;
}) {
  const ended = React.useRef(false);
  const end = (text: string | null) => {
    if (ended.current) return;
    ended.current = true;
    done(text);
  };
  return (
    <input
      autoFocus
      defaultValue={typing.text}
      aria-label="Title"
      onFocus={(e) => e.currentTarget.select()}
      onBlur={(e) => end(e.currentTarget.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") end(e.currentTarget.value);
        else if (e.key === "Escape") end(null);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        fieldMenu(e.currentTarget, styleItems(style, onStyle));
      }}
      className="absolute z-20 rounded-sm bg-white px-1 text-center outline-2 outline-accent"
      style={{
        left: typing.x,
        top: typing.y,
        width: typing.width,
        // Centered on the title, upright along a Y axis as the title is.
        transform: `translate(-50%, -50%)${typing.of === "y" || typing.of === "y2" ? " rotate(-90deg)" : ""}`,
        font: `${fontSize}px ${FONT}`,
        fontWeight: style?.includes("bold") ? "bold" : undefined,
        fontStyle: style?.includes("italic") ? "italic" : undefined,
        textDecoration: style?.includes("underline") ? "underline" : undefined,
        color: INK,
      }}
    />
  );
}
