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
  "grouped-bars",
  "grouped-hbars",
  "grouped-scatter",
  "grouped-lines",
]);
const WITH_CENTER_LINE = new Set<GraphType>(["individual", "grouped-scatter"]);

// ── Style: how the marks look ───────────────────────────────────────────
// One group per thing drawn (Bars, Box, Points…, Lines, Error bars), each only while
// it is drawn, after the choice of how the graph is drawn (Draw as, Groups). Inside a
// group: whether it is shown, then its size or gap, fill, outline and outline color.

/** How the graph is drawn: what it alone draws, then its lines and error bars. */
export function styleControls(context: SectionContext): React.ReactNode {
  const own = ownStyle(context);
  const lines = linesGroup(context);
  const errors = errorsGroup(context);
  return own || lines || errors ? (
    <>
      {own}
      {lines}
      {errors}
    </>
  ) : null;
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

/** Every series line's thickness and dashes (a survival curve's censored subjects with them). */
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
      {graphType === "survival" && options.survivalMode === "codes" && (
        <>
          <Toggle
            label="Show censored ticks"
            checked={options.survivalShowCensors}
            onChange={(survivalShowCensors) => set({ survivalShowCensors })}
          />
          <Toggle
            label="Show 95% CI band"
            checked={options.survivalShowBand}
            onChange={(survivalShowBand) => set({ survivalShowBand })}
          />
          {options.xScale === "linear" && (
            <Toggle
              label="Show number at risk"
              checked={options.survivalAtRisk}
              onChange={(survivalAtRisk) => set({ survivalAtRisk })}
            />
          )}
        </>
      )}
    </Group>
  );
}

/** Error bars (and the center line drawn with them): thickness, caps, color, and
 *  which way they go. */
function errorsGroup({ graphType, options, set, replicates }: SectionContext) {
  // An XY graph draws error bars around its replicates' centers.
  const xyErrors =
    replicates &&
    (graphType === "xy-bar" ||
      graphType === "xy-area" ||
      (graphType === "xy-scatter" && options.xyReplicates === "mean"));
  const bars = (WITH_ERROR_BARS.has(graphType) || xyErrors) && options.error !== "none";
  const line = WITH_CENTER_LINE.has(graphType);
  if (!bars && !line) return null;
  return (
    <Group title={!bars ? "Center line" : line ? "Center line and error bars" : "Error bars"}>
      <ThicknessRow
        label="Thickness"
        value={options.errorWidth}
        limits={GRAPH_LIMITS.errorWidth}
        onChange={(errorWidth) => set({ errorWidth })}
      />
      {bars && (
        <Stepper
          label="Caps (px)"
          value={options.errorCaps}
          {...GRAPH_LIMITS.errorCaps}
          step={1}
          onChange={(errorCaps) => set({ errorCaps })}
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
          value={options.errorDirection}
          onChange={(errorDirection) => set({ errorDirection })}
          items={[
            { value: "both", label: "Both" },
            { value: "above", label: graphType === "grouped-hbars" ? "Right" : "Above" },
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
      value={options.groupLayout}
      onChange={(groupLayout) => set({ groupLayout })}
      items={[
        { value: "interleaved", label: "Interleaved" },
        { value: "separated", label: "Separated" },
      ]}
    />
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
            <Choice
              label="Whiskers"
              value={options.whiskers}
              onChange={(whiskers) => set({ whiskers })}
              items={[
                { value: "minmax", label: "Min to Max" },
                { value: "tukey", label: "Tukey" },
              ]}
            />,
          )}
      {pointsGroup(
        context,
        <Toggle label="Show points" checked={options.showPoints} onChange={(showPoints) => set({ showPoints })} />,
      )}
    </>
  );
  switch (graphType) {
    case "individual":
      return (
        <>
          <Group title="Bars">
            <Toggle label="Show bars" checked={options.bars} onChange={(bars) => set({ bars })} />
            {options.bars && shapeRows(context)}
          </Group>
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
      return (
        <>
          <Choice
            label="Plot"
            value={options.residualsAs}
            onChange={(residualsAs) => set({ residualsAs })}
            items={[
              { value: "x", label: "Against X" },
              { value: "qq", label: "QQ plot" },
            ]}
          />
          {points}
        </>
      );
    case "qq-plot":
      return points;
    case "xy-bar":
      return shapes("Bars", context.seriesNames.length > 1 && gap);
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
          {graphType === "grouped-scatter" ? points : shapes("Bars", options.groupLayout === "interleaved" && gap)}
        </>
      );
    case "grouped-lines":
    case "volcano":
      return (
        <>
          {points}
          {graphType === "volcano" && (
            <Group title="Labels">
              <Stepper
                label="Labeled genes"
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
    case "heatmap":
      return (
        <Group title="Cells">
          <Toggle
            label="Show values"
            checked={options.heatmapShowValues}
            onChange={(heatmapShowValues) => set({ heatmapShowValues })}
          />
          <Toggle
            label="Show color legend"
            checked={options.heatmapShowScale}
            onChange={(heatmapShowScale) => set({ heatmapShowScale })}
          />
        </Group>
      );
    default:
      return null;
  }
}
