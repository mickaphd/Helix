// The Helix project file (.hlx): plain JSON, described in FILE-FORMAT.md, so a
// project is never locked into Helix.
//
// A file must keep opening across versions, in both directions:
//   1. Fields are only ever added, never renamed or removed.
//   2. Reading forgives: names match whatever their case, a value of the wrong
//      type falls back to its default, a broken item is skipped on its own, and
//      fields this version doesn't know are kept, so saving doesn't lose them.
// `schemaVersion` is informative; nothing branches on it. `helix`, the version that wrote
// the file, says when a newer one did: what it alone knows may not outlive a save.

import { version } from "../../package.json";
import {
  DEFAULT_GRAPH_OPTIONS,
  FILL_PATTERNS,
  GRAPH_CHOICES,
  GRAPH_LIMITS,
  MAX_REF_LINES,
  REF_BANDS,
  REF_LINE_WIDTH,
  DRAWING_KINDS,
  REF_LABEL_PLACES,
  clamp,
  type Limits,
  type GraphOptions,
  type GraphPalette,
  NODE_NAMES,
  type NodeType,
  type Figure,
  type Panel,
  type PageSize,
  PAGES,
  PANEL_WIDTH,
  IMAGE_SIZE,
  PALETTE_KINDS,
  type PaletteColor,
  type PaletteKind,
  type Place,
  type PointStyle,
  type ProjectNode,
  type RefLine,
  type Drawing,
  DRAWING_FONT_SIZE,
  SAME_AS_FILL,
  type SeriesStyle,
  type Factors,
  type TableData,
  type Transform,
  TAG_COLORS,
  TEXT_STYLES,
  type TextStyle,
  type TableFolder,
  type TagColor,
  TRANSFORMS,
  Z_WITHIN,
  SUMMARIES,
  SUMMARY_TABLES,
  isOneOf,
  type TableType,
} from "./types";
import {
  type AnalysisParams,
  ANOVA_POSTHOCS,
  CORRECTIONS,
  CURVE_COMPARISONS,
  CORRELATION_METHODS,
  CORRELATION_MODES,
  CURVE_TESTS,
  CONTINGENCY_TESTS,
  DOSE_MODELS,
  NONLINEAR_MODELS,
  POSTHOC_TARGETS,
  RANK_POSTHOCS,
  ROUT_Q,
  EC_ANYTHING,
  TAILS,
  TWO_WAY_DESIGNS,
} from "../stats/types";
import { NAMED_COLORS, mix, paletteNamed, savedPalette } from "../lib/palettes";
import { TABLES } from "../views/tables";
import { GRAPHS, graphOptions } from "../views/graphs";
import { ANALYSES } from "../stats";
import { isGrouped } from "../lib/dataset";
import { seriesKeyOf } from "../lib/columns";
import { relativePath } from "../lib/paths";
import { regroupTable, summaryColumns } from "../views/tables/table-data";
import { styledRuns, textOf } from "../lib/note-runs";
import { transformTable } from "../lib/transform";

export const PROJECT_FILE_EXTENSION = "hlx";

export interface ProjectFilePayload {
  nodes: Record<string, ProjectNode>;
  rootOrder: string[];
  /** Each table's analyses and graphs, in sidebar order. */
  childOrder: Record<string, string[]>;
  activeNodeId: string | null;
}

/** What a recovery copy says of its project (recovery.rs): its file, if it was saved once,
 *  and that file's stamp (`fileStamp`) as the project knew it. */
export interface Recovery {
  path: string | null;
  title: string;
  stamp: string | null;
}

/** What tells a file's text from another's: when it was saved, and its length (for a file
 *  changed by another program than Helix). */
export const fileStamp = (text: string) => `${/"savedAt": *"([^"]*)"/.exec(text)?.[1]} ${text.length}`;

// ── Writing ──────────────────────────────────────────────────────────────

/** The project as its file's text; written at `path`, the images of its figures are found
 *  from its folder first (`relative`; one found nowhere keeps its own). */
export function serializeProjectFile(
  { nodes, rootOrder, childOrder, activeNodeId }: ProjectFilePayload,
  path?: string | null,
  recovery?: Recovery,
): string {
  const withImages = (n: ProjectNode): ProjectNode => {
    if (!path || !n.figure?.panels.some((p) => p.image)) return n;
    const panels = n.figure.panels.map((p) =>
      p.image ? { ...p, image: { ...p.image, relative: p.image.relative ?? relativePath(path, p.image.path) } } : p,
    );
    return { ...n, figure: { ...n.figure, panels } };
  };
  const project: ProjectFilePayload = {
    nodes: Object.fromEntries(Object.entries(nodes).map(([id, n]) => [id, withImages(n)])),
    rootOrder,
    childOrder,
    activeNodeId,
  };
  const savedAt = new Date().toISOString();
  return format({ app: "helix", helix: version, schemaVersion: 1, savedAt, recovery, project }, "") + "\n";
}

/** Indented JSON, with each list of plain values (a table row, the column names)
 *  on one line, so a table reads row by row. */
function format(value: unknown, indent: string): string {
  if (typeof value !== "object" || value === null) return JSON.stringify(value);
  if (Array.isArray(value) && value.every((v) => typeof v !== "object" || v === null)) return JSON.stringify(value);
  const inner = indent + "  ";
  const items = Array.isArray(value)
    ? value.map((v) => inner + format(v, inner))
    : Object.entries(value)
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => `${inner}${JSON.stringify(k)}: ${format(v, inner)}`);
  const [open, close] = Array.isArray(value) ? "[]" : "{}";
  return items.length ? `${open}\n${items.join(",\n")}\n${indent}${close}` : open + close;
}

// ── Reading ──────────────────────────────────────────────────────────────

/** What the user should know of a file opened: something in it that couldn't be read as is,
 *  or a recovery copy; one `setAside` can be shown in the Finder. */
export interface ProjectIssue {
  message: string;
  setAside?: boolean;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const lower = (v: unknown) => (typeof v === "string" ? v.toLowerCase() : v);
/** `obj` without its empty (undefined) fields. */
const defined = <T extends object>(obj: T) =>
  Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as T;

/** `obj` with its known keys spelled as Helix writes them, whatever their case. */
function canonical(obj: Obj, keys: readonly string[]): Obj {
  const spelling = new Map(keys.map((k) => [k.toLowerCase(), k]));
  return Object.fromEntries(Object.entries(obj).map(([k, v]) => [spelling.get(k.toLowerCase()) ?? k, v]));
}

// Every field Helix knows, per level. The `satisfies` checks make TypeScript
// flag any field added to a type but not listed here.
const FILE_KEYS = ["app", "helix", "schemaVersion", "savedAt", "project"];
const PROJECT_KEYS = ["nodes", "rootOrder", "childOrder", "activeNodeId"] satisfies (keyof ProjectFilePayload)[];
// prettier-ignore
const NODE_KEYS = Object.keys({
  id: 1, type: 1, name: 1, parentId: 1, tableType: 1, data: 1, transform: 1, notes: 1, noteRuns: 1, tags: 1, folder: 1,
  analysisType: 1, analysisParams: 1, graphType: 1, graphOptions: 1, figure: 1,
} satisfies Record<keyof ProjectNode, 1>);
// prettier-ignore
const DATA_KEYS = Object.keys({
  columns: 1, rows: 1, groups: 1, replicates: 1, summary: 1, excluded: 1,
  widths: 1, freezeTitle: 1, factors: 1,
} satisfies Record<keyof TableData, 1>);

// Graph options without a default, by the kind of value they hold.
type OptionalOption = {
  [K in keyof GraphOptions]-?: undefined extends GraphOptions[K] ? K : never;
}[keyof GraphOptions];
// prettier-ignore
const OPTIONAL_OPTIONS = {
  yMin: "number", yMax: "number", yStep: "number", xMin: "number", xMax: "number", xStep: "number", binWidth: "number",
  y2Min: "number", y2Max: "number", y2Step: "number", y2Sets: "texts", noTitles: "texts",
  titleStyle: "textStyle", xTitleStyle: "textStyle", yTitleStyle: "textStyle", y2TitleStyle: "textStyle",
  sigAnalysisId: "text", sigPairs: "texts", sigSize: "number", regAnalysisId: "text", xVariable: "text", yVariable: "text",
  volcanoX: "text", volcanoY: "text", volcanoLabel: "text", volcanoGroupA: "text", volcanoGroupB: "text",
  palette: "palette", series: "styles", points: "pointStyles",
  outlineColor: "color", pointOutlineColor: "color", errorColor: "color", lineColor: "color", fitColor: "color", bandColor: "color", fitDash: "dash",
  legend: "place", note: "place", refLines: "refLines", drawings: "drawings", sets: "texts", sigShifts: "shifts",
} as const satisfies Record<OptionalOption, keyof typeof READ_OPTION>;
// Options whose text is the user's (titles, column names), not a choice from a list.
const FREE_TEXT_OPTIONS = new Set(["title", "xLabel", "yLabel", "y2Label"]);

// Every graph option offering choices has its list, and every number its limits.
type ChoiceOption = {
  [K in keyof GraphOptions]-?: string extends GraphOptions[K] ? never : GraphOptions[K] extends string ? K : never;
}[keyof GraphOptions];
type NumberOption = { [K in keyof GraphOptions]-?: GraphOptions[K] extends number ? K : never }[keyof GraphOptions];
GRAPH_CHOICES satisfies Record<ChoiceOption, readonly string[]>;
GRAPH_LIMITS satisfies Record<NumberOption, Limits>;

// What each analysis param holds: a choice from its list, yes/no, a number (within its
// limits), or the user's names (of columns). The R code is written with them: anything
// else is left out (the test takes its default), so a file can't slip R code into it.
type ParamKey = AnalysisParams extends infer P ? (P extends unknown ? keyof P : never) : never;
type ParamKind = "yes/no" | "number" | "name" | "names" | readonly string[] | Limits;
// prettier-ignore
const PARAMS = {
  paired: "yes/no", gaussian: "yes/no", equalVariance: "yes/no", ratio: "yes/no", forceOrigin: "yes/no",
  pooledSd: "yes/no", equalSd: "yes/no", sphericity: "yes/no", interpolate: "yes/no", rout: "yes/no",
  grubbs: "yes/no", lognormal: "yes/no", mixed: "yes/no",
  tails: TAILS, posthoc: [...ANOVA_POSTHOCS, ...RANK_POSTHOCS], model: NONLINEAR_MODELS, method: CORRELATION_METHODS,
  mode: CORRELATION_MODES, design: TWO_WAY_DESIGNS, posthocTarget: POSTHOC_TARGETS, correction: CORRECTIONS,
  curveTest: CURVE_TESTS, compare: CURVE_COMPARISONS, test: CONTINGENCY_TESTS,
  hypotheticalValue: "number", baseline: "number", q: ROUT_Q, ecx: EC_ANYTHING,
  x: "name", y: "name", dependent: "name", reference: "name", control: "name", compareWith: "name",
  ys: "names", datasets: "names", predictors: "names", sets: "names", compared: "names",
} satisfies Record<ParamKey, ParamKind>;

const isFiniteNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isCount = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0;
const cellText = (v: unknown) =>
  typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : null;

const isHex = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);

const isWord = (v: unknown) =>
  typeof v === "boolean" || isFiniteNumber(v) || (typeof v === "string" && /^[a-z0-9.-]+$/.test(v));

/** Whether `key` is one of `list`'s own entries (not a name every object has, as "constructor"). */
const isIn = (list: object, key: unknown) => typeof key === "string" && Object.hasOwn(list, key);

const isNamed = (v: unknown): v is PaletteColor => typeof v === "string" && Object.hasOwn(NAMED_COLORS, v);

/** Named colors (Helix 1.0's), by key. */
function colors(v: unknown): Record<string, PaletteColor> | undefined {
  if (!isObj(v)) return undefined;
  const out = Object.entries(v)
    .map(([k, c]) => [k, lower(c)] as const)
    .filter((e): e is [string, PaletteColor] => isNamed(e[1]));
  return out.length ? Object.fromEntries(out) : undefined;
}

/** `v` when it is one of `choices`, whatever its case. */
const oneOf = <T extends string>(choices: readonly T[], v: unknown) => choices.find((c) => c === lower(v));

/** A number brought within `limits`; anything else, none. */
const within = (v: unknown, limits: Limits) => (isFiniteNumber(v) ? clamp(v, limits) : undefined);

/** A palette as a file holds it (a project's graph, My Palettes), or nothing if broken. */
export function readPalette(v: unknown): GraphPalette | undefined {
  if (!isObj(v)) return undefined;
  const p = canonical(v, ["name", "kind", "colors", "reversed"]);
  const colors = Array.isArray(p.colors) ? p.colors.filter(isHex) : [];
  if (typeof p.name !== "string" || !colors.length) return undefined;
  const kind = oneOf(PALETTE_KINDS, p.kind) ?? "categorical";
  // A gradient runs between two colors at least: one alone is taken at both ends.
  if (kind !== "categorical" && colors.length === 1) colors.push(colors[0]);
  return defined({ ...p, name: p.name, kind, colors, reversed: p.reversed === true || undefined });
}

/** Each series' style, keeping what this version doesn't know of it. */
function readStyles(v: unknown): Record<string, SeriesStyle> | undefined {
  if (!isObj(v)) return undefined;
  const out = Object.entries(v)
    .filter((e): e is [string, Obj] => isObj(e[1]))
    .map(([key, raw]) => {
      const style = canonical(raw, ["color", "shape", "dash", "pattern"]);
      const shape = oneOf(GRAPH_CHOICES.pointShape, style.shape);
      const dash = oneOf(GRAPH_CHOICES.lineDash, style.dash);
      const pattern = oneOf(FILL_PATTERNS, style.pattern);
      return [
        key,
        defined({ ...style, color: isHex(style.color) ? style.color : undefined, shape, dash, pattern }),
      ] as const;
    })
    .filter(([, style]) => Object.keys(style).length);
  return out.length ? Object.fromEntries(out) : undefined;
}

/** A position, both coordinates numbers. */
const readPlace = (v: unknown): Place | undefined =>
  isObj(v) && isFiniteNumber(v.x) && isFiniteNumber(v.y) ? { x: v.x, y: v.y } : undefined;

/** Reference lines: each at a finite value, its dashes one of the list (else dashed), its
 *  thickness within the lines' limits, a color or none, a text or none; ten at most. */
function readRefLines(v: unknown): RefLine[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = v
    .filter((l): l is Obj => isObj(l) && isFiniteNumber(l.value))
    .slice(0, MAX_REF_LINES)
    .map((raw) => {
      // prettier-ignore
      const l = canonical(raw, [
        "value", "from", "band", "error", "bandFill", "bandColor", "dash", "width", "color", "label", "labelPlace",
      ]);
      const from = isObj(l.from) ? canonical(l.from, ["table", "set"]) : {};
      return defined({
        ...l,
        value: l.value as number,
        from:
          typeof from.table === "string" && typeof from.set === "string"
            ? { table: from.table, set: from.set }
            : undefined,
        band: oneOf(REF_BANDS, l.band),
        error: isFiniteNumber(l.error) && l.error > 0 ? l.error : undefined,
        bandFill: within(l.bandFill, GRAPH_LIMITS.bandFill),
        bandColor: isHex(l.bandColor) ? l.bandColor : undefined,
        dash: oneOf(GRAPH_CHOICES.lineDash, l.dash) ?? "dash",
        width: within(l.width, REF_LINE_WIDTH) ?? 1,
        color: isHex(l.color) ? l.color : undefined,
        label: typeof l.label === "string" && l.label ? l.label : undefined,
        labelPlace: oneOf(REF_LABEL_PLACES, l.labelPlace),
      }) as RefLine;
    });
  return out.length ? out : undefined;
}

// A rectangle's or an ellipse's outline may be 0 (filled alone).
const fills = (kind: string | undefined) => kind === "rect" || kind === "ellipse";

/** The drawings of a graph: each of a known kind, at finite places (a text's text, the ends
 *  or corners of the others), its style within the limits every line, fill and text takes;
 *  one that isn't is left out alone. What this version doesn't know of one is kept. */
export function readDrawings(v: unknown): Drawing[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = v
    .filter(isObj)
    .map((raw) => {
      // prettier-ignore
      const d = canonical(raw, [
        "kind", "x0", "y0", "x1", "y1", "color", "width", "dash", "fill", "opacity", "text", "fontSize", "textColor", "textStyle", "align", "behind",
      ]);
      const kind = oneOf(DRAWING_KINDS, d.kind);
      const text = typeof d.text === "string" && d.text ? d.text : undefined;
      const placed =
        isFiniteNumber(d.x0) &&
        isFiniteNumber(d.y0) &&
        (kind === "text" ? text !== undefined : isFiniteNumber(d.x1) && isFiniteNumber(d.y1));
      if (!kind || !placed) return undefined;
      return defined({
        ...d,
        kind,
        color: isHex(d.color) ? d.color : undefined,
        // A rectangle or an ellipse may have no outline (filled alone); a line always shows.
        width: within(d.width, { ...GRAPH_LIMITS.lineWidth, ...(fills(kind) && { min: 0 }) }) ?? 1.5,
        dash: oneOf(GRAPH_CHOICES.lineDash, d.dash) ?? "solid",
        fill: isHex(d.fill) ? d.fill : undefined,
        opacity: within(d.opacity, GRAPH_LIMITS.fill),
        text,
        fontSize: within(d.fontSize, DRAWING_FONT_SIZE),
        textColor: isHex(d.textColor) ? d.textColor : undefined,
        textStyle: readTextStyle(d.textStyle),
        align: oneOf(["left", "right"] as const, d.align),
        behind: d.behind === true && kind !== "text" && kind !== "arrow" ? true : undefined,
      }) as Drawing;
    })
    .filter((d): d is Drawing => d !== undefined);
  return out.length ? out : undefined;
}

/** A text's style: the ones Helix knows, in their order; none, undefined. */
function readTextStyle(v: unknown): TextStyle[] | undefined {
  const out = Array.isArray(v) ? TEXT_STYLES.filter((s) => v.some((t) => lower(t) === s)) : [];
  return out.length ? out : undefined;
}

/** Each point's style, keeping what this version doesn't know of it. */
function readPointStyles(v: unknown): Record<string, PointStyle> | undefined {
  if (!isObj(v)) return undefined;
  const out = Object.entries(v)
    .filter((e): e is [string, Obj] => isObj(e[1]) && /#\d+$/.test(e[0]))
    .map(([key, raw]) => {
      const p = canonical(raw, ["color", "size", "shape", "fill", "outline", "outlineColor", "label", "labelOffset"]);
      const shape = oneOf(GRAPH_CHOICES.pointShape, p.shape);
      const color = isHex(p.color) ? p.color : undefined;
      const outlineColor = isHex(p.outlineColor)
        ? p.outlineColor
        : lower(p.outlineColor) === SAME_AS_FILL
          ? SAME_AS_FILL
          : undefined;
      const label = p.label === true || undefined;
      const labelOffset = readPlace(p.labelOffset);
      const size = within(p.size, GRAPH_LIMITS.pointSize);
      const fill = within(p.fill, GRAPH_LIMITS.pointFill);
      const outline = within(p.outline, GRAPH_LIMITS.pointOutline);
      return [key, defined({ ...p, color, size, shape, fill, outline, outlineColor, label, labelOffset })] as const;
    })
    .filter(([, style]) => Object.keys(style).length);
  return out.length ? Object.fromEntries(out) : undefined;
}

const READ_OPTION = {
  number: (v: unknown) => (isFiniteNumber(v) ? v : undefined),
  text: (v: unknown) => (typeof v === "string" ? v : undefined),
  texts: (v: unknown) => (Array.isArray(v) && v.every((s) => typeof s === "string") ? v : undefined),
  palette: readPalette,
  styles: readStyles,
  pointStyles: readPointStyles,
  place: readPlace,
  // Numbers by name, the others left out.
  shifts: (v: unknown) =>
    isObj(v) ? Object.fromEntries(Object.entries(v).filter(([, n]) => isFiniteNumber(n))) : undefined,
  refLines: readRefLines,
  drawings: readDrawings,
  textStyle: readTextStyle,
  color: (v: unknown) => (isHex(v) ? v : undefined),
  dash: (v: unknown) => oneOf(GRAPH_CHOICES.lineDash, v),
};

/** Colors a table kept for its graphs before Helix 1.0.3: its series' and its cells'. */
type TableColors = { series?: Record<string, PaletteColor>; cells?: Record<string, PaletteColor> };

/** A table's data, put straight: no value that is neither text nor a number, or beyond its last
 *  column (`lost` counts those left out), exclusions and widths only on cells and columns it has, and a grouped table's
 *  groups and sub-columns those of its columns ("A:Y1"…). */
function readData(raw: Obj, type: unknown): { data: TableData; colors: TableColors; lost: number } | null {
  const { seriesColors, pointColors, ...d } = canonical(raw, [...DATA_KEYS, "seriesColors", "pointColors"]);
  if (!Array.isArray(d.columns) || !Array.isArray(d.rows)) return null;
  const columns = d.columns.map((c) => cellText(c) ?? "");
  if (!columns.length) columns.push("Title");
  let lost = 0;
  const rows = d.rows.map((row: unknown) => {
    const cells = Array.isArray(row) ? row.map((c) => cellText(c) || null) : [];
    const read = cells.slice(0, columns.length);
    const held = Array.isArray(row) ? row.filter((c) => c !== null && c !== "") : [row].filter((c) => c != null);
    lost += held.length - read.filter((c) => c !== null).length;
    return read;
  });
  const lead = type === "xy" ? 2 : 1;
  // A table of summaries: a Column, Grouped or XY table's data sets of Mean, SD (or SEM) and
  // N, every column after the lead one of these ("A:Mean"…; one missing is put back below);
  // else the table holds values, its columns as they are. A Column table's holds one row.
  const kind = lower(d.summary);
  const summary =
    SUMMARY_TABLES.includes(type as TableType) &&
    isOneOf(SUMMARIES, kind) &&
    isCount(d.groups) &&
    isCount(d.replicates) &&
    columns.length > lead &&
    columns.slice(lead).every((c) => summaryColumns(kind).some((sub) => c.endsWith(`:${sub}`)));
  if (summary && type === "column") for (const row of rows.splice(1)) lost += row.filter((c) => c !== null).length;
  const onCell = (k: unknown): k is string => {
    const [r, c] = typeof k === "string" && /^\d+,\d+$/.test(k) ? k.split(",").map(Number) : [Infinity];
    return r < rows.length && c < columns.length;
  };
  const excluded = Array.isArray(d.excluded) ? d.excluded.filter(onCell) : [];
  const widths = isObj(d.widths)
    ? Object.fromEntries(
        Object.entries(d.widths).filter(([name, w]) => columns.includes(name) && isFiniteNumber(w) && w > 0),
      )
    : {};
  // Groups of sub-columns: a Grouped table's, an XY table's data sets of replicates (after
  // X), or a table of summaries'. A Grouped table always has some, counted again below.
  const counted = isCount(d.groups) && isCount(d.replicates);
  const grouping = summary || type === "grouped" || (type === "xy" && counted);
  let data = defined({
    ...d,
    columns,
    rows,
    groups: grouping ? (counted ? d.groups : 1) : undefined,
    replicates: grouping ? (counted ? d.replicates : 1) : undefined,
    summary: summary ? kind : undefined,
    excluded: excluded.length ? excluded : undefined,
    widths: Object.keys(widths).length ? (widths as Record<string, number>) : undefined,
    freezeTitle: d.freezeTitle === true || undefined,
    factors: factorsOf(d.factors),
  } as TableData);
  if (isGrouped(data) && columns.length > lead) {
    const groups = [...new Set(columns.slice(lead).map(seriesKeyOf))];
    const replicates = Math.max(...groups.map((g) => columns.slice(lead).filter((c) => seriesKeyOf(c) === g).length));
    if (groups.length !== data.groups || replicates !== data.replicates || summary)
      data = defined(regroupTable(data, groups.length, replicates, type === "xy" ? "xy" : "grouped"));
  }
  return { data, colors: { series: colors(seriesColors), cells: colors(pointColors) }, lost };
}

/** A grouped table's factors: their names as typed, none when blank. */
function factorsOf(v: unknown): Factors | undefined {
  if (!isObj(v)) return undefined;
  const f = canonical(v, ["groups", "rows"]);
  const name = (x: unknown) => cellText(x)?.trim() || undefined;
  const factors = defined({ groups: name(f.groups), rows: name(f.rows) });
  return Object.keys(factors).length ? factors : undefined;
}

/** What a graph of each type drew before 1.1.5, when these had no setting yet. */
const BEFORE_1_1_5 = (o: Obj): Record<string, Obj> => ({
  "grouped-lines": { showPoints: true },
  "qq-plot": { fitWidth: o.lineWidth ?? 2, fitDash: undefined, fitColor: undefined },
  residuals: { fitWidth: 1, fitDash: undefined, fitColor: undefined },
  survival: { pointSize: 9, pointOutline: 1.5, errorColor: undefined },
  volcano: { lineWidth: 1, lineDash: "dash" },
});

/** Every option, of the right type, one of its choices and within its limits: a missing
 *  or wrong one takes its default, a number beyond its limits the nearest it can be. */
function readOptions(raw: unknown, type?: string): GraphOptions {
  const known = [...Object.keys(DEFAULT_GRAPH_OPTIONS), ...Object.keys(OPTIONAL_OPTIONS)];
  const { heatmapShowScale, ...o } = isObj(raw) ? canonical(raw, [...known, "heatmapShowScale"]) : ({} as Obj);
  // Before 1.1.5 a heatmap's color legend had its own switch, now every graph's `showLegend`.
  if (heatmapShowScale === false && o.showLegend === undefined) o.showLegend = false;
  // Before 1.1.5 (no `errorStyle`), what has since become a setting was drawn as it was then.
  if (o.errorStyle === undefined) Object.assign(o, BEFORE_1_1_5(o)[type ?? ""], { sigWidth: 1.2 });
  const out: Obj = { ...o, ...DEFAULT_GRAPH_OPTIONS };
  for (const [key, fallback] of Object.entries(DEFAULT_GRAPH_OPTIONS)) {
    const v = typeof o[key] === "string" && !FREE_TEXT_OPTIONS.has(key) ? lower(o[key]) : o[key];
    const choices: readonly unknown[] | undefined = isIn(GRAPH_CHOICES, key)
      ? GRAPH_CHOICES[key as ChoiceOption]
      : undefined;
    if (typeof v !== typeof fallback || (typeof v === "number" && !Number.isFinite(v))) continue;
    if (!choices || choices.includes(v)) out[key] = v;
  }
  for (const [key, kind] of Object.entries(OPTIONAL_OPTIONS)) out[key] = READ_OPTION[kind](o[key]);
  for (const [key, limits] of Object.entries(GRAPH_LIMITS))
    if (out[key] !== undefined) out[key] = within(out[key], limits);
  return defined(out) as unknown as GraphOptions;
}

function readParam(kind: ParamKind, v: unknown): unknown {
  if (kind === "yes/no") return typeof v === "boolean" ? v : undefined;
  if (kind === "number") return isFiniteNumber(v) ? v : undefined;
  if (kind === "name") return typeof v === "string" ? v : undefined;
  if (kind === "names") return Array.isArray(v) && v.every((s) => typeof s === "string") ? v : undefined;
  return Array.isArray(kind) ? oneOf(kind, v) : within(v, kind as Limits);
}

function readParams(raw: unknown): AnalysisParams | undefined {
  if (!isObj(raw)) return undefined;
  const p = canonical(raw, Object.keys(PARAMS));
  // A param this version doesn't know is kept as a plain word.
  const read = (k: string, v: unknown) =>
    isIn(PARAMS, k) ? readParam(PARAMS[k as ParamKey], v) : isWord(lower(v)) ? lower(v) : undefined;
  return defined(Object.fromEntries(Object.entries(p).map(([k, v]) => [k, read(k, v)]))) as unknown as AnalysisParams;
}

const TRANSFORM_KEYS = ["from", "kind", "control", "within"] satisfies (keyof Transform)[];

/** How a table is computed from another: a known kind, of a table (checked once every
 *  item is read), with the control a percent needs. */
function readTransform(raw: unknown): Transform | undefined {
  if (!isObj(raw)) return undefined;
  const t = canonical(raw, TRANSFORM_KEYS);
  const kind = oneOf(TRANSFORMS, t.kind);
  const control = cellText(t.control);
  if (typeof t.from !== "string" || !kind || (kind === "percent-of-control" && control == null)) return undefined;
  if (kind === "percent-of-control") return { from: t.from, kind, control: control! };
  if (kind === "z-score") return { from: t.from, kind, within: oneOf(Z_WITHIN, t.within) ?? "set" };
  return { from: t.from, kind };
}

/** A figure's page and its placed graphs (those of graphs the file has: kept by `parseProjectFile`). */
function readFigure(v: unknown): Figure {
  // What this version doesn't know of a figure or a panel is kept.
  const { drawings: raw, ...f } = isObj(v) ? canonical(v, ["page", "landscape", "panels", "drawings"]) : {};
  const panels = (Array.isArray(f.panels) ? f.panels : []).flatMap((raw): Panel[] => {
    const p = isObj(raw) ? canonical(raw, ["graph", "image", "x", "y", "width"]) : {};
    const width = within(p.width, PANEL_WIDTH);
    if (!isFiniteNumber(p.x) || !isFiniteNumber(p.y) || width === undefined) return [];
    // A graph, or an image (then never a graph too).
    const { graph, ...rest } = p as Record<string, unknown>;
    const placed = { ...rest, x: p.x, y: p.y, width };
    if (p.image === undefined) return typeof graph === "string" ? [{ ...placed, graph }] : [];
    const i = isObj(p.image) ? canonical(p.image, ["path", "relative", "width", "height"]) : {};
    const size = [i.width, i.height].flatMap((n) => (isFiniteNumber(n) && n > 0 ? [clamp(n, IMAGE_SIZE)] : []));
    if (typeof i.path !== "string" || !i.path || size.length < 2) return [];
    const relative = typeof i.relative === "string" ? { relative: i.relative } : {};
    return [{ ...placed, image: { ...i, path: i.path, ...relative, width: size[0], height: size[1] } }];
  });
  const drawings = readDrawings(raw);
  return {
    ...f,
    page: oneOf(Object.keys(PAGES) as PageSize[], f.page) ?? "a4",
    landscape: f.landscape === true,
    panels,
    ...(drawings && { drawings }),
  };
}

/** `tableColors`: where a table leaves the colors it kept for its graphs. */
function readNode(
  id: string,
  raw: unknown,
  issues: ProjectIssue[],
  tableColors: Record<string, TableColors>,
): ProjectNode | null {
  if (!isObj(raw)) return null;
  const n = canonical(raw, NODE_KEYS);
  const type = lower(n.type) as NodeType;
  if (!isIn(NODE_NAMES, type)) return null;
  const node = {
    ...n,
    id,
    type,
    name: cellText(n.name) ?? "Untitled",
    parentId: typeof n.parentId === "string" ? n.parentId : null,
  } as ProjectNode;
  // A note is text, never empty.
  if (typeof n.notes === "string" && n.notes) node.notes = n.notes;
  else delete node.notes;
  // How its words are written, while it is of that very text (an older Helix edits the text alone).
  const runs = styledRuns(
    (Array.isArray(n.noteRuns) ? n.noteRuns : []).map((r: unknown) =>
      isObj(r) ? { text: cellText(r.text) ?? "", style: readTextStyle(r.style) } : { text: "" },
    ),
  );
  if (runs && textOf(runs) === node.notes) node.noteRuns = runs;
  else delete node.noteRuns;
  // Tags: the known colors it names, once each, in their order.
  const named = Array.isArray(n.tags) ? n.tags.map(lower) : [];
  const tags = (Object.keys(TAG_COLORS) as TagColor[]).filter((c) => named.includes(c));
  if (tags.length) node.tags = tags;
  else delete node.tags;
  // Its folder: a table's alone, with an id and a name; a color unknown is none.
  const folder = type === "table" && isObj(n.folder) ? canonical(n.folder, ["id", "name", "color"]) : undefined;
  const folderName = cellText(folder?.name)?.trim();
  if (folder && typeof folder.id === "string" && folder.id && folderName) {
    const color = oneOf(Object.keys(TAG_COLORS) as TagColor[], folder.color);
    node.folder = defined({ ...folder, name: folderName, color }) as unknown as TableFolder;
  } else delete node.folder;

  if (type === "table") {
    const read = isObj(n.data) ? readData(n.data, lower(n.tableType)) : null;
    if (!read) return null;
    node.data = read.data;
    tableColors[id] = read.colors;
    if (read.lost) {
      const values = read.lost === 1 ? "1 value was" : `${read.lost} values were`;
      issues.push({ message: `${values} left out of table “${node.name}”: unreadable, or beyond its last column.` });
    }
    node.parentId = null;
    node.transform = readTransform(n.transform);
    if (!node.transform) delete node.transform;
    node.tableType = lower(n.tableType) as ProjectNode["tableType"];
    if (!isIn(TABLES, node.tableType)) {
      issues.push({
        message: `Table “${node.name}” has a type this version doesn't know; it opens as a Column table.`,
      });
      node.tableType = "column";
    }
  } else if (type === "figure") {
    delete node.transform;
    node.parentId = null;
    node.figure = readFigure(n.figure);
  } else if (type === "analysis") {
    delete node.transform; // a table's alone
    node.analysisType = lower(n.analysisType) as ProjectNode["analysisType"];
    node.analysisParams = readParams(n.analysisParams);
    if (!isIn(ANALYSES, node.analysisType)) {
      issues.push({ message: `Analysis “${node.name}” uses a test this version doesn't know.` });
    }
  } else {
    delete node.transform;
    node.graphType = lower(n.graphType) as ProjectNode["graphType"];
    node.graphOptions = readOptions(n.graphOptions, node.graphType);
    if (!isIn(GRAPHS, node.graphType) && (node.graphType as string) !== DOSE_GRAPH) {
      issues.push({ message: `Graph “${node.name}” uses a chart this version doesn't know.` });
    }
  }
  return node;
}

/** Whether `a` and `b` hold the same, whatever the order of their fields (an undefined one is none). */
function alike(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((v, i) => alike(v, b[i]));
  if (!isObj(a) || !isObj(b)) return false;
  return Object.keys({ ...a, ...b }).every((k) => alike(a[k], b[k]));
}

/** Reads a `.hlx` file forgivingly. `{ error }` only when nothing usable remains;
 *  otherwise the project, what the user should know about it, and whether Helix changed
 *  anything as it read it (`updated`: repaired, or brought up to date from an older Helix),
 *  so saving it keeps the project as it is now. */
export function parseProjectFile(
  raw: unknown,
): { project: ProjectFilePayload; issues: ProjectIssue[]; updated: boolean } | { error: string } {
  if (!isObj(raw)) return { error: "Not a valid Helix project file." };
  const file = canonical(raw, FILE_KEYS);
  if (lower(file.app) !== "helix") return { error: "This file was not created by Helix." };
  const project = isObj(file.project) ? canonical(file.project, PROJECT_KEYS) : null;
  if (!project || !isObj(project.nodes)) return { error: "This file's project data is missing or corrupted." };

  const issues: ProjectIssue[] = [];
  const by = typeof file.helix === "string" ? file.helix : version;
  if (by.localeCompare(version, "en", { numeric: true }) > 0) {
    const message = `Made with Helix ${by}, newer than this one: update Helix before saving, or what this version doesn't know is lost.`;
    issues.push({ message });
  }
  const nodes: Record<string, ProjectNode> = {};
  const tableColors: Record<string, TableColors> = {};
  let skipped = 0;
  // `__proto__` can't be an item's id: set on an object, it would change what the object is.
  for (const [id, raw] of Object.entries(project.nodes)) {
    const node = id === "__proto__" ? null : readNode(id, raw, issues, tableColors);
    if (node) nodes[id] = node;
    else skipped++;
  }
  /** The item with this id: one of the file's own, never a name every object has ("constructor"). */
  const nodeOf = (id: unknown) => (isIn(nodes, id) ? nodes[id as string] : undefined);
  // Analyses and graphs belong to a table: drop those whose table didn't survive.
  for (const node of Object.values(nodes)) {
    if ((node.type === "analysis" || node.type === "graph") && nodeOf(node.parentId)?.type !== "table") {
      delete nodes[node.id];
      skipped++;
    }
  }
  if (skipped) {
    issues.push({ message: `${skipped} unreadable item${skipped === 1 ? " was" : "s were"} left out.` });
  }

  // A table computed from another of the file is computed again from it, never from itself
  // (even through others); without its table, it keeps its values, which can then be typed.
  const computed = new Set<string>();
  const compute = (node: ProjectNode, seen: string[]) => {
    if (!node.transform || computed.has(node.id)) return;
    const source = nodeOf(node.transform.from);
    if (source?.type !== "table" || seen.includes(source.id)) return void delete node.transform;
    compute(source, [...seen, source.id]);
    node.tableType = source.tableType;
    node.data = transformTable(source.data!, source.tableType!, node.transform, node.data);
    computed.add(node.id);
  };
  for (const node of Object.values(nodes)) compute(node, [node.id]);

  const fits = fitsFromDoseGraphs(nodes);
  const ids = (v: unknown) => (Array.isArray(v) ? v.filter((id): id is string => typeof id === "string") : []);
  const tables = Object.values(nodes).filter((n) => n.type === "table");
  if (tables.length === 0) return { error: "This project file has no readable data tables." };
  // Saved order first, then anything the order missed.
  const roots = Object.values(nodes).filter((n) => n.parentId === null);
  const rootOrder = [
    ...new Set([...ids(project.rootOrder).filter((id) => nodeOf(id)?.parentId === null), ...roots.map((t) => t.id)]),
  ];
  const savedChildren = isObj(project.childOrder) ? project.childOrder : {};
  const childOrder = Object.fromEntries(
    tables.map(({ id: tableId }) => {
      const children = Object.values(nodes)
        .filter((n) => n.parentId === tableId)
        .map((n) => n.id);
      // A dose-response graph's fit, now an analysis, comes just before it.
      const saved = ids(savedChildren[tableId])
        .flatMap((id) => (fits[id] ? [fits[id], id] : [id]))
        .filter((id) => children.includes(id));
      return [tableId, [...new Set([...saved, ...children])]];
    }),
  );
  const activeNodeId = nodeOf(project.activeNodeId) ? (project.activeNodeId as string) : rootOrder[0];

  for (const node of Object.values(nodes)) {
    // A figure keeps its images and the graphs the file has.
    if (node.figure)
      node.figure.panels = node.figure.panels.filter((p) => p.image || nodeOf(p.graph)?.type === "graph");
    if (node.type === "graph") {
      if (!node.graphOptions!.palette) colorsFromHelix1(node, tableColors[node.parentId!]?.series);
      pointsFromCells(node, tableColors[node.parentId!]?.cells);
    }
    const table = nodeOf(node.parentId);
    const tableType = table?.tableType;
    if (node.type !== "graph" || !node.graphType || !tableType) continue;
    if (
      isIn(GRAPHS, node.graphType) &&
      !graphOptions(tableType, table!.data?.summary).some((o) => o.value === node.graphType)
    ) {
      issues.push({
        message: `Graph “${node.name}” isn't a chart Helix offers for a ${TABLES[tableType].label} table.`,
      });
    }
    // An analysis gone (deleted by an older Helix): the graph draws no stars or fit of it.
    const o = node.graphOptions!;
    if (o.sigAnalysisId && !nodeOf(o.sigAnalysisId)) Object.assign(o, { sigAnalysisId: undefined, sigPairs: [] });
    if (o.regAnalysisId && !nodeOf(o.regAnalysisId)) delete o.regAnalysisId;
  }

  const read = { nodes, rootOrder, childOrder, activeNodeId };
  return { project: read, issues, updated: !alike(read, file.project) };
}

// ── Dose-response graphs (before Helix 1.0.7) ───────────────────────────
// A "Dose-response curve" graph fitted its own curve. A curve now always comes from an
// analysis, as in Prism: each becomes an XY scatter drawing the curve of a new
// "Nonlinear regression" of the same data set and model, so it looks as it did.

const DOSE_GRAPH = "dose-response";

/** Turns each dose-response graph into a scatter and its fit into an analysis of its
 *  table; returns the new analyses' ids, by graph. */
function fitsFromDoseGraphs(nodes: Record<string, ProjectNode>): Record<string, string> {
  const fits: Record<string, string> = {};
  for (const graph of Object.values(nodes)) {
    if (graph.type !== "graph" || (graph.graphType as string) !== DOSE_GRAPH) continue;
    const { doseY, doseModel, doseShowCurve, doseShowEquation, ...options } = graph.graphOptions as unknown as Obj;
    let id = `analysis_fit_${graph.id}`;
    while (isIn(nodes, id)) id += "_";
    const siblings = Object.values(nodes)
      .filter((n) => n.parentId === graph.parentId)
      .map((n) => n.name);
    let name = "Nonlinear regression";
    for (let i = 2; siblings.includes(name); i++) name = `Nonlinear regression ${i}`;
    nodes[id] = {
      id,
      type: "analysis",
      name,
      parentId: graph.parentId,
      analysisType: "nonlinear-regression",
      // Helix's default then: a 4PL with X as the concentration.
      analysisParams: defined({
        y: typeof doseY === "string" ? doseY : undefined,
        model: oneOf(DOSE_MODELS, doseModel) ?? "sigmoidal-4pl-x",
      }),
    };
    graph.graphType = "xy-scatter";
    graph.graphOptions = {
      ...(options as unknown as GraphOptions),
      xyStyle: "points",
      regAnalysisId: id,
      regShowLine: doseShowCurve !== false,
      regShowEquation: doseShowEquation !== false,
    };
    fits[graph.id] = id;
  }
  return fits;
}

// ── Files from Helix 1.0 ─────────────────────────────────────────────────
// A graph's colors came from its table (`seriesColors`, named colors), a heatmap
// had one of three color scales, and a volcano two named colors. A graph saved
// without a palette gets them back as its own, so it looks as it did: the Helix
// palette with its table's colors, or its heatmap scale as Plotly drew it.

/** The heatmap scales of Helix 1.0 that the catalog doesn't have, as Plotly defines them. */
const HEATMAP_SCALES: Record<string, { name: string; kind: PaletteKind; stops: [number, string][] }> = {
  "red-blue": {
    name: "Red/Blue (Helix 1.0)",
    kind: "diverging",
    stops: [
      [0, "#050AAC"],
      [0.35, "#6A89F7"],
      [0.5, "#BEBEBE"],
      [0.6, "#DCAA84"],
      [0.7, "#E6915A"],
      [1, "#B20A1C"],
    ],
  },
  "yellow-red": {
    name: "Heat (Helix 1.0)",
    kind: "sequential",
    stops: [
      [0, "#800026"],
      [0.125, "#BD0026"],
      [0.25, "#E31A1C"],
      [0.375, "#FC4E2A"],
      [0.5, "#FD8D3C"],
      [0.625, "#FEB24C"],
      [0.75, "#FED976"],
      [0.875, "#FFEDA0"],
      [1, "#FFFFCC"],
    ],
  },
};

/** A scale's stops as 256 evenly spaced colors, blended as Plotly blends them. */
function resample(stops: [number, string][]): string[] {
  return Array.from({ length: 256 }, (_, i) => {
    const t = i / 255;
    const j = Math.max(
      1,
      stops.findIndex(([at]) => at >= t),
    );
    const [[a, from], [b, to]] = [stops[j - 1], stops[j]];
    return mix(from, to, (t - a) / (b - a));
  });
}

const LEGACY_OPTIONS = ["heatmapColorScale", "volcanoColorUp", "volcanoColorDown", "volcanoPointSize"];

function colorsFromHelix1(node: ProjectNode, tableColors: Record<string, PaletteColor> | undefined) {
  const all = node.graphOptions as unknown as Obj;
  const old = canonical(all, LEGACY_OPTIONS);
  const named = (v: unknown, fallback: PaletteColor) => (isNamed(lower(v)) ? (lower(v) as PaletteColor) : fallback);
  let palette = savedPalette(paletteNamed("helix")!);
  let colors = tableColors;
  if (node.graphType === "heatmap") {
    const name = lower(old.heatmapColorScale);
    const scale = isIn(HEATMAP_SCALES, name) ? HEATMAP_SCALES[name as string] : undefined;
    palette = scale
      ? { name: scale.name, kind: scale.kind, colors: resample(scale.stops) }
      : savedPalette(paletteNamed("viridis")!);
  } else if (node.graphType === "volcano") {
    colors = { down: named(old.volcanoColorDown, "blue"), up: named(old.volcanoColorUp, "red") };
  }
  const series =
    colors && Object.fromEntries(Object.entries(colors).map(([key, c]) => [key, { color: NAMED_COLORS[c] }]));
  const legacy = (k: string) => LEGACY_OPTIONS.some((o) => o.toLowerCase() === k.toLowerCase());
  const options = Object.fromEntries(Object.entries(all).filter(([k]) => !legacy(k)));
  // Helix 1.0 filled shapes and points half-opaque (a pie's and a volcano's, their type's
  // fill), and set a row's bars side by side; its points had their type's size and
  // outline (a volcano, the size set on it, within what Helix offers).
  const { defaults } = isIn(GRAPHS, node.graphType) ? GRAPHS[node.graphType!] : {};
  const pointSize = within(old.volcanoPointSize, GRAPH_LIMITS.pointSize);
  const fills = { fill: defaults?.fill ?? 0.5, pointFill: defaults?.pointFill ?? 0.5 };
  const helix1 = {
    ...options,
    ...defaults,
    ...(pointSize === undefined ? {} : { pointSize }),
    palette,
    series,
    ...fills,
  };
  node.graphOptions = defined({ ...helix1, barGap: 0 }) as unknown as GraphOptions;
}

/** Points colored in their table's cells (before Helix 1.0.3) keep their color on
 *  each of its graphs, under any style the graph gives them itself. */
function pointsFromCells(node: ProjectNode, cells: Record<string, PaletteColor> | undefined) {
  if (!cells) return;
  const options = node.graphOptions!;
  const colored = Object.fromEntries(Object.entries(cells).map(([key, c]) => [key, { color: NAMED_COLORS[c] }]));
  node.graphOptions = { ...options, points: { ...colored, ...options.points } };
}
