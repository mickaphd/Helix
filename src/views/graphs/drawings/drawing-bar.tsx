// The tools to draw by hand, in the window's toolbar: the pointer, then each kind
// (`DRAWING_KINDS`). Plotly draws; this only says with what. And, coming down
// under them, the style of the drawing picked, each setting a native menu (as every color,
// dash and size of Helix), its text typed in place.
import * as React from "react";
import {
  ArrowUpRightIcon,
  CircleIcon,
  CursorIcon,
  LineSegmentIcon,
  SquareIcon,
  TextTIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import { IconButton, TextLines } from "../../../ui/controls";
import { DRAWING_FONT_SIZE, GRAPH_LIMITS, TEXT_STYLES, type Drawing, type GraphPalette } from "../../../store/types";
import type { DrawTool } from "./drawings";
import { chooseDash, chooseDrawingColor, chooseValue, DASH_ARRAYS } from "../panel/style-menus";
import { INK } from "../plot/paint";
import { STYLE_ICONS } from "../panel/panel-controls";
import { fieldMenu, STYLE_NAMES, styleItems, toggledStyle } from "../../../text-menu";

// The pointer, then a tool per kind of drawing: its name and icon name the drawings in the
// Format panel too (Drawings).
export const TOOLS: { tool: DrawTool; label: string; icon: React.ReactNode }[] = [
  { tool: "select", label: "Select", icon: <CursorIcon /> },
  { tool: "line", label: "Line", icon: <LineSegmentIcon /> },
  { tool: "arrow", label: "Arrow", icon: <ArrowUpRightIcon /> },
  { tool: "rect", label: "Rectangle", icon: <SquareIcon /> },
  { tool: "ellipse", label: "Ellipse", icon: <CircleIcon /> },
  { tool: "text", label: "Text", icon: <TextTIcon /> },
];

/** The tools, the one in hand shown pressed (gray, as the panels' buttons). */
export function DrawingTools({ tool, onTool }: { tool: DrawTool; onTool: (tool: DrawTool) => void }) {
  return (
    <div role="toolbar" aria-label="Draw" className="flex shrink-0 gap-1">
      {TOOLS.map((t) => (
        <IconButton key={t.tool} aria-label={t.label} aria-pressed={tool === t.tool} onClick={() => onTool(t.tool)}>
          {t.icon}
        </IconButton>
      ))}
    </div>
  );
}

// The values a drawing's settings take, within the limits every line, fill and text takes.
const THICKNESSES = [0.5, 1, 1.5, 2, 3, 4, 5, 6].filter((w) => w <= GRAPH_LIMITS.lineWidth.max);
const OPACITIES = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];
const FONT_SIZES = [8, 9, 10, 11, 12, 13, 14, 16, 18, 20, 24, 28, 32, 36, 48, 60, 72].filter(
  (v) => v <= DRAWING_FONT_SIZE.max,
);

/** A button of the style bar: its name, and what it holds (a color, a size…). */
function Setting({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="flex h-7 items-center gap-1.5 rounded-md px-2 text-small whitespace-nowrap text-secondary hover:bg-control"
    >
      {children}
    </button>
  );
}

/** A value that changes, in the room its `widest` one takes: the bar never moves with it. */
const Value = ({ widest, children }: { widest: string; children: React.ReactNode }) => (
  <span className="grid justify-items-center tabular-nums *:col-start-1 *:row-start-1">
    <span className="invisible">{widest}</span>
    <span>{children}</span>
  </span>
);

/** A color's mark, as the Format panel's (a thin edge, so white shows too); none: `none`. */
const Swatch = ({ color, none }: { color?: string; none: string }) =>
  color ? (
    <svg viewBox="0 0 36 36" className="size-4 shrink-0">
      <circle cx="18" cy="18" r="14" className="fill-edge" />
      <circle cx="18" cy="18" r="12" fill={color} />
    </svg>
  ) : (
    <span>{none}</span>
  );

/** The style of a drawing picked on the graph: its line (color, thickness, dashes), its
 *  fill and opacity (a rectangle, an ellipse), its words (along a line, inside a shape, or
 *  the text itself: shown as they are typed), their size and style (bold, italic,
 *  underlined), and Delete. `typing`:
 *  its words are wanted (a text just placed, a double-click), its field takes the keys, once
 *  (`onTyping`).
 *  On one line, it is as tall as a folded section of the right panel: their lines meet. */
export function DrawingStyle({
  ref,
  drawing: d,
  palette,
  fontSize,
  typing,
  onTyping,
  onChange,
  onDelete,
}: {
  ref: React.Ref<HTMLDivElement>;
  drawing: Drawing;
  palette: GraphPalette;
  /** The graph's own: a text's, until it is given its own. */
  fontSize: number;
  typing: boolean;
  onTyping: () => void;
  onChange: (patch: Partial<Drawing>) => void;
  onDelete: () => void;
}) {
  const fills = d.kind === "rect" || d.kind === "ellipse";
  const isText = d.kind === "text";
  const field = React.useRef<HTMLTextAreaElement>(null);
  React.useEffect(() => {
    if (!typing) return;
    field.current?.select();
    onTyping();
  }, [typing]);
  return (
    <div
      ref={ref}
      role="toolbar"
      aria-label="Drawing style"
      className="pointer-events-auto flex flex-wrap items-center gap-0.5 rounded-bl-lg border-b border-l border-separator py-0.5 pr-3 pl-1"
    >
      {/* In a narrow window, its words go under its line and fill. */}
      <div className="flex items-center gap-0.5">
        <Setting
          label={isText ? "Color" : "Line color"}
          onClick={() => void chooseDrawingColor(palette, d.color, INK, (color) => onChange({ color }))}
        >
          {isText ? "Color" : "Line"} <Swatch color={d.color ?? INK} none="" />
        </Setting>
        {!isText && (
          <>
            <Setting
              label="Thickness"
              onClick={() =>
                void chooseValue(
                  fills ? [0, ...THICKNESSES] : THICKNESSES, // a shape filled may have no outline
                  d.width,
                  (w) => `${w} px`,
                  (width) => onChange({ width }),
                )
              }
            >
              <Value widest="1.5 px">{d.width} px</Value>
            </Setting>
            {d.kind !== "arrow" && (
              <Setting label="Dash" onClick={() => void chooseDash(d.dash, (dash) => onChange({ dash }))}>
                <svg viewBox="0 0 28 8" className="h-2 w-7">
                  <line
                    x1="1"
                    y1="4"
                    x2="27"
                    y2="4"
                    stroke="currentColor"
                    strokeWidth={2}
                    strokeDasharray={DASH_ARRAYS[d.dash].join(" ")}
                  />
                </svg>
              </Setting>
            )}
          </>
        )}
        {fills && (
          <>
            <Setting
              label="Fill"
              onClick={() => void chooseDrawingColor(palette, d.fill, null, (fill) => onChange({ fill }))}
            >
              Fill <Swatch color={d.fill} none="None" />
            </Setting>
            {d.fill && (
              <Setting
                label="Opacity"
                onClick={() =>
                  void chooseValue(
                    OPACITIES,
                    d.opacity ?? 1,
                    (o) => `${Math.round(o * 100)}%`,
                    (opacity) => onChange({ opacity }),
                  )
                }
              >
                <Value widest="100%">{Math.round((d.opacity ?? 1) * 100)}%</Value>
              </Setting>
            )}
          </>
        )}
      </div>
      <div className="flex items-center gap-0.5">
        <div className="mx-1 flex w-36">
          <TextLines
            className="py-[3px]!"
            ref={field}
            aria-label="Text"
            placeholder="Text"
            value={d.text ?? ""}
            onChange={(e) => onChange({ text: e.currentTarget.value || undefined })}
            // Return starts a new line, Escape (or a click elsewhere) leaves the words; ⌫ with
            // none left deletes the drawing itself (not a held ⌫ still erasing them).
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Escape") {
                e.preventDefault();
                e.currentTarget.blur();
              } else if ((e.key === "Backspace" || e.key === "Delete") && !e.currentTarget.value && !e.repeat)
                onDelete();
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              fieldMenu(
                e.currentTarget,
                styleItems(d.textStyle, (textStyle) => onChange({ textStyle })),
              );
            }}
            // Empty lines left at its end go; a text left without words is no text: it goes.
            onBlur={() => {
              const text = d.text?.trimEnd() || undefined;
              if (isText && !text) onDelete();
              else if (text !== d.text) onChange({ text });
            }}
          />
        </div>
        {d.text && (
          <Setting
            label="Text size"
            onClick={() =>
              void chooseValue(
                FONT_SIZES,
                d.fontSize ?? fontSize,
                (v) => `${v} px`,
                (fontSize) => onChange({ fontSize }),
              )
            }
          >
            <Value widest={`${DRAWING_FONT_SIZE.max} px`}>{d.fontSize ?? fontSize} px</Value>
          </Setting>
        )}
        {d.text &&
          TEXT_STYLES.map((s) => (
            <IconButton
              key={s}
              aria-label={STYLE_NAMES[s]}
              aria-pressed={Boolean(d.textStyle?.includes(s))}
              onClick={() => onChange({ textStyle: toggledStyle(d.textStyle, s) })}
            >
              {STYLE_ICONS[s]}
            </IconButton>
          ))}
        <IconButton aria-label="Delete" onClick={onDelete}>
          <TrashIcon />
        </IconButton>
      </div>
    </div>
  );
}
