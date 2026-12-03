// A graph's Format panel. Every graph has the same sections in the same order:
// Statistics · Data · Style · Series · Selected points · Text · Axes · Match · Export. A
// section with nothing for this graph (or no point selected) is left out, the others
// never move. Statistics, Data, Style and Axes, which vary with the graph, have their own
// file (`*-section.tsx`), Match too; the others are here. Which sections are open is one
// app-wide preference, kept across graphs and launches; Statistics starts open.
import * as React from "react";
import {
  ChartBarIcon,
  CursorClickIcon,
  ExportIcon,
  PaintBrushIcon,
  PaletteIcon,
  RulerIcon,
  SigmaIcon,
  TextTIcon,
} from "@phosphor-icons/react";
import { Button } from "../../../ui/controls";
import { Section, Stepper } from "../../../components/inspector";
import { paletteColor, paletteOf, reversedPalette, savedPalette, withoutColors } from "../../../lib/palettes";
import { GRAPH_LIMITS, type GraphOptions, type PointStyle, type SeriesStyle } from "../../../store/types";
import { GRAPHS, newGraphOptions } from "..";
import { EXPORT_FORMATS, RESOLUTIONS, type ExportFormat, type Resolution } from "../plot/graph-export";
import { withTitle } from "../plot/layouts";
import { Choice, OutlineRows, PercentRow, PaletteRow, SeriesRow, SizeRow, TextRow, Toggle } from "./panel-controls";
import { statisticsControls } from "./statistics-section";
import { dataControls } from "./data-section";
import { styleControls } from "./style-section";
import { axesControls } from "./axes-section";
import type { SectionContext } from "./panel-controls";
import { VOLCANO_SERIES } from "../types/volcano";
import { MatchSection } from "./match-graph";
import { useLayout } from "../../../store/use-layout";
import { readStored, writeStored } from "../../../lib/stored";

/** The points selected on the graph: how many, the first one's style (shown), whether
 *  any has its own, and how to set, resize (each from its own size) or reset theirs. */
interface Selection {
  count: number;
  style: Required<Omit<PointStyle, "labelOffset">>;
  styled: boolean;
  set: (style: PointStyle) => void;
  resize: (by: number) => void;
  reset: () => void;
}

interface Props extends SectionContext {
  graphId: string;
  /** Each axis's title as drawn, by its settings key: one given by default shows in Text. */
  drawnTitles: Partial<Record<"x" | "y" | "y2", string>>;
  setSeriesStyle: (key: string, style: SeriesStyle) => void;
  selection?: Selection;
  canExport: boolean;
  onSave: (format: ExportFormat, dpi: Resolution) => void;
  onCopy: (dpi: Resolution) => void;
  /** The table's series, in order: each shown one takes its place's color. */
  allSeries: string[];
}

// What the Style section sets, put back by its Reset.
const STYLE_OPTIONS: (keyof GraphOptions)[] = [
  "shape",
  "kind",
  "whiskers",
  "xyStyle",
  "residualsAs",
  "groupLayout",
  "bars",
  "showPoints",
  "fill",
  "pointShape",
  "pointSize",
  "pointOutline",
  "pointOutlineColor",
  "pointFill",
  "outline",
  "outlineColor",
  "barGap",
  "lineWidth",
  "lineDash",
  "errorWidth",
  "errorCaps",
  "errorColor",
  "errorDirection",
  "survivalShowCensors",
  "survivalShowBand",
  "survivalAtRisk",
  "pieShowPercent",
  "heatmapShowValues",
  "heatmapShowScale",
  "volcanoLabelCount",
];

// What the Axes section sets, put back by its Reset.
const AXES_OPTIONS: (keyof GraphOptions)[] = [
  "yMin",
  "yMax",
  "yStep",
  "xMin",
  "xMax",
  "xStep",
  "xScale",
  "yScale",
  "axisWidth",
  "refLines",
  "y2Sets",
  "y2Scale",
  "y2Min",
  "y2Max",
  "y2Step",
];

/** The sections, in their one order (each shown only when it has something for the graph). */
export const SECTIONS = ["Statistics", "Data", "Style", "Series", "Selected points", "Text", "Axes", "Match", "Export"];

// This Mac's preference, never the project's: the format and resolution of the last export.
const EXPORT_KEY = "helix.graph.export";
type ExportChoice = { format: ExportFormat; dpi: Resolution };
function readExport(): ExportChoice {
  const saved = readStored(EXPORT_KEY, (kept) => kept as Partial<ExportChoice> | null) ?? {};
  return {
    format: EXPORT_FORMATS.find((f) => f.value === saved.format)?.value ?? "png",
    dpi: RESOLUTIONS.find((dpi) => dpi === saved.dpi) ?? "300",
  };
}

export function FormatPanel(props: Props) {
  const { graphType, options, set, seriesNames, setSeriesStyle, selection } = props;
  const module = GRAPHS[graphType];
  const { family, horizontal } = module;
  const shownAxes = module.axes(options, props.atValues);
  const hasAxes = !!(shownAxes.x || shownAxes.y);
  // The keys of an axis as shown: horizontal bars keep their value axis's in y, their rows' in x.
  const keyOf = (shown: "X" | "Y") => ((shown === "X") === !horizontal ? "x" : "y");
  // The axes titled in Text, as shown, with their keys: X, Y, and a right Y axis once it holds a data set.
  const titled: [string, "x" | "y" | "y2"][] = [
    ["X", keyOf("X")],
    ["Y", keyOf("Y")],
    ...(module.rightAxis && options.y2Sets?.length ? [["Right Y", "y2"] as [string, "y2"]] : []),
  ];
  const [exported, setExported] = React.useState(readExport);
  const chooseExport = (choice: Partial<ExportChoice>) => {
    const next = { ...exported, ...choice };
    setExported(next);
    writeStored(EXPORT_KEY, next);
  };

  // A section folds or unfolds by its title; with ⌥, every section does the same.
  const { openSections: open, setOpenSections } = useLayout();
  const fold = (title: string) => ({
    collapsed: !open.has(title),
    onToggle: (all: boolean) => {
      const opening = !open.has(title);
      const next = new Set(open);
      for (const t of all ? SECTIONS : [title]) {
        if (opening) next.add(t);
        else next.delete(t);
      }
      setOpenSections(next);
    },
  });

  // A section's Reset, shown once one of its settings differs from what a new graph
  // of this type starts with.
  const fresh = newGraphOptions(graphType);
  const reset = (keys: (keyof GraphOptions)[]) =>
    keys.some((k) => options[k] !== fresh[k]) && (
      <Button variant="ghost" size="small" onClick={() => set(Object.fromEntries(keys.map((k) => [k, fresh[k]])))}>
        Reset
      </Button>
    );

  const palette = paletteOf(options);
  // What each series offers besides its color, while the graph draws it: its points'
  // shape, its line's dashes (a Mean & error line is one gray connector, not a series'),
  // the pattern over its fill.
  const offer = {
    shape: module.points?.(options),
    dash: module.lines?.(options) && family !== "column",
    pattern: module.patterns?.(options),
  };
  const statistics = statisticsControls(props);
  const data = dataControls(props);
  const style = styleControls(props);
  const axes = axesControls(props);

  return (
    <>
      {statistics && (
        <Section title="Statistics" icon={<SigmaIcon />} {...fold("Statistics")}>
          {statistics}
        </Section>
      )}

      {data && (
        <Section title="Data" icon={<ChartBarIcon />} {...fold("Data")}>
          {data}
        </Section>
      )}

      {style && (
        <Section title="Style" icon={<PaintBrushIcon />} {...fold("Style")} action={reset(STYLE_OPTIONS)}>
          {style}
        </Section>
      )}

      {(seriesNames.length > 0 || family === "heatmap") && (
        <Section title="Series" icon={<PaletteIcon />} {...fold("Series")} action={reset(["series"])}>
          {/* A new palette drops the colors picked by hand, not the rest of their style. */}
          <PaletteRow
            value={palette}
            gradients={family === "heatmap"}
            onChange={(p) => set({ palette: savedPalette(p), series: withoutColors(options.series) })}
            onReverse={() => set({ palette: reversedPalette(palette), series: withoutColors(options.series) })}
          />
          {seriesNames.map((name) => {
            const own = options.series?.[name];
            return (
              <SeriesRow
                key={name}
                label={family === "volcano" ? VOLCANO_SERIES[name] : name}
                palette={palette}
                style={{
                  // Its color is its place's among the table's series (`allSeries`).
                  color:
                    own?.color ??
                    paletteColor(palette, Math.max(0, props.allSeries.indexOf(name)), props.allSeries.length),
                  shape: own?.shape ?? options.pointShape,
                  dash: own?.dash ?? options.lineDash,
                  pattern: own?.pattern,
                }}
                offer={offer}
                onChange={(style) => setSeriesStyle(name, style)}
              />
            );
          })}
        </Section>
      )}

      {selection && (
        <Section
          title={`Selected points (${selection.count})`}
          icon={<CursorClickIcon />}
          {...fold("Selected points")}
          action={
            selection.styled && (
              <Button variant="ghost" size="small" onClick={selection.reset}>
                Reset
              </Button>
            )
          }
        >
          {/* The same controls as for every point (Style) and each series (Series). */}
          <SeriesRow
            label="Mark"
            setting
            palette={palette}
            style={{ ...selection.style, dash: options.lineDash }}
            offer={{ shape: true }}
            onChange={({ color, shape }) => selection.set(color ? { color } : { shape })}
          />
          <Stepper
            label="Size (px)"
            value={selection.style.size}
            {...GRAPH_LIMITS.pointSize}
            step={1}
            onChange={(size) => selection.resize(size - selection.style.size)}
          />
          <PercentRow
            label="Fill"
            value={selection.style.fill}
            limits={GRAPH_LIMITS.pointFill}
            onChange={(fill) => selection.set({ fill })}
          />
          <OutlineRows
            palette={palette}
            width={selection.style.outline}
            limits={GRAPH_LIMITS.pointOutline}
            color={selection.style.outlineColor}
            onWidth={(outline) => selection.set({ outline })}
            onColor={(outlineColor, outline) => selection.set({ outlineColor, ...(outline && { outline }) })}
          />
          <Toggle
            label="Show label"
            checked={selection.style.label}
            onChange={(label) => selection.set({ label: label || undefined })}
          />
        </Section>
      )}

      <Section
        title="Text"
        icon={<TextTIcon />}
        {...fold("Text")}
        action={reset(["fontSize", "xTitleGap", "yTitleGap", "y2TitleGap", "legend", "note", "sigShifts"])}
      >
        <TextRow label="Title" value={options.title} onChange={(title) => set({ title })} />
        {hasAxes && (
          <>
            {titled.map(([shown, k]) => (
              <TextRow
                key={shown}
                label={`${shown} axis title`}
                value={options.noTitles?.includes(k) ? "" : options[`${k}Label`] || (props.drawnTitles[k] ?? "")}
                onChange={(label) => set(withTitle(options, k, label))}
              />
            ))}
            {titled.map(([shown, k]) => (
              <Stepper
                key={shown}
                label={`${shown} title spacing (px)`}
                help="The space between the axis and its title; dragging the title sets it too."
                value={options[`${k}TitleGap`]}
                {...GRAPH_LIMITS[`${k}TitleGap`]}
                step={2}
                onChange={(gap) => set({ [`${k}TitleGap`]: gap })}
              />
            ))}
          </>
        )}
        <Stepper
          label="Font size (px)"
          value={options.fontSize}
          {...GRAPH_LIMITS.fontSize}
          step={1}
          onChange={(fontSize) => set({ fontSize })}
        />
      </Section>

      {axes && (
        <Section title="Axes" icon={<RulerIcon />} {...fold("Axes")} action={reset(AXES_OPTIONS)}>
          {axes}
        </Section>
      )}

      <MatchSection key={props.graphId} graphId={props.graphId} set={set} {...fold("Match")} />

      <Section
        title="Export"
        icon={<ExportIcon />}
        {...fold("Export")}
        action={reset(["width", "height", "background"])}
      >
        <SizeRow width={options.width} height={options.height} onChange={set} />
        <Choice
          label="Background"
          help="Transparent: no background in a PNG, TIFF or SVG; a JPEG stays white."
          value={options.background}
          onChange={(background) => set({ background })}
          items={[
            { value: "white", label: "White" },
            { value: "transparent", label: "Transparent" },
          ]}
        />
        <Choice
          label="Format"
          value={exported.format}
          onChange={(format) => chooseExport({ format })}
          items={EXPORT_FORMATS}
        />
        {exported.format !== "svg" && (
          <Choice
            label="Resolution (DPI)"
            help="Pixels per inch of the image: 300 for most journals, 600 for finer detail."
            value={exported.dpi}
            onChange={(dpi) => chooseExport({ dpi })}
            items={RESOLUTIONS.map((dpi) => ({ value: dpi, label: dpi }))}
          />
        )}
        <div className="flex gap-2">
          <Button
            variant="accent"
            className="flex-1"
            disabled={!props.canExport}
            onClick={() => props.onSave(exported.format, exported.dpi)}
          >
            Save…
          </Button>
          <Button className="flex-1" disabled={!props.canExport} onClick={() => props.onCopy(exported.dpi)}>
            Copy
          </Button>
        </div>
      </Section>
    </>
  );
}
