// The Format panel's Statistics section: the analysis whose results a graph draws (its
// stars or letters, its fitted line or curve), or the New Analysis… button. Null when it
// has nothing for this graph, and the section is left out.
import * as React from "react";
import { Button, Checkbox, Select, cn } from "../../../ui/controls";
import { Row, Stepper } from "../../../components/inspector";
import type {
  AnalysisPickerValue,
  AnalysisType,
  LinearRegressionParams,
  NonlinearRegressionParams,
} from "../../../stats/types";
import { analysisLabel } from "../../analyses";
import { GRAPH_LIMITS, type GraphOptions, type ProjectNode } from "../../../store/types";
import { andList, isSignificant, pStars } from "../../../lib/format";
import { GRAPHS, variablePair } from "..";
import {
  GROUPED_STARS,
  labelSize,
  lettersFit,
  ranOn,
  starsFit,
  type SigComparison,
} from "../overlays/significance-overlay";
import { cutoffAsP, cutoffOfP } from "../types/volcano";
import { Choice, NumRow, ThicknessRow, Toggle, type SetOptions } from "./panel-controls";
import type { SectionContext } from "./panel-controls";

// The analyses whose results name pairs of columns with a P value.
const SIGNIFICANCE_SOURCES = new Set<AnalysisType | undefined>([
  "compare-two-groups",
  "anova",
  "kruskal-wallis",
  "rm-anova",
  "friedman",
]);

/** A grouped graph's: comparisons between its cells. */
const GROUPED_SOURCES = new Set<AnalysisType | undefined>(["two-way-anova", "multiple-t-tests"]);

export function statisticsControls(c: SectionContext): React.ReactNode {
  const { graphType, options, set } = c;
  const grouped = GROUPED_STARS.has(graphType);
  if (GRAPHS[graphType].family === "column" || grouped) {
    // Its stars come from an analysis of exactly the data sets it shows (`starsFit`): one of
    // more data sets has P values corrected for comparisons the graph doesn't show.
    const shown = options.sets?.filter((n) => c.sets.includes(n)) ?? c.sets;
    const fits = (a: ProjectNode) => starsFit(a, c.sets, shown);
    const sources = c.analyses.filter((a) => (grouped ? GROUPED_SOURCES : SIGNIFICANCE_SOURCES).has(a.analysisType));
    const fitting = sources.filter(fits);
    const chosen = sources.find((a) => a.id === options.sigAnalysisId);
    const partial = shown.length < c.sets.length;
    const newAnalysis = () => c.onNewAnalysis(undefined, shown);
    if (!fitting.length && !chosen) {
      return (
        <NoAnalysis onNewAnalysis={newAnalysis}>
          {partial
            ? `Show significance stars from an analysis of the data sets this graph shows (${listOf(shown)}).`
            : grouped
              ? "Show significance stars from a two-way ANOVA of this table with multiple comparisons, or from multiple t tests."
              : "Show significance stars from a test of two groups of this table, or of more groups with multiple comparisons."}
        </NoAnalysis>
      );
    }
    if (chosen && !fits(chosen)) {
      return (
        <>
          <AnalysisRow
            analyses={[chosen, ...fitting]}
            value={chosen.id}
            onChange={(sigAnalysisId) => set({ sigAnalysisId, sigPairs: [] })}
          />
          <NoAnalysis onNewAnalysis={newAnalysis}>
            This analysis ran on {listOf(ranOn(chosen, c.sets))}, not on the data sets this graph shows ({listOf(shown)}
            ): its stars aren't drawn. Choose an analysis of these data sets, or make one.
          </NoAnalysis>
        </>
      );
    }
    return <SignificanceControls analyses={fitting} comparisons={c.comparisons} options={options} set={set} />;
  }
  if (graphType === "xy-scatter" && c.tableType === "xy") {
    // A linear or logistic regression, or a nonlinear one (not two curves compared).
    const sources = c.analyses.filter(
      (a) =>
        a.analysisType === "linear-regression" ||
        a.analysisType === "logistic-regression" ||
        (a.analysisType === "nonlinear-regression" &&
          (a.analysisParams as NonlinearRegressionParams | undefined)?.compareWith === undefined),
    );
    if (!sources.length) {
      return (
        <NoAnalysis onNewAnalysis={c.onNewAnalysis}>
          Draw the fitted line or curve of a linear, nonlinear or logistic regression of this table.
        </NoAnalysis>
      );
    }
    return (
      <>
        <RegressionControls analyses={sources} options={options} set={set} />
        {c.fitError && <p className="text-small text-secondary">{c.fitError}</p>}
      </>
    );
  }
  if (graphType === "xy-scatter" && c.tableType === "multiple") {
    // The linear regressions of the two variables plotted, X and Y as on the graph.
    const [x, y] = variablePair(
      c.numericNames.map((name) => ({ name })),
      options,
    );
    const sources = c.analyses.filter((a) => {
      const p = a.analysisParams as LinearRegressionParams | undefined;
      return a.analysisType === "linear-regression" && p?.x !== undefined && p.x === x?.name && p.y === y?.name;
    });
    if (!sources.length) {
      return (
        <NoAnalysis test="linear-regression" onNewAnalysis={c.onNewAnalysis}>
          Draw the fitted line of a linear regression of these two variables.
        </NoAnalysis>
      );
    }
    return <RegressionControls analyses={sources} options={options} set={set} />;
  }
  if (graphType === "volcano") {
    // Cutoffs are typed in the columns' own units: the effect on X's scale; the
    // significance as a P value (0.05) when Y holds P values, as −log10 (1.3) when it
    // holds that. Kept on the plotted scale, so the line stays put either way.
    const asP = Boolean(c.volcanoGroups) || options.volcanoYIsPValue;
    return (
      <>
        <div className="grid grid-cols-2 gap-2">
          <NumRow
            label="X cutoff"
            help="Points beyond this X, on either side of 0, count as changed (typed in X's units)."
            value={options.volcanoFcThreshold}
            onChange={(v) => set({ volcanoFcThreshold: Math.abs(v ?? 0) })}
          />
          <NumRow
            label="Y cutoff"
            help="Points at or beyond it count as significant: typed as a P value (0.05) when Y holds P values, else as its −log10 (1.3)."
            value={asP ? cutoffAsP(options.volcanoPThreshold) : options.volcanoPThreshold}
            onChange={(v) => {
              if (v === undefined || v < 0 || (asP && (v === 0 || v > 1))) return; // no such P value
              set({ volcanoPThreshold: asP ? cutoffOfP(v) : v });
            }}
          />
        </div>
        <Toggle
          label="Show threshold lines"
          help="Lines at the two cutoffs (their style in Style ▸ Lines)."
          checked={options.volcanoShowThresholds}
          onChange={(volcanoShowThresholds) => set({ volcanoShowThresholds })}
        />
      </>
    );
  }
  return null;
}

/** Names in a sentence: “A”, “B” and “C”. */
const listOf = (names: string[]) => andList(names.map((n) => `“${n}”`));

/** A graph whose statistics come from an analysis the table doesn't have yet: `test`
 *  when only one can give them, else any from the picker. */
function NoAnalysis({
  test,
  onNewAnalysis,
  children,
}: {
  test?: AnalysisPickerValue;
  onNewAnalysis: (test?: AnalysisPickerValue) => void;
  children: React.ReactNode;
}) {
  return (
    <>
      <p className="text-small text-secondary">{children}</p>
      <Button className="self-start" onClick={() => onNewAnalysis(test)}>
        New {test ? analysisLabel(test) : "Analysis"}…
      </Button>
    </>
  );
}

/** The analysis of the table whose result the graph draws, or none. */
function AnalysisRow({
  analyses,
  value,
  onChange,
}: {
  analyses: ProjectNode[];
  value: string | undefined;
  onChange: (id: string | undefined) => void;
}) {
  return (
    <Row label="Analysis" help="The analysis of this table whose results the graph draws.">
      <Select
        value={value ?? ""}
        onChange={(v) => onChange(v || undefined)}
        placeholder="None"
        options={analyses.map((a) => ({ value: a.id, label: a.name }))}
      />
    </Row>
  );
}

/** Pick an analysis, then which of its pairwise comparisons get a bracket. */
function SignificanceControls({
  analyses,
  comparisons,
  options,
  set,
}: {
  analyses: ProjectNode[];
  comparisons: SigComparison[] | null;
  options: GraphOptions;
  set: SetOptions;
}) {
  const selected = options.sigPairs ?? [];
  const togglePair = (key: string, on: boolean) =>
    set({ sigPairs: on ? [...selected, key] : selected.filter((k) => k !== key) });

  return (
    <>
      <AnalysisRow
        analyses={analyses}
        value={options.sigAnalysisId}
        onChange={(sigAnalysisId) => set({ sigAnalysisId, sigPairs: [] })}
      />

      {options.sigAnalysisId ? (
        <>
          <Choice
            label="Show"
            help="Each comparison as stars or its P value over a bracket, or letters over each group: groups sharing a letter don't differ significantly."
            value={options.sigDisplay}
            onChange={(sigDisplay) => set({ sigDisplay })}
            items={[
              { value: "stars", label: "Stars" },
              { value: "pvalue", label: "P value" },
              { value: "letters", label: "Letters" },
            ]}
          />
          {options.sigDisplay !== "letters" && (
            <Toggle
              label="Bracket ends"
              help="The short ticks at each end of a bracket, down to the groups it compares."
              checked={options.sigEnds}
              onChange={(sigEnds) => set({ sigEnds })}
            />
          )}
          {options.sigDisplay !== "letters" && (
            <ThicknessRow
              label="Bracket thickness"
              value={options.sigWidth}
              limits={GRAPH_LIMITS.sigWidth}
              onChange={(sigWidth) => set({ sigWidth })}
            />
          )}
          <Stepper
            label="Label size (px)"
            help="The size of the stars, P values or letters."
            value={options.sigSize ?? labelSize(options.fontSize, options.sigDisplay === "stars")}
            {...GRAPH_LIMITS.sigSize}
            step={1}
            onChange={(sigSize) => set({ sigSize })}
          />
          <Stepper
            label="Label gap (px)"
            help="How far the stars, P values or letters stand above their bracket (or their group); below 0, closer."
            value={options.sigGap}
            {...GRAPH_LIMITS.sigGap}
            step={1}
            onChange={(sigGap) => set({ sigGap })}
          />
          {comparisons === null ? (
            <p className="text-small text-secondary">Running the analysis…</p>
          ) : options.sigDisplay === "letters" ? (
            <p className="text-small text-secondary">
              {lettersFit(comparisons)
                ? "Groups that share a letter don't differ significantly (P ≥ 0.05); “a” goes to the highest."
                : "Letters need every pair compared (Tukey's test, say): this analysis compares only some pairs."}
            </p>
          ) : comparisons.length ? (
            <Row
              label="Comparisons"
              help="The comparisons drawn on the graph; their P values stay those of the whole analysis."
            >
              <div className="flex flex-col gap-1.5">
                {comparisons.map((c) => (
                  <label key={c.key} className="flex items-center gap-2">
                    <Checkbox checked={selected.includes(c.key)} onChange={(checked) => togglePair(c.key, checked)} />
                    <span className="flex-1 truncate text-small">
                      {c.group2 ? `${c.group1} vs. ${c.group2}` : c.group1}
                    </span>
                    <span
                      className={cn(
                        "text-small tabular-nums",
                        isSignificant(c.p) ? "text-support-green" : "text-secondary",
                      )}
                    >
                      {pStars(c.p)}
                    </span>
                  </label>
                ))}
              </div>
            </Row>
          ) : (
            <p className="text-small text-secondary">
              This analysis has no pairwise comparisons. Use a test of two groups, or of more groups with multiple
              comparisons.
            </p>
          )}
        </>
      ) : null}
    </>
  );
}

/** Pick a regression, then which parts of its fit to draw (a nonlinear one has no band). */
function RegressionControls({
  analyses,
  options,
  set,
}: {
  analyses: ProjectNode[];
  options: GraphOptions;
  set: SetOptions;
}) {
  const chosen = analyses.find((a) => a.id === options.regAnalysisId);
  // A linear regression's line has a band; a nonlinear or logistic curve doesn't.
  const curve = chosen?.analysisType !== "linear-regression";
  return (
    <>
      <AnalysisRow
        analyses={analyses}
        value={options.regAnalysisId}
        onChange={(regAnalysisId) => set({ regAnalysisId })}
      />
      {chosen ? (
        <>
          <Toggle
            label="Show fitted curve"
            checked={options.regShowLine}
            onChange={(regShowLine) => set({ regShowLine })}
          />
          {!curve && (
            <Toggle
              label="Show 95% band"
              help="A shaded band around the line: where it lies, or where new points fall, with 95% confidence."
              checked={options.regShowBand}
              onChange={(regShowBand) => set({ regShowBand })}
            />
          )}
          {!curve && options.regShowBand && (
            <Choice
              label="Band"
              help="Confidence: where the true line lies. Prediction: where new points would fall (wider)."
              value={options.regBand}
              onChange={(regBand) => set({ regBand })}
              items={[
                { value: "confidence", label: "Confidence" },
                { value: "prediction", label: "Prediction" },
              ]}
            />
          )}
          <Toggle
            label="Show fit results"
            help="A note on the graph with the fit's main results: a line's equation and R², a curve's best-fit values."
            checked={options.regShowEquation}
            onChange={(regShowEquation) => set({ regShowEquation })}
          />
        </>
      ) : null}
    </>
  );
}
