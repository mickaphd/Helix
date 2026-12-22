// The compact controls of a graph's Format panel: one labelled row each.
import * as React from "react";
import { CaretUpDownIcon, PaletteIcon, TextBIcon, TextItalicIcon, TextUnderlineIcon } from "@phosphor-icons/react";
import { Button, Checkbox, Input, Segmented, Select, Switch, cn } from "../../../ui/controls";
import { STYLE_NAMES, toggledStyle } from "../../../text-menu";
import { Row, SETTING_LINE, STEPPER_COLUMNS, Stepper } from "../../../ui/settings";
import { colorName, paletteBackground, paletteNamed } from "../../../lib/palettes";
import { TINT, visibleOutline } from "../plot/paint";
import { PaletteDialog, draftFrom, type PaletteDraft } from "./palette-dialog";
import {
  chooseColor,
  chooseDash,
  choosePalette,
  choosePattern,
  chooseShape,
  chooseSwatch,
  DASH_ARRAYS,
  PATTERN_PATHS,
  SHAPE_DOT,
  SHAPE_PATHS,
} from "./style-menus";
import {
  clamp,
  GRAPH_LIMITS,
  SAME_AS_FILL,
  type FillPattern,
  type GraphOptions,
  type GraphPalette,
  type GraphType,
  type Limits,
  type LineDash,
  isDotted,
  type PointShape,
  type ProjectNode,
  type SeriesStyle,
  type TableType,
  TEXT_STYLES,
  type TextStyle,
} from "../../../store/types";
import type { AnalysisPickerValue } from "../../../stats/types";
import type { SigComparison } from "../overlays/significance-overlay";

export type SetOptions = (patch: Partial<GraphOptions>) => void;

export function TextRow({
  label,
  value,
  onChange,
  style,
  onStyle,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  /** How the text is written, switched by the buttons after its field (a title's). */
  style?: TextStyle[];
  onStyle?: (style: TextStyle[] | undefined) => void;
}) {
  return (
    <Row label={label}>
      <div className={SETTING_LINE}>
        <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder="None" className="min-w-0 flex-1" />
        {onStyle && <TextStyleButtons value={style} onChange={onStyle} />}
      </div>
    </Row>
  );
}

export const STYLE_ICONS: Record<TextStyle, React.ReactNode> = {
  bold: <TextBIcon />,
  italic: <TextItalicIcon />,
  underline: <TextUnderlineIcon />,
};

/** Bold, Italic, Underline: a button each, on a stepper's −, value and + (as the series'
 *  buttons), its icon as theirs; gray while on, as a stepper's. */
function TextStyleButtons({
  value,
  onChange,
}: {
  value: TextStyle[] | undefined;
  onChange: (style: TextStyle[] | undefined) => void;
}) {
  return (
    <div className={STEPPER_COLUMNS}>
      {TEXT_STYLES.map((s) => {
        const on = Boolean(value?.includes(s));
        return (
          <span key={s} className="flex justify-center">
            <Button
              size="icon"
              variant={on ? "default" : "ghost"}
              aria-label={STYLE_NAMES[s]}
              aria-pressed={on}
              title={STYLE_NAMES[s]}
              onClick={() => onChange(toggledStyle(value, s))}
              className="[&>svg]:size-3.5"
            >
              {STYLE_ICONS[s]}
            </Button>
          </span>
        );
      })}
    </div>
  );
}

/** A palette's colors in a small band. */
const PaletteBand = ({ palette }: { palette: GraphPalette }) => (
  <span
    className="h-3 w-16 shrink-0 rounded-sm border border-edge bg-origin-border"
    style={{ backgroundImage: paletteBackground(palette) }}
  />
);

/** The graph's palette: a native menu of them all (only gradients when `gradients`),
 *  Reverse Colors, and the window making or editing one of My Palettes. */
export function PaletteRow({
  value,
  gradients,
  onChange,
  onReverse,
}: {
  value: GraphPalette;
  gradients: boolean;
  onChange: (palette: GraphPalette) => void;
  onReverse: () => void;
}) {
  const [draft, setDraft] = React.useState<PaletteDraft | null>(null);
  const choose = () =>
    choosePalette(value, gradients, {
      pick: onChange,
      reverse: onReverse,
      create: (mine) => setDraft(draftFrom(value, mine)),
      edit: (palette, mine) => setDraft({ palette, mine, editing: palette.name }),
    });
  return (
    <Row label="Palette">
      <PopupButton label={paletteNamed(value.name)?.label ?? value.name} onClick={() => void choose()}>
        <PaletteBand palette={value} />
      </PopupButton>
      {draft && <PaletteDialog draft={draft} gradients={gradients} onClose={() => setDraft(null)} onDone={onChange} />}
    </Row>
  );
}

// Every mark of the panel (color, shape, line, pattern) fills about 80 % of its 20 px
// box, so they look the same size side by side, and has a thin edge (`--edge`) so a
// white mark shows in light mode and a black one in dark mode.
const HALO = "[filter:drop-shadow(0_0_0.5px_var(--edge))_drop-shadow(0_0_0.5px_var(--edge))]";

/** A point shape, drawn as in the menus (a circle's 24 of the 30 shown). */
function ShapeIcon({ shape, color }: { shape: PointShape; color: string }) {
  return (
    <svg viewBox="3 3 30 30" className={cn("size-5 shrink-0", isDotted(shape) && HALO)}>
      {isDotted(shape) ? (
        <>
          <path d={SHAPE_PATHS[shape]} fill="none" stroke={color} strokeWidth={3} />
          <path d={SHAPE_DOT} fill={color} />
        </>
      ) : (
        <path d={SHAPE_PATHS[shape]} fill={color} className="stroke-edge" strokeWidth={1.5} />
      )}
    </svg>
  );
}

/** A color, as every setting of one shows it: a dot with a thin edge. */
export const ColorDot = ({ color, className = "size-5" }: { color: string; className?: string }) => (
  <svg viewBox="0 0 36 36" className={cn("shrink-0", className)}>
    <circle cx="18" cy="18" r="14" className="fill-edge" />
    <circle cx="18" cy="18" r="12.5" fill={color} />
  </svg>
);

/** A series' color: the Series section's own icon (Phosphor's Palette), drawn in it. */
const ColorIcon = ({ color }: { color: string }) => (
  <PaletteIcon className={cn("size-5 shrink-0", HALO)} color={color} />
);

/** A line with its dashes, drawn as in the menus. */
export function LineIcon({ dash, color }: { dash: LineDash; color: string }) {
  return (
    <svg viewBox="0 0 36 36" className={cn("size-5 shrink-0", HALO)}>
      <path d="M4 18H32" stroke={color} strokeWidth={3} strokeDasharray={DASH_ARRAYS[dash].join(" ")} />
    </svg>
  );
}

/** A chip tinted with `color` under its pattern, as in the menus. */
function PatternIcon({ color, pattern }: { color: string; pattern?: FillPattern }) {
  const id = React.useId();
  return (
    <svg viewBox="0 0 20 20" className={cn("size-5 shrink-0", HALO)}>
      <pattern id={id} width={8} height={8} patternUnits="userSpaceOnUse">
        {pattern && <path d={PATTERN_PATHS[pattern]} stroke={color} strokeWidth={1.5} />}
      </pattern>
      <rect x={2} y={2} width={16} height={16} rx={2} fill={color} fillOpacity={TINT} stroke={color} />
      <rect x={2} y={2} width={16} height={16} rx={2} fill={`url(#${id})`} />
    </svg>
  );
}

/** What a series offers besides its color, while the graph draws it: its points'
 *  shape, its line's dashes, the pattern over its fill. */
interface SeriesOffer {
  shape?: boolean;
  dash?: boolean;
  pattern?: boolean;
}

// Where the series' 1, 2 or 3 columns sit, on a stepper's columns (`STEPPER_COLUMNS`), so
// they line up with the −/+ buttons below: the first on −, the last on +, a middle one on
// the value.
const SLOTS: Record<number, string[]> = {
  1: ["col-start-3"],
  2: ["col-start-1", "col-start-3"],
  3: ["col-start-1", "col-start-2", "col-start-3"],
};

/** `cells` in the series' columns. */
function SeriesColumns({ cells }: { cells: React.ReactNode[] }) {
  return (
    <div className={STEPPER_COLUMNS}>
      {cells.map((cell, i) => (
        <span key={i} className={cn("flex justify-center", SLOTS[cells.length]?.[i])}>
          {cell}
        </span>
      ))}
    </div>
  );
}

/** A button drawn as what it picks (`icon`), opening a native menu of pictures; as wide as
 *  a stepper's +, so a row's picture lines up with it. */
const PictureButton = ({ label, icon, onClick }: { label: string; icon: React.ReactNode; onClick: () => void }) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    onClick={onClick}
    className="flex size-6 items-center justify-center"
  >
    {icon}
  </button>
);

/** One series' name, then one button per thing it offers, each its own native menu:
 *  its color, then its points' shape, its line's dashes, its fill's pattern. Every
 *  series offers the same, so the buttons line up in columns, each saying what it sets on
 *  hover (its help tag). Only
 *  the color is drawn in color: the others in gray, so the columns read apart (their
 *  menus show the series' color). */
export function SeriesRow({
  label,
  palette,
  style,
  offer,
  onChange,
  setting,
}: {
  label: string;
  palette: GraphPalette;
  style: { color: string; shape: PointShape; dash: LineDash; pattern?: FillPattern };
  offer: SeriesOffer;
  onChange: (style: SeriesStyle) => void;
  /** A setting's name (the selected points' Mark), gray as every setting's, not a series'. */
  setting?: boolean;
}) {
  const { color } = style;
  const cells = [
    <PictureButton
      label={`${label} color: ${colorName(palette, color)}`}
      icon={<ColorIcon color={color} />}
      onClick={() => void chooseSwatch(palette, color, (c) => onChange({ color: c }))}
    />,
    offer.shape && (
      <PictureButton
        label={`${label} shape`}
        icon={<ShapeIcon shape={style.shape} color="currentColor" />}
        onClick={() => void chooseShape(style.shape, (shape) => onChange({ shape }), color)}
      />
    ),
    offer.dash && (
      <PictureButton
        label={`${label} line`}
        icon={<LineIcon dash={style.dash} color="currentColor" />}
        onClick={() => void chooseDash(style.dash, (dash) => onChange({ dash }), color)}
      />
    ),
    offer.pattern && (
      <PictureButton
        label={`${label} pattern`}
        icon={<PatternIcon color="currentColor" pattern={style.pattern} />}
        onClick={() => void choosePattern(color, style.pattern, (pattern) => onChange({ pattern }))}
      />
    ),
  ].filter(Boolean);
  return (
    <div className="flex items-center gap-1 text-secondary">
      <span className={cn("flex-1 truncate text-small", !setting && "text-primary")}>{label}</span>
      <SeriesColumns cells={cells} />
    </div>
  );
}

/** A color picked from a native menu, or none (`SAME_AS_FILL` reads as none): the color it
 *  takes by default, which `same` names ("Same as Fill"). Shown as a dot of the color. */
export function ColorRow({
  label,
  palette,
  color,
  same,
  onChange,
}: {
  label: string;
  palette: GraphPalette;
  color: string | undefined;
  same: string;
  onChange: (color: string | undefined) => void;
}) {
  const chosen = color && color !== SAME_AS_FILL ? color : undefined;
  return (
    <div className={SETTING_LINE}>
      <span className="text-small text-secondary">{label}</span>
      <button
        type="button"
        title={chosen && colorName(palette, chosen)}
        aria-label={label}
        className={cn("flex items-center text-small", chosen && "size-6 justify-center")}
        onClick={() => void chooseColor(palette, color, same, (c) => onChange(c === SAME_AS_FILL ? undefined : c))}
      >
        {!chosen ? (
          <>
            {same}
            {/* Over the steppers' +. */}
            <CaretUpDownIcon className="m-1.25 size-3.5 text-secondary" />
          </>
        ) : (
          <ColorDot color={chosen} />
        )}
      </button>
    </div>
  );
}

/** A thickness in pixels, by half pixels within its `limits` (GRAPH_LIMITS: from 0, none,
 *  for outlines): outlines, lines, error bars, axes. */
export function ThicknessRow({
  label,
  value,
  limits,
  onChange,
}: {
  label: string;
  value: number;
  limits: Limits;
  onChange: (v: number) => void;
}) {
  return (
    <Stepper label={`${label} (px)`} value={value} min={limits.min} max={limits.max} step={0.5} onChange={onChange} />
  );
}

/** A share in steps of 10 %, within its `limits` (1 = 100 %): how opaque a fill is, how
 *  wide a gap. */
export function PercentRow({
  label,
  value,
  limits,
  help,
  onChange,
}: {
  label: string;
  value: number;
  limits: Limits;
  help?: string;
  onChange: (v: number) => void;
}) {
  return (
    <Stepper
      label={`${label} (%)`}
      help={help}
      value={Math.round(value * 100)}
      min={limits.min * 100}
      max={limits.max * 100}
      step={10}
      onChange={(v) => onChange(v / 100)}
    />
  );
}

/** An outline: its thickness, and its color (`width` comes with it when an outline of
 *  none must show). The same rows for shapes, points and selected points. */
export function OutlineRows({
  palette,
  width,
  limits,
  color,
  onWidth,
  onColor,
}: {
  palette: GraphPalette;
  width: number;
  limits: Limits;
  color: string | undefined;
  onWidth: (width: number) => void;
  onColor: (color: string | undefined, width?: number) => void;
}) {
  return (
    <>
      <ThicknessRow label="Outline" value={width} limits={limits} onChange={onWidth} />
      <ColorRow
        label="Outline color"
        palette={palette}
        color={color}
        same="Same as Fill"
        onChange={(c) => onColor(c, visibleOutline(width, c))}
      />
    </>
  );
}

/** A line of a list of checkboxes, as tall as a list's rows: its name, then what is said of it. */
export function CheckLine({
  label,
  after,
  ...box
}: { label: string; after?: React.ReactNode } & React.ComponentProps<typeof Checkbox>) {
  return (
    <label className="flex h-6 items-center gap-2">
      <Checkbox {...box} />
      <span className="min-w-0 flex-1 truncate text-small">{label}</span>
      {after}
    </label>
  );
}

/** The rows of one thing in a section, under its name: set in, so they read as its own. */
export const SET_IN = "flex flex-col gap-1.5 pl-2.5";

/** A titled group of rows inside a section: what they all draw (Bars, Points…), a little
 *  apart from what is above it. */
export function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div data-group={title} className="mt-1.5 flex scroll-mt-8 flex-col gap-1.5 rounded-sm first:mt-0">
      <span className="-mb-1 flex h-6 items-center text-small font-medium text-primary">{title}</span>
      <div className={SET_IN}>{children}</div>
    </div>
  );
}

/** A choice drawn as a picture (`icon`), from a native menu of pictures. */
function PickRow({ label, icon, onClick }: { label: string; icon: React.ReactNode; onClick: () => void }) {
  return (
    <div className={cn(SETTING_LINE, "text-primary")}>
      <span className="text-small text-secondary">{label}</span>
      <PictureButton label={label} icon={icon} onClick={onClick} />
    </div>
  );
}

/** The shape of every point. */
export const ShapeRow = ({ value, onChange }: { value: PointShape; onChange: (shape: PointShape) => void }) => (
  <PickRow
    label="Shape"
    icon={<ShapeIcon shape={value} color="currentColor" />}
    onClick={() => void chooseShape(value, onChange)}
  />
);

/** The dashes of every line. */
export const DashRow = ({ value, onChange }: { value: LineDash; onChange: (dash: LineDash) => void }) => (
  <PickRow
    label="Dash"
    icon={<LineIcon dash={value} color="currentColor" />}
    onClick={() => void chooseDash(value, onChange)}
  />
);

/** A number field, blank (reading "Auto") when Helix chooses it: any number typed applies,
 *  when the field is left or on Return, so the graph doesn't redraw for each digit typed. */
export function NumRow({
  label,
  value,
  required,
  empty = "Auto",
  help,
  onChange,
}: {
  label: string;
  value?: number;
  /** A number it must hold: left blank, the field shows it again. */
  required?: boolean;
  /** What a blank field means. */
  empty?: string;
  help?: string;
  onChange: (v?: number) => void;
}) {
  const shown = value === undefined ? "" : String(value);
  return (
    <Row label={label} help={help}>
      <Input
        // A new key when the value changes elsewhere (Reset, Undo) shows it.
        key={shown}
        type="number"
        defaultValue={shown}
        placeholder={required ? undefined : empty}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        onBlur={(e) => {
          const typed = e.currentTarget.value;
          if (typed === shown) return;
          if (typed === "" && required) e.currentTarget.value = shown;
          else if (typed === "") onChange(undefined);
          else if (Number.isFinite(Number(typed))) onChange(Number(typed));
        }}
      />
    </Row>
  );
}

/** A button opening a native menu: what is chosen, then `children` (a picture of it) and ⌃⌄. */
export function PopupButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      className="flex h-7 w-full items-center gap-2 rounded-md bg-control px-2 text-regular"
      onClick={onClick}
    >
      <span className="truncate">{label}</span>
      <span className="flex-1" />
      {children}
      <CaretUpDownIcon className="size-3.5 shrink-0 text-secondary" />
    </button>
  );
}

/** A labelled single-select row built on Segmented. */
export function Choice<T extends string>({
  label,
  value,
  onChange,
  items,
  help,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  items: { value: T; label: string }[];
  help?: string;
}) {
  return (
    <Row label={label} help={help}>
      <Segmented value={value} onChange={onChange} options={items} />
    </Row>
  );
}

export function Toggle({
  label,
  checked,
  disabled,
  help,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  help?: string;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className={SETTING_LINE} title={help}>
      <span className={cn("text-small text-secondary", disabled && "opacity-40")}>{label}</span>
      <Switch checked={checked} disabled={disabled} onChange={onChange} />
    </label>
  );
}

/** A labelled column-picker Select. `allowNone` adds a "None" option (→ undefined). */
export function ColumnSelectRow({
  label,
  value,
  names,
  allowNone,
  help,
  onChange,
}: {
  label: string;
  value?: string;
  names: string[];
  allowNone?: boolean;
  help?: string;
  onChange: (v: string | undefined) => void;
}) {
  return (
    <Row label={label} help={help}>
      <Select
        value={value ?? ""}
        onChange={(v) => onChange(v || undefined)}
        placeholder={allowNone ? "None" : "Choose…"}
        options={names.map((n) => ({ value: n, label: n }))}
      />
    </Row>
  );
}

/** The drawing's width × height in px. A field applies when left or on Return, so a
 *  number half typed (the "6" of "640") isn't clamped on the way. */
export function SizeRow({
  width,
  height,
  onChange,
}: {
  width: number;
  height: number;
  onChange: (size: { width: number; height: number }) => void;
}) {
  const field = (key: "width" | "height", value: number) => (
    <Input
      // A new key when the size changes elsewhere (dragging an axis) shows the new value; the
      // field's own name in it, so a width equal to the height never shares the height's key.
      key={`${key}:${value}`}
      type="number"
      aria-label={key === "width" ? "Width" : "Height"}
      defaultValue={value}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      onBlur={(e) => {
        const typed = e.currentTarget.valueAsNumber;
        const next = Number.isFinite(typed) ? clamp(Math.round(typed), GRAPH_LIMITS[key]) : value;
        e.currentTarget.value = String(next);
        if (next !== value) onChange({ width, height, [key]: next });
      }}
    />
  );
  return (
    <Row label="Size (px)" help="The graph's size as exported, at 96 px per inch; dragging an axis sets it too.">
      <div className="flex items-center gap-1.5">
        {field("width", width)}
        <span className="text-small text-secondary">×</span>
        {field("height", height)}
      </div>
    </Row>
  );
}

/** What a section of the Format panel knows of the graph, and what it can do. */
export interface SectionContext {
  graphType: GraphType;
  tableType?: TableType;
  options: GraphOptions;
  set: SetOptions;
  /** The analyses of the graph's table: sources for significance stars and fitted lines. */
  analyses: ProjectNode[];
  /** The chosen analysis's pairs; null while it runs. */
  comparisons: SigComparison[] | null;
  seriesNames: string[];
  /** The data sets it can show or leave out (`choosableSets`). */
  sets: string[];
  /** Volcano on a grouped table: the groups it can compare (Helix computes the DEGs). */
  volcanoGroups?: string[];
  /** Its rows holding values of the two groups compared that gave no gene. */
  volcanoLeftOut: number;
  /** A volcano's P values under 0, which it can't draw. */
  volcanoBelowZero: number;
  /** The values at or under 0 a log axis can't show, on X and on Y. */
  logLeftOut: { x: number; y: number; y2: number };
  /** Every row holding data is titled by a number: connected lines can stand at them. */
  atValues: boolean;
  /** A histogram's typed bin width makes too many bins (its automatic ones are drawn). */
  binsTooMany: boolean;
  /** An XY table whose data sets hold replicates. */
  replicates: boolean;
  /** A table of summaries: each data set's mean, its error from the SD and N typed. */
  summary: boolean;
  numericNames: string[];
  allNames: string[];
  /** The chosen regression's failure, when it couldn't be fitted. */
  fitError: string | null;
  /** Starts `test` (its wizard), or with none opens the New Analysis picker; on `sets`
   *  (their wizard question answered) when given. */
  onNewAnalysis: (test?: AnalysisPickerValue, sets?: string[]) => void;
  /** Volcano: selects the genes named (comma-separated); returns the names no gene has. */
  onFindGenes: (query: string) => string[];
  /** Where a new reference line goes: the middle of the value axis as drawn. */
  newLineAt: number;
  /** The project's items: a reference line can come from any table's data set. */
  nodes: Record<string, ProjectNode>;
  /** The graph's table. */
  tableId: string | null;
}

/** What an error bar or a reference line's band can show. */
export const ERROR_ITEMS = [
  { value: "none" as const, label: "None" },
  { value: "sd" as const, label: "SD" },
  { value: "sem" as const, label: "SEM" },
  { value: "ci" as const, label: "95% CI" },
];
