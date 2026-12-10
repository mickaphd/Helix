// The Format panel's Style section, for every graph: how it is drawn. Null when it has
// nothing for this graph, and the section is left out.
import * as React from "react";
import { Stepper } from "../../../components/inspector";
import { GRAPH_LIMITS, SAME_AS_FILL, type GraphType } from "../../../store/types";
import { GRAPHS } from "..";
import { paletteOf } from "../../../lib/palettes";
import {
  Choice,
  ColorRow,
  DashRow,
  Group,
  OutlineRows,
  PercentRow,
  ShapeRow,
  ThicknessRow,
  Toggle,
} from "./panel-controls";
import type { SectionContext } from "./panel-controls";

// The graphs that draw a center with error bars; Individual values and Interleaved
// scatter draw it as a short line, styled with them.
export const WITH_ERROR_BARS = new Set<GraphType>([
  "individual",
  "mean-error",
  "column-hbars",
  "grouped-bars",
  "grouped-hbars",
  "grouped-scatter",
  "grouped-lines",
]);
const WITH_CENTER_LINE = new Set<GraphType>(["individual", "grouped-scatter"]);

// ── Style: how the marks look ───────────────────────────────────────────
// One group per thing drawn (Bars, Box, Points…, Lines, Error bars, Legend), each only while
// it is drawn, after the choice of how the graph is drawn (Draw as, Groups). Inside a
// group: whether it is shown, then its size or gap, fill, outline and outline color.

/** How the graph is drawn: what it alone draws, then its lines and error bars. */
export function styleControls(context: SectionContext): React.ReactNode {
  const own = ownStyle(context);
  const lines = linesGroup(context);
  const errors = errorsGroup(context);
  const fit = fitGroup(context);
  const legend = legendGroup(context);
  return own || lines || errors || fit || legend ? (
    <>
      {own}
      {lines}
      {errors}
      {fit}
      {legend}
    </>
  ) : null;
}

/** The legend, on a graph that draws one: once it shows several series (a heatmap's color
 *  legend, always). The same switch on every graph. */
function legendGroup({ graphType, options, set, seriesNames }: SectionContext) {
  const { legend, family } = GRAPHS[graphType];
  if (!legend || (seriesNames.length < 2 && family !== "heatmap")) return null;
  return (
    <Group title="Legend">
      <Toggle label="Show legend" checked={options.showLegend} onChange={(showLegend) => set({ showLegend })} />
    </Group>
  );
}

/** A regression's line or a fitted curve, while drawn: its thickness, dashes and color,
 *  then its 95% band's fill and color, while drawn. */
function fitGroup({ graphType, options, set, analyses }: SectionContext) {
  // A QQ plot's line of the normal distribution, a residual plot's line at 0: always drawn.
  const own = graphType === "qq-plot" || graphType === "residuals";
  const chosen = graphType === "xy-scatter" && analyses.find((a) => a.id === options.regAnalysisId);
  if (!chosen && !own) return null;
  const linear = !!chosen && chosen.analysisType === "linear-regression";
  const band = linear && options.regShowBand;
  const line = own || options.regShowLine;
  if (!line && !band) return null;
  const zero = graphType === "residuals" && options.residualsAs !== "qq";
  const palette = paletteOf(options);
  return (
    <Group title="Fit">
      {line && (
        <>
          <ThicknessRow
            label="Thickness"
            value={options.fitWidth}
            limits={GRAPH_LIMITS.fitWidth}
            onChange={(fitWidth) => set({ fitWidth })}
          />
          <DashRow
            value={options.fitDash ?? (zero ? "dot" : linear || own ? "dash" : "solid")}
            onChange={(fitDash) => set({ fitDash })}
          />
          <ColorRow
            label="Color"
            palette={palette}
            color={options.fitColor}
            same={zero ? "Same as Axes" : "Same as Series"}
            onChange={(color) => set({ fitColor: color === SAME_AS_FILL ? undefined : color })}
          />
        </>
      )}
      {band && (
        <>
          <PercentRow
            label="Band fill"
            help="How opaque the 95% band is."
            value={options.bandFill}
            limits={GRAPH_LIMITS.bandFill}
            onChange={(bandFill) => set({ bandFill })}
          />
          <ColorRow
            label="Band color"
            palette={palette}
            color={options.bandColor}
            same="Same as Line"
            onChange={(color) => set({ bandColor: color === SAME_AS_FILL ? undefined : color })}
          />
        </>
      )}
    </Group>
  );
}

/** The fill and outline of a graph's shapes: bars, boxes, violins, areas, slices. */
function shapeRows({ options, set }: SectionContext) {
  return (
    <>
      <PercentRow label="Fill" value={options.fill} limits={GRAPH_LIMITS.fill} onChange={(fill) => set({ fill })} />
      <OutlineRows
        palette={paletteOf(options)}
        width={options.outline}
        limits={GRAPH_LIMITS.outline}
        color={options.outlineColor}
        onWidth={(outline) => set({ outline })}
        onColor={(color, outline = options.outline) =>
          set({ outlineColor: color === SAME_AS_FILL ? undefined : color, outline })
        }
      />
    </>
  );
}

/** The Points group: whether they are shown (`toggle`), then every point's shape,
 *  size, fill and outline. */
function pointsGroup({ graphType, options, set }: SectionContext, toggle?: React.ReactNode) {
  return (
    <Group title="Points">
      {toggle}
      {GRAPHS[graphType].points?.(options) && (
        <>
          <ShapeRow value={options.pointShape} onChange={(pointShape) => set({ pointShape })} />
          <Stepper
            label="Size (px)"
            value={options.pointSize}
            {...GRAPH_LIMITS.pointSize}
            step={1}
            onChange={(pointSize) => set({ pointSize })}
          />
          <PercentRow
            label="Fill"
            value={options.pointFill}
            limits={GRAPH_LIMITS.pointFill}
            onChange={(pointFill) => set({ pointFill })}
          />
          <OutlineRows
            palette={paletteOf(options)}
            width={options.pointOutline}
            limits={GRAPH_LIMITS.pointOutline}
            color={options.pointOutlineColor}
            onWidth={(pointOutline) => set({ pointOutline })}
            onColor={(color, pointOutline = options.pointOutline) =>
              set({ pointOutlineColor: color === SAME_AS_FILL ? undefined : color, pointOutline })
            }
          />
        </>
      )}
    </Group>
  );
}

/** Every line's thickness, dashes and color (none: its series', a line of none gray). */
function linesGroup({ graphType, options, set }: SectionContext) {
  if (!GRAPHS[graphType].lines?.(options)) return null;
  return (
    <Group title="Lines">
      <ThicknessRow
        label="Thickness"
        value={options.lineWidth}
        limits={GRAPH_LIMITS.lineWidth}
        onChange={(lineWidth) => set({ lineWidth })}
      />
      <DashRow value={options.lineDash} onChange={(lineDash) => set({ lineDash })} />
      <ColorRow
        label="Color"
        palette={paletteOf(options)}
        color={options.lineColor}
        same={graphType === "volcano" || graphType === "mean-error" ? "Gray" : "Same as Series"}
        onChange={(color) => set({ lineColor: color === SAME_AS_FILL ? undefined : color })}
      />
    </Group>
  );
}

/** Error bars (and the center line drawn with them): thickness, caps, color, and
 *  which way they go. */
function errorsGroup({ graphType, options, set, replicates, summary }: SectionContext) {
  // An XY graph draws error bars around its replicates' centers, or its summaries' means.
  const xyErrors =
    replicates &&
    (graphType === "xy-bar" ||
      graphType === "xy-area" ||
      (graphType === "xy-scatter" && (summary || options.xyReplicates === "mean")));
  const errors = (WITH_ERROR_BARS.has(graphType) || xyErrors) && options.error !== "none";
  const banded = errors && !!GRAPHS[graphType].errorBand?.(options);
  // A survival curve's 95% band, while shown.
  const survival = graphType === "survival" && options.survivalShowBand && options.survivalMode !== "counts";
  const band = survival || (banded && options.errorStyle === "band");
  const bars = errors && !band;
  const line = WITH_CENTER_LINE.has(graphType);
  if (!errors && !line && !survival) return null;
  return (
    <Group
      title={survival ? "95% CI band" : !errors ? "Center line" : line ? "Center line and error bars" : "Error bars"}
    >
      {banded && (
        <Choice
          label="Show as"
          help="Bars at each center, or a band around the line joining them."
          value={options.errorStyle}
          onChange={(errorStyle) => set({ errorStyle })}
          items={[
            { value: "bars", label: "Bars" },
            { value: "band", label: "Band" },
          ]}
        />
      )}
      {!band && (
        <ThicknessRow
          label="Thickness"
          value={options.errorWidth}
          limits={GRAPH_LIMITS.errorWidth}
          onChange={(errorWidth) => set({ errorWidth })}
        />
      )}
      {bars && (
        <Stepper
          label="Caps (px)"
          help="The width of the short line at each error bar's end."
          value={options.errorCaps}
          {...GRAPH_LIMITS.errorCaps}
          step={1}
          onChange={(errorCaps) => set({ errorCaps })}
        />
      )}
      {band && (
        <PercentRow
          label="Fill"
          value={options.errorFill}
          limits={GRAPH_LIMITS.errorFill}
          onChange={(errorFill) => set({ errorFill })}
        />
      )}
      <ColorRow
        label="Color"
        palette={paletteOf(options)}
        color={options.errorColor}
        same="Same as Series"
        onChange={(color) => set({ errorColor: color === SAME_AS_FILL ? undefined : color })}
      />
      {bars && (
        <Choice
          label="Direction"
          help="Error bars on both sides of each center, or on one side only."
          value={options.errorDirection}
          onChange={(errorDirection) => set({ errorDirection })}
          items={[
            { value: "both", label: "Both" },
            { value: "above", label: GRAPHS[graphType].horizontal ? "Right" : "Above" },
          ]}
        />
      )}
    </Group>
  );
}

/** What this graph alone draws. */
function ownStyle(context: SectionContext): React.ReactNode {
  const { graphType, options, set } = context;
  const shapes = (title: string, first?: React.ReactNode) => (
    <Group title={title}>
      {first}
      {shapeRows(context)}
    </Group>
  );
  // A row's bars apart, while several stand side by side.
  const gap = (
    <PercentRow
      label="Gap"
      help="The space between bars side by side, as a percent of a bar's width."
      value={options.barGap}
      limits={GRAPH_LIMITS.barGap}
      onChange={(barGap) => set({ barGap })}
    />
  );
  const points = GRAPHS[graphType].points?.(options) && pointsGroup(context);
  // Each row's groups side by side, or each group's rows in a block of its own.
  const groups = (
    <Choice
      label="Groups"
      help="Interleaved: each row's groups side by side. Separated: each group's rows together."
      value={options.groupLayout}
      onChange={(groupLayout) => set({ groupLayout })}
      items={[
        { value: "interleaved", label: "Interleaved" },
        { value: "separated", label: "Separated" },
      ]}
    />
  );
  // Points over what is drawn, off by default, with their style once shown.
  const showPoints = pointsGroup(
    context,
    <Toggle label="Show points" checked={options.showPoints} onChange={(showPoints) => set({ showPoints })} />,
  );
  const boxOrViolin = (
    <>
      <Choice
        label="Draw as"
        value={options.kind}
        onChange={(kind) => set({ kind })}
        items={[
          { value: "box", label: "Box" },
          { value: "violin", label: "Violin" },
        ]}
      />
      {options.kind === "violin"
        ? shapes("Violin")
        : shapes(
            "Box",
            <>
              <Choice
                label="Whiskers"
                help="Min to Max: from the smallest value to the largest. Tukey: to the furthest values within 1.5 × IQR of the box, the values beyond drawn as points."
                value={options.whiskers}
                onChange={(whiskers) => set({ whiskers })}
                items={[
                  { value: "minmax", label: "Min to Max" },
                  { value: "tukey", label: "Tukey" },
                ]}
              />
              <PercentRow
                label="Whisker caps"
                help="The width of the whiskers' ends, a share of the box's."
                value={options.whiskerWidth}
                limits={GRAPH_LIMITS.whiskerWidth}
                onChange={(whiskerWidth) => set({ whiskerWidth })}
              />
            </>,
          )}
      {showPoints}
    </>
  );
  // Bars behind the points of Individual values and Interleaved scatter, off by default; side
  // by side (an interleaved scatter of groups), with their gap.
  const barsBehind = (
    <Group title="Bars">
      <Toggle label="Show bars" checked={options.bars} onChange={(bars) => set({ bars })} />
      {options.bars &&
        graphType === "grouped-scatter" &&
        options.groupLayout === "interleaved" &&
        context.seriesNames.length > 1 &&
        gap}
      {options.bars && shapeRows(context)}
    </Group>
  );
  switch (graphType) {
    case "individual":
      return (
        <>
          {barsBehind}
          {points}
        </>
      );
    case "mean-error":
      return (
        <>
          <Choice
            label="Draw as"
            value={options.shape}
            onChange={(shape) => set({ shape })}
            items={[
              { value: "bar", label: "Bars" },
              { value: "point", label: "Points" },
              { value: "line", label: "Line" },
            ]}
          />
          {options.shape === "bar" ? shapes("Bars") : points}
        </>
      );
    case "box-violin":
      return boxOrViolin;
    case "grouped-box":
      return (
        <>
          {groups}
          {boxOrViolin}
        </>
      );
    case "xy-scatter":
      return (
        <>
          <Choice
            label="Draw as"
            value={options.xyStyle}
            onChange={(xyStyle) => set({ xyStyle })}
            items={[
              { value: "points", label: "Points" },
              { value: "line", label: "Line" },
              { value: "points+line", label: "Both" },
            ]}
          />
          {points}
        </>
      );
    case "residuals":
    case "qq-plot":
      return points;
    case "xy-bar":
      return shapes("Bars", context.seriesNames.length > 1 && gap);
    case "column-hbars":
      return (
        <>
          {shapes("Bars")}
          {showPoints}
        </>
      );
    case "grouped-stacked":
    case "histogram":
      return shapes("Bars");
    case "xy-area":
      return shapes("Area");
    case "grouped-bars":
    case "grouped-hbars":
    case "grouped-scatter":
      return (
        <>
          {groups}
          {graphType === "grouped-scatter" ? (
            <>
              {barsBehind}
              {points}
            </>
          ) : (
            <>
              {shapes("Bars", options.groupLayout === "interleaved" && gap)}
              {graphType === "grouped-hbars" && showPoints}
            </>
          )}
        </>
      );
    case "grouped-lines":
    case "volcano":
      return (
        <>
          {graphType === "grouped-lines" ? showPoints : points}
          {graphType === "volcano" && (
            <Group title="Labels">
              <Stepper
                label="Labeled points"
                help="How many significant points, the most significant first, show their names on the graph."
                value={options.volcanoLabelCount}
                {...GRAPH_LIMITS.volcanoLabelCount}
                step={5}
                onChange={(volcanoLabelCount) => set({ volcanoLabelCount })}
              />
            </Group>
          )}
        </>
      );
    case "pie":
    case "donut":
      return shapes(
        "Slices",
        <Toggle
          label="Show percentages"
          checked={options.pieShowPercent}
          onChange={(pieShowPercent) => set({ pieShowPercent })}
        />,
      );
    case "survival":
      return (
        options.survivalShowCensors &&
        options.survivalMode !== "counts" && (
          <Group title="Censored ticks">
            <Stepper
              label="Size (px)"
              help="The height of the tick marking each censored subject."
              value={options.pointSize}
              {...GRAPH_LIMITS.pointSize}
              step={1}
              onChange={(pointSize) => set({ pointSize })}
            />
            <ThicknessRow
              label="Thickness"
              value={options.pointOutline}
              limits={GRAPH_LIMITS.lineWidth}
              onChange={(pointOutline) => set({ pointOutline })}
            />
          </Group>
        )
      );
    case "heatmap":
      return (
        <Group title="Cells">
          <Toggle
            label="Show values"
            checked={options.heatmapShowValues}
            onChange={(heatmapShowValues) => set({ heatmapShowValues })}
          />
        </Group>
      );
    default:
      return null;
  }
}
