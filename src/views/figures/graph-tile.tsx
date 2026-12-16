// A graph on a figure's page: drawn as it exports (use-graph-figure.ts), still (Plotly's
// static plot: nothing picked or moved there), at its own size, scaled to its place. It
// follows every change of its graph, its table and its analyses. Shapes alone, no WebGL: with
// it, the web view draws the whole page at 100% and stretches it, blurred, when zoomed.
import * as React from "react";
import type { ProjectNode } from "../../store/types";
import { drawFigure, useGraphFigure } from "../graphs/use-graph-figure";
import { loadPlotly } from "../graphs/plot/plotly";
import { vectorTraces } from "../graphs/plot/traces";

export function GraphTile({
  node,
  nodes,
  scale,
  plotRef,
}: {
  node: ProjectNode;
  nodes: Record<string, ProjectNode>;
  scale: number;
  /** Given the element Plotly draws the graph into (null once it goes): the figure's export. */
  plotRef: (el: HTMLDivElement | null) => void;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  const { figure, options, inputs, hasData, lack } = useGraphFigure(node, nodes);
  React.useEffect(() => {
    if (!ref.current || !hasData) return;
    const fig = figure();
    void drawFigure(ref.current, { ...fig, data: vectorTraces(fig.data) }, options, { staticPlot: true });
  }, inputs);
  // Frees Plotly's resources when the plot goes (no data left, or the graph off the page).
  React.useEffect(() => {
    const el = ref.current;
    return () => void (el && loadPlotly().then((Plotly) => Plotly.purge(el)));
  }, [hasData]);
  return hasData ? (
    <div
      ref={(el) => {
        ref.current = el;
        plotRef(el);
      }}
      style={{ width: options.width, height: options.height, transform: `scale(${scale})`, transformOrigin: "0 0" }}
    />
  ) : (
    <Unshown text={lack ?? "No data to draw."} />
  );
}

/** What stands in a graph's place when it can't be drawn. */
export const Unshown = ({ text }: { text: string }) => (
  <div className="flex size-full items-center justify-center bg-control p-2 text-center text-small text-secondary">
    {text}
  </div>
);
