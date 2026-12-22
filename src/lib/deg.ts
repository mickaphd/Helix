// The volcano of a grouped table (rows = genes, columns = groups × replicates):
// two groups compared row by row, each row getting an effect size (X), a Welch
// t test P value and its BH FDR (Y). Plain TypeScript, so the volcano redraws
// instantly. A Multiple Variables volcano reads columns the user already has.
import type { GraphOptions, TableData } from "../store/types";
import { groupsOf, readTable, valuesAt } from "./dataset";
import { tTwoSidedP } from "./student-t";
import { mean, sd } from "./summary";

interface DEGRow {
  /** The table row it comes from (rows lacking data are skipped, so not its place here). */
  row: number;
  label: string;
  log2FC: number;
  p: number;
  padj: number;
}

/** Benjamini-Hochberg's FDR of each P value (step-up), as R's `p.adjust(p, "BH")`. */
function fdr(p: number[]): number[] {
  const order = p.map((_, i) => i).sort((a, b) => p[a] - p[b]);
  const out = new Array<number>(p.length);
  let least = 1;
  for (let k = order.length - 1; k >= 0; k--) {
    least = Math.min(least, (p.length / (k + 1)) * p[order[k]]);
    out[order[k]] = least;
  }
  return out;
}
const variance = (v: number[]) => sd(v) ** 2;

/** Two-sided Welch (unequal-variance) t-test p value for two samples. Returns NaN
 *  when a group has fewer than two values, or neither has any scatter to test on (as Multiple
 *  t Tests leaves such a row untested); clamps to (1e-300, 1] so an extreme
 *  gene stays plottable on a -log10 axis instead of becoming +Infinity. */
function welchP(a: number[], b: number[]): number {
  const nA = a.length;
  const nB = b.length;
  if (nA < 2 || nB < 2) return NaN;
  const seA = variance(a) / nA;
  const seB = variance(b) / nB;
  const se2 = seA + seB;
  if (Math.sqrt(se2) <= 1e-13 * Math.max(...a.map(Math.abs), ...b.map(Math.abs))) return NaN;
  const t = (mean(b) - mean(a)) / Math.sqrt(se2);
  const df = (se2 * se2) / ((seA * seA) / (nA - 1) + (seB * seB) / (nB - 1));
  const p = tTwoSidedP(t, df);
  return p >= 0 ? Math.min(1, Math.max(1e-300, p)) : 1;
}

/**
 * Compute per-row DEG stats comparing two groups (by their column-name prefix,
 * e.g. "A"/"B") of a grouped table. Row label = the leading Title cell (gene name).
 * Honors Prism-style excluded cells. `effect`: "log2ratio" = log2(meanB/meanA)
 * for raw data (needs positive means), "difference" = meanB − meanA for data that
 * is already on a log scale. Rows with <2 usable values per group, or no
 * scatter in either, are dropped.
 */
export function computeGroupedDEG(
  data: TableData,
  groupA: string,
  groupB: string,
  effect: GraphOptions["volcanoEffect"],
): DEGRow[] {
  const { titles, columns } = readTable(data);
  const groups = groupsOf(columns);
  const columnsOf = (name: string) => groups.find((g) => g.name === name)?.columns ?? [];
  const rows: DEGRow[] = [];
  titles.forEach((title, r) => {
    const a = valuesAt(columnsOf(groupA), r);
    const b = valuesAt(columnsOf(groupB), r);
    if (a.length < 2 || b.length < 2) return;
    const mA = mean(a);
    const mB = mean(b);
    let log2FC: number;
    if (effect === "log2ratio") {
      if (mA <= 0 || mB <= 0) return; // ratio undefined for non-positive means
      log2FC = Math.log2(mB / mA);
    } else {
      log2FC = mB - mA;
    }
    const p = welchP(a, b);
    if (!Number.isFinite(p)) return;
    rows.push({ row: r, label: String(title ?? "").trim(), log2FC, p, padj: 1 });
  });
  // Benjamini-Hochberg FDR across the genes, as the grouped tests correct theirs.
  const padj = fdr(rows.map((r) => r.p));
  return rows.map((r, i) => ({ ...r, padj: padj[i] }));
}
