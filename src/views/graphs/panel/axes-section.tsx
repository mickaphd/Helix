// The Format panel's Axes section: each axis's scale, range and step as its graph applies
// them, the axes' thickness, the reference lines. Null on a graph without axes (a pie).
import * as React from "react";
import { Button, Checkbox, Select } from "../../../ui/controls";
import { toggled } from "../../analyses/wizards";
import { titleCase } from "../../../lib/format";
import { Hint, Row } from "../../../components/inspector";
import { paletteOf } from "../../../lib/palettes";
import {
  GRAPH_LIMITS,
  MAX_REF_LINES,
  REF_BAND_FILL,
  REF_LABEL_PLACES,
  REF_LINE_WIDTH,
  SAME_AS_FILL,
  type GraphOptions,
  type GraphPalette,
  type ProjectNode,
  type RefLine,
} from "../../../store/types";
import { readRefLine, refSources, typedRefLine } from "../plot/ref-source";
import { GRAPHS, hasValueAxis, type AxisKind } from "..";
import {
  Choice,
  ColorRow,
  DashRow,
  ERROR_ITEMS,
  Group,
  NumRow,
  PercentRow,
  TextRow,
  ThicknessRow,
  type SectionContext,
} from "./panel-controls";

/** The axes' settings: Y then X, as shown (horizontal bars swap their keys). */
export function axesControls(props: SectionContext): React.ReactNode {
  const { graphType, options, set } = props;
  const { family, horizontal, placesRows } = GRAPHS[graphType];
  const axes = GRAPHS[graphType].axes(options, props.atValues);
  if (!axes.x && !axes.y) return null;
  // The keys of an axis as shown: horizontal bars keep their value axis's in y, their rows' in x.
  const keyOf = (shown: "X" | "Y") => ((shown === "X") === !horizontal ? "x" : "y");
  return (
    <>
      {(["Y", "X"] as const).map((shown) => (
        <React.Fragment key={shown}>
          {shown === "X" && placesRows && props.atValues && (
            <Choice
              label="X axis"
              help="Rows as categories, evenly spaced, or at the numbers their titles hold (a time axis)."
              value={options.rowsAt}
              onChange={(rowsAt) => set({ rowsAt })}
              items={[
                { value: "order", label: "Categories" },
                { value: "values", label: "Numbers" },
              ]}
            />
          )}
          <AxisRows
            shown={shown}
            kind={axes[shown === "X" ? "x" : "y"]}
            k={keyOf(shown)}
            options={options}
            set={set}
            leftOut={props.logLeftOut[keyOf(shown)]}
          />
          {shown === "Y" && GRAPHS[graphType].rightAxis?.(options) && <RightAxis {...props} />}
        </React.Fragment>
      ))}
      <ThicknessRow
        label="Axis thickness"
        value={options.axisWidth}
        limits={GRAPH_LIMITS.axisWidth}
        onChange={(axisWidth) => set({ axisWidth })}
      />
      {hasValueAxis(family) && (
        <RefLines
          lines={options.refLines ?? []}
          axis={horizontal ? "X" : "Y"}
          at={props.newLineAt}
          nodes={props.nodes}
          tableId={props.tableId}
          palette={paletteOf(options)}
          onChange={(lines) => set({ refLines: lines.length ? lines : undefined })}
        />
      )}
    </>
  );
}

/** One axis's settings, as its graph applies them (`kind`), kept in its keys (`k`): its scale
 *  and range, or its range alone. An axis of categories has none: its labels are its
 *  columns' or rows' names, all shown, spaced only where they would overlap. */
function AxisRows({
  shown,
  kind,
  k,
  options,
  set,
  leftOut,
}: {
  shown: string;
  kind?: AxisKind;
  k: "x" | "y" | "y2";
  options: GraphOptions;
  set: (patch: Partial<GraphOptions>) => void;
  leftOut: number;
}) {
  if (!kind || kind === "labels") return null;
  const scale = options[`${k}Scale`];
  return (
    <>
      {kind === "scale" && (
        <Scale axis={shown} value={scale} leftOut={leftOut} onChange={(s) => set({ [`${k}Scale`]: s })} />
      )}
      <Choice
        label={`${shown} numbers`}
        help="How the axis writes large and small numbers: in full, as powers of 10, or in E notation."
        value={options[`${k}Numbers`]}
        onChange={(numbers) => set({ [`${k}Numbers`]: numbers })}
        items={[
          { value: "plain", label: "1000000" },
          { value: "power", label: "10⁶" },
          { value: "e", label: "1E+6" },
        ]}
      />
      <AxisRange
        axis={shown}
        min={options[`${k}Min`]}
        max={options[`${k}Max`]}
        step={options[`${k}Step`]}
        log={kind === "scale" && scale !== "linear"}
        onChange={(min, max, step) => set({ [`${k}Min`]: min, [`${k}Max`]: max, [`${k}Step`]: step })}
      />
    </>
  );
}

/** A right Y axis: the data sets drawn against it (none ticked, none drawn; one at least
 *  stays on the left), then its own scale and range, as the left one's. */
function RightAxis({ options, set, sets, logLeftOut }: SectionContext) {
  const shown = options.sets?.filter((n) => sets.includes(n)) ?? sets;
  const right = shown.filter((n) => options.y2Sets?.includes(n));
  return (
    <>
      <Row label="Right Y axis" help="The data sets drawn against a second Y axis, on the right, with its own scale.">
        <div className="flex flex-col gap-1.5">
          {shown.map((name) => {
            const on = right.includes(name);
            return (
              <label key={name} className="flex items-center gap-2">
                <Checkbox
                  checked={on}
                  disabled={!on && right.length === shown.length - 1}
                  onChange={(checked) => {
                    const next = toggled(shown, right, name, checked);
                    set({ y2Sets: next.length ? next : undefined });
                  }}
                />
                <span className="flex-1 truncate text-small">{name}</span>
              </label>
            );
          })}
        </div>
      </Row>
      {right.length > 0 && (
        <AxisRows shown="Right Y" kind="scale" k="y2" options={options} set={set} leftOut={logLeftOut.y2} />
      )}
    </>
  );
}

/** An axis's Min / Max / Step, a blank field Auto; a log axis has no step (its ticks are
 *  the powers). */
function AxisRange({
  axis,
  min,
  max,
  step,
  log,
  onChange,
}: {
  axis: string;
  min?: number;
  max?: number;
  step?: number;
  log: boolean;
  onChange: (min?: number, max?: number, step?: number) => void;
}) {
  return (
    <div className="grid grid-cols-3 gap-2">
      <NumRow label={`${axis} min`} value={min} onChange={(v) => onChange(v, max, step)} />
      <NumRow label={`${axis} max`} value={max} onChange={(v) => onChange(min, v, step)} />
      {!log && <NumRow label={`${axis} step`} value={step} onChange={(v) => onChange(min, max, v)} />}
    </div>
  );
}

const sourceKey = ({ table, set }: { table: string; set: string }) => `${table}\n${set}`;

/** The reference lines across the plot: for each, where (on the value axis, `axis`: typed, or
 *  a data set's mean), its text, dashes, thickness and color (none: the axes'), and the band
 *  around it; added at `at`, removed one by one. */
function RefLines({
  lines,
  axis,
  at,
  nodes,
  tableId,
  palette,
  onChange,
}: {
  lines: RefLine[];
  axis: "X" | "Y";
  at: number;
  nodes: Record<string, ProjectNode>;
  tableId: string | null;
  palette: GraphPalette;
  onChange: (lines: RefLine[]) => void;
}) {
  const change = (i: number, line: Partial<RefLine>) =>
    onChange(lines.map((l, k) => (k === i ? { ...l, ...line } : l)));
  const sources = lines.length ? refSources(nodes, tableId) : [];
  // Taken from a data set, a line gets its name and its SD; typed again, it stays where it was.
  const cameFrom = (l: RefLine, source?: { table: string; set: string }): Partial<RefLine> => {
    if (!source) return typedRefLine(l, nodes);
    const line: RefLine = { ...l, from: { table: source.table, set: source.set }, band: l.from ? l.band : "sd" };
    const label = !l.label || l.label === l.from?.set ? source.set : l.label;
    return { ...line, value: readRefLine(line, nodes)!.value, error: undefined, label };
  };
  return (
    <>
      {lines.map((l, i) => {
        const drawn = readRefLine(l, nodes);
        return (
          <Group key={i} title={lines.length > 1 ? `Reference line ${i + 1}` : "Reference line"}>
            <Row label="From" help="A value typed, or the mean of a data set, which the line then follows.">
              <Select
                value={l.from ? sourceKey(l.from) : "typed"}
                onChange={(key) =>
                  change(
                    i,
                    cameFrom(
                      l,
                      sources.find((s) => sourceKey(s) === key),
                    ),
                  )
                }
                options={[
                  { value: "typed", label: "Typed Value" },
                  ...sources.map((s) => ({ value: sourceKey(s), label: s.set, group: s.tableName })),
                  ...(l.from && !drawn ? [{ value: sourceKey(l.from), label: l.from.set }] : []),
                ]}
              />
            </Row>
            {l.from && !drawn && <Hint>“{l.from.set}” holds no values any more: not drawn.</Hint>}
            {!l.from && (
              <NumRow
                label={`At ${axis}`}
                value={l.value}
                required
                onChange={(value) => value !== undefined && change(i, { value })}
              />
            )}
            <TextRow
              label="Text"
              value={l.label ?? ""}
              onChange={(label) => change(i, { label: label || undefined })}
            />
            {l.label && (
              <Row label="Text place" help="Where the line's text sits along it.">
                <Select
                  value={l.labelPlace ?? "top-right"}
                  onChange={(labelPlace) => change(i, { labelPlace })}
                  options={REF_LABEL_PLACES.map((p) => ({ value: p, label: titleCase(p.replace("-", " ")) }))}
                />
              </Row>
            )}
            <DashRow value={l.dash} onChange={(dash) => change(i, { dash })} />
            <ThicknessRow
              label="Thickness"
              value={l.width}
              limits={REF_LINE_WIDTH}
              onChange={(width) => change(i, { width })}
            />
            <ColorRow
              label="Color"
              palette={palette}
              color={l.color}
              same="Same as Axes"
              onChange={(color) => change(i, { color: color === SAME_AS_FILL ? undefined : color })}
            />
            {l.from ? (
              <Choice
                label="Band"
                help="SD shows where the group's values lie; SEM and 95% CI, how precisely its mean is known."
                value={l.band ?? "none"}
                onChange={(band) => change(i, { band: band === "none" ? undefined : band })}
                items={ERROR_ITEMS}
              />
            ) : (
              <NumRow
                label="Band (±)"
                help="How far the band goes on each side of the line: an SD or a SEM, for instance."
                value={l.error}
                empty="None"
                onChange={(error) => change(i, { error: error && Math.abs(error) })}
              />
            )}
            {l.from && l.band && drawn && !drawn.error && (
              <Hint>“{l.from.set}” has no spread to show (one value, or all the same): no band.</Hint>
            )}
            {!!drawn?.error && (
              <>
                <PercentRow
                  label="Band fill"
                  value={l.bandFill ?? REF_BAND_FILL}
                  limits={GRAPH_LIMITS.bandFill}
                  onChange={(bandFill) => change(i, { bandFill })}
                />
                <ColorRow
                  label="Band color"
                  palette={palette}
                  color={l.bandColor}
                  same="Same as Line"
                  onChange={(color) => change(i, { bandColor: color === SAME_AS_FILL ? undefined : color })}
                />
              </>
            )}
            <Button onClick={() => onChange(lines.filter((_, k) => k !== i))}>Remove Line</Button>
          </Group>
        );
      })}
      {lines.length < MAX_REF_LINES && (
        <Button onClick={() => onChange([...lines, { value: at, dash: "dash", width: 1 }])}>Add Reference Line</Button>
      )}
    </>
  );
}

/** An axis's scale, and how many values a log scale can't show. */
function Scale({
  axis,
  value,
  leftOut,
  onChange,
}: {
  axis: string;
  value: GraphOptions["xScale"];
  leftOut: number;
  onChange: (scale: GraphOptions["xScale"]) => void;
}) {
  return (
    <>
      <Choice
        label={`${axis} scale`}
        value={value}
        onChange={onChange}
        items={[
          { value: "linear", label: "Linear" },
          { value: "log10", label: "Log10" },
          { value: "log2", label: "Log2" },
        ]}
      />
      {value !== "linear" && leftOut > 0 && (
        <Hint>
          {leftOut} {leftOut === 1 ? "value" : "values"} at or under 0 can't be drawn on a log axis.
        </Hint>
      )}
    </>
  );
}
