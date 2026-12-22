// The Plotly layout of each family of graph: its page, axes (scales, ranges, labels spaced
// so they never overlap), reference lines; the grouped tables' bars and scatter.
import { REF_BAND_FILL, type GraphOptions, type RefLabelPlace, type RefLine } from "../../../store/types";
import { withOpacity } from "../../../lib/palettes";
import type { DrawnLayout, GraphFigure } from "./plotly";
import { INK } from "./paint";
import { extent } from "./traces";
import { FONT, styledFont } from "./texts";
import type { SeparatedAxis } from "./rows";
import type { Column } from "../../../lib/dataset";

/** The axes of most graphs: categories along X, values up Y; of XY graphs, values on both. */
export const CATEGORY_AXES = () => ({ x: "labels", y: "scale" }) as const;
export const XY_AXES = () => ({ x: "scale", y: "scale" }) as const;

/** The least space around the plot area. Every axis has `automargin`, so Plotly widens
 *  it just enough for tick labels, axis titles and legends: the sheet hugs the figure. */
export const marginsFor = (options: GraphOptions) => ({ l: 16, r: 16, t: options.title ? 44 : 16, b: 16 });

/** Page skeleton shared by every graph family (background, static-chart dragmode,
 *  font, margins, title) — only the axis shape differs per family. */
function chromeLayout(options: GraphOptions): Record<string, unknown> {
  const background = options.background === "transparent" ? "rgba(0,0,0,0)" : "#ffffff";
  return {
    paper_bgcolor: background,
    plot_bgcolor: background,
    // Static chart (Prism-style): no box-zoom, no pan. Resizing the graph box
    // rescales the whole plot, so the axes/bars resize instead of adding space.
    dragmode: false,
    // Numbers as the tables hold them: a decimal point and no thousands separator (Plotly
    // writes 10,000 from five digits on).
    separators: ".",
    font: { color: INK, family: FONT, size: options.fontSize },
    // A legend has no background: moved over the plot, it hides nothing.
    legend: { bgcolor: "rgba(0,0,0,0)" },
    margin: marginsFor(options),
    // xref: "paper" centers over the plot area (inside the margins), matching where the
    // X-axis title centers — the default "container" ref centers over the whole figure
    // width instead, which drifts off-center since the Y labels widen the left margin.
    ...(options.title
      ? {
          title: {
            text: options.title,
            font: { size: options.fontSize + 3, ...styledFont(options.titleStyle) },
            xref: "paper",
            x: 0.5,
            xanchor: "center",
          },
        }
      : {}),
  };
}

/** The legend, right of the plot, or where it was moved. */
const legendOf = (options: GraphOptions) => ({
  bgcolor: "rgba(0,0,0,0)",
  x: 1.02,
  y: 1,
  xanchor: "left",
  ...options.legend,
});

/** Its legend in the series' order: Plotly lists them backwards once a band fills. */
export const inTableOrder = (layout: Record<string, unknown>) => ({
  ...layout,
  legend: { ...(layout.legend as object), traceorder: "normal" },
});

/** Axis `k`'s title (see `titleOf`), in its style, its gap px from the tick labels; none without text. */
function axisTitle(options: GraphOptions, k: "x" | "y" | "y2", auto = "") {
  const text = titleOf(options, k, auto);
  return text
    ? {
        title: {
          text,
          standoff: options[`${k}TitleGap`],
          ...(options[`${k}TitleStyle`] && { font: styledFont(options[`${k}TitleStyle`]) }),
        },
      }
    : {};
}

/** Axis `k`'s title: the one typed, else `auto` (its column's name…); none once deleted. */
export const titleOf = (options: GraphOptions, k: "x" | "y" | "y2", auto = "") =>
  options.noTitles?.includes(k) ? "" : options[`${k}Label`] || auto;

/** The option holding the style of a title: the graph's or an axis's. */
export const titleStyleKey = (of: "plot" | "x" | "y" | "y2") =>
  of === "plot" ? "titleStyle" : (`${of}TitleStyle` as const);

/** The options titling axis `k` with `text`, as typed in its field or on the plot:
 *  emptied, the axis has no title, not even the one it has by default. */
export function withTitle(options: GraphOptions, k: "x" | "y" | "y2", text: string): Partial<GraphOptions> {
  const others = (options.noTitles ?? []).filter((a) => a !== k);
  const noTitles = text ? others : [...others, k];
  return { [`${k}Label`]: text, noTitles: noTitles.length ? noTitles : undefined };
}

/** An axis's bounds as Plotly takes them (in its own units: log10 on a log axis): the
 *  range when both are set; else Plotly keeps auto-scaling the unset side while
 *  `autorangeoptions` holds the set one, so a Max (or a Min) typed alone takes effect. */
function bounds(lo?: number, hi?: number): Record<string, unknown> {
  if (lo != null && hi != null) return { range: [lo, hi], autorange: false };
  if (lo == null && hi == null) return {};
  return { autorangeoptions: { ...(lo != null ? { minallowed: lo } : {}), ...(hi != null ? { maxallowed: hi } : {}) } };
}

/** A linear axis's min, max and step (from 0 when `zeroBase`, for bars). */
function axisRange(min?: number, max?: number, step?: number, zeroBase?: boolean): Record<string, unknown> {
  const both = min != null && max != null;
  return {
    ...(zeroBase && !both ? { rangemode: "tozero" } : {}),
    ...bounds(min, max),
    ...(step != null ? { dtick: step, tick0: min ?? 0 } : {}),
  };
}

/** Shared axis chrome spread into every family's axes: a minimalist spine + outward
 *  ticks (no gridlines), non-interactive, at the user's Appearance thickness — so
 *  changing thickness affects every axis line and every tick uniformly. */
function axisChrome(options: GraphOptions): Record<string, unknown> {
  return {
    showgrid: false,
    zeroline: false,
    linecolor: INK,
    linewidth: options.axisWidth,
    ticks: "outside",
    tickwidth: options.axisWidth,
    // Numbers written out (100,000; 0.00001), never Plotly's SI suffixes: "0.1M" reads as
    // molar, "10µ" as micro.
    exponentformat: "none",
    fixedrange: true,
    automargin: true,
  };
}

/** An axis of categories (columns, rows) at `positions`, a label each; those that would
 *  overlap are thinned once the graph is drawn (`fitLabels`). Labels turn straight to
 *  vertical as the graph narrows: at Plotly's 30° step the last one would slip off the
 *  right edge and be dropped. */
const categoryTicks = (labels: string[], positions: number[]) => ({
  tickmode: "array",
  tickvals: positions,
  ticktext: labels,
  autotickangles: [0, 90],
});

/** The places in `positions` (in order) kept at least `gap` apart, from the first. */
function spaced(positions: number[], gap: number): number[] {
  const kept: number[] = [];
  positions.forEach((p, i) => {
    if (!kept.length || Math.abs(p - positions[kept.at(-1)!]) >= gap - 1e-9) kept.push(i);
  });
  return kept;
}

/** What spaces the labels of any axis that overlap once drawn (`layout` as given, `drawn`
 *  as Plotly resolved it), never closer than Plotly's own spacing for categories (1.2 × the
 *  font size): an axis whose ticks are listed (categories, a log axis's powers) keeps only
 *  some, an axis of numbers whose step was typed too small for its length (Plotly draws a
 *  thousand ticks at most, then none) takes the smallest round multiple of it that fits
 *  (1 on 0 to 1000000: every 100000). Null when every label fits. */
export function fitLabels(
  layout: Record<string, unknown>,
  drawn: DrawnLayout,
  fontSize: number,
): Record<string, unknown> | null {
  const update: Record<string, unknown> = {};
  for (const name of ["xaxis", "yaxis", "yaxis2"] as const) {
    const { _length, range, type, _vals } = drawn[name] ?? {};
    if (!_length || !range || !_vals || _vals.length < 2) continue;
    const gap = (Math.round(1.2 * fontSize) * Math.abs(range[1] - range[0])) / _length;
    const at = _vals.map((v) => v.x);
    const kept = spaced(at, gap);
    if (kept.length === at.length) continue;
    if ((layout[name] as { tickvals?: unknown } | undefined)?.tickvals) {
      update[`${name}.tickvals`] = kept.map((i) => (type === "log" ? 10 ** at[i] : at[i]));
      update[`${name}.ticktext`] = kept.map((i) => _vals[i].text);
    } else {
      const step = Math.abs(at[1] - at[0]);
      const round = [1, 2, 5].map((m) => m * 10 ** Math.floor(Math.log10(gap / step)));
      update[`${name}.dtick`] = step * ([...round, round[0] * 10].find((k) => step * k >= gap) ?? 1);
    }
  }
  return Object.keys(update).length ? update : null;
}

/** A numeric X axis: its scale, range and step (`xScale`, `xMin`…), titled `xName` until
 *  titled by hand. */
const valueXAxis = (options: GraphOptions, xName = "") => ({
  type: "linear",
  ...axisChrome(options),
  ...xAxisRange(options), // type "log" when X is on a log scale
  ...axisTitle(options, "x", xName),
});

/** A power's tick label: in E notation (1E+6) or as a power (10⁶) when asked; else
 *  written out from 0.000001 to 1000000 while short (8 characters at most), so an axis is
 *  all figures or, beyond, all powers, never a mix in practice. */
function powerLabel(v: number, base: number, numbers: GraphOptions["yNumbers"]): string {
  const k = Math.round(Math.log(v) / Math.log(base));
  const plain = String(Number(v.toPrecision(6)));
  if (numbers === "e") return Number(v.toPrecision(6)).toExponential().toUpperCase();
  return numbers === "plain" && v >= 1e-6 && v <= 1e6 && plain.length <= 8 ? plain : `${base}<sup>${k}</sup>`;
}

/** How a linear axis writes its numbers (`xNumbers`…): in full (`axisChrome`), or from 1000
 *  and under 0.001 as powers of 10 (2×10⁵) or in E notation (2E+5), as Plotly writes them. */
const numbersOf = (numbers: GraphOptions["yNumbers"]) =>
  numbers === "plain" ? {} : { exponentformat: numbers === "power" ? "power" : "E", showexponent: "all" };

const POWERS = Array.from({ length: 81 }, (_, i) => i - 40);

/** `steps + 1` X values from `lo` to `hi` for drawing a curve: evenly spaced, or evenly
 *  spaced in log on a log X axis (from the smallest X above 0), so it stays smooth there. */
export function curveXs(xs: number[], scale: GraphOptions["xScale"], steps: number): number[] {
  const positive = xs.filter((x) => x > 0);
  const log = scale !== "linear" && positive.length > 0;
  const [lo, hi] = log ? extent(positive).map(Math.log10) : extent(xs);
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = lo + ((hi - lo) * i) / steps;
    return log ? 10 ** t : t;
  });
}

/** A logarithmic axis: ticks at the powers of `base` (only those in range show, written as
 *  `numbers` says), small
 *  ticks between the powers of 10, and its range typed in real values (above 0). Values
 *  at or under 0 have no place on it: Plotly leaves them out (the Format panel says how
 *  many). No step: the ticks are the powers. */
function logAxis(
  scale: "log10" | "log2",
  numbers: GraphOptions["yNumbers"],
  min?: number,
  max?: number,
): Record<string, unknown> {
  const base = scale === "log2" ? 2 : 10;
  const ticks = POWERS.map((k) => base ** k);
  const at = (v?: number) => (v != null && v > 0 ? Math.log10(v) : undefined);
  const [lo, hi] = [at(min), at(max)];
  return {
    type: "log",
    tickmode: "array",
    tickvals: ticks,
    ticktext: ticks.map((v) => powerLabel(v, base, numbers)),
    ...(base === 10
      ? { minor: { tickvals: POWERS.flatMap((k) => [2, 3, 4, 5, 6, 7, 8, 9].map((d) => d * 10 ** k)), ticklen: 3 } }
      : {}),
    ...bounds(lo, hi),
  };
}

/** A Y axis's scale and range from its own settings, the left one's (`y`: yScale, yMin…)
 *  or the right one's (`y2`): linear (from 0 when `zeroBase`, for bars), or log. */
function yAxisRange(options: GraphOptions, zeroBase?: boolean, k: "y" | "y2" = "y") {
  const [scale, min, max, step] = [options[`${k}Scale`], options[`${k}Min`], options[`${k}Max`], options[`${k}Step`]];
  const numbers = options[`${k}Numbers`];
  return scale === "linear"
    ? { ...axisRange(min, max, step, zeroBase), ...numbersOf(numbers) }
    : logAxis(scale, numbers, min, max);
}
const xAxisRange = (options: GraphOptions, zeroBase?: boolean) =>
  options.xScale === "linear"
    ? { ...axisRange(options.xMin, options.xMax, options.xStep, zeroBase), ...numbersOf(options.xNumbers) }
    : logAxis(options.xScale, options.xNumbers, options.xMin, options.xMax);

/** The value axis (Y; X on horizontal bars): its chrome, scale and range (`zeroBase`: from 0,
 *  for bars), titled `yName` until titled by hand. */
const valueYAxis = (options: GraphOptions, zeroBase?: boolean, yName = "") => ({
  ...axisChrome(options),
  ...yAxisRange(options, zeroBase),
  ...axisTitle(options, "y", yName),
});

/** Where a label goes on an axis of this scale: Plotly places shapes and traces at
 *  their values, but texts (annotations) at the log10 of them on a log axis. */
export const onAxis = (v: number, scale: GraphOptions["xScale"]) => (scale === "linear" ? v : Math.log10(v));

/** Where a reference line's text sits: at the line's end (`place`'s right or left: the
 *  plot's right or left edge; on a vertical line, its top or bottom), on the side the
 *  place says (top: above a horizontal line, right of a vertical one), at `at` on the axis. */
function labelAt(place: RefLabelPlace, at: number, vertical: boolean) {
  const [top, right] = [place.startsWith("top"), place.endsWith("right")];
  return vertical
    ? {
        x: at,
        y: top ? 1 : 0,
        xanchor: right ? "left" : "right",
        yanchor: top ? "top" : "bottom",
        xshift: right ? 3 : -3,
      }
    : {
        x: right ? 1 : 0,
        y: at,
        xanchor: right ? "right" : "left",
        yanchor: top ? "bottom" : "top",
        yshift: top ? 1 : -1,
      };
}

/** Reference lines across the plot at values of its value axis (Y; X when `horizontal`):
 *  Plotly shapes at their values, their texts at their end, at the log10 of the value on a
 *  log axis (`onAxis`); a value a log axis can't show (0 and under) isn't drawn. Their bands
 *  lie under the data; one reaching 0 or under on a log axis goes down to the power of 10
 *  under the smallest value drawn (`smallest`), or the axis's typed minimum. */
export function refLineParts(
  options: GraphOptions,
  horizontal: boolean,
  smallest = Infinity,
): { shapes: unknown[]; annotations: unknown[] } {
  const lines = (options.refLines ?? []).filter((l) => options.yScale === "linear" || l.value > 0);
  const [value, across] = horizontal ? (["x", "y"] as const) : (["y", "x"] as const);
  // From `low` to `high` on the value axis, all across the plot.
  const span = (low: number, high: number) => ({
    [`${across}ref`]: "paper",
    [`${across}0`]: 0,
    [`${across}1`]: 1,
    [`${value}ref`]: value,
    [`${value}0`]: low,
    [`${value}1`]: high,
  });
  const foot = (l: RefLine) => {
    const low = l.value - l.error!;
    if (options.yScale === "linear" || low > 0) return low;
    return 10 ** Math.floor(Math.log10(Math.min(smallest, l.value, options.yMin! > 0 ? options.yMin! : Infinity)));
  };
  return {
    shapes: [
      ...lines
        .filter((l) => l.error)
        .map((l) => ({
          type: "rect",
          ...span(foot(l), l.value + l.error!),
          fillcolor: withOpacity(l.bandColor ?? l.color ?? INK, l.bandFill ?? REF_BAND_FILL),
          line: { width: 0 },
          layer: "below",
        })),
      ...lines
        .filter((l) => l.width)
        .map((l) => ({
          type: "line",
          ...span(l.value, l.value),
          line: { color: l.color ?? INK, width: l.width, dash: l.dash },
          layer: "above",
        })),
    ],
    annotations: lines
      .filter((l) => l.label)
      .map((l) => ({
        text: l.label,
        showarrow: false,
        font: { family: FONT, size: options.fontSize, color: l.color ?? INK },
        [`${across}ref`]: "paper",
        [`${value}ref`]: value,
        ...labelAt(l.labelPlace ?? "top-right", onAxis(l.value, options.yScale), horizontal),
      })),
  };
}

/** Common white publication-style layout; numeric x with column-name ticks (Column family). */
export function baseLayout(
  options: GraphOptions,
  names: string[],
  opts: { zeroBase?: boolean } = {},
): Record<string, unknown> {
  return {
    ...chromeLayout(options),
    showlegend: false,
    xaxis: {
      ...categoryTicks(
        names,
        names.map((_, i) => i),
      ),
      // Symmetric half-unit padding so categories never hug the Y axis (uniform across graph types).
      range: [-0.5, names.length - 0.5],
      ...axisChrome(options),
      ...axisTitle(options, "x"),
    },
    yaxis: valueYAxis(options, opts.zeroBase),
  };
}

/** An axis that shows nothing and stays still: where drawings stand on a plot without axes
 *  of its own. */
export const hiddenAxis = (range: number[]) => ({
  range,
  fixedrange: true,
  showgrid: false,
  zeroline: false,
  showline: false,
  showticklabels: false,
  ticks: "",
});

/** Pie/donut layout: the shared chrome (background, font, title, margins); its axes, hidden,
 *  only place what is drawn by hand: 0 to 100 from one side of the sheet to the other, y up
 *  (`pieOnSheet`).
 *  Slice labels are drawn on the pie itself, so the legend stays off. */
export function pieLayout(options: GraphOptions): Record<string, unknown> {
  return {
    ...chromeLayout(options),
    showlegend: false,
    xaxis: hiddenAxis([0, 100]),
    yaxis: hiddenAxis([0, 100]),
  };
}

/** A pie's figure once Plotly drew it, its margins (`drawn`) widened for the names outside
 *  its slices: the pie kept where it is, the plot area now the whole sheet (under the title,
 *  if any), so that drawings go anywhere on it. Undefined for another graph. */
export function pieOnSheet(fig: GraphFigure, options: GraphOptions, drawn: DrawnLayout["_size"]) {
  const pie = fig.data[0] as { type?: string } | undefined;
  if (pie?.type !== "pie" || !drawn) return undefined;
  const { width } = options;
  const t = options.title ? marginsFor(options).t : 0;
  const height = options.height - t;
  const domain = {
    x: [drawn.l / width, 1 - drawn.r / width],
    y: [drawn.b / height, 1 - (drawn.t - t) / height],
  };
  return {
    data: [{ ...pie, domain, automargin: false }, ...fig.data.slice(1)],
    layout: {
      ...fig.layout,
      margin: { l: 0, r: 0, t, b: 0 },
      // The title stays centered over the pie.
      ...(options.title && {
        title: { ...(fig.layout.title as object), x: (domain.x[0] + domain.x[1]) / 2 },
      }),
    },
  };
}

/** Heatmap layout: two categorical axes (columns = variables, rows = table row
 *  order), reversed on Y so row 1 sits at the top like the table itself. The colorscale
 *  legend, when shown, widens the right margin on its own. */
export function heatmapLayout(options: GraphOptions, colNames: string[], rowNames: string[]): Record<string, unknown> {
  return {
    ...chromeLayout(options),
    showlegend: false,
    xaxis: {
      type: "category",
      categoryorder: "array",
      categoryarray: colNames,
      autotickangles: [0, 90],
      ...axisChrome(options),
      ...axisTitle(options, "x"),
    },
    yaxis: {
      type: "category",
      categoryorder: "array",
      categoryarray: rowNames,
      autorange: "reversed",
      ...axisChrome(options),
      ...axisTitle(options, "y"),
    },
  };
}

/** An XY graph with no X or no Y data set: its axes alone. */
export const emptyXY = (columns: Column[], options: GraphOptions): GraphFigure => ({
  data: [],
  layout: xyLayout(options, columns[0]?.name ?? "X", 0),
});

/** XY family layout: a genuine numeric X axis (not category ticks), with a legend
 *  once there's more than one Y series. `xName` (the X column's name) and `yName`
 *  title the axes the user hasn't titled. */
export function xyLayout(
  options: GraphOptions,
  xName: string,
  seriesCount: number,
  opts: { zeroBase?: boolean; yName?: string } = {},
): Record<string, unknown> {
  return {
    ...chromeLayout(options),
    showlegend: options.showLegend && seriesCount > 1,
    legend: legendOf(options),
    xaxis: valueXAxis(options, xName),
    yaxis: valueYAxis(options, opts.zeroBase, opts.yName),
  };
}

/** Bar layout for the grouped family: a category axis for the rows and a numeric
 *  value axis, swapped when `horizontal`. The value axis reuses the Y-scale
 *  options; the category axis reuses the X-axis label. */
export function groupedBarLayout(
  options: GraphOptions,
  seriesCount: number,
  /** `separated`: the rows' ticks on a numeric axis (Separated blocks, or rows numbered). */
  opts: { horizontal?: boolean; separated?: Omit<SeparatedAxis, "posOf"> } = {},
): Record<string, unknown> {
  const value = valueYAxis(options, true);
  // Separated blocks need numeric positions with gaps between them, so they use
  // explicit tick placement instead of Plotly's evenly-spaced "category" axis.
  const category = {
    ...(opts.separated
      ? {
          ...categoryTicks(opts.separated.ticktext, opts.separated.tickvals),
          range: opts.separated.range,
        }
      : { type: "category", autotickangles: [0, 90] }),
    ...axisChrome(options),
    ...axisTitle(options, "x"),
  };
  return {
    ...chromeLayout(options),
    showlegend: options.showLegend && seriesCount > 1,
    legend: legendOf(options),
    xaxis: opts.horizontal ? value : category,
    yaxis: opts.horizontal ? category : value,
  };
}

/** Scatter layout for the grouped family: a numeric X axis with row-number ticks
 *  (so groups can be offset within each row), or, with `atValues`, the rows' values on a
 *  numeric axis (`rowValues`); a legend once there's >1 group. */
export function groupedScatterLayout(
  options: GraphOptions,
  labels: string[],
  seriesCount: number,
  separated?: SeparatedAxis,
  atValues?: boolean,
  zeroBase?: boolean,
): Record<string, unknown> {
  return {
    ...chromeLayout(options),
    showlegend: options.showLegend && seriesCount > 1,
    legend: legendOf(options),
    xaxis: atValues
      ? valueXAxis(options)
      : {
          ...(separated
            ? categoryTicks(separated.ticktext, separated.tickvals)
            : categoryTicks(
                labels,
                labels.map((_, i) => i),
              )),
          range: separated ? separated.range : [-0.5, labels.length - 0.5],
          ...axisChrome(options),
          ...axisTitle(options, "x"),
        },
    yaxis: valueYAxis(options, zeroBase),
  };
}

/** What a trace of data set `name` adds to be read on the right Y axis, when it is. */
export const onRight = (options: GraphOptions, name: string) => (options.y2Sets?.includes(name) ? { yaxis: "y2" } : {});

/** An axis drawn in `color`: its line, ticks, numbers and title, so a reader sees which
 *  data set it is read for. */
const inColor = (axis: Record<string, unknown>, color: string) => ({
  ...axis,
  linecolor: color,
  tickcolor: color,
  tickfont: { color },
  ...(axis.title
    ? { title: { ...(axis.title as object), font: { ...(axis.title as { font?: object }).font, color } } }
    : {}),
});

/** `fig` with a right Y axis for the data sets of `y2Sets` it draws (`series`: each one it
 *  draws, by name, with its color), if any: their traces read against it, its own title,
 *  scale and range (`zeroBase`: from 0, for bars). Each axis then holding one data set
 *  takes its color. Bars keep their places side by side across both axes (`offsetgroup`),
 *  and the legend, unless moved by hand, goes above the plot, the right being the axis's. */
export function withRightAxis(
  fig: GraphFigure,
  options: GraphOptions,
  series: { name: string; color: string }[],
  zeroBase?: boolean,
): GraphFigure {
  const right = new Set(series.filter((s) => options.y2Sets?.includes(s.name)).map((s) => s.name));
  if (!right.size) return fig;
  let bar = 0;
  const data = fig.data.map((trace) => {
    const t = trace as { name?: string; type?: string };
    return {
      ...t,
      ...(t.name !== undefined && right.has(t.name) ? { yaxis: "y2" } : {}),
      ...(t.type === "bar" ? { offsetgroup: String(bar++) } : {}),
    };
  });
  const sole = (onRightAxis: boolean) => {
    const on = series.filter((s) => right.has(s.name) === onRightAxis);
    return on.length === 1 ? on[0].color : undefined;
  };
  const [leftColor, rightColor] = [sole(false), sole(true)];
  const yaxis2 = {
    ...axisChrome(options),
    tickmode: "auto", // its own round ticks: Plotly would line them up with the left axis's
    ...yAxisRange(options, zeroBase, "y2"),
    ...axisTitle(options, "y2"),
    overlaying: "y",
    side: "right",
  };
  const yaxis = fig.layout.yaxis as Record<string, unknown>;
  // Bars on two axes: Plotly ranges X for one axis's bars alone, cutting the others off at
  // the ends; X then runs half a step past the first and last X (a linear one not typed).
  const xs = [...new Set(data.filter((t) => t.type === "bar").flatMap((t) => (t as { x?: number[] }).x ?? []))]
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const gaps = xs.slice(1).map((x, i) => x - xs[i]);
  const half = (gaps.length ? Math.min(...gaps) : 1) / 2;
  const xaxis = fig.layout.xaxis as Record<string, unknown>;
  const barsRange =
    xs.length && options.xScale === "linear" && options.xMin == null && options.xMax == null
      ? { range: [xs[0] - half, xs.at(-1)! + half] }
      : {};
  return {
    data,
    layout: {
      ...fig.layout,
      xaxis: { ...xaxis, ...barsRange },
      // Every data set on the right: nothing to read on the left.
      yaxis:
        right.size === series.length ? { ...yaxis, visible: false } : leftColor ? inColor(yaxis, leftColor) : yaxis,
      yaxis2: rightColor ? inColor(yaxis2, rightColor) : yaxis2,
      ...(options.legend
        ? {}
        : {
            legend: {
              ...(fig.layout.legend as object),
              orientation: "h",
              x: 0.5,
              xanchor: "center",
              y: 1.02,
              yanchor: "bottom",
            },
          }),
    },
  };
}
