// Kruskal-Wallis test — non-parametric one-way comparison of three or more
// groups. Optionally follows up with Dunn's test between every pair of
// groups (pairwise z-tests on global mean ranks, tie-corrected, Bonferroni-corrected).
import type { KruskalWallisParams } from "../types";
import { groupsSetup, noScatter, posthocOf, pRow, rDunn, type ColumnTestSpec } from "../shared";

const DEFAULTS: KruskalWallisParams = { posthoc: "none" };

export const kruskalWallisSpec: ColumnTestSpec<KruskalWallisParams> = {
  testType: "kruskal-wallis",
  minGroups: 3,
  checkGroups: (groups) => noScatter(groups, "Kruskal-Wallis test"),
  rCode: (groups, params) => {
    const method = (params ?? DEFAULTS).posthoc;
    const setup = `${groupsSetup(groups)};k<-kruskal.test(v,gr)`;
    const mainNames = "H=unname(k$statistic),df=unname(k$parameter),p=k$p.value";
    if (method === "none") return `${setup};c(${mainNames})`;
    return (
      `${setup};Rbar<-tapply(rank(v),gr,mean);n<-tabulate(gr);N<-length(v);tab<-table(v);tiecorr<-sum(tab^3-tab)/(12*(N-1));` +
      `c(${mainNames},${rDunn(groups.length, "sqrt((N*(N+1)/12-tiecorr)*(1/n[i]+1/n[j]))")})`
    );
  },
  rows: (v) => [{ label: "Kruskal-Wallis H", value: v.H }, { label: "df", value: v.df }, pRow("P value", v.p)],
  posthoc: posthocOf,
  notes: "Non-parametric alternative to one-way ANOVA; no normality assumption.",
};
