// The item shown in the window: its table, analysis, graph or figure, each drawn in its own guard
// (`Shown`), so one that fails says so in its place and the rest of the window works on.
import * as React from "react";
import { EmptyState } from "../ui/layout";
import { useProjectStore } from "../store/use-project-store";
import { TableView } from "../views/tables/table-view";
import { AnalysisView } from "../views/analyses/analysis-view";
import { GraphView } from "../views/graphs/graph-view";
import { FigureView } from "../views/figures/figure-view";
import { GRAPHS } from "../views/graphs";
import { ANALYSES } from "../stats";

const NEWER = "It was made with a newer version of Helix.";

/** Shows the active node's view. */
export function Workspace() {
  const { activeNode: node } = useProjectStore();

  if (node?.type === "table" && node.data)
    return (
      <Shown key={node.id}>
        <TableView node={node} />
      </Shown>
    );
  if (node?.type === "analysis" && node.analysisType) {
    if (!Object.hasOwn(ANALYSES, node.analysisType)) return <EmptyState title="Unknown Analysis" description={NEWER} />;
    return (
      <Shown key={node.id}>
        <AnalysisView node={node} />
      </Shown>
    );
  }
  if (node?.type === "graph" && node.graphType) {
    if (!Object.hasOwn(GRAPHS, node.graphType)) return <EmptyState title="Unknown Graph" description={NEWER} />;
    return (
      <Shown key={node.id}>
        <GraphView node={node} />
      </Shown>
    );
  }
  if (node?.type === "figure" && node.figure)
    return (
      <Shown key={node.id}>
        <FigureView node={node} />
      </Shown>
    );
  return <EmptyState title="No Selection" description="Create or select a table to begin." />;
}

/** A view that fails to draw says so in its place: the rest of the window (the
 *  sidebar, the menus, Save) keeps working, so nothing is lost. */
class Shown extends React.Component<{ children: React.ReactNode }, { error: string | null }> {
  state: { error: string | null } = { error: null };
  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
  render() {
    return this.state.error ? (
      <EmptyState title="This Item Couldn't Be Shown" description={this.state.error} />
    ) : (
      this.props.children
    );
  }
}
