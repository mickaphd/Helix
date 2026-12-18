// Compare two groups — one wizard-driven test that resolves to Student's t,
// Welch's t, a paired t test, their lognormal forms, Mann-Whitney, or Wilcoxon signed-rank,
// based on `paired` / `gaussian` / `equalVariance` / `ratio` / `lognormal` / `tails`. Mirrors GraphPad Prism's
// cascade of questions instead of listing every variant as its own test.
import type { CompareTwoGroupsParams, StatRow } from "../types";
import {
  ciRows,
  dataGroups,
  declareGroups,
  identical,
  noDifference,
  noScatter,
  matchedRowsNote,
  pairedGroups,
  pRow,
  R_DIFF,
  R_HEDGES,
  rAlt,
  sameDifferences,
  rBool,
  type ColumnTestSpec,
  type Group,
} from "./base";

const DEFAULTS: CompareTwoGroupsParams = {
  paired: false,
  gaussian: true,
  equalVariance: true,
  ratio: false,
  tails: "two-sided",
};

function subtitle(p: CompareTwoGroupsParams): string {
  if (!p.gaussian) return p.paired ? "Wilcoxon matched-pairs signed rank test" : "Mann-Whitney test";
  if (p.paired) return p.ratio ? "Ratio paired t test" : "Paired t test";
  if (p.lognormal) return p.equalVariance ? "Lognormal t test" : "Lognormal Welch's t test";
  return p.equalVariance ? "Unpaired t test" : "Welch's t test";
}

function notes(p: CompareTwoGroupsParams): string {
  const tail = p.tails === "two-sided" ? "Two-tailed P value." : "One-tailed P value.";
  if (!p.gaussian) {
    return p.paired
      ? `Non-parametric: no normality assumption on the paired differences. ${tail}`
      : `Non-parametric: no normality assumption. ${tail}`;
  }
  if (p.paired) {
    return p.ratio
      ? `Compares the ratio between pairs (log-transformed) instead of the difference — for data ` +
          `where a proportional change is more meaningful. Assumes the ratios are log-normally distributed. ${tail}`
      : `Assumes the paired differences are sampled from a normal distribution. ${tail}`;
  }
  if (p.lognormal) {
    return (
      `Compares the two groups' geometric means: a t test on the logarithms of the values, for data sampled ` +
      `from lognormal distributions${p.equalVariance ? " with equal variances of the logarithms" : " (Welch–Satterthwaite df)"}. ${tail}`
    );
  }
  return p.equalVariance
    ? `Assumes both groups are sampled from normal distributions with equal variances. ${tail}`
    : `Assumes normal distributions but allows unequal variances (Welch–Satterthwaite df). ${tail}`;
}

function rCode(groups: Group[], p: CompareTwoGroupsParams): string {
  const decl = declareGroups(groups);
  const alt = `alternative="${rAlt(p.tails)}"`;
  if (!p.gaussian) {
    return (
      `${decl};${R_DIFF};w<-suppressWarnings(${p.paired ? "wilcox.test(dif(g0,g1)" : "wilcox.test(g0,g1"},${alt},conf.int=TRUE));` +
      // Too few values for a 95% CI: R gives a narrower one, left out.
      `ci<-if(attr(w$conf.int,"conf.level")<0.95)c(NA,NA) else w$conf.int;` +
      (p.paired
        ? `c(W=unname(w$statistic),p=w$p.value,hl=unname(w$estimate),ci_lo=ci[1],ci_hi=ci[2],ci=!is.na(ci[1]),mdn=median(g0)-median(g1))`
        : `ra<-rank(c(g0,g1));sa<-sum(ra[seq_along(g0)]);` +
          `c(W=unname(w$statistic),p=w$p.value,hl=unname(w$estimate),ci_lo=ci[1],ci_hi=ci[2],ci=!is.na(ci[1]),mdn=median(g0)-median(g1),sa=sa,sb=sum(ra)-sa)`)
    );
  }
  if (p.paired && p.ratio) {
    return (
      `${decl};lr<-log(g0/g1);tt<-t.test(lr,${alt});` +
      `c(t=unname(tt$statistic),df=unname(tt$parameter),p=tt$p.value,` +
      `gmr=exp(unname(tt$estimate)),ci_lo=exp(tt$conf.int[1]),ci_hi=exp(tt$conf.int[2]))`
    );
  }
  if (p.paired) {
    return (
      // Effect size: the mean difference in SDs of the differences.
      `${decl};tt<-t.test(g0,g1,paired=TRUE,${alt});${R_HEDGES};d<-mean(g0-g1)/sd(g0-g1);` +
      `c(t=unname(tt$statistic),df=unname(tt$parameter),p=tt$p.value,` +
      `md=unname(tt$estimate),ci_lo=tt$conf.int[1],ci_hi=tt$conf.int[2],` +
      `r2=unname(tt$statistic^2/(tt$statistic^2+tt$parameter)),d=d,g=d*J(length(g0)-1))`
    );
  }
  if (p.lognormal) {
    return (
      `${decl};tt<-t.test(log(g0),log(g1),var.equal=${rBool(p.equalVariance)},${alt});` +
      `c(t=unname(tt$statistic),df=unname(tt$parameter),p=tt$p.value,gm0=exp(mean(log(g0))),gm1=exp(mean(log(g1))),` +
      `gmr=exp(unname(tt$estimate[1]-tt$estimate[2])),ci_lo=exp(tt$conf.int[1]),ci_hi=exp(tt$conf.int[2]))`
    );
  }
  return (
    `${decl};tt<-t.test(g0,g1,var.equal=${rBool(p.equalVariance)},${alt});` +
    `vt<-if(var(g0)>=var(g1))var.test(g0,g1) else var.test(g1,g0);n<-c(length(g0),length(g1));s<-c(sd(g0),sd(g1));` +
    R_UNPAIRED
  );
}

/** R: an unpaired t test's results from its test (`tt`, as `t.test` gives it), its F test of
 *  the variances (`vt`, as `var.test`, the larger on top: F ≥ 1, as Prism does: the same P
 *  either way), each group's N and SD (`n`, `s`). Its effect size, the mean difference in
 *  pooled SDs, whichever t test ran. */
const R_UNPAIRED =
  `${R_HEDGES};d<-unname(tt$estimate[1]-tt$estimate[2])/sqrt(sum((n-1)*s^2)/(sum(n)-2));` +
  `c(t=unname(tt$statistic),df=unname(tt$parameter),p=tt$p.value,` +
  `md=unname(tt$estimate[1]-tt$estimate[2]),ci_lo=tt$conf.int[1],ci_hi=tt$conf.int[2],` +
  `r2=unname(tt$statistic^2/(tt$statistic^2+tt$parameter)),` +
  `d=d,g=d*J(sum(n)-2),` +
  `F=unname(vt$statistic),Fdfn=unname(vt$parameter[1]),Fdfd=unname(vt$parameter[2]),Fp=vt$p.value)`;

export const compareTwoGroupsSpec: ColumnTestSpec<CompareTwoGroupsParams> = {
  testType: "compare-two-groups",
  minGroups: 2,
  maxGroups: 2,
  minValues: 2,
  matched: (params) => (params ?? DEFAULTS).paired,
  // A ratio, or a logarithm, is of values above 0.
  check: (columns, params) => {
    const p = params ?? DEFAULTS;
    if (!(p.gaussian && (p.paired ? p.ratio : p.lognormal))) return undefined;
    const two = dataGroups(columns).slice(0, 2);
    for (const g of p.paired ? pairedGroups(two) : two) {
      const v = g.values.find((v) => v <= 0);
      if (v !== undefined)
        return `The ${p.paired ? "ratio" : "lognormal"} t test needs values above 0; “${g.name}” holds ${v}.`;
    }
  },
  // The first two columns holding data; paired, only rows where both have a value.
  parseGroups: (columns, params) =>
    (params ?? DEFAULTS).paired ? pairedGroups(dataGroups(columns).slice(0, 2)) : dataGroups(columns),
  checkGroups: (groups, params) => {
    const p = params ?? DEFAULTS;
    const [a, b] = groups;
    const both = `“${a.name}” and “${b.name}”`;
    if (p.paired) {
      const [x, y] = p.gaussian && p.ratio ? [a.values.map(Math.log), b.values.map(Math.log)] : [a.values, b.values];
      if (p.gaussian && sameDifferences(x, y))
        return `Every ${p.ratio ? "ratio" : "difference"} between ${both} is the same: the paired t test needs some scatter in them.`;
      if (!p.gaussian && noDifference(x, y))
        return `${both} are equal in every pair: the Wilcoxon test has no difference to rank.`;
      return undefined;
    }
    if (!p.gaussian) return noScatter(groups, "Mann-Whitney test");
    if (identical(a.values) && identical(b.values))
      return `${both} each hold one value repeated: the t test needs some scatter in a group.`;
  },
  rCode: (groups, params) => rCode(groups, params ?? DEFAULTS),
  // From summaries: the unpaired t tests alone, which need no more.
  summaryCode: (_, params) => {
    const p = params ?? DEFAULTS;
    if (p.paired || !p.gaussian || p.lognormal) return undefined;
    return `tt<-tsum(${rBool(p.equalVariance)},"${rAlt(p.tails)}");vt<-vsum();${R_UNPAIRED}`;
  },
  rows: (v, groups, params) => {
    const p = params ?? DEFAULTS;
    if (!p.gaussian) {
      const rows: StatRow[] = [
        { label: "Test statistic", value: v.W },
        pRow("P value", v.p),
        { label: "Median difference", value: v.mdn },
        { label: "Hodges-Lehmann difference", value: v.hl },
        ...ciRows(v.ci ? p.tails : "two-sided", v.ci_lo, v.ci_hi, "Hodges-Lehmann "),
      ];
      if (!p.paired) {
        rows.splice(
          2,
          0,
          { label: `Sum of ranks (${groups[0].name})`, value: v.sa },
          {
            label: `Sum of ranks (${groups[1].name})`,
            value: v.sb,
          },
        );
      }
      return rows;
    }
    if (p.paired ? p.ratio : p.lognormal) {
      return [
        { label: "t", value: v.t },
        { label: "df", value: v.df },
        pRow("P value", v.p),
        ...(p.paired
          ? []
          : groups.slice(0, 2).map((g, i) => ({ label: `Geometric mean (${g.name})`, value: v[`gm${i}`] }))),
        { label: p.paired ? "Geometric mean ratio" : "Ratio of geometric means", value: v.gmr },
        ...ciRows(p.tails, v.ci_lo, v.ci_hi, "", true),
      ];
    }
    const rows: StatRow[] = [
      { label: "t", value: v.t },
      { label: "df", value: v.df },
      pRow("P value", v.p),
      { label: p.paired ? "Mean of differences" : "Mean difference", value: v.md },
      ...ciRows(p.tails, v.ci_lo, v.ci_hi),
      { label: "R squared", value: v.r2 },
      { label: "Cohen's d", value: v.d },
      { label: "Hedges' g", value: v.g },
    ];
    if (!p.paired) {
      rows.push(
        { label: "F (variance ratio)", value: v.F },
        { label: "F DFn", value: v.Fdfn },
        { label: "F DFd", value: v.Fdfd },
        pRow("F test P value", v.Fp),
      );
    }
    return rows;
  },
  // Prism compares exactly two data sets: say which two, when the table has more.
  notes: (params, groups, columns) => {
    const ignored = dataGroups(columns)
      .slice(2)
      .map((c) => c.name);
    const which = ignored.length
      ? ` Compares “${groups[0].name}” and “${groups[1].name}”, the first two columns with data; ` +
        `not included: ${ignored.map((n) => `“${n}”`).join(", ")}.`
      : "";
    const p = params ?? DEFAULTS;
    const rows = p.paired ? ` ${matchedRowsNote(dataGroups(columns).slice(0, 2))}` : "";
    return notes(p) + rows + which;
  },
  subtitle: (params) => subtitle(params ?? DEFAULTS),
};
