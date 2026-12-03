// Multiple t tests (Prism-style): a t test (or Wilcoxon/Mann-Whitney) at every
// row position between a Grouped table's exactly-2 column-groups, corrected for
// multiplicity across rows. Reuses the comparisons table (group1 = row label,
// group2 left blank — the fixed group pair is stated once in comparisonsLabel).
// Unpaired t tests read each row's cells (`cellRows`: mean, variance and n, of its values or
// a table of summaries' mean, SD and N), Welch's or on one SD pooled across every row
// (`pooledSd`, a single error term). `paired` pairs replicate columns by position between the
// 2 groups (column identity, unlike the cells); it and the rank tests need the values.
// Everything, the correction across rows too, is computed by R.
import type { AnalysisOutcome, Column, ComparedCell, GroupDescriptives, MultipleTTestsParams } from "../types";
import {
  CORRECTION_NAMES,
  describe,
  identical,
  noDifference,
  R_DIFF,
  rCorrection,
  rVec,
  sameDifferences,
} from "../column/base";
import { pooledGroups } from "../column/summaries";
import { evalNamedVector } from "../webr";
import { cellRows, groupRows, pairedGroupRows, R_CELL, rowName } from "./base";

/** What the tests at each row found, as a result. */
interface Tested {
  name1: string;
  name2: string;
  /** The rows tested, and those holding values left untested. */
  testable: number[];
  untested: number[];
  /** R's `p_i` (corrected), `d_i` (difference of means) per row tested, `sig`. */
  v: Record<string, number | null>;
  groups: GroupDescriptives[];
}

/** R: the P values `pr` corrected across rows, each row's difference of means (`diff(i)`, R
 *  of the i-th row tested), and how many are significant. */
const corrected = (params: MultipleTTestsParams, count: number, diff: (i: number) => string) =>
  `pa<-p.adjust(pr,"${rCorrection(params.correction)}")\n` +
  `c(${Array.from({ length: count }, (_, i) => `p_${i}=pa[${i + 1}],d_${i}=${diff(i)}`).join(",")},sig=sum(pa<0.05,na.rm=TRUE))`;

export async function runMultipleTTests(
  columns: Column[],
  params: MultipleTTestsParams,
  titles: (string | null)[],
): Promise<AnalysisOutcome> {
  const summaries = columns.some((c) => c.spread);
  if (summaries && (params.paired || !params.gaussian))
    return { error: "This test needs the values themselves: a table of summaries holds each cell's mean, SD and N." };
  const tested = await (params.paired || !params.gaussian ? onValues : onCells)(columns, params, titles);
  if ("error" in tested) return tested;
  const { name1, name2, testable, untested, v, groups } = tested;
  const comparisons = testable.map((r, i) => ({
    group1: rowName(titles, r),
    group2: "",
    cells: [
      { group: name1, row: r },
      { group: name2, row: r },
    ] as [ComparedCell, ComparedCell],
    diff: v[`d_${i}`] ?? null,
    p: v[`p_${i}`] ?? null,
  }));
  const testLabel = params.gaussian
    ? params.paired
      ? `Paired t test${params.pooledSd ? " (pooled SD across rows)" : ""}`
      : params.pooledSd
        ? "Unpaired t test (pooled SD across rows)"
        : "Welch's t test (no equal-SD assumption)"
    : `${params.paired ? "Wilcoxon signed-rank" : "Mann-Whitney"} test`;
  return {
    testType: "multiple-t-tests",
    subtitle: params.gaussian
      ? "Multiple t tests"
      : `Multiple ${params.paired ? "Wilcoxon signed-rank" : "Mann-Whitney"} tests`,
    stats: [
      { label: "Rows compared", value: testable.length },
      { label: "Significant rows (P < 0.05)", value: v.sig ?? null },
    ],
    groups,
    notes:
      `${testLabel} at each row, ${CORRECTION_NAMES[params.correction]} across rows.` +
      (untested.length
        ? ` Not tested: ${untested.map((r) => `“${rowName(titles, r)}”`).join(", ")} (fewer than 2 values in a group, or values that don't vary).`
        : "") +
      (summaries ? " Computed from each cell's mean, SD and N as typed." : ""),
    comparisons,
    comparisonsLabel: `Per-row comparisons (${name1} vs. ${name2})`,
  };
}

/** Unpaired t tests from each row's two cells, `c(mean, variance, n)` in R: Welch's, as
 *  t.test computes it, or each row's t on one SD pooled across the rows. */
async function onCells(
  columns: Column[],
  params: MultipleTTestsParams,
  titles: (string | null)[],
): Promise<Tested | { error: string }> {
  const cells = cellRows(columns, titles);
  if (typeof cells === "string") return { error: cells };
  if (cells.size !== 2) return { error: "Multiple t tests need exactly 2 column groups." };
  const [[name1, rowsA], [name2, rowsB]] = [...cells];
  const all = rowsA.map((_, r) => r);
  const filled = all.filter((r) => rowsA[r] && rowsB[r] && rowsA[r].n > 1 && rowsB[r].n > 1);
  if (filled.length === 0) return { error: "Each row needs at least 2 replicate values in both groups." };
  // A row whose values don't vary can't be tested on its own scatter (pooled, the rows
  // share theirs: it is the whole table's that must vary).
  const varies = (r: number) => !(rowsA[r]!.flat && rowsB[r]!.flat);
  if (params.pooledSd && !filled.some(varies))
    return { error: "No row's values vary: there is no scatter to pool into a shared SD." };
  const testable = params.pooledSd ? filled : filled.filter(varies);
  if (testable.length === 0) return { error: "No row's values vary: there is no scatter to test." };
  const untested = all.filter((r) => !testable.includes(r) && (rowsA[r] || rowsB[r]));
  const v = await evalNamedVector(
    `${R_CELL};A<-list(${testable.map((r) => rowsA[r]!.r).join(",")});B<-list(${testable.map((r) => rowsB[r]!.r).join(",")})\n` +
      (params.pooledSd
        ? "ss<-sum(mapply(function(a,b)(a[3]-1)*a[2]+(b[3]-1)*b[2],A,B));dfp<-sum(mapply(function(a,b)a[3]+b[3]-2,A,B))\n" +
          "pr<-mapply(function(a,b)2*pt(-abs(a[1]-b[1])/sqrt(ss/dfp*(1/a[3]+1/b[3])),dfp),A,B)\n"
        : "pr<-mapply(function(a,b){e<-a[2]/a[3]+b[2]/b[3];df<-e^2/((a[2]/a[3])^2/(a[3]-1)+(b[2]/b[3])^2/(b[3]-1))\n" +
          "2*pt(-abs(a[1]-b[1])/sqrt(e),df)},A,B)\n") +
      corrected(params, testable.length, (i) => `A[[${i + 1}]][1]-B[[${i + 1}]][1]`),
  );
  const groupOf = (name: string, rows: typeof rowsA) => ({ name, cells: rows.flatMap((c) => (c ? [c.r] : [])) });
  const groups = columns.some((c) => c.spread)
    ? await pooledGroups([groupOf(name1, rowsA), groupOf(name2, rowsB)])
    : (await describe([...groupRows(columns)].map(([name, rows]) => ({ name, values: rows.flat() })))).groups;
  return { name1, name2, testable, untested, v, groups };
}

/** Paired t tests and the rank tests, on each row's values. */
async function onValues(columns: Column[], params: MultipleTTestsParams): Promise<Tested | { error: string }> {
  let name1: string;
  let name2: string;
  let rowsA: number[][];
  let rowsB: number[][];
  if (params.paired) {
    const paired = pairedGroupRows(columns);
    if (!paired) return { error: "Multiple t tests need exactly 2 column groups." };
    ({ name1, name2, rowsA, rowsB } = paired);
  } else {
    const rows = groupRows(columns);
    if (rows.size !== 2) return { error: "Multiple t tests need exactly 2 column groups." };
    [[name1, rowsA], [name2, rowsB]] = [...rows];
  }
  const filled = Array.from({ length: Math.min(rowsA.length, rowsB.length) }, (_, r) => r).filter(
    (r) => rowsA[r].length > 1 && rowsB[r].length > 1,
  );
  if (filled.length === 0) {
    return { error: `Each row needs at least 2 ${params.paired ? "paired " : ""}replicate values in both groups.` };
  }
  const pooled = params.gaussian && params.pooledSd;
  // A row whose values don't vary can't be tested on its own scatter (pooled, the rows
  // share theirs: it is the whole table's that must vary).
  const varies = (a: number[], b: number[]) =>
    params.paired ? (params.gaussian ? !sameDifferences(a, b) : !noDifference(a, b)) : !identical([...a, ...b]);
  const testable = pooled ? filled : filled.filter((r) => varies(rowsA[r], rowsB[r]));
  if (pooled && filled.every((r) => !varies(rowsA[r], rowsB[r]))) {
    return { error: "No row's values vary: there is no scatter to pool into a shared SD." };
  }
  if (testable.length === 0) return { error: "No row's values vary: there is no scatter to test." };
  const untested = Array.from({ length: Math.max(rowsA.length, rowsB.length) }, (_, r) => r).filter(
    (r) => !testable.includes(r) && (rowsA[r]?.length || rowsB[r]?.length),
  );

  // Each row's test, then the P values corrected across rows, all in R. Pooled: one SD of
  // the differences across every row (a single error term), each row's t on it.
  const a = (r: number) => rVec(rowsA[r]);
  const b = (r: number) => rVec(rowsB[r]);
  const test = (r: number) =>
    params.gaussian
      ? `t.test(${a(r)},${b(r)},paired=TRUE)$p.value`
      : // wilcox.test warns of ties: the warning is the call's, so it wraps the call.
        `suppressWarnings(${params.paired ? `wilcox.test(dif(${a(r)},${b(r)})` : `wilcox.test(${a(r)},${b(r)}`}))$p.value`;
  const raw = pooled
    ? `A<-list(${testable.map(a).join(",")});B<-list(${testable.map(b).join(",")});D<-mapply(function(x,y)x-y,A,B,SIMPLIFY=FALSE)
ss<-sum(sapply(D,function(d)sum((d-mean(d))^2)));dfp<-sum(lengths(D)-1)
pr<-2*pt(-abs(sapply(D,mean)/sqrt(ss/dfp/lengths(D))),dfp)`
    : `${R_DIFF};pr<-c(${testable.map(test).join(",")})`;
  const v = await evalNamedVector(
    `${raw}\n${corrected(params, testable.length, (i) => `mean(${a(testable[i])})-mean(${b(testable[i])})`)}`,
  );
  if (pooled && v.p_0 == null) return { error: "Not enough replicate values to pool a shared SD across rows." };
  const { groups } = await describe([
    { name: name1, values: rowsA.flat() },
    { name: name2, values: rowsB.flat() },
  ]);
  return { name1, name2, testable, untested, v, groups };
}
