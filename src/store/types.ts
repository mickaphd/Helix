// Shared project-tree types — kept light so both the store and the table-type
// modules can depend on it without creating a cycle.

import type { AnalysisParams, AnalysisType } from "../stats/types";

export type NodeType = "table" | "analysis" | "graph" | "figure";
/** What an item is, as menus name it ("Delete Graph…"). */
export const NODE_NAMES: Record<NodeType, string> = {
  table: "Table",
  analysis: "Analysis",
  graph: "Graph",
  figure: "Figure",
};
export type TableType = "column" | "xy" | "grouped" | "multiple" | "contingency" | "survival";
/** Tables whose first data column is X (a Survival table's is the time). */
export const hasXColumn = (type: TableType) => type === "xy" || type === "survival";
// Every graph type; views/graphs/index.ts says what each draws and for which tables.
export type GraphType =
  | "individual"
  | "box-violin"
  | "mean-error"
  | "column-hbars"
  | "xy-scatter"
  | "xy-bar"
  | "xy-area"
  | "grouped-bars"
  | "grouped-scatter"
  | "grouped-box"
  | "grouped-lines"
  | "grouped-stacked"
  | "grouped-hbars"
  | "pie"
  | "donut"
  | "heatmap"
  | "survival"
  | "volcano"
  | "histogram"
  | "qq-plot"
  | "residuals";

/** The choices of a graph's options, one list each: the types come from them, and a
 *  file's value outside them is read as the option's default. */
export const GRAPH_CHOICES = {
  center: ["mean", "median"],
  error: ["none", "sd", "sem", "ci"],
  xScale: ["linear", "log10", "log2"],
  yScale: ["linear", "log10", "log2"],
  y2Scale: ["linear", "log10", "log2"],
  xNumbers: ["plain", "power", "e"],
  yNumbers: ["plain", "power", "e"],
  y2Numbers: ["plain", "power", "e"],
  stackAs: ["values", "percent"],
  shape: ["bar", "point", "line"],
  kind: ["box", "violin"],
  whiskers: ["minmax", "tukey"],
  xyStyle: ["points", "line", "points+line"],
  xyReplicates: ["mean", "each"],
  pieValue: ["sum", "mean"],
  groupLayout: ["interleaved", "separated"],
  axisHolds: ["rows", "groups"],
  rowsAt: ["order", "values"],
  sigDisplay: ["stars", "pvalue", "letters"],
  regBand: ["confidence", "prediction"],
  residualsAs: ["x", "qq"],
  survivalMode: ["codes", "counts"],
  volcanoEffect: ["log2ratio", "difference"],
  volcanoSignificance: ["pvalue", "fdr"],
  // prettier-ignore
  pointShape: ["circle", "square", "diamond", "triangle-up", "triangle-down",
    "circle-open-dot", "square-open-dot", "diamond-open-dot", "triangle-up-open-dot", "triangle-down-open-dot"],
  lineDash: ["solid", "dash", "dot", "dashdot"],
  errorDirection: ["both", "above"],
  errorStyle: ["bars", "band"],
  background: ["white", "transparent"],
} as const;
type Choice<K extends keyof typeof GRAPH_CHOICES> = (typeof GRAPH_CHOICES)[K][number];

/** A number's range. */
export type Limits = { min: number; max: number };

/** Whether `v` is one of `list`'s entries (a choice's, say). */
export const isOneOf = <T extends string>(list: readonly T[], v: unknown): v is T =>
  (list as readonly unknown[]).includes(v);

/** `n` brought within `limits`. */
export const clamp = (n: number, { min, max }: Limits) => Math.min(max, Math.max(min, n));

/** The range of a graph's numbers, for the Format panel's steppers and a file's values
 *  alike (a point styled on its own too). Its size (px) too: dragging an axis, typing it. */
export const GRAPH_LIMITS = {
  width: { min: 150, max: 2400 },
  height: { min: 120, max: 1800 },
  fill: { min: 0, max: 1 },
  pointFill: { min: 0, max: 1 },
  barGap: { min: 0, max: 0.5 },
  pointSize: { min: 1, max: 20 },
  outline: { min: 0, max: 6 },
  pointOutline: { min: 0, max: 6 },
  lineWidth: { min: 0.5, max: 6 },
  sigWidth: { min: 0.5, max: 6 },
  whiskerWidth: { min: 0, max: 1 },
  errorWidth: { min: 0.5, max: 6 },
  fitWidth: { min: 0.5, max: 6 },
  bandFill: { min: 0, max: 1 },
  errorFill: { min: 0, max: 1 },
  axisWidth: { min: 0.5, max: 6 },
  errorCaps: { min: 0, max: 20 },
  xTitleGap: { min: 0, max: 40 },
  yTitleGap: { min: 0, max: 40 },
  y2TitleGap: { min: 0, max: 40 },
  fontSize: { min: 8, max: 28 },
  sigSize: { min: 8, max: 48 },
  sigGap: { min: -40, max: 30 },
  volcanoLabelCount: { min: 0, max: 50 },
  volcanoFcThreshold: { min: 0, max: Infinity },
  volcanoPThreshold: { min: 0, max: Infinity },
} as const;

/**
 * Display options for a graph node. A superset across the families — each graph
 * module reads only the fields it needs (keeps the store flat + easy to extend).
 */
export interface GraphOptions {
  // Individual values
  bars: boolean; // draw a faint bar at the mean behind the points
  // Shared (individual + mean-error)
  center: Choice<"center">;
  error: Choice<"error">;
  // Mean/median & error
  shape: Choice<"shape">;
  // Box & violin
  kind: Choice<"kind">;
  // A box's whiskers: to the minimum and maximum, or Tukey's (to the furthest values within
  // 1.5 × IQR of the quartiles, those beyond drawn one by one).
  whiskers: Choice<"whiskers">;
  whiskerWidth: number; // the width of their ends, a share of the box's
  showPoints: boolean; // overlay individual points on box/violin
  // XY scatter: markers only, connecting line only, or both
  xyStyle: Choice<"xyStyle">;
  // An XY table's replicates: each X's center and error (`center`, `error`), or each value.
  xyReplicates: Choice<"xyReplicates">;
  // Pie/donut (axis-less proportion charts): each column is one slice, sized by the
  // column's total (sum) or mean; percentages vs. raw values on the slice labels.
  pieValue: Choice<"pieValue">;
  pieShowPercent: boolean;
  // Grouped bars/scatter (interleaved bars, horizontal bars, interleaved scatter):
  // interleave groups within each row, or give each group its own block of
  // categories (Prism's "Separated" arrangement). Not offered for connected
  // lines (groups must share the same X axis to show interaction) or stacked
  // bars (stacking already combines groups per category).
  groupLayout: Choice<"groupLayout">;
  // A grouped graph's category axis: the table's rows, each group a series, or its groups,
  // each row a series (the table read turned over: `arranged`).
  axisHolds: Choice<"axisHolds">;
  // Connected lines: the rows one after another, or at their titles' values when every
  // row holding data is titled by a number (times, doses), on a numeric X axis.
  rowsAt: Choice<"rowsAt">;
  // Stacked bars: each group's value, or its share of the row's total (100 % bars).
  stackAs: Choice<"stackAs">;
  // Titles
  title: string;
  xLabel: string;
  yLabel: string;
  // Each axis's scale: linear, or logarithmic with ticks at powers of 10 or of 2, where the
  // graph offers it (its module's `axes`). Horizontal bars keep the value axis's settings
  // in the y keys and the rows' in the x keys, though they draw them across.
  xScale: Choice<"xScale">;
  yScale: Choice<"yScale">;
  // How each axis of values writes its numbers: in full (1000000), as powers of 10 (1×10⁶)
  // or in E notation (1E+6), the last two from 1000 and under 0.001.
  xNumbers: Choice<"xNumbers">;
  yNumbers: Choice<"yNumbers">;
  y2Numbers: Choice<"y2Numbers">;
  // Each axis of values' range, all optional (blank: auto): min and max, and the step
  // between ticks (every 1, 10, …). An axis of categories (columns, rows) takes none.
  yMin?: number;
  yMax?: number;
  yStep?: number;
  xMin?: number;
  xMax?: number;
  xStep?: number;
  // A right Y axis (graphs whose module offers it, `rightAxis`): the data sets drawn against
  // it, by name (none: no right axis), and its title, scale and range, as the left one's.
  y2Sets?: string[];
  y2Label: string;
  /** The axes ("x", "y", "y2") whose title was deleted: drawn untitled, even where an
   *  axis is titled by default (its column's name…). */
  noTitles?: string[];
  y2Scale: Choice<"y2Scale">;
  y2Min?: number;
  y2Max?: number;
  y2Step?: number;
  // A histogram's bin width, in the values' units; omitted (or 0 and under), R's own bins.
  binWidth?: number;
  // Significance annotations (Column and grouped graphs): read a sibling analysis's
  // pairwise comparisons and draw brackets. `sigAnalysisId` is the source analysis
  // node; `sigPairs` are the comparison keys (see significance-overlay) to draw;
  // `sigDisplay`: star marks, raw P values, or letters over every group (no brackets);
  // `sigEnds`: a bracket's ends turned down to its two groups, or its bar alone;
  // `sigSize`: its stars', P values' or letters' size, px (none: from the graph's text,
  // `labelSize`); `sigGap`: how far above its bar (or what a letter tops) they stand, px;
  // `sigWidth`: its bar's thickness, px.
  sigAnalysisId?: string;
  sigPairs?: string[];
  sigDisplay: Choice<"sigDisplay">;
  sigEnds: boolean;
  sigSize?: number;
  sigGap: number;
  sigWidth: number;
  // A regression of the table drawn on an XY scatter: a linear one's line and 95% band,
  // computed from the plotted pairs (regression-overlay.ts, checked against R's), or a
  // nonlinear one's curve from its result (fitted-curve.ts); and its note.
  regAnalysisId?: string;
  regShowLine: boolean;
  regShowBand: boolean;
  // The band's kind: where the line lies (confidence), or where a new point would (prediction).
  regBand: Choice<"regBand">;
  // A residual plot: residuals against X, or their QQ plot.
  residualsAs: Choice<"residualsAs">;
  regShowEquation: boolean;
  // A Multiple Variables table's scatter: its X and Y variables (column names); omitted,
  // the first two holding numbers.
  xVariable?: string;
  yVariable?: string;
  // Heatmap: each cell's value colored along the graph's gradient palette (a Grouped
  // table's cells, each group's center on its row).
  heatmapShowValues: boolean;
  // Its legend (a heatmap's color legend), on a graph that has one (its module's `legend`),
  // drawn once it shows more than one series. Before 1.1.5 a heatmap's was `heatmapShowScale`.
  showLegend: boolean;
  // Survival curve (Survival and XY tables) — see survival.ts. Two data entry modes:
  // "codes" = one row per subject, cell is an event code (1 = event, 0 = censored)
  // at the paired X (time); computed via Kaplan-Meier. "counts" = cell is the
  // number of survivors remaining in that group at the paired X; plotted directly
  // as percent-of-initial, no censoring concept. Censoring ticks (codes mode only)
  // mark subjects removed from a group without an event.
  survivalMode: Choice<"survivalMode">;
  survivalShowCensors: boolean;
  survivalShowBand: boolean; // each Kaplan-Meier curve's 95% confidence band (event codes)
  survivalAtRisk: boolean; // the number at risk at each X tick, under the plot (event codes)
  // Volcano plot of a Multiple Variables or XY table: it plots columns the user already
  // has. `volcanoX`/`volcanoY`/`volcanoLabel` are column names:
  // X = effect size (e.g. log2 fold change; an XY table's X column), Y = a significance
  // value (raw p, adjusted p, FDR, …), label = optional gene-name column (else the row
  // titles name the genes). `volcanoYIsPValue`:
  // Y holds P values (or FDR…), plotted as their -log10; off, values that are -log10
  // already, plotted as they are. Higher is more significant either way. Thresholds color
  // points up/down/NS and draw dashed guides; `volcanoLabelCount` annotates that many of the
  // most significant genes.
  volcanoX?: string;
  volcanoY?: string;
  volcanoLabel?: string;
  volcanoYIsPValue: boolean;
  volcanoFcThreshold: number; // |X| cutoff (log2FC scale)
  volcanoPThreshold: number; // cutoff on the plotted (−log10) scale: about 1.3 is P = 0.05
  volcanoShowThresholds: boolean;
  volcanoLabelCount: number;
  // Grouped-table volcano (Helix computes the DEGs): compare two groups (by column
  // prefix, e.g. "A"/"B") row by row. `volcanoEffect` picks the X value — log2 of the
  // ratio of group means (raw data) or the plain difference of means (data already
  // on a log scale). `volcanoSignificance` picks the Y source — the per-row Welch
  // t-test p value or its Benjamini-Hochberg FDR adjustment (−log10 via volcanoYIsPValue).
  volcanoGroupA?: string;
  volcanoGroupB?: string;
  volcanoEffect: Choice<"volcanoEffect">;
  volcanoSignificance: Choice<"volcanoSignificance">;
  // Colors. `palette`: its name and colors, saved with the graph so a figure keeps
  // them whatever becomes of Helix's catalog (lib/palettes.ts). `series`: the series
  // colored by hand, by name (a column, a group, a volcano's "up" and "down"); the
  // others take the palette's color for their place.
  palette?: GraphPalette;
  series?: Record<string, SeriesStyle>;
  // Points styled one by one, by `"<column>#<row>"` (see `pointKeyOf`): over their series'.
  points?: Record<string, PointStyle>;
  // How opaque fills are (0–1): `fill` of bars, boxes, violins and areas, `pointFill` of points.
  fill: number;
  pointFill: number;
  // Every point's size (px), shape and outline thickness (px); a series' shape wins.
  pointSize: number;
  pointShape: PointShape;
  pointOutline: number;
  // Outlines: of bars, boxes, violins, areas and slices, their thickness (px) and color;
  // the points' color. No color: the color of what they outline.
  outline: number;
  outlineColor?: string;
  pointOutlineColor?: string;
  // The gap between the bars of a row on interleaved grouped bars, as a fraction of the row.
  barGap: number;
  // Every line's thickness (px), dashes and color (none: its series', a line of none gray);
  // a series' dashes win.
  lineWidth: number;
  lineDash: LineDash;
  lineColor?: string;
  // The data sets it shows (columns, a grouped table's groups, an XY table's Y data sets),
  // by name; none: all of them. One table, many graphs of some of its data sets.
  sets?: string[];
  // Lines across the plot at values of the value axis (Y; X on horizontal bars): a sham
  // group's level, a threshold… (`refLineParts` draws them).
  refLines?: RefLine[];
  // Drawn by hand on the plot: lines, arrows, rectangles, ellipses and texts, at values of
  // its axes (`drawings.ts` draws them).
  drawings?: Drawing[];
  // Texts moved by hand: the legend (or a heatmap's color legend), as a fraction of
  // the plot area; the note (a fit's equation), in px from its corner. None: in place.
  legend?: Place;
  note?: Place;
  // Significance brackets moved by hand, by comparison key: how far up (down below 0), in
  // the brackets' own steps (the gap Helix leaves under the lowest), so a bracket keeps its
  // place on any scale. None: where they stack.
  sigShifts?: Record<string, number>;
  // The space (px) between each axis title and its tick labels.
  xTitleGap: number;
  yTitleGap: number;
  y2TitleGap: number;
  // How the graph's title and each axis title are written: bold, italic, underlined (none: plain).
  titleStyle?: TextStyle[];
  xTitleStyle?: TextStyle[];
  yTitleStyle?: TextStyle[];
  y2TitleStyle?: TextStyle[];
  // Error bars, and the mean or median line drawn with them: thickness and cap width (px),
  // color (none: the series'), and whether they go both ways or only above (right). Or a
  // band around a line of centers (`errorStyle`, XY scatter and connected lines; a survival
  // curve's 95% band always), filled at `errorFill`.
  errorWidth: number;
  errorCaps: number;
  errorColor?: string;
  errorDirection: Choice<"errorDirection">;
  errorStyle: Choice<"errorStyle">;
  errorFill: number;
  // A regression's line or a fitted curve (Style ▸ Fit): thickness, dashes (none: a
  // linear regression's dashed, a curve solid) and color (none: its data set's); its 95%
  // band's fill and color (none: the line's).
  fitWidth: number;
  fitDash?: LineDash;
  fitColor?: string;
  bandFill: number;
  bandColor?: string;
  // Appearance: thickness of every axis spine + its tick marks (px), and the base
  // font size (px) for tick labels, axis titles, and the chart title.
  axisWidth: number;
  fontSize: number;
  // The sheet behind the graph: white, or none (a PNG or SVG with a transparent background;
  // JPEG has no transparency and stays on white).
  background: Choice<"background">;
  // Prism-style resizable drawing area (px).
  width: number;
  height: number;
}

export const DEFAULT_GRAPH_OPTIONS: GraphOptions = {
  bars: false,
  center: "mean",
  error: "sem",
  shape: "bar",
  kind: "box",
  whiskers: "minmax",
  whiskerWidth: 0.5,
  showPoints: false,
  xyStyle: "points",
  xyReplicates: "mean",
  pieValue: "sum",
  pieShowPercent: true,
  groupLayout: "interleaved",
  axisHolds: "rows",
  rowsAt: "order",
  sigDisplay: "stars",
  sigEnds: true,
  sigGap: 0,
  sigWidth: 1,
  regShowLine: true,
  regShowBand: true,
  regBand: "confidence",
  residualsAs: "x",
  regShowEquation: true,
  heatmapShowValues: false,
  showLegend: true,
  survivalMode: "codes",
  survivalShowCensors: true,
  survivalShowBand: false,
  survivalAtRisk: false,
  volcanoYIsPValue: true,
  volcanoFcThreshold: 1,
  volcanoPThreshold: -Math.log10(0.05),
  volcanoShowThresholds: true,
  volcanoLabelCount: 10,
  volcanoEffect: "log2ratio",
  volcanoSignificance: "pvalue",
  stackAs: "values",
  title: "",
  xLabel: "",
  yLabel: "",
  y2Label: "",
  xScale: "linear",
  yScale: "linear",
  y2Scale: "linear",
  xNumbers: "plain",
  yNumbers: "plain",
  y2Numbers: "plain",
  axisWidth: 1,
  fontSize: 13,
  fill: 1,
  pointFill: 1,
  pointSize: 7,
  pointShape: "circle",
  pointOutline: 1.5,
  outline: 1.5,
  barGap: 0.1,
  lineWidth: 2,
  lineDash: "solid",
  xTitleGap: 12,
  yTitleGap: 2,
  y2TitleGap: 2,
  errorWidth: 1.5,
  errorCaps: 6,
  fitWidth: 1.5,
  bandFill: 0.5,
  errorDirection: "both",
  errorStyle: "bars",
  errorFill: 0.2,
  background: "white",
  width: 640,
  height: 460,
};

export const PALETTE_KINDS = ["categorical", "sequential", "diverging"] as const;
export type PaletteKind = (typeof PALETTE_KINDS)[number];

/** A graph's palette as saved: which one, and its colors. */
export interface GraphPalette {
  name: string;
  kind: PaletteKind;
  colors: string[];
  /** Its colors taken from the last. */
  reversed?: boolean;
}

/** A point's shape (Plotly's symbol of the same name). */
export type PointShape = Choice<"pointShape">;

/** A shape drawn as a ring round a dot ("circle-open-dot"…); the shape it rings. */
export const isDotted = (shape: PointShape) => shape.endsWith("-open-dot");
export const undotted = (shape: PointShape) => shape.replace("-open-dot", "") as PointShape;

/** A line's dashes (Plotly's dash of the same name). */
export type LineDash = Choice<"lineDash">;

/** What covers a fill: lines one way or the other, both, horizontal, vertical, a grid, dots. */
export const FILL_PATTERNS = [
  "diagonal",
  "back-diagonal",
  "crosshatch",
  "horizontal",
  "vertical",
  "grid",
  "dots",
] as const;
export type FillPattern = (typeof FILL_PATTERNS)[number];

/** How one series is drawn: its color (#RRGGBB), its points' shape, its line's dashes,
 *  and the pattern over its bars, areas or slices. */
export interface SeriesStyle {
  color?: string;
  shape?: PointShape;
  dash?: LineDash;
  pattern?: FillPattern;
}

/** How one point is drawn, over its series' and the graph's style; `label`: it shows
 *  its name (its row's title) beside it. */
export interface PointStyle {
  color?: string;
  size?: number;
  shape?: PointShape;
  /** How opaque its fill is (0–1). */
  fill?: number;
  outline?: number;
  /** "#RRGGBB", or `SAME_AS_FILL` (whatever the graph's points take). */
  outlineColor?: string;
  label?: boolean;
  /** Where its name was moved, in px from the point. */
  labelOffset?: Place;
}

/** A reference line: where (in the value axis's units), its dashes, thickness (px; 0: its band
 *  alone) and color (none: the axes'), and the text at its end. */
export interface RefLine {
  /** Typed; with `from`, the mean of that data set, read at each draw (`readRefLine`). */
  value: number;
  from?: { table: string; set: string };
  /** The band around it: a data set's SD, SEM or 95% CI (`band`), or the ± typed (`error`);
   *  none without. Its fill (none: `REF_BAND_FILL`) and color (none: the line's). */
  band?: RefBand;
  error?: number;
  bandFill?: number;
  bandColor?: string;
  dash: LineDash;
  width: number;
  color?: string;
  label?: string;
  /** Where its text sits (none: top right): above or below a horizontal line, at its right
   *  or left end; at the top or bottom of a vertical one, right or left of it. */
  labelPlace?: RefLabelPlace;
}

export const REF_LABEL_PLACES = ["top-right", "top-left", "bottom-right", "bottom-left"] as const;
export type RefLabelPlace = (typeof REF_LABEL_PLACES)[number];

export const REF_BANDS = ["sd", "sem", "ci"] as const;
type RefBand = (typeof REF_BANDS)[number];
export const REF_BAND_FILL = 0.2;
export const REF_LINE_WIDTH = { min: 0, max: 6 };

/** How many reference lines a graph holds at most. */
export const MAX_REF_LINES = 10;

/** How a text is written besides its font and size, all of it: bold, italic, underlined. */
export const TEXT_STYLES = ["bold", "italic", "underline"] as const;
export type TextStyle = (typeof TEXT_STYLES)[number];
/** Words of a note in one style (none: plain). */
export interface NoteRun {
  text: string;
  style?: TextStyle[];
}
/** Where a drawing's words are set, centered unless it says. */
export const TEXT_ALIGNS = ["left", "center", "right"] as const;
export type TextAlign = (typeof TEXT_ALIGNS)[number];

/** What can be drawn on a graph by hand: Plotly's own shapes (line, rectangle, ellipse) and
 *  its annotations (an arrow, a text). Adding one: an entry here, its case in
 *  `views/graphs/drawings.ts`, its tool in drawing-bar.tsx. */
export const DRAWING_KINDS = ["line", "arrow", "rect", "ellipse", "text"] as const;
type DrawingKind = (typeof DRAWING_KINDS)[number];

/** A drawing on a graph, placed at values of its axes, so it follows their range and scale
 *  and the graph's size (a value on a log axis, never its log). */
export interface Drawing {
  kind: DrawingKind;
  /** Where it lies: a line's ends (an arrow's head at x1, y1), a rectangle's or an
   *  ellipse's opposite corners; a text's place (x0, y0 alone). */
  x0: number;
  y0: number;
  x1?: number;
  y1?: number;
  /** Its line: color (none: the axes' ink), thickness (px, as every line's) and dashes. */
  color?: string;
  width: number;
  dash: LineDash;
  /** Its fill (rectangle, ellipse): color (none: none) and opacity (0 to 1). */
  fill?: string;
  opacity?: number;
  /** Its text: along a line or an arrow, inside a rectangle or an ellipse, or the text
   *  itself; its size (none: the graph's) and color (none: its line's). */
  text?: string;
  fontSize?: number;
  textColor?: string;
  /** How its words are written (none: plain). */
  textStyle?: TextStyle[];
  /** Where its words are set (none: centered): a text's lines in its box, a shape's words at
   *  its side, a line's at its end. */
  align?: Exclude<TextAlign, "center">;
  /** A line, rectangle or ellipse drawn under the graph's data (a graph's alone). */
  behind?: boolean;
}

/** How many drawings a graph holds at most. */
export const MAX_DRAWINGS = 200;
/** A drawing's text size, px: up to a figure's panel letters and titles. */
export const DRAWING_FONT_SIZE: Limits = { min: 8, max: 72 };

/** A position: of a text on the graph, or of a name from its point. */
export interface Place {
  x: number;
  y: number;
}

/** An outline color that is the color of what it outlines. */
export const SAME_AS_FILL = "fill";

/** Helix 1.0's named colors (see `NAMED_COLORS`), as its files may hold them. */
export type PaletteColor = "blue" | "red" | "green" | "purple" | "orange" | "black";

/** How many groups and sub-columns a grouped table has: its Groups panel and a file alike. */
export const GROUPED_LIMITS = { groups: { min: 1, max: 200 }, replicates: { min: 1, max: 20 } };

/** How a table of summaries is typed (Column, Grouped and XY tables, chosen as it is made):
 *  each data set's Mean, then its SD or its SEM, then its N, on each row. */
export const SUMMARIES = ["sd", "sem"] as const;
export type Summary = (typeof SUMMARIES)[number];
/** The tables that can hold summaries instead of values. */
export const SUMMARY_TABLES: readonly TableType[] = ["column", "grouped", "xy"];

export interface TableData {
  columns: string[];
  rows: (string | null)[][];
  /** Grouped tables only: number of top-level group headers (Group A, B, …). */
  groups?: number;
  /** Grouped tables only: replicate sub-columns per group. */
  replicates?: number;
  /** A table of summaries: its data sets are groups of three sub-columns, "A:Mean", "A:SD"
   *  (or "A:SEM") and "A:N"; a Column table's on one row. */
  summary?: Summary;
  /**
   * Prism-style excluded cells: `"row,col"` keys in full-grid coords (col 0 holds
   * the row titles and is never excluded). Excluded values stay in the table + the
   * `.hlx` file and are shown blue-italic with a trailing `*`, but are dropped from
   * every analysis and graph via `readTable()`. Omitted when nothing is excluded.
   */
  excluded?: string[];
  /** Column widths (px) the user set, keyed by column name; others fit their content. */
  widths?: Record<string, number>;
  /** Keep column 0 (the row titles) visible while scrolling right. */
  freezeTitle?: boolean;
  /** A grouped table's two factors, named by the user ("Treatment", "Time"): what its groups
   *  and its rows are, in its analyses' words. Unnamed: "Groups" and "Rows". */
  factors?: Factors;
}

export interface Factors {
  groups?: string;
  rows?: string;
}

/** How a table computed from another transforms its values (lib/transform.ts). */
export const TRANSFORMS = ["log10", "log2", "ln", "normalize", "percent-of-control", "z-score"] as const;
/** What a z-score is taken within: each data set, or each row. */
export const Z_WITHIN = ["set", "row"] as const;

/** A table computed from another (`from`, a table's id): its values transformed, kept in
 *  step with that table's. `control`: the data set a percent is of; `within`: a z-score's. */
export interface Transform {
  from: string;
  kind: (typeof TRANSFORMS)[number];
  control?: string;
  within?: (typeof Z_WITHIN)[number];
}

/** The Finder's tag colors, in its order, as an item's `tags` name them. */
export const TAG_COLORS = {
  red: "#FF3B30",
  orange: "#FF9500",
  yellow: "#FFCC00",
  green: "#34C759",
  blue: "#007AFF",
  purple: "#AF52DE",
  gray: "#8E8E93",
} as const;
export type TagColor = keyof typeof TAG_COLORS;

/** A folder of the sidebar, as each of its tables says it (lib/folders.ts): its id, its name
 *  and its color (none: gray). */
export interface TableFolder {
  id: string;
  name: string;
  color?: TagColor;
}

/** A figure's pages, upright, in px at 96 per inch (as a graph's size). */
export const PAGES = {
  a4: { label: "A4", width: 794, height: 1123 },
  letter: { label: "US Letter", width: 816, height: 1056 },
} as const;
export type PageSize = keyof typeof PAGES;
/** A placed graph's width on its page, px. */
export const PANEL_WIDTH: Limits = { min: 40, max: 2000 };

/** A graph placed on a figure (`graph`: its id), or an image of the disk (`image`): its top
 *  left corner and its width on the page, px; its height keeps the graph's or the image's
 *  own proportions. */
export interface Panel {
  graph?: string;
  image?: PanelImage;
  x: number;
  y: number;
  width: number;
}

/** An image placed on a figure: never copied into the project, only where it is, from the
 *  project's folder (`relative`, tried first: the folder can move as a whole) and from the
 *  disk's root (`path`); its size in px, so its place keeps its proportions while it is missing. */
export interface PanelImage {
  path: string;
  relative?: string;
  width: number;
  height: number;
}
/** An image's size as a figure keeps it, px: its proportions within reason. */
export const IMAGE_SIZE: Limits = { min: 1, max: 100000 };
/** The images a figure takes. */
export const IMAGE_TYPES = ["png", "jpg", "jpeg", "tif", "tiff"];

/** A figure: its page, the graphs placed on it (the first under the others), and what is
 *  drawn by hand over them. */
export interface Figure {
  page: PageSize;
  landscape: boolean;
  panels: Panel[];
  /** Drawn by hand on the page (panel letters, arrows…), in px of the page. */
  drawings?: Drawing[];
}

export interface ProjectNode {
  id: string;
  type: NodeType;
  name: string;
  parentId: string | null;
  tableType?: TableType;
  data?: TableData;
  /** Tables computed from another only: how (their `data` is computed, never typed). */
  transform?: Transform;
  /** The user's note on the item (none: empty), in the right panel's Notes. */
  notes?: string;
  /** The note in runs of one style, together its text (none: plain): lib/note-runs.ts. */
  noteRuns?: NoteRun[];
  /** Its tags, as the Finder's: colors in `TAG_COLORS`' order, shown in the sidebar. */
  tags?: TagColor[];
  /** Table nodes only: the sidebar's folder it is in (none: none). */
  folder?: TableFolder;
  /** Analysis nodes only: which statistical test this node runs. */
  analysisType?: AnalysisType;
  /** Analysis nodes only: wizard-chosen params for the test, when it has any. */
  analysisParams?: AnalysisParams;
  /** Graph nodes only: which chart this node draws + its display options. */
  graphType?: GraphType;
  graphOptions?: GraphOptions;
  /** Figure nodes only: its page and the graphs placed on it. */
  figure?: Figure;
}
