// Correlation matrix for a Multiple Variables table: Pearson or Spearman r (with
// P value) between every pair of data-bearing variables, computed pairwise-complete.
// Bespoke runner (not ColumnTestSpec) — its result is a matrix, not a scalar set.
import type { AnalysisOutcome, Column, CorrelationParams } from "../types";
import { dataGroups, describe, pairIndices, rVec } from "../shared";
import { evalNamedVector } from "../webr";

/** Minimum complete pairs before cor.test is meaningful; fewer → leave the cell blank. */
const MIN_PAIRS = 3;

export async function runCorrelationMatrix(
  columns: Column[],
  params: CorrelationParams | undefined,
): Promise<AnalysisOutcome> {
  const method = params?.method === "spearman" ? "spearman" : "pearson";
  const vars = dataGroups(columns);
  if (vars.length < 2) {
    return { error: "A correlation matrix needs at least 2 columns containing numeric data." };
  }

  // Each variable once (NA where it has no value), one cor.test per pair in R, on their
  // complete rows; too few of them, or a variable that doesn't vary there: a blank cell.
  const v = await evalNamedVector(
    `M<-cbind(${vars.map((c) => rVec(c.byRow.map((x) => x ?? "NA"))).join(",")});P<-combn(${vars.length},2)\n` +
      `R<-apply(P,2,function(p){o<-!is.na(M[,p[1]])&!is.na(M[,p[2]]);x<-M[o,p[1]];y<-M[o,p[2]]\n` +
      `if(length(x)<${MIN_PAIRS}||all(x==x[1])||all(y==y[1]))return(c(NA,NA))\n` +
      `ct<-suppressWarnings(cor.test(x,y,method="${method}"));c(ct$estimate,ct$p.value)})\n` +
      `setNames(as.vector(R),paste0(c("r_","p_"),rep(paste0(P[1,]-1,"_",P[2,]-1),each=2)))`,
  );
  const pairs = pairIndices(vars.length);
  const blank = pairs.some(([i, j]) => v[`r_${i}_${j}`] == null);
  const r: (number | null)[][] = vars.map((_, i) => vars.map((__, j) => (i === j ? 1 : null)));
  const p: (number | null)[][] = vars.map(() => vars.map(() => null));
  for (const [i, j] of pairs) {
    r[i][j] = r[j][i] = v[`r_${i}_${j}`] ?? null;
    p[i][j] = p[j][i] = v[`p_${i}_${j}`] ?? null;
  }
  const { groups: described } = await describe(vars);
  return {
    testType: "correlation-matrix",
    subtitle: method === "spearman" ? "Spearman correlation matrix" : "Pearson correlation matrix",
    stats: [],
    groups: described,
    notes:
      (method === "spearman"
        ? "Spearman rank correlation between every pair of variables, computed on pairwise-complete rows; non-parametric, no linearity assumption."
        : "Pearson correlation between every pair of variables, computed on pairwise-complete rows; assumes linear relationships.") +
      (blank
        ? ` A blank cell: fewer than ${MIN_PAIRS} complete rows, or a variable whose values are identical on them.`
        : ""),
    matrix: { variables: vars.map((c) => c.name), r, p, label: "Correlation matrix (r)" },
  };
}
