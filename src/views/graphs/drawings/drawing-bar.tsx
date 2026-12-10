// The drawing bar: floating over the desk, above the graph, its tools to draw by hand: the
// pointer, then each kind (`DRAWING_KINDS`). Plotly draws; this only says with what. Under
// it, the style of the drawing picked, each setting a native menu (as every color, dash
// and size of Helix), its text typed in place.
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
import { cn, IconButton, TextLines } from "../../../ui/controls";
import { DRAWING_FONT_SIZE, GRAPH_LIMITS, type Drawing, type GraphPalette } from "../../../store/types";
import type { DrawTool } from "./drawings";
import { chooseDash, chooseDrawingColor, chooseValue, DASH_ARRAYS } from "../panel/style-menus";
import { INK } from "../plot/paint";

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
export function DrawingBar({ tool, onTool }: { tool: DrawTool; onTool: (tool: DrawTool) => void }) {
  return (
    <div
      role="toolbar"
      aria-label="Draw"
      className="flex gap-0.5 rounded-lg border border-separator bg-surface p-1 shadow-sheet"
    >
      {TOOLS.map((t) => (
        <IconButton
          key={t.tool}
          aria-label={t.label}
          aria-pressed={tool === t.tool}
          className={cn(tool === t.tool && "bg-control text-primary")}
          onClick={() => onTool(t.tool)}
        >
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
 *  the text itself: shown as they are typed) and their size, and Delete. `typing` changes
 *  when its words are wanted (a text just placed, a double-click): its field takes the keys. */
export function DrawingStyle({
  drawing: d,
  palette,
  fontSize,
  typing,
  onChange,
  onDelete,
}: {
  drawing: Drawing;
  palette: GraphPalette;
  /** The graph's own: a text's, until it is given its own. */
  fontSize: number;
  typing: number;
  onChange: (patch: Partial<Drawing>) => void;
  onDelete: () => void;
}) {
  const fills = d.kind === "rect" || d.kind === "ellipse";
  const isText = d.kind === "text";
  const field = React.useRef<HTMLTextAreaElement>(null);
  React.useEffect(() => {
    if (typing) field.current?.select();
  }, [typing]);
  return (
    <div
      role="toolbar"
      aria-label="Drawing style"
      className="flex items-center gap-0.5 rounded-lg border border-separator bg-surface p-1 shadow-sheet"
    >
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
            {d.width} px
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
              {Math.round((d.opacity ?? 1) * 100)}%
            </Setting>
          )}
        </>
      )}
      <TextLines
        ref={field}
        aria-label="Text"
        placeholder="Text"
        value={d.text ?? ""}
        className="mx-1 w-36"
        onChange={(e) => onChange({ text: e.currentTarget.value || undefined })}
        // Return or Escape leaves the words (⌥Return starts a new line, as in a macOS field); ⌫
        // with none left deletes the drawing itself (not a held ⌫ still erasing them).
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter" && e.altKey) {
            e.preventDefault();
            document.execCommand("insertText", false, "\n"); // the field's own Undo keeps it
          } else if (e.key === "Enter" || e.key === "Escape") {
            e.preventDefault();
            e.currentTarget.blur();
          } else if ((e.key === "Backspace" || e.key === "Delete") && !e.currentTarget.value && !e.repeat) onDelete();
        }}
        // A text left without words is no text: it goes.
        onBlur={() => isText && !d.text && onDelete()}
      />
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
          {d.fontSize ?? fontSize} px
        </Setting>
      )}
      <IconButton aria-label="Delete" onClick={onDelete}>
        <TrashIcon />
      </IconButton>
    </div>
  );
}
