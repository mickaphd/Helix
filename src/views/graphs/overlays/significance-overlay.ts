// Significance on a graph of columns, or of a grouped table's cells: an analysis's pairwise
// comparisons drawn as brackets (a line with two down-ticks and "*", "ns" or the P value)
// between the two compared, or as letters over each (right of them on horizontal bars). Positions use the category X axis for
// X and data coordinates for Y, each bracket above the tallest mark it spans (bars, points,
// error bars), the Y auto-range grown to fit.
import type { AnalysisOutcome, ComparedCell } from "../../../stats/types";
import type { GraphOptions, GraphType, ProjectNode } from "../../../store/types";
import { GRAPHS } from "..";
import { addToLayout, type GraphFigure } from "../plot/plotly";
import { isSignificant, pStars, pText } from "../../../lib/format";
import { centers, errors } from "../plot/traces";
import { arranged, groupOffset, perRowStats, rowCountOf, separatedPositions } from "../plot/rows";
import { INK } from "../plot/paint";
import { groupsOf, valuesAt, type Column } from "../../../lib/dataset";
import { pairKey, rowLabels } from "../../../lib/columns";
import { headline } from "../../analyses/analysis-results-view";

/** The data sets an analysis ran on: those it chose, else every one of the table's
 *  (`all`, those holding data), a two-group test's first two. */
export function ranOn(analysis: ProjectNode, all: string[]): string[] {
  const sets = (analysis.analysisParams as { sets?: string[] } | undefined)?.sets;
  return sets ?? (analysis.analysisType === "compare-two-groups" ? all.slice(0, 2) : all);
}

/** Whether an analysis's stars may go on a graph showing `shown`: it ran on those data
 *  sets exactly, so its P values (corrected for its own comparisons) are those of the
 *  groups drawn, never of more. */
export const starsFit = (analysis: ProjectNode, all: string[], shown: string[]) => {
  const ran = ranOn(analysis, all);
  return ran.length === shown.length && ran.every((n) => shown.includes(n));
};

/** One pairwise comparison offered to the graph, keyed stably for persistence. */
export interface SigComparison {
  key: string;
  group1: string;
  group2: string;
  p: number | null;
  /** A grouped table's two cells (`ComparisonRow.cells`). */
  cells?: [ComparedCell, ComparedCell];
}

/** Pull the drawable pairwise comparisons out of an analysis outcome. Post-hoc
 *  tests (ANOVA/Kruskal-Wallis) expose a `comparisons` table directly; a plain
 *  two-group test has its own P value (`headline`, beside its F test), the one
 *  comparison between the two groups it compared. Everything else (descriptives,
 *  one-sample, an ANOVA with no post-hoc) yields nothing to annotate. */
export function deriveComparisons(outcome: AnalysisOutcome | null): SigComparison[] {
  if (!outcome || "error" in outcome) return [];
  if (outcome.comparisons?.length) {
    // A pair of columns, or of a grouped table's cells (a per-row test's group2 is blank:
    // its cells say which two it compared).
    return outcome.comparisons
      .filter((c) => c.group2 || c.cells)
      .map((c) => ({
        key: pairKey(c.group1, c.group2),
        group1: c.group1,
        group2: c.group2,
        p: c.p,
        ...(c.cells ? { cells: c.cells } : {}),
      }));
  }
  if (outcome.testType === "compare-two-groups" && outcome.groups.length === 2) {
    const [group1, group2] = outcome.groups.map((g) => g.name);
    return [{ key: pairKey(group1, group2), group1, group2, p: headline(outcome.stats) }];
  }
  return [];
}

/** The highest drawn Y for each column, so a bracket can clear the actual marks —
 *  bars/points/whiskers AND the error-bar cap. `mean-error` and horizontal bars draw only
 *  the center ± error, so its top is center+error; the point/box families also draw every raw
 *  value, so their top includes the data max. Aligned to `columns` order. */
function columnTops(
  columns: Column[],
  graphType: GraphType,
  center: GraphOptions["center"],
  error: GraphOptions["error"],
  showPoints: boolean,
): number[] {
  const middle = centers(columns, center);
  const err = errors(columns, error);
  return columns.map((c, i) => {
    if (c.values.length === 0) return 0;
    const errTop = middle[i] + (err?.[i] ?? 0);
    return graphType === "mean-error" || (graphType === "column-hbars" && !showPoints)
      ? errTop
      : c.values.reduce((a, b) => Math.max(a, b), errTop);
  });
}

/** Where a bracket can start or end: a column, or a group at a row (`spotKey`); its X on
 *  the axis, and the top of what is drawn there. */
interface Spot {
  key: string;
  x: number;
  top: number;
  /** Its center as drawn (mean or median): letters start from the highest. */
  mid: number;
}

/** A grouped table's cell, as a spot's key. */
const spotKey = (group: string, row: number) => `${group}\u0000${row}`;

/** The heights of `spots` on a Y axis of `scale` (log10 on a log one: brackets and letters
 *  stack evenly at any height), the highest and lowest of them, and back to values. */
function heights(spots: Spot[], scale: GraphOptions["yScale"]) {
  const log = scale !== "linear";
  const lift = (t: number) => (log ? (t > 0 ? Math.log10(t) : -Infinity) : t);
  const tops = spots.map((s) => lift(s.top)).filter(Number.isFinite);
  return {
    log,
    lift,
    tops,
    maxTop: log ? Math.max(...tops) : Math.max(0, ...tops),
    floor: log ? Math.min(...tops) : Math.min(0, ...tops),
    value: (y: number) => (log ? 10 ** y : y),
  };
}

/** What a bracket's lines and text are named, by its comparison's key (moved by hand:
 *  bracket-drag.ts). */
export const bracketName = (key: string) => `sig:${key}`;

/** A line of bracket `name`, `width` px thick, from (x0, y0) to (x1, y1) in data coordinates. */
const segment = (name: string, width: number, x0: number, x1: number, y0: number, y1: number) => ({
  name,
  type: "line",
  xref: "x",
  yref: "y",
  x0,
  x1,
  y0,
  y1,
  line: { color: INK, width },
  layer: "above",
});

/** Build Plotly `shapes` + `annotations` (data coordinates) for the selected comparisons,
 *  each between its two spots (`ends`), plus the highest Y used so the caller can extend the
 *  axis to fit. A bracket clears what is drawn under it: every column's top (`local` false,
 *  a column graph) or the tops between its ends (a grouped graph, whose rows differ);
 *  brackets overlapping in X stack on levels, the narrowest lowest. Comparisons whose ends
 *  aren't both drawn, or with no P value, are skipped. On a log Y axis the spacing is
 *  reckoned in log10, so it looks the same at any height: shapes take values, texts the
 *  log10 of them (`onAxis`). */
/** How a comparison's label is drawn: its size as chosen, else from the graph's text; how far
 *  above where it stands, in px (`yshift`: the same on any scale). */
type Label = { size?: number; gap: number; fontSize: number; width: number };

/** The size of a comparison's label until one is chosen, following the graph's text (Text ▸
 *  Size): its letters or P value a point above it, its stars, small glyphs, 1.8 times it. */
export const labelSize = (fontSize: number, stars: boolean) => (stars ? Math.round(fontSize * 1.8) : fontSize + 1);

function significanceOverlay(
  spots: Spot[],
  comparisons: (SigComparison & { ends: [string, string] })[],
  display: GraphOptions["sigDisplay"],
  ends: boolean,
  scale: GraphOptions["yScale"],
  local: boolean,
  label: Label,
  room: { px: number; across: boolean },
  shifts: GraphOptions["sigShifts"] = {},
): { shapes: unknown[]; annotations: unknown[]; top: number } {
  const { log, lift, tops, maxTop, floor, value } = heights(spots, scale);
  const at = new Map(spots.map((s) => [s.key, s]));
  const resolved = comparisons
    .map((c) => ({ ...c, a: at.get(c.ends[0]), b: at.get(c.ends[1]) }))
    .filter((c) => c.a && c.b && c.p != null && !Number.isNaN(c.p))
    .map((c) => ({ ...c, lo: Math.min(c.a!.x, c.b!.x), hi: Math.max(c.a!.x, c.b!.x) }))
    // Narrowest span first, so short brackets sit low and wide ones rise above them.
    .sort((a, b) => a.hi - a.lo - (b.hi - b.lo));

  if (resolved.length === 0 || !tops.length) return { shapes: [], annotations: [], top: value(maxTop) };

  // Stack unit scaled to the data extent (so spacing looks right at any scale).
  const unit = log
    ? Math.max((maxTop - floor) * 0.08, 0.1)
    : Math.max((maxTop - floor) * 0.08, Math.abs(maxTop) * 0.05, 0.5);
  // What a bracket clears: everything, or what is drawn between its ends.
  const baseOf = (lo: number, hi: number) =>
    local
      ? Math.max(
          ...spots
            .filter((s) => s.x >= lo - 1e-9 && s.x <= hi + 1e-9)
            .map((s) => lift(s.top))
            .filter(Number.isFinite),
        )
      : maxTop;

  // Interval-graph packing: each bracket takes the lowest free level (no X overlap).
  const levels: [number, number][][] = [];
  const placedAt = resolved.map((c) => {
    let level = levels.findIndex((band) => band.every(([lo, hi]) => c.hi < lo || c.lo > hi));
    if (level === -1) {
      level = levels.length;
      levels.push([]);
    }
    levels[level].push([c.lo, c.hi]);
    return level;
  });

  const stars = display !== "pvalue";
  const size = label.size ?? labelSize(label.fontSize, stars);
  const texts = resolved.map((c) => (stars ? pStars(c.p) : pText(c.p)));
  // The room a label takes from its bar to the next bar up, in px: its height above it, or
  // across (lying bars) its width beside it; the gap chosen added.
  const need =
    Math.max(0, label.gap) +
    (room.across
      ? 10 + Math.max(...texts.map((t) => t.length)) * size * (stars ? 0.42 : 0.48)
      : 8 + size * (stars ? 0.4 : 1.1));
  // Base gap above what it clears, then a step per stacked level, wide enough in px for a
  // label (the axis's px per unit estimated from the graph's size, the range growing with
  // the levels: a few rounds settle it); then where it was moved, in these units, so it
  // keeps its place on any scale and as the data change.
  const levelOf = (i: number, step: number) =>
    baseOf(resolved[i].lo, resolved[i].hi) + unit * (1 + placedAt[i] * step + (shifts[resolved[i].key] ?? 0));
  // Above the highest bar, room for its label too.
  let [step, head] = [1.7, 1.6];
  for (let round = 0; round < 8; round++) {
    const high = Math.max(maxTop, ...resolved.map((_, i) => levelOf(i, step))) + unit * head;
    const perUnit = (room.px / ((high - floor) * 1.1)) * unit;
    step = Math.min(Math.max(1.7, need / perUnit), 24);
    head = Math.max(1.6, step);
  }

  const shapes: unknown[] = [];
  const annotations: unknown[] = [];
  let top = maxTop;
  resolved.forEach((c, i) => {
    const yL = levelOf(i, step);
    const [y, foot] = [value(yL), value(yL - unit * 0.35)];
    const name = bracketName(c.key);
    const line = (x0: number, x1: number, y1: number) => segment(name, label.width, x0, x1, y, y1);
    shapes.push(line(c.lo, c.hi, y));
    if (ends) shapes.push(line(c.lo, c.lo, foot), line(c.hi, c.hi, foot));
    annotations.push({
      name,
      unit, // Helix's own, for a drag (bracket-drag.ts): the units its shift is kept in
      xref: "x",
      yref: "y",
      x: (c.lo + c.hi) / 2,
      // The P-value label keeps a hair of breathing room above its bar.
      y: yL + unit * (stars ? 0 : 0.08),
      text: texts[i],
      showarrow: false,
      yanchor: "bottom",
      // Stars are drawn high in their line (asterisks stand at the letters' tops): taken down
      // to sit snug on the bar (beside it, `turned` centers them).
      yshift: label.gap - (stars && !room.across ? size * 0.45 : 0),
      font: { color: INK, size },
    });
    top = Math.max(top, yL + unit * head);
  });

  return { shapes, annotations, top: value(top) };
}

/** Where a comparison's two ends are drawn: its two columns, or its two cells. */
const endsOf = (c: SigComparison): [string, string] =>
  c.cells
    ? [spotKey(c.cells[0].group, c.cells[0].row), spotKey(c.cells[1].group, c.cells[1].row)]
    : [c.group1, c.group2];

/** The families a set of comparisons makes, each compared among itself: every group of a
 *  column graph; a grouped table's groups within a row, or rows within a group. */
function familiesOf(comparisons: SigComparison[]): Map<string, SigComparison[]> {
  const families = new Map<string, SigComparison[]>();
  for (const c of comparisons) {
    const [a, b] = c.cells ?? [];
    const family = !a || !b ? "" : a.row === b.row ? `row ${a.row}` : `group ${a.group}`;
    families.set(family, [...(families.get(family) ?? []), c]);
  }
  return families;
}

/** Whether every family compares every pair of its members: letters need all of them
 *  (not Dunnett's comparisons with a control, nor pairs chosen). */
export function lettersFit(comparisons: SigComparison[]): boolean {
  if (!comparisons.length) return false;
  return [...familiesOf(comparisons).values()].every((family) => {
    const members = new Set(family.flatMap(endsOf));
    const pairs = new Set(family.map((c) => endsOf(c).sort().join("\u0001")));
    return pairs.size === (members.size * (members.size - 1)) / 2;
  });
}

/** The compact letter display of one family (Piepho's insert-absorb, 2004): two members
 *  sharing a letter don't differ significantly (P ≥ 0.05). `order`: the members from the
 *  highest center down, so "a" goes to the highest. */
export function compactLetters(order: string[], differ: [string, string][]): Map<string, string> {
  let sets: Set<string>[] = [new Set(order)];
  for (const [i, j] of differ) {
    // Split every set holding both, then drop the sets another one holds.
    sets = sets.flatMap((s) =>
      s.has(i) && s.has(j) ? [new Set([...s].filter((m) => m !== i)), new Set([...s].filter((m) => m !== j))] : [s],
    );
    sets = sets.filter(
      (s, k) => !sets.some((t, l) => l !== k && [...s].every((m) => t.has(m)) && (t.size > s.size || l < k)),
    );
  }
  const rank = (s: Set<string>) => Math.min(...[...s].map((m) => order.indexOf(m)));
  sets.sort((a, b) => rank(a) - rank(b));
  const letter = (k: number) =>
    k < 26 ? String.fromCharCode(97 + k) : `${String.fromCharCode(97 + (k % 26))}${Math.floor(k / 26)}`;
  return new Map(order.map((m) => [m, sets.flatMap((s, k) => (s.has(m) ? [letter(k)] : [])).join("")]));
}

/** Letters over every member of each family, a little above what is drawn there. */
function lettersOverlay(
  spots: Spot[],
  comparisons: SigComparison[],
  scale: GraphOptions["yScale"],
  label: Label,
): { shapes: unknown[]; annotations: unknown[]; top: number } {
  const { log, lift, maxTop, floor, value } = heights(spots, scale);
  const unit = log ? Math.max((maxTop - floor) * 0.08, 0.1) : Math.max((maxTop - floor) * 0.08, 0.5);
  const at = new Map(spots.map((s) => [s.key, s]));
  const annotations: unknown[] = [];
  let top = maxTop;
  if (lettersFit(comparisons))
    for (const family of familiesOf(comparisons).values()) {
      const members = [...new Set(family.flatMap(endsOf))].filter((m) => at.has(m));
      const order = members.sort((a, b) => at.get(b)!.mid - at.get(a)!.mid);
      const differ = family.filter((c) => isSignificant(c.p)).map(endsOf);
      for (const [key, text] of compactLetters(order, differ)) {
        const spot = at.get(key)!;
        const y = lift(spot.top) + unit * 0.3;
        if (!Number.isFinite(y)) continue;
        annotations.push({
          xref: "x",
          yref: "y",
          x: spot.x,
          y,
          text,
          showarrow: false,
          yanchor: "bottom",
          yshift: label.gap,
          font: { color: INK, size: label.size ?? labelSize(label.fontSize, false) },
        });
        top = Math.max(top, y + unit);
      }
    }
  return { shapes: [], annotations, top: value(top) };
}

/** The grouped graphs that draw stars: each group's values at a row stand side by side. */
export const GROUPED_STARS = new Set<GraphType>(["grouped-bars", "grouped-hbars", "grouped-scatter", "grouped-box"]);
/** The graphs that show stars: those whose places are groups (a QQ plot's X is quantiles). */
export const takesStars = (type: GraphType) =>
  GROUPED_STARS.has(type) || (GRAPHS[type].family === "column" && type !== "qq-plot");
/** Those of bars (upright or lying), placed by Plotly in a row's slot. */
const GROUPED_BARS = new Set<GraphType>(["grouped-bars", "grouped-hbars"]);

/** A grouped graph's spots: each group at each row, at its place on the axis (bars side by
 *  side in a row's slot, Plotly's 0.2 gap between rows; points and boxes at their offsets;
 *  "Separated", each group's own block), topped by its highest value or error bar. Turned
 *  over (`axisHolds`), each keeps its own cell's key. */
function groupedSpots(
  table: Column[],
  graphType: GraphType,
  options: GraphOptions,
  tableTitles?: (string | null)[],
): Spot[] {
  const { columns, titles, cellOf } = arranged(table, options, tableTitles);
  const groups = groupsOf(columns);
  const rows = rowCountOf(columns);
  const n = groups.length;
  const separated = options.groupLayout === "separated" ? separatedPositions(n, rowLabels(rows, titles)) : undefined;
  const xOf = (g: number, r: number) =>
    separated
      ? separated.posOf(g, r)
      : GROUPED_BARS.has(graphType)
        ? r - 0.4 + (0.8 * (g + 0.5)) / n
        : r + groupOffset(g, n);
  return groups.flatMap((group, g) => {
    const { center, error } = perRowStats(group.columns, rows, options.center, options.error);
    return Array.from({ length: rows }, (_, r) => {
      const values = valuesAt(group.columns, r);
      const bar = center[r] == null ? -Infinity : center[r]! + (error?.[r] ?? 0);
      // Bars clear their error bar; their points too, when shown.
      const top = GROUPED_BARS.has(graphType) && !options.showPoints ? bar : Math.max(bar, ...values);
      const cell = cellOf(group.name, r);
      return { key: spotKey(cell.group, cell.row), x: xOf(g, r), top, mid: center[r] ?? 0 };
    }).filter((s) => Number.isFinite(s.top));
  });
}

/** Draws the chosen comparisons as brackets above the columns (or a grouped graph's cells),
 *  growing the Y range to fit them — only while the Y max is on Auto: a manual max wins,
 *  and may clip. */
export function addSignificance(
  fig: GraphFigure,
  columns: Column[],
  graphType: GraphType,
  options: GraphOptions,
  comparisons: SigComparison[],
  titles?: (string | null)[],
) {
  const letters = options.sigDisplay === "letters";
  const label = { size: options.sigSize, gap: options.sigGap, fontSize: options.fontSize, width: options.sigWidth };
  const selected = letters ? comparisons : comparisons.filter((c) => (options.sigPairs ?? []).includes(c.key));
  if (!selected.length) return;
  const grouped = GROUPED_STARS.has(graphType);
  const across = !!GRAPHS[graphType].horizontal;
  const middle = centers(columns, options.center);
  const spots = grouped
    ? groupedSpots(columns, graphType, options, titles)
    : columnTops(columns, graphType, options.center, options.error, options.showPoints).map((top, i) => ({
        key: columns[i].name,
        x: i,
        top,
        mid: middle[i] ?? 0,
      }));
  const overlay = letters
    ? lettersOverlay(spots, selected, options.yScale, label)
    : significanceOverlay(
        spots,
        selected.map((c) => ({ ...c, ends: endsOf(c) })),
        options.sigDisplay,
        options.sigEnds,
        options.yScale,
        grouped,
        label,
        // The value axis's length, about: the graph's height (width, lying) less its margins.
        { px: 0.55 * (across ? options.width : options.height), across },
        options.sigShifts,
      );
  // Lying bars: the same brackets turned, right of what they compare (their value axis is X).
  addToLayout(fig, across ? turned(overlay) : overlay);
  const axis = (fig.layout[across ? "xaxis" : "yaxis"] ??= {}) as Record<string, unknown>;
  const range = (axis.autorangeoptions ??= {}) as Record<string, unknown>;
  range.include = overlay.top;
}

/** An overlay drawn over a vertical value axis, turned for a horizontal one: X and Y swapped,
 *  each text right of where it stood above. */
function turned(overlay: { shapes: unknown[]; annotations: unknown[] }) {
  const shapes = (overlay.shapes as Record<string, unknown>[]).map(({ x0, x1, y0, y1, xref, yref, ...s }) => ({
    ...s,
    x0: y0,
    x1: y1,
    y0: x0,
    y1: x1,
    xref: yref,
    yref: xref,
  }));
  const annotations = (overlay.annotations as Record<string, unknown>[]).map(
    ({ x, y, xref, yref, yshift, yanchor: _, ...a }) => ({
      ...a,
      // Asterisks stand high in their line: taken down to face the middle of the bar.
      yshift: /^\*+$/.test(String(a.text)) ? -(a.font as { size: number }).size * 0.25 : 0,
      x: y,
      y: x,
      xref: yref,
      yref: xref,
      xshift: yshift,
      xanchor: "left",
      yanchor: "middle",
    }),
  );
  return { shapes, annotations };
}
