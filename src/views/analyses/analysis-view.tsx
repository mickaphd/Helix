// Host for an analysis node: runs the chosen test on the parent table and
// renders the result.
import { useKeptScroll } from "../../store/places";
import * as React from "react";
import type { ProjectNode } from "../../store/types";
import { useProjectStore } from "../../store/use-project-store";
import { WithInspector } from "../../components/inspector";
import { Scrolled } from "../../ui/layout";
import { isNative, setSpinner } from "../../native";
import { nativeWheel } from "../../lib/platform";
import { ANALYSES } from "../../stats";
import { titleCase } from "../../lib/format";
import { AnalysisResultsView } from "./analysis-results-view";
import { useAnalysis } from "./use-analysis";

const wheel = isNative && nativeWheel;

/** While the analysis runs: macOS's spinning wheel in the middle of the results, once it
 *  has taken half a second (R or a package loading): a quick one shows none. */
function Running() {
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!wheel) return;
    let shown = false;
    const timer = setTimeout(() => {
      const { left, top, width, height } = ref.current!.getBoundingClientRect();
      shown = true;
      setSpinner([left + width / 2, top + height / 2]);
    }, 500);
    return () => {
      clearTimeout(timer);
      if (shown) setSpinner(null);
    };
  }, []);
  return (
    <div ref={ref} className="flex h-full items-center justify-center text-regular text-secondary">
      {!wheel && "Running…"}
    </div>
  );
}

export function AnalysisView({ node }: { node: ProjectNode }) {
  const { nodes } = useProjectStore();
  const data = node.parentId ? nodes[node.parentId]?.data : undefined;
  const outcome = useAnalysis(node.analysisType, data, node.analysisParams);
  const { label, kind } = ANALYSES[node.analysisType!];
  const scroller = React.useRef<HTMLDivElement>(null);
  useKeptScroll(node.id, scroller, Boolean(outcome));

  return (
    <WithInspector title={node.name} tags={[titleCase(kind?.(node.analysisParams) ?? label)]} node={node}>
      <Scrolled ref={scroller} className="flex-1">
        {outcome && !("error" in outcome) ? (
          <AnalysisResultsView result={outcome} />
        ) : data && !outcome ? (
          <Running />
        ) : (
          <p className="px-4 py-6 text-regular text-secondary">
            {outcome?.error ?? "This analysis has no source table."}
          </p>
        )}
      </Scrolled>
    </WithInspector>
  );
}
