// The Format panel's Axes section: their thickness, then each axis's own group, all that is
// said of it: its title, its scale, its numbers and its range, as its graph applies them.
// Null on a graph without axes (a pie).
import * as React from "react";
import { toggled } from "../../analyses/wizards";
import { Hint, Row, Stepper } from "../../../components/inspector";
import { GRAPH_LIMITS, type GraphOptions } from "../../../store/types";
import { GRAPHS, type AxisKind } from "..";
import { withTitle } from "../plot/layouts";
import { CheckLine, Choice, Group, NumRow, TextRow, ThicknessRow, type SectionContext } from "./panel-controls";

/** An axis's settings' keys. */
type AxisKey = "x" | "y" | "y2";
interface Props extends SectionContext {
  /** Each axis's title as drawn, by its settings key: one given by default shows too. */
  drawnTitles: Partial<Record<AxisKey, string>>;
}

/** The axes' settings: Y, its right one, then X, as shown (horizontal bars swap their keys). */
export function axesControls(props: Props): React.ReactNode {
  const { graphType, options, set } = props;
  const { horizontal, placesRows, rightAxis } = GRAPHS[graphType];
  const axes = GRAPHS[graphType].axes(options, props.atValues);
  if (!axes.x && !axes.y) return null;
  // The keys of an axis as shown: horizontal bars keep their value axis's in y, their rows' in x.
  const keyOf = (shown: "X" | "Y") => ((shown === "X") === !horizontal ? "x" : "y");
  return (
    <>
      <ThicknessRow
        label="Thickness"
        value={options.axisWidth}
        limits={GRAPH_LIMITS.axisWidth}
        onChange={(axisWidth) => set({ axisWidth })}
      />
      <Group title="Y axis">
        <AxisRows {...props} k={keyOf("Y")} kind={axes.y} />
      </Group>
      {rightAxis?.(options) && <RightAxis {...props} />}
      <Group title="X axis">
        <AxisRows {...props} k={keyOf("X")} kind={axes.x}>
          {placesRows && props.atValues && (
            <Choice
              label="Rows as"
              help="Rows as categories, evenly spaced, or at the numbers their titles hold (a time axis)."
              value={options.rowsAt}
              onChange={(rowsAt) => set({ rowsAt })}
              items={[
                { value: "order", label: "Categories" },
                { value: "values", label: "Numbers" },
              ]}
            />
          )}
        </AxisRows>
      </Group>
    </>
  );
}

/** One axis's settings, as its graph applies them (`kind`), kept in its keys (`k`): its title,
 *  what is its own (`children`), then its scale and range, or its range alone. An axis of
 *  categories has none: its labels are its columns' or rows' names, all shown, spaced only
 *  where they would overlap. */
function AxisRows({
  k,
  kind,
  options,
  set,
  drawnTitles,
  logLeftOut,
  children,
}: Props & { k: AxisKey; kind?: AxisKind; children?: React.ReactNode }) {
  const scale = options[`${k}Scale`];
  return (
    <>
      <TextRow
        label="Title"
        value={options.noTitles?.includes(k) ? "" : options[`${k}Label`] || (drawnTitles[k] ?? "")}
        onChange={(label) => set(withTitle(options, k, label))}
        style={options[`${k}TitleStyle`]}
        onStyle={(style) => set({ [`${k}TitleStyle`]: style })}
      />
      <Stepper
        label="Title spacing (px)"
        help="The space between the axis and its title; dragging the title sets it too."
        value={options[`${k}TitleGap`]}
        {...GRAPH_LIMITS[`${k}TitleGap`]}
        step={2}
        onChange={(gap) => set({ [`${k}TitleGap`]: gap })}
      />
      {children}
      {kind === "scale" && <Scale value={scale} leftOut={logLeftOut[k]} onChange={(s) => set({ [`${k}Scale`]: s })} />}
      {kind && kind !== "labels" && (
        <>
          <Choice
            label="Numbers"
            help="How the axis writes large and small numbers: in full, as powers of 10, or in E notation."
            value={options[`${k}Numbers`]}
            onChange={(numbers) => set({ [`${k}Numbers`]: numbers })}
            items={[
              { value: "plain", label: "1000000" },
              { value: "power", label: "10⁶" },
              { value: "e", label: "1E+6" },
            ]}
          />
          {/* Blank: Auto; a log axis has no step (its ticks are the powers). */}
          <div className="grid grid-cols-3 gap-2">
            {(["Min", "Max", "Step"] as const)
              .filter((end) => end !== "Step" || kind !== "scale" || scale === "linear")
              .map((end) => (
                <NumRow
                  key={end}
                  label={end}
                  value={options[`${k}${end}`]}
                  onChange={(v) => set({ [`${k}${end}`]: v })}
                />
              ))}
          </div>
        </>
      )}
    </>
  );
}

/** A right Y axis: the data sets drawn against it (none ticked, none drawn; one at least
 *  stays on the left), then its own settings, as the left one's. */
function RightAxis(props: Props) {
  const { options, set, sets } = props;
  const shown = options.sets?.filter((n) => sets.includes(n)) ?? sets;
  const right = shown.filter((n) => options.y2Sets?.includes(n));
  return (
    <Group title="Right Y axis">
      <Row label="Data sets" help="The data sets drawn against a second Y axis, on the right, with its own scale.">
        <div>
          {shown.map((name) => {
            const on = right.includes(name);
            return (
              <CheckLine
                key={name}
                label={name}
                checked={on}
                disabled={!on && right.length === shown.length - 1}
                onChange={(checked) => {
                  const next = toggled(shown, right, name, checked);
                  set({ y2Sets: next.length ? next : undefined });
                }}
              />
            );
          })}
        </div>
      </Row>
      {right.length > 0 && <AxisRows {...props} k="y2" kind="scale" />}
    </Group>
  );
}

/** An axis's scale, and how many values a log scale can't show. */
function Scale({
  value,
  leftOut,
  onChange,
}: {
  value: GraphOptions["xScale"];
  leftOut: number;
  onChange: (scale: GraphOptions["xScale"]) => void;
}) {
  return (
    <>
      <Choice
        label="Scale"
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
