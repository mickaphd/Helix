/// <reference types="node" />
// The sample project: each of its analyses runs, each of its graphs draws.
import { runAnalysis } from "../../src/stats";
import { GRAPHS, graphSeries, plotColumns } from "../../src/views/graphs";
import { paintOf } from "../../src/views/graphs/plot/paint";
import { readTable } from "../../src/lib/dataset";
import { sampleProject } from "../sample-project";

/** Every analysis and graph of the sample project must work. */
export async function sampleFailures(): Promise<string[]> {
  const out: string[] = [];
  const { nodes } = sampleProject;
  for (const node of Object.values(nodes)) {
    const data = node.parentId ? nodes[node.parentId].data! : undefined;
    if (node.type === "analysis") {
      const outcome = await runAnalysis(node.analysisType!, data!, node.analysisParams);
      if ("error" in outcome) out.push(`Sample analysis “${node.name}”: ${outcome.error}`);
    } else if (node.type === "graph") {
      const type = node.graphType!;
      const tableType = nodes[node.parentId!].tableType!;
      const paint = paintOf(node.graphOptions!, graphSeries(type, data!, tableType, node.graphOptions!).length);
      const fig = GRAPHS[type].build(
        plotColumns(readTable(data!), type, node.graphOptions!, tableType),
        node.graphOptions!,
        paint,
        readTable(data!).titles,
      );
      if (!fig.data.length) out.push(`Sample graph “${node.name}” draws nothing.`);
    }
  }
  return out;
}
