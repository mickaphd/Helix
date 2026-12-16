// The Format panel's Data section: which of the table's data sets a graph shows (a grouped
// graph's, along its axis or as its series), and what
// it draws of them (center, error bars, replicates, a survival curve's band, a volcano's columns). Null when it has
// nothing for this graph, and the section is left out.
import * as React from "react";
import { Checkbox, Input } from "../../../ui/controls";
import { Hint, Row } from "../../../components/inspector";
import { toggled } from "../../analyses/wizards";
import type { GraphOptions } from "../../../store/types";
import { volcanoAxes, volcanoPair } from "../types/volcano";
import { MAX_BINS } from "../../../lib/histogram";
import { Choice, ColumnSelectRow, ERROR_ITEMS, NumRow, Toggle, type SetOptions } from "./panel-controls";
import { WITH_ERROR_BARS } from "./style-section";
import { GRAPHS } from "..";
import type { SectionContext } from "./panel-controls";

const CENTER_ITEMS = [
  { value: "mean" as const, label: "Mean" },
  { value: "median" as const, label: "Median" },
];

export function dataControls(c: SectionContext): React.ReactNode {
  const options = dataOptions(c);
  const sets = c.sets.length > 1 && (
    <SetsRow sets={c.sets} chosen={c.options.sets} onChange={(sets) => c.set({ sets })} />
  );
  // What stands along a grouped graph's category axis: the table's rows (each group a
  // series) or its groups (each row a series).
  const holds = GRAPHS[c.graphType].family === "grouped" && (
    <Choice
      label={`On ${GRAPHS[c.graphType].horizontal ? "Y" : "X"} axis`}
      help="The table's rows, each group drawn as a series, or its groups, each row drawn as a series."
      value={c.options.axisHolds}
      onChange={(axisHolds) => c.set({ axisHolds })}
      items={[
        { value: "rows", label: "Rows" },
        { value: "groups", label: "Groups" },
      ]}
    />
  );
  if (!sets && !holds) return options;
  return (
    <>
      {sets}
      {holds}
      {options}
    </>
  );
}

/** The data sets the graph shows, ticked in table order (one at least); all: none saved. */
function SetsRow({
  sets,
  chosen,
  onChange,
}: {
  sets: string[];
  chosen: string[] | undefined;
  onChange: (sets: string[] | undefined) => void;
}) {
  const ticked = chosen?.filter((n) => sets.includes(n)) ?? sets;
  return (
    <Row label="Data sets">
      <div className="flex flex-col gap-1.5">
        {sets.map((name) => {
          const on = ticked.includes(name);
          return (
            <label key={name} className="flex items-center gap-2">
              <Checkbox
                checked={on}
                disabled={on && ticked.length === 1}
                onChange={(checked) => {
                  const next = toggled(sets, ticked, name, checked);
                  onChange(next.length === sets.length ? undefined : next);
                }}
              />
              <span className="flex-1 truncate text-small">{name}</span>
            </label>
          );
        })}
      </div>
    </Row>
  );
}

/** What the graph summarizes of its data: center and error bars, values or percents… */
function dataOptions(c: SectionContext): React.ReactNode {
  const { graphType, options, set } = c;
  // Stacked bars and a histogram show values (counts) or percents.
  const showAs = (values: string, help: string) => (
    <Choice
      label="Show as"
      help={help}
      value={options.stackAs}
      // A title typed for values would name a percent axis wrongly: it goes (Undo brings it back).
      onChange={(stackAs) => set(stackAs === "percent" ? { stackAs, yLabel: "" } : { stackAs })}
      items={[
        { value: "values", label: values },
        { value: "percent", label: "Percent of total" },
      ]}
    />
  );
  const stackAs = showAs("Values", "Each segment at its value, or as a percent of its bar's total.");
  // A contingency table holds one count per cell: nothing to summarize, but its stack
  // can show shares.
  if (c.tableType === "contingency") return graphType === "grouped-stacked" ? stackAs : null;
  // A table of summaries' center is the mean typed.
  const center = !c.summary && (
    <Choice
      label="Center"
      help="What is drawn for each set of values: their mean or their median."
      value={options.center}
      onChange={(center) => set({ center })}
      items={CENTER_ITEMS}
    />
  );
  const error = (
    <Choice
      label="Error bars"
      help="What the error bars span: the SD (the values' scatter), the SEM or the 95% CI (how precisely the mean is known)."
      value={options.error}
      onChange={(error) => set({ error })}
      items={ERROR_ITEMS}
    />
  );
  if (WITH_ERROR_BARS.has(graphType)) {
    return (
      <>
        {center}
        {error}
      </>
    );
  }
  switch (graphType) {
    case "grouped-stacked":
      return (
        <>
          {center}
          {stackAs}
        </>
      ); // stacked bars have no error bars
    case "heatmap":
      return c.tableType === "grouped" ? center || null : null; // a cell sums up a group's replicates
    case "histogram":
      return (
        <>
          {c.tableType === "multiple" && (
            <ColumnSelectRow
              label="Variable"
              value={options.xVariable ?? c.numericNames[0]}
              names={c.numericNames}
              onChange={(xVariable) => set({ xVariable })}
            />
          )}
          <NumRow
            label="Bin width"
            help="The range of values each bar counts. Empty: round bins, as R's hist() makes them."
            value={options.binWidth}
            onChange={(binWidth) => set({ binWidth })}
          />
          {c.binsTooMany && <Hint>A width this small makes more than {MAX_BINS} bins: Auto is drawn.</Hint>}
          {showAs("Count", "Each bar's count of values, or that count as a percent of the data set's values.")}
        </>
      );
    case "pie":
    case "donut":
      return (
        <Choice
          label="Slice value"
          help="What sizes each slice: the sum or the mean of its values."
          value={options.pieValue}
          onChange={(pieValue) => set({ pieValue })}
          items={[
            { value: "sum", label: "Sum" },
            { value: "mean", label: "Mean" },
          ]}
        />
      );
    case "survival":
      // A Survival table holds event codes; survivor counts are an XY table's. What is drawn
      // of the subjects (censored, the band, the number at risk) comes with event codes alone.
      return (
        <>
          {c.tableType === "xy" && (
            <Choice
              label="Data format"
              help="What the Y columns hold: 1 (event) or 0 (censored) for each subject, or how many subjects survive at each X."
              value={options.survivalMode}
              onChange={(survivalMode) => set({ survivalMode })}
              items={[
                { value: "codes", label: "Event codes" },
                { value: "counts", label: "Survivor counts" },
              ]}
            />
          )}
          {options.survivalMode === "codes" && (
            <>
              <Toggle
                label="Show censored ticks"
                help="A tick on the curve where a subject left the study without the event (censored)."
                checked={options.survivalShowCensors}
                onChange={(survivalShowCensors) => set({ survivalShowCensors })}
              />
              <Toggle
                label="Show 95% CI band"
                help="Each curve's 95% confidence band, shaded (its fill and color in Style)."
                checked={options.survivalShowBand}
                onChange={(survivalShowBand) => set({ survivalShowBand })}
              />
              {options.xScale === "linear" && (
                <Toggle
                  label="Show number at risk"
                  help="Under the plot, how many subjects of each group are still followed at each tick of X."
                  checked={options.survivalAtRisk}
                  onChange={(survivalAtRisk) => set({ survivalAtRisk })}
                />
              )}
            </>
          )}
        </>
      );
    case "residuals":
      return (
        <Choice
          label="Plot"
          help="Each residual against its X, or the residuals' QQ plot (how close to a normal distribution they are)."
          value={options.residualsAs}
          onChange={(residualsAs) => set({ residualsAs })}
          items={[
            { value: "x", label: "Against X" },
            { value: "qq", label: "QQ plot" },
          ]}
        />
      );
    case "xy-scatter":
      if (c.tableType === "multiple") return <VariablePair numericNames={c.numericNames} options={options} set={set} />;
      if (c.summary) return error;
      return (
        c.replicates && (
          <>
            <Choice
              label="Plot"
              help="Each X's replicates as one point with its error bar, or each replicate as a point of its own."
              value={options.xyReplicates}
              onChange={(xyReplicates) => set({ xyReplicates })}
              items={[
                { value: "mean", label: "Center and error" },
                { value: "each", label: "Each replicate" },
              ]}
            />
            {options.xyReplicates === "mean" && (
              <>
                {center}
                {error}
              </>
            )}
          </>
        )
      );
    case "xy-bar":
    case "xy-area":
      return (
        c.replicates && (
          <>
            {center}
            {error}
          </>
        )
      );
    case "volcano":
      return (
        <>
          {c.volcanoGroups ? (
            <GroupedVolcanoData groups={c.volcanoGroups} leftOut={c.volcanoLeftOut} options={options} set={set} />
          ) : (
            <FlatVolcanoData
              belowZero={c.volcanoBelowZero}
              numericNames={c.numericNames}
              allNames={c.allNames}
              xy={c.tableType === "xy"}
              options={options}
              set={set}
            />
          )}
          <FindGenes find={c.onFindGenes} />
        </>
      );
    default:
      return null;
  }
}

/** A scatter of a Multiple Variables table plots one variable against another. */
function VariablePair({
  numericNames,
  options,
  set,
}: {
  numericNames: string[];
  options: GraphOptions;
  set: SetOptions;
}) {
  const x = options.xVariable ?? numericNames[0];
  return (
    <>
      <ColumnSelectRow label="X variable" value={x} names={numericNames} onChange={(xVariable) => set({ xVariable })} />
      <ColumnSelectRow
        label="Y variable"
        value={options.yVariable ?? numericNames.find((n) => n !== x)}
        names={numericNames}
        onChange={(yVariable) => set({ yVariable })}
      />
    </>
  );
}

/** A volcano of a Multiple Variables or XY table plots the columns the user already has:
 *  X = effect size (log2 fold change), Y = a P value, adjusted P or FDR. On an XY table
 *  X is its X column and the row titles name the genes, so only Y is chosen. */
function FlatVolcanoData({
  belowZero,
  numericNames,
  allNames,
  xy,
  options,
  set,
}: {
  belowZero: number;
  numericNames: string[];
  allNames: string[];
  xy: boolean;
  options: GraphOptions;
  set: SetOptions;
}) {
  const ys = xy ? allNames.slice(1) : numericNames;
  // What the graph plots until a column is chosen (an XY table's X is its X column).
  const named = (names: string[]) => names.map((name) => ({ name }));
  const { x, y } = volcanoAxes(
    named(numericNames),
    named(allNames),
    xy ? { ...options, volcanoX: allNames[0] } : options,
  );
  return (
    <>
      {!xy && (
        <ColumnSelectRow
          label="X — effect size"
          value={x?.name}
          names={numericNames}
          onChange={(volcanoX) => set({ volcanoX })}
        />
      )}
      <ColumnSelectRow label="Y — significance" value={y?.name} names={ys} onChange={(volcanoY) => set({ volcanoY })} />
      <Choice
        label="Y values"
        help="What the Y column holds: P values (drawn as −log10), or values already −log10."
        value={options.volcanoYIsPValue ? "p" : "log"}
        onChange={(held) => set({ volcanoYIsPValue: held === "p" })}
        items={[
          { value: "p", label: "P values" },
          { value: "log", label: "−log10" },
        ]}
      />
      {options.volcanoYIsPValue && belowZero > 0 && (
        <Hint>
          {belowZero} {belowZero === 1 ? "row has a P value" : "rows have a P value"} under 0, which can't be drawn.
        </Hint>
      )}
      {!xy && (
        <ColumnSelectRow
          label="Labels from"
          help="The column naming each point; None: its row title."
          value={options.volcanoLabel}
          names={allNames}
          allowNone
          onChange={(volcanoLabel) => set({ volcanoLabel })}
        />
      )}
    </>
  );
}

/** A volcano of a grouped table compares two of its groups row by row (Welch t test
 *  and BH FDR, see lib/deg.ts); gene labels are the row titles. */
function GroupedVolcanoData({
  groups,
  leftOut,
  options,
  set,
}: {
  groups: string[];
  leftOut: number;
  options: GraphOptions;
  set: SetOptions;
}) {
  const [groupA, groupB] = volcanoPair(groups, options);
  return (
    <>
      {groups.length < 2 && <Hint>This table needs at least two groups to compute a volcano.</Hint>}
      <ColumnSelectRow
        label="Group A (control)"
        value={groupA}
        names={groups}
        onChange={(volcanoGroupA) => set({ volcanoGroupA })}
      />
      <ColumnSelectRow
        label="Group B (treated)"
        value={groupB}
        names={groups}
        onChange={(volcanoGroupB) => set({ volcanoGroupB })}
      />
      <Choice
        label="X — effect size"
        value={options.volcanoEffect}
        onChange={(volcanoEffect) => set({ volcanoEffect })}
        items={[
          { value: "log2ratio", label: "log2 ratio" },
          { value: "difference", label: "Difference" },
        ]}
      />
      <Choice
        label="Y — significance"
        value={options.volcanoSignificance}
        onChange={(volcanoSignificance) => set({ volcanoSignificance })}
        items={[
          { value: "pvalue", label: "P value" },
          { value: "fdr", label: "FDR" },
        ]}
      />
      {leftOut > 0 && (
        <Hint>
          {leftOut} {leftOut === 1 ? "row" : "rows"} left out: fewer than 2 values in a group
          {options.volcanoEffect === "log2ratio" && ", or a mean at or under 0"}.
        </Hint>
      )}
    </>
  );
}

/** Selects the genes typed (names separated by commas, whole and in any case) when
 *  Return is pressed, and says which names no gene has. */
function FindGenes({ find }: { find: (query: string) => string[] }) {
  const [missing, setMissing] = React.useState<string[]>([]);
  return (
    <>
      <Row
        label="Find by name"
        help="Picks the points named (whole names, any case) and shows their names on the graph."
      >
        <Input
          placeholder="Names, separated by commas"
          onKeyDown={(e) => e.key === "Enter" && setMissing(find(e.currentTarget.value))}
          onChange={() => setMissing([])}
        />
      </Row>
      {missing.length > 0 && <Hint>No point named {missing.join(", ")}.</Hint>}
    </>
  );
}
