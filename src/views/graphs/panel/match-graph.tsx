// The Format panel's Match section: a graph takes what the user switches on of another
// graph of the project, its example (Prism's Magic), in the panel's order; a property
// that would change nothing is grayed. Series take the example's styles in order: the
// first series the first's, and so on.
import * as React from "react";
import { MagicWandIcon } from "@phosphor-icons/react";
import { Button } from "../../../ui/controls";
import { Row, Section } from "../../../components/inspector";
import { useOutline, useProjectStore } from "../../../store/use-project-store";
import { chooseGraph, graphsByTable } from "../graph-menu";
import { paletteOf } from "../../../lib/palettes";
import { readStored, texts, writeStored } from "../../../lib/stored";
import {
  DEFAULT_GRAPH_OPTIONS,
  type GraphOptions,
  type GraphType,
  type ProjectNode,
  type SeriesStyle,
} from "../../../store/types";
import { axisKind, GRAPHS, graphSeries } from "..";
import { PopupButton, Toggle } from "./panel-controls";

interface Property {
  id: string;
  label: string;
  keys?: (keyof GraphOptions)[];
  series?: (keyof SeriesStyle)[];
  /** Off until the user switches it on once. */
  off?: boolean;
  /** What it takes, when its name doesn't say. */
  help?: string;
}

// prettier-ignore
const PROPERTIES: Property[] = [
  { id: "significance", label: "Significance brackets", keys: ["sigDisplay", "sigEnds", "sigWidth", "sigSize", "sigGap"] },
  { id: "layout", label: "Layout", keys: ["kind", "shape", "xyStyle", "residualsAs", "axisHolds", "groupLayout", "whiskers", "whiskerWidth", "showPoints", "bars", "survivalShowCensors", "survivalShowBand", "survivalAtRisk", "volcanoLabelCount", "pieShowPercent", "heatmapShowValues"], help: "How it is drawn (Draw as, Groups, Show…), from a graph of the same type." },
  { id: "points", label: "Points", keys: ["pointSize", "pointShape", "pointFill", "pointOutline", "pointOutlineColor"] },
  { id: "shapes", label: "Fill and outline", keys: ["fill", "outline", "outlineColor", "barGap"] },
  { id: "lines", label: "Lines", keys: ["lineWidth", "lineDash", "lineColor"] },
  { id: "fit", label: "Fit", keys: ["fitWidth", "fitDash", "fitColor", "bandFill", "bandColor"] },
  { id: "errors", label: "Error bars", keys: ["errorStyle", "errorWidth", "errorCaps", "errorFill", "errorColor", "errorDirection"] },
  { id: "legend", label: "Legend", keys: ["showLegend"] },
  { id: "colors", label: "Colors", keys: ["palette"], series: ["color"] },
  { id: "marks", label: "Series marks", series: ["shape", "dash", "pattern"], help: "Each series' shape, dash and pattern, in order." },
  { id: "styled", label: "Points styled one by one", keys: ["points"], off: true, help: "Taken only between graphs of the same table." },
  { id: "text", label: "Text size, style and spacing", keys: ["fontSize", "xTitleGap", "yTitleGap", "y2TitleGap", "titleStyle", "xTitleStyle", "yTitleStyle", "y2TitleStyle"] },
  { id: "titles", label: "Titles", keys: ["title", "xLabel", "yLabel", "y2Label", "noTitles"], off: true },
  { id: "ranges", label: "Axis ranges", keys: ["xMin", "xMax", "xStep", "yMin", "yMax", "yStep", "y2Min", "y2Max", "y2Step"], off: true },
  { id: "refLines", label: "Reference lines", keys: ["refLines"], off: true },
  {
    id: "axes",
    label: "Axis scales, numbers and thickness",
    keys: ["xScale", "yScale", "y2Scale", "xNumbers", "yNumbers", "y2Numbers", "axisWidth"],
  },
  { id: "sheet", label: "Size and background", keys: ["width", "height", "background"] },
];

const LAYOUT = new Set(PROPERTIES.find((p) => p.id === "layout")!.keys);

/** A graph as matching sees it: its type, its table, its options and its series. */
export interface Matched {
  type: GraphType;
  table: string;
  options: GraphOptions;
  series: string[];
}

/** `target`'s options with the properties `ids` of `example`. Left out: a palette that
 *  isn't a gradient for a heatmap, points styled one by one from another table, an axis's
 *  range or scale where the axes differ (an XY graph's X step is no step of columns), a
 *  right Y axis's settings unless both have one, the layout of another type of graph (its
 *  choices are its type's). */
export function matched(target: Matched, example: Matched, ids: string[]): GraphOptions {
  const picked = PROPERTIES.filter((p) => ids.includes(p.id));
  const axisOf = (k: string) => /^([xy])(Min|Max|Step|Scale)$/.exec(k)?.[1] as "x" | "y" | undefined;
  const takes = (k: keyof GraphOptions) => {
    if (k.startsWith("y2")) return [target, example].every((g) => GRAPHS[g.type].rightAxis?.(g.options));
    const axis = axisOf(k);
    if (axis) return axisKind(target.type, target.options, axis) === axisKind(example.type, example.options, axis);
    if (LAYOUT.has(k)) return target.type === example.type;
    return k === "points"
      ? target.table === example.table
      : k !== "palette" ||
          GRAPHS[target.type].family !== "heatmap" ||
          paletteOf(example.options).kind !== "categorical";
  };
  const keys = picked.flatMap((p) => p.keys ?? []).filter(takes);
  const options: GraphOptions = { ...target.options };
  for (const k of keys)
    Object.assign(options, { [k]: k === "palette" ? paletteOf(example.options) : example.options[k] });
  const fields = picked.flatMap((p) => p.series ?? []);
  if (fields.length) {
    const series = { ...target.options.series };
    target.series.forEach((name, i) => {
      const theirs: SeriesStyle = example.options.series?.[example.series[i]] ?? {};
      const own = { ...series[name] };
      for (const f of fields) Object.assign(own, { [f]: theirs[f] });
      const style = Object.fromEntries(Object.entries(own).filter(([, v]) => v !== undefined));
      if (Object.keys(style).length) series[name] = style;
      else delete series[name];
    });
    options.series = Object.keys(series).length ? series : undefined;
  }
  return options;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Whether taking property `p` of `example` changes `target`. */
function changes(p: Property, target: Matched, example: Matched) {
  const next = matched(target, example, [p.id]);
  return (
    (p.keys ?? []).some((k) => !same(next[k], target.options[k])) ||
    (!!p.series && !same(next.series, target.options.series))
  );
}

// The properties last switched on, this Mac's (local storage); at first, all but the `off` ones.
const TICKED_KEY = "helix.graph.match";
const USUAL = PROPERTIES.filter((p) => !p.off).map((p) => p.id);
const readTicked = (): string[] => readStored(TICKED_KEY, texts) ?? USUAL;

/** The Match section, left out while the project has no other graph. */
export function MatchSection({
  graphId,
  set,
  ...fold
}: {
  graphId: string;
  set: (options: GraphOptions) => void;
  collapsed: boolean;
  onToggle: (all: boolean) => void;
}) {
  const { nodes } = useProjectStore();
  const { tables } = useOutline();
  const [exampleId, setExampleId] = React.useState<string | null>(null);
  const [ticked, setTicked] = React.useState(readTicked);

  const others = graphsByTable(tables, nodes, graphId);
  if (!others.length) return null;

  const asMatched = (node: ProjectNode): Matched => {
    const table = nodes[node.parentId!];
    const options = { ...DEFAULT_GRAPH_OPTIONS, ...node.graphOptions };
    return {
      type: node.graphType!,
      table: table.id,
      options,
      series: graphSeries(node.graphType!, table.data!, table.tableType!, options),
    };
  };
  const target = asMatched(nodes[graphId]);
  const exampleNode = exampleId ? nodes[exampleId] : undefined; // none once deleted
  const example = exampleNode && asMatched(exampleNode);
  const offered = example ? PROPERTIES.filter((p) => changes(p, target, example)).map((p) => p.id) : [];
  const chosen = ticked.filter((id) => offered.includes(id));
  const tick = (id: string, on: boolean) => {
    const next = on ? [...ticked, id] : ticked.filter((t) => t !== id);
    setTicked(next);
    writeStored(TICKED_KEY, next);
  };
  const choose = () => chooseGraph(others, setExampleId, exampleId ?? undefined);

  return (
    <Section title="Match" icon={<MagicWandIcon />} {...fold}>
      <Row label="Graph">
        <PopupButton label={exampleNode?.name ?? "Choose…"} onClick={() => void choose()} />
      </Row>
      {example && (
        <>
          {PROPERTIES.map((p) => (
            <Toggle
              key={p.id}
              label={p.label}
              checked={offered.includes(p.id) && ticked.includes(p.id)}
              disabled={!offered.includes(p.id)}
              help={
                offered.includes(p.id)
                  ? p.help
                  : p.id === "layout" && target.type !== example.type
                    ? "Taken only from a graph of the same type."
                    : "Would change nothing on this graph."
              }
              onChange={(on) => tick(p.id, on)}
            />
          ))}
          <Button variant="accent" disabled={!chosen.length} onClick={() => set(matched(target, example, chosen))}>
            Apply
          </Button>
        </>
      )}
    </Section>
  );
}
