// "QQ plot": whether each data set's values follow a normal distribution: its sorted values
// against the normal quantiles they would sit at (R's qqnorm: ppoints, qnorm), with the
// line of a normal of the data set's own mean and SD. Values on that line are normal ones;
// a bow or S says how they depart.
import type { GraphOptions } from "../../../store/types";
import type { GraphModule } from "..";
import type { Column } from "../../../lib/dataset";
import { pointKeyOf } from "../../../lib/columns";
import { ppoints, qnorm } from "../../../lib/normal";
import { mean, sd } from "../../../lib/summary";
import { seriesPoints, type Paint } from "../plot/paint";
import { xyLayout } from "../plot/layouts";
import type { GraphFigure } from "../plot/plotly";

/** A sample's QQ points: the normal quantile each sorted value stands for, the value, and
 *  its place among `values`. */
export function qqPoints(values: number[]): { z: number[]; y: number[]; at: number[] } {
  const at = values.map((_, i) => i).sort((a, b) => values[a] - values[b]);
  return { z: ppoints(at.length).map(qnorm), y: at.map((i) => values[i]), at };
}

/** The QQ traces of named samples: their points (`keys`: each value's), then each one's normal line, in its color. */
export function qqTraces(samples: { name: string; values: number[]; keys: string[] }[], paint: Paint): unknown[] {
  return samples.flatMap(({ name, values, keys }, i) => {
    if (values.length < 2) return [];
    const { z, y, at } = qqPoints(values);
    const [m, s] = [mean(values), sd(values)];
    const ends = [z[0], z[z.length - 1]];
    return [
      {
        type: "scatter",
        mode: "markers",
        name,
        x: z,
        y,
        ...seriesPoints(
          paint,
          name,
          i,
          at.map((k) => keys[k]),
        ),
        hoverinfo: "x+y",
      },
      {
        type: "scatter",
        mode: "lines",
        name,
        legendgroup: name,
        showlegend: false,
        x: ends,
        y: ends.map((e) => m + s * e),
        line: paint.fit(name, i, "dash"),
        hoverinfo: "skip",
      },
    ];
  });
}

function build(columns: Column[], options: GraphOptions, paint: Paint): GraphFigure {
  const samples = columns.map((c) => ({
    name: c.name,
    values: c.values,
    keys: c.rows.map((r) => pointKeyOf(c.name, r)),
  }));
  return {
    data: qqTraces(samples, paint),
    layout: xyLayout({ ...options, xScale: "linear" }, "Normal quantile (z)", samples.length, { yName: "Value" }),
  };
}

export const qqPlot: GraphModule = {
  label: "QQ plot",
  family: "column",
  legend: true,
  axes: () => ({ x: "range", y: "scale" }),
  points: () => true,
  build,
};
