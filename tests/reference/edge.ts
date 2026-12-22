/// <reference types="node" />
// Every analysis on its tables cut short, flattened and emptied: each says what its data
// lack, never R's own message or a silent blank.
import { pairKey } from "../../src/lib/columns";
import { runAnalysis } from "../../src/stats";
import type { AnalysisParams } from "../../src/stats/types";
import type { TableData } from "../../src/store/types";
import { readTable } from "../../src/lib/dataset";
import { R_DIFF, R_RANKS, rVec } from "../../src/stats/shared";
import { R_TWO_WAY } from "../../src/stats/grouped/two-way-anova";
import { evalNamedVector } from "../../src/stats/webr";
import { table, column, xy, matched, multiple } from "./tables";
import { ANALYSES } from "./cases";
import { statOf } from "./shared";

/** Edge cases (audit 2026-11-16): what the data lack is said in Helix's words, never R's;
 *  decimals typed are taken as typed; units change nothing they shouldn't. */
export async function edgeDisagreements(): Promise<string[]> {
  const out: string[] = [];
  const P = (r: Awaited<ReturnType<typeof runAnalysis>>, label = "P value") =>
    "error" in r ? r.error : r.stats.find((s) => s.label === label)?.value;
  const cells = (rows: number[][]) => rows.map((r) => ["", ...r.map(String)]);
  const close = (what: string, a: unknown, b: unknown, tol = 1e-9) => {
    if (typeof a !== "number" || typeof b !== "number" || Math.abs(a - b) > tol * Math.max(1, Math.abs(b)))
      out.push(`Edge ${what}: ${a}, expected ${b}`);
  };

  // Differences that are equal as typed are ties: the signed-rank test on decimals gives the
  // P it gives on the same data in tenths (whole numbers, exact differences).
  // prettier-ignore
  const pairs = [[13.2, 12.5], [12.1, 11.4], [1.3, 0.6], [5.6, 4.1], [2.9, 3.6], [8.4, 6.1], [7.7, 5.2], [3.3, 1.1]];
  const wilcoxon = { paired: true, gaussian: false, tails: "two-sided" } as AnalysisParams;
  const decimals = await runAnalysis("compare-two-groups", table(["Title", "A", "B"], cells(pairs)), wilcoxon);
  const tenths = await runAnalysis(
    "compare-two-groups",
    table(["Title", "A", "B"], cells(pairs.map((r) => r.map((v) => Math.round(v * 10))))),
    wilcoxon,
  );
  close("Wilcoxon on decimals vs. tenths", P(decimals), P(tenths));
  // The same against a value: 1.6 and 9.6 are both 4 from 5.6 (not to a computer).
  const against = (values: number[], hypotheticalValue: number) =>
    runAnalysis("one-sample-t", table(["Title", "A"], cells(values.map((v) => [v]))), {
      hypotheticalValue,
      tails: "two-sided",
      gaussian: false,
    } as AnalysisParams);
  const typed = [1.6, 9.6, 1.7, 9.5, 2.9, 8.3, 7.1, 4.4];
  close(
    "one-sample Wilcoxon on decimals vs. tenths",
    P(await against(typed, 5.6), "A — P value"),
    P(
      await against(
        typed.map((v) => Math.round(v * 10)),
        56,
      ),
      "A — P value",
    ),
  );

  // A repeated-measures two-way ANOVA where a group keeps one subject: the others give the
  // sphericity correction, and that group's rows aren't compared.
  const lone = table(
    ["Title", "A:Y1", "A:Y2", "A:Y3", "B:Y1", "B:Y2", "B:Y3"],
    [
      ["Day 1", "10", "11", "12", "14", "", ""],
      ["Day 2", "12", "13", "15", "18", "", ""],
      ["Day 3", "15", "14", "19", "22", "", ""],
    ],
    { groups: 2, replicates: 3 },
  );
  const rm = await runAnalysis("two-way-anova", lone, {
    design: "repeated-measures",
    posthoc: "tukey",
    posthocTarget: "rows",
    sphericity: false,
  } as AnalysisParams);
  const eps = statOf(rm, "Geisser-Greenhouse epsilon");
  const alone = await evalNamedVector(
    "Y<-rbind(c(10,12,15),c(11,13,14),c(12,15,19));C<-diag(3)-1/3;C<-C%*%cov(Y)%*%C;c(e=min(1,sum(diag(C))^2/(2*sum(C*C))))",
  );
  close("RM two-way epsilon with a one-subject group", eps, alone.e);
  if ("error" in rm || rm.comparisons?.some((c) => c.group1.includes("(B)") || c.p == null))
    out.push(`Edge RM two-way with a one-subject group: ${JSON.stringify("error" in rm ? rm : rm.comparisons)}`);

  // A group without a value at a row: two-way ANOVA (Type III) refuses, by name.
  const hole = table(
    ["Title", "A:Y1", "A:Y2", "B:Y1", "B:Y2"],
    [
      ["Day 1", "10", "11", "14", "15"],
      ["Day 2", "12", "13", "", ""],
    ],
    { groups: 2, replicates: 2 },
  );
  const holed = await runAnalysis("two-way-anova", hole, {
    design: "ordinary",
    posthoc: "none",
    posthocTarget: "groups",
  } as AnalysisParams);
  if (!("error" in holed) || !holed.error.includes("“B” has no value at row “Day 2”"))
    out.push(`Edge two-way ANOVA with an empty cell: ${JSON.stringify(holed)}`);

  // Cells of different sizes: B above A at each row, though A's values are higher on average.
  // In plain words says the means the test compares, the averages of the cells' means.
  const uneven = table(
    ["Title", "B:Y1", "B:Y2", "B:Y3", "B:Y4", "A:Y1", "A:Y2", "A:Y3", "A:Y4"],
    [
      ["low", "3", "3.2", "2.8", "3", "1", "1.2", "", ""],
      ["high", "12", "12.2", "", "", "9.9", "10.1", "9.8", "10.2"],
    ],
    { groups: 2, replicates: 4 },
  );
  const told = await runAnalysis("two-way-anova", uneven, {
    design: "ordinary",
    posthoc: "none",
    posthocTarget: "groups",
  } as AnalysisParams);
  if ("error" in told || !told.summary?.includes("B's mean (7.55) is higher than A's (5.55)"))
    out.push(`Edge two-way means of uneven cells: ${JSON.stringify("error" in told ? told : told.summary)}`);
  // One value per cell, one missing: the additive model's means (R's `lm`, each row alike).
  const gap = table(
    ["Title", "A:Y1", "B:Y1", "C:Y1"],
    [
      ["r1", "1", "4", "6"],
      ["r2", "2", "", "9"],
      ["r3", "5", "7", "11"],
    ],
    { groups: 3, replicates: 1 },
  );
  const filled = await runAnalysis("two-way-anova", gap, {
    design: "ordinary",
    posthoc: "none",
    posthocTarget: "groups",
  } as AnalysisParams);
  const lm = await evalNamedVector(
    `d<-data.frame(v=c(1,2,5,4,7,6,9,11),g=factor(c(1,1,1,2,2,3,3,3)),r=factor(c(1,2,3,1,3,1,2,3)));` +
      `p<-predict(lm(v~g+r,d),expand.grid(g=levels(d$g),r=levels(d$r)));m<-matrix(p,3);c(g=mean(m[2,]),r=mean(m[,2]))`,
  );
  close("two-way means, an empty cell, group B", "error" in filled ? null : filled.groupMeans?.[1].mean, lm.g);
  close("two-way means, an empty cell, row 2", "error" in filled ? null : filled.rowMeans?.[1].mean, lm.r);

  // Regressions: X and the predictors far from 0 for their spread give the same slopes and
  // P values (the intercept moves with X).
  const shift = 1e9;
  const moved = {
    ...xy,
    rows: xy.rows.map((r) => r.map((c, i) => (i === 1 && c != null ? String(Number(c) + shift) : c))),
  };
  const [line, far] = await Promise.all(
    [xy, moved].map((d) => runAnalysis("linear-regression", d, { forceOrigin: false } as AnalysisParams)),
  );
  const at = (r: typeof line, label: string) =>
    "error" in r ? r.error : r.stats.find((s) => s.label === label)?.value;
  for (const label of ["Slope", "Slope 95% CI lower", "P value (slope ≠ 0)", "R squared"])
    close(`regression with X + 1e9, ${label}`, at(far, label), at(line, label), 1e-6);
  close(
    "regression with X + 1e9, intercept",
    at(far, "Y-intercept"),
    (at(line, "Y-intercept") as number) - (at(line, "Slope") as number) * shift,
    1e-6,
  );
  const twin = {
    ...multiple,
    columns: [...multiple.columns, "Twice"],
    rows: multiple.rows.map((r) => [...r, r[2] == null ? null : String(2 * Number(r[2]))]),
  };
  const redundant = await runAnalysis("multiple-regression", twin, { dependent: "Weight" } as AnalysisParams);
  if (!("error" in redundant) || !redundant.error.startsWith("“Twice” adds nothing"))
    out.push(`Edge multiple regression with a redundant predictor: ${JSON.stringify(redundant)}`);
  const lifted = {
    ...multiple,
    rows: multiple.rows.map((r) => r.map((c, i) => (i === 2 && c != null ? String(Number(c) + 1e6) : c))),
  };
  const [base, high] = await Promise.all(
    [multiple, lifted].map((d) => runAnalysis("multiple-regression", d, { dependent: "Weight" } as AnalysisParams)),
  );
  ["Height", "Age", "Dose"].forEach((term) => {
    const of = (r: typeof base) => ("error" in r ? undefined : r.coefficients?.find((c) => c.term === term));
    close(`multiple regression with Height + 1e6, ${term}`, of(high)?.estimate, of(base)?.estimate, 1e-6);
    close(`multiple regression with Height + 1e6, ${term} P`, of(high)?.p, of(base)?.p, 1e-6);
  });

  // Its 95% CIs are confint's.
  const full = multiple.rows.filter((r) => r.slice(1).every((c) => c != null && c !== "")).map((r) => r.slice(1).map(Number)); // prettier-ignore
  const placeIn = (name: string) => multiple.columns.indexOf(name) - 1;
  const [y, ...x] = ["Weight", "Height", "Age", "Dose"].map((name) => rVec(full.map((r) => r[placeIn(name)])));
  const bounds = await evalNamedVector(
    `ci<-confint(lm(${y}~cbind(${x.join(",")})));c(${x.map((_, i) => `lo${i}=ci[${i + 2},1],hi${i}=ci[${i + 2},2]`).join(",")},lo3=ci[1,1],hi3=ci[1,2])`,
  );
  ["Height", "Age", "Dose", "Intercept"].forEach((term, i) => {
    const c = "error" in base ? undefined : base.coefficients?.find((c) => c.term === term);
    close(`multiple regression, ${term}'s 95% CI, lower`, c?.low, bounds[`lo${i}`], 1e-7);
    close(`multiple regression, ${term}'s 95% CI, upper`, c?.high, bounds[`hi${i}`], 1e-7);
  });

  // The two-way sums of squares from cell means equal aov's and drop1's (Type III) on
  // random unbalanced designs, with and without the interaction (cells missing), and the
  // split-plot's equal aov's strata; the one-way repeated measures' F equals aov's.
  const forms = await evalNamedVector(
    `${R_TWO_WAY};set.seed(3);worst<-0;rel<-function(a,b)max(abs(a-b)/pmax(1,abs(b)))
for(k in 1:8){G<-2+k%%3;R<-2+k%%5;g<-factor(rep(1:G,each=R*3));r<-factor(rep(rep(1:R,each=3),G));keep<-runif(length(g))>0.3
for(i in 1:G)for(j in 1:R)if(!any(keep[g==i&r==j]))keep[which(g==i&r==j)[1]]<-TRUE
v<-rnorm(length(g))+as.integer(g)*.4;v<-v[keep];g<-droplevels(g[keep]);r<-droplevels(r[keep])
contrasts(g)<-"contr.sum";contrasts(r)<-"contr.sum";f<-aov(v~g*r);a<-drop1(f,~.)
worst<-max(worst,rel(tw(v,g,r,TRUE),c(a$"Sum of Sq"[2:4],deviance(f),df.residual(f))))
g1<-factor(rep(1:G,each=R));r1<-factor(rep(1:R,G));w<-rnorm(G*R);o<-c(-1,-G*R);w<-w[o];g1<-g1[o];r1<-r1[o]
contrasts(g1)<-"contr.sum";contrasts(r1)<-"contr.sum";f1<-aov(w~g1+r1);a1<-drop1(f1,~.)
worst<-max(worst,rel(tw(w,g1,r1,FALSE),c(a1$"Sum of Sq"[2:3],deviance(f1),df.residual(f1))))
ns<-1+(1:G+k)%%3+1;gs<-factor(rep(1:G,ns));N<-sum(ns);Y<-matrix(rnorm(N*R),N)+as.integer(gs)
y<-as.vector(t(Y));gg<-factor(rep(gs,each=R));rr<-factor(rep(1:R,N));id<-factor(rep(1:N,each=R))
b<-summary(aov(y~gg*rr+Error(id/rr)));o<-sp(Y,gs)
worst<-max(worst,rel(c(o$e1$"Sum Sq",o$e2$"Sum Sq"),c(b[["Error: id"]][[1]]$"Sum Sq",b[["Error: id:rr"]][[1]]$"Sum Sq")))}
c(worst=worst)`,
  );
  if (!(forms.worst != null && forms.worst < 1e-10))
    out.push(`Edge two-way closed forms vs. aov: off by ${forms.worst}`);
  const rmOne = await runAnalysis("rm-anova", matched, { posthoc: "none" } as AnalysisParams);
  const matchedSets = readTable(matched).columns.filter((c) => c.values.length);
  const rmAov = await evalNamedVector(
    `M<-cbind(${matchedSets.map((c) => rVec(c.values)).join(",")});v<-as.vector(M);gr<-factor(rep(1:ncol(M),each=nrow(M)));` +
      `s<-factor(rep(1:nrow(M),ncol(M)));c(F=summary(aov(v~gr+s))[[1]]$"F value"[1])`,
  );
  close(
    "one-way repeated measures F vs. aov",
    "error" in rmOne ? rmOne.error : rmOne.stats.find((x) => x.label === "F")?.value,
    rmAov.F,
  );

  // The comparisons' P values and 95% CIs: Tukey's are TukeyHSD's own, Bonferroni's the textbook's (the
  // t at 0.05 / 2m), and every CI leaves out 0 exactly when its P is under 0.05.
  const tukeyCi = await runAnalysis("anova", column, { posthoc: "tukey" } as AnalysisParams);
  const bonfCi = await runAnalysis("anova", column, { posthoc: "bonferroni" } as AnalysisParams);
  const cols = readTable(column).columns.filter((c) => c.values.length);
  const hsd = await evalNamedVector(
    `G<-list(${cols.map((c) => rVec(c.values)).join(",")});v<-unlist(G);gr<-factor(rep(seq_along(G),lengths(G)));` +
      `a<-aov(v~gr);t<-TukeyHSD(a)$gr;mse<-deviance(a)/df.residual(a);n<-lengths(G);m<-sapply(G,mean);k<-length(G);M<-k*(k-1)/2;` +
      `c(unlist(lapply(seq_len(k-1),function(i)unlist(lapply((i+1):k,function(j){r<-t[paste0(j,"-",i),];` +
      `h<-qt(1-0.05/(2*M),df.residual(a))*sqrt(mse*(1/n[i]+1/n[j]));` +
      `setNames(c(-r[["upr"]],-r[["lwr"]],r[["p adj"]],m[i]-m[j]-h,m[i]-m[j]+h),paste0(c("tl_","th_","tp_","bl_","bh_"),i-1,"_",j-1))})))))`,
  );
  const pairsOf = (r: typeof tukeyCi) => ("error" in r ? [] : (r.comparisons ?? []));
  pairsOf(tukeyCi).forEach((c, k) => {
    const [i, j] = [cols.findIndex((x) => x.name === c.group1), cols.findIndex((x) => x.name === c.group2)];
    close(`Tukey CI ${k} lower`, c.low, hsd[`tl_${i}_${j}`], 1e-6); // qtukey: R iterates to 1e-4
    close(`Tukey CI ${k} upper`, c.high, hsd[`th_${i}_${j}`], 1e-6);
    close(`Tukey P ${k}`, c.p, hsd[`tp_${i}_${j}`], 1e-6);
  });
  pairsOf(bonfCi).forEach((c, k) => {
    const [i, j] = [cols.findIndex((x) => x.name === c.group1), cols.findIndex((x) => x.name === c.group2)];
    close(`Bonferroni CI ${k} lower`, c.low, hsd[`bl_${i}_${j}`]);
    close(`Bonferroni CI ${k} upper`, c.high, hsd[`bh_${i}_${j}`]);
  });
  for (const [name, data, type, params] of ANALYSES) {
    const r = await runAnalysis(type, data, params);
    // A ratio's CI leaves out 1, a difference's 0.
    const none = "error" in r || !r.comparisonsEffect?.startsWith("Ratio") ? 0 : 1;
    for (const c of "error" in r ? [] : (r.comparisons ?? [])) {
      if (c.low == null || c.high == null || c.p == null || Math.abs(c.p - 0.05) < 1e-6) continue;
      if (c.low > none || c.high < none ? c.p >= 0.05 : c.p < 0.05)
        out.push(`Edge CI vs. P: ${type} ${name} ${c.group1} vs. ${c.group2}: ${c.low} to ${c.high}, P ${c.p}`);
    }
  }

  // Šidák's, Holm-Šidák's and Fisher's LSD P values are pairwise.t.test's raw ones (pooled
  // SD), corrected by their textbook formulas, over the pairs compared alone.
  const corrected = await evalNamedVector(
    `G<-list(${cols.map((c) => rVec(c.values)).join(",")});v<-unlist(G);gr<-factor(rep(seq_along(G),lengths(G)));` +
      `r<-pairwise.t.test(v,gr,p.adjust.method="none")$p.value;raw<-r[lower.tri(r,diag=TRUE)];raw<-raw[!is.na(raw)];m<-length(raw);` +
      `o<-order(raw);hs<-numeric(m);hs[o]<-pmin(1,cummax(1-(1-raw[o])^(m:1)));` +
      `two<-c(r["3","1"],r["2","1"]);` + // Control vs. High (3rd data set) and Low vs. Control
      `c(setNames(1-(1-raw)^m,paste0("s",1:m)),setNames(hs,paste0("h",1:m)),setNames(raw,paste0("f",1:m)),setNames(1-(1-two)^2,c("t1","t2")))`,
  );
  for (const [how, prefix] of [
    ["sidak", "s"],
    ["holm-sidak", "h"],
    ["fisher", "f"],
  ] as const) {
    const r = await runAnalysis("anova", column, { posthoc: how } as AnalysisParams);
    pairsOf(r).forEach((c, k) => close(`${how} P ${k}`, c.p, corrected[`${prefix}${k + 1}`]));
  }
  const two = pairsOf(
    await runAnalysis("anova", column, {
      posthoc: "sidak",
      compared: [pairKey("Control", "High"), pairKey("Low", "Control")],
    } as AnalysisParams),
  );
  close("Šidák of 2 chosen pairs (Control vs. High)", two.find((c) => c.group2 === "High")?.p, corrected.t1);
  close("Šidák of 2 chosen pairs (Control vs. Low)", two.find((c) => c.group2 === "Low")?.p, corrected.t2);

  // A one-tailed test's 95% CI is open on its side.
  const greater = await runAnalysis("compare-two-groups", column, {
    paired: false,
    gaussian: true,
    equalVariance: true,
    tails: "greater",
  } as AnalysisParams);
  if (P(greater, "95% CI upper") !== Infinity) out.push(`Edge one-tailed CI: upper ${P(greater, "95% CI upper")}`);

  // Rank tests on values with ties and equal pairs: a 95% CI that leaves out 0 has P < 0.05 and
  // the reverse; without ties, R's own CI. Equal pairs are left out: they change nothing.
  const ties = await evalNamedVector(
    `${R_RANKS}\n${R_DIFF};set.seed(5);bad<-0;off<-0
odd<-function(r){if(anyNA(r$ci))return(0);p<-r$w$p.value;(r$ci[1]>0||r$ci[2]<0)&&p>=0.05||r$ci[1]<0&&r$ci[2]>0&&p<0.05}
same<-function(r,q)isTRUE(all.equal(c(r$hl,r$ci),c(q$estimate,q$conf.int),check.attributes=FALSE))
for(k in 1:60){n<-sample(6:12,2,TRUE);x<-rnorm(n[1],1);y<-rnorm(n[2]);d<-rnorm(n[1],1)
for(a in c("two.sided","less","greater"))off<-off+!same(ranks(x,y,a),wilcox.test(x,y,alternative=a,conf.int=TRUE))+!same(ranks(d,NULL,a),wilcox.test(d,alternative=a,conf.int=TRUE))
half<-function(v)round(2*v)/2;d<-dif(half(d),0);if(length(d))bad<-bad+odd(ranks(d,NULL,"two.sided"))
if(length(unique(half(c(x,y))))>1)bad<-bad+odd(ranks(half(x),half(y),"two.sided"))}
c(bad=bad,off=off)`,
  );
  if (ties.bad !== 0 || ties.off !== 0) out.push(`Edge rank tests' CIs: ${JSON.stringify(ties)}`);
  const evened = await runAnalysis(
    "compare-two-groups",
    table(["Title", "A", "B"], cells([...pairs, [5, 5]])),
    wilcoxon,
  );
  close("Wilcoxon with an equal pair", P(evened), P(decimals));

  // A rank test too small to reach P < 0.05 says so, with the lowest P it can give: that of
  // groups wholly apart, or of pairs that all go one way.
  const upTo = (n: number, from = 0) => Array.from({ length: n }, (_, i) => from + i + 1);
  const apart = (m: number, n: number) => {
    const [a, b] = [upTo(m), upTo(n, 100).map((v, i) => v + i ** 2)];
    return table(["Title", "A", "B"], upTo(Math.max(m, n)).map((_, i) => ["", a[i], b[i]].map((v) => (v == null ? "" : String(v))))); // prettier-ignore
  };
  const nonparametric = {
    paired: false,
    gaussian: false,
    tails: "two-sided",
    hypotheticalValue: 0,
    correction: "holm",
  };
  const rows = (n: number) =>
    table(["Title", ...["A", "B"].flatMap((g) => upTo(n).map((k) => `${g}:Y${k}`))], [["r1", ...upTo(2 * n).map(String)]], { groups: 2, replicates: n }); // prettier-ignore
  for (const [what, type, data, params, says] of [
    ["Mann-Whitney, 3 and 3", "compare-two-groups", apart(3, 3), {}, "0.1 with 3 and 3 values"],
    ["Mann-Whitney, 4 and 4", "compare-two-groups", apart(4, 4), {}, null],
    [
      "Mann-Whitney, 3 and 3, one tail",
      "compare-two-groups",
      apart(3, 3),
      { tails: "less" },
      "0.05 with 3 and 3 values",
    ],
    ["Wilcoxon, 5 pairs", "compare-two-groups", apart(5, 5), { paired: true }, "0.0625 with so few pairs"],
    ["Wilcoxon, 6 pairs", "compare-two-groups", apart(6, 6), { paired: true }, null],
    ["signed-rank", "one-sample-t", apart(4, 6), {}, "0.125 for “A”."],
    ["rows of 3 and 3", "multiple-t-tests", rows(3), {}, "0.1 in any row"],
    ["rows of 4 and 4", "multiple-t-tests", rows(4), {}, null],
  ] as const) {
    const r = await runAnalysis(type, data, { ...nonparametric, ...params } as AnalysisParams);
    const said = "error" in r ? r.error : r.checks?.map((c) => c.text).join();
    if (says ? !said?.includes(says) : said) out.push(`Edge lowest P, ${what}: ${said}`);
    // The data being wholly apart, their own P is that lowest one.
    if (type === "compare-two-groups" && says) close(`lowest P, ${what}`, P(r), parseFloat(says));
  }

  // Repeated measures, sphericity assumed: groups within a row on the mean, over the rows, of
  // the subjects' variance within groups.
  const cells2 = [["r1", "10", "14", "20", "16", "21", "25"], ["r2", "12", "15", "22", "19", "23", "28"], ["r3", "11", "16", "21", "17", "24", "27"]]; // prettier-ignore
  const within = await runAnalysis("two-way-anova", table(lone.columns, cells2, { groups: 2, replicates: 3 }), {
    design: "repeated-measures",
    posthoc: "fisher",
    posthocTarget: "groups",
  } as AnalysisParams);
  const byHand = await evalNamedVector(
    `Y<-rbind(${cells2.map((r) => rVec(r.slice(1).map(Number))).join(",")});a<-Y[,1:3];b<-Y[,4:6];R<-3
v<-function(m)sum((m-rowMeans(m))^2);sb<-function(m)R*sum((colMeans(m)-mean(m))^2)
B<-(sb(a)+sb(b))/4;W<-(v(a)+v(b)-sb(a)-sb(b))/4;w<-W/2*(R-1);mse<-(v(a)+v(b))/(R*4)
c(p=2*pt(-abs(mean(a[1,])-mean(b[1,]))/sqrt(mse*2/3),(B+w)^2/(B^2/4+w^2/8)))`,
  );
  close("RM two-way, groups within a row", "error" in within ? within.error : within.comparisons?.[0].p, byHand.p);

  // Curves: data that follow one exactly, however small; a vehicle at X = 0 counts.
  const drawn = (xs: number[], f: (x: number) => number, model: string) =>
    runAnalysis("nonlinear-regression", table(["Title", "X", "Y"], cells(xs.map((x) => [x, f(x)]))), {
      model,
    } as AnalysisParams);
  const times = [0, 1, 2, 3, 4, 6, 8, 10];
  const doses = [0, 0.1, 0.3, 1, 3, 10, 30, 100, 1000];
  const fourPl = (x: number) => (x ? 2 + 98 / (1 + (5 / x) ** 1.2) : 2);
  for (const [what, r, k, value] of [
    ["exact growth", await drawn(times, (x) => 5e-6 * Math.exp(0.3 * x), "exponential-growth"), 1, 0.3],
    ["exact 4PL on concentrations", await drawn(doses, fourPl, "sigmoidal-4pl-x"), 2, 5],
    ["exact Michaelis-Menten", await drawn(times, (x) => (90 * x) / (2 + x), "michaelis-menten"), 1, 2],
  ] as const) {
    close(what, "error" in r ? r.error : r.coefficients?.[k].estimate, value, 1e-7);
    close(`${what}, its points`, "error" in r ? r.error : r.analyzed?.sets[0].n, k === 2 ? doses.length : times.length);
  }

  // An X given twice counts once, its Ys averaged, in whatever order.
  const twice = (ys: number[]) =>
    runAnalysis("area-under-curve", table(["Title", "X", "Y"], cells([0, 1, 1, 5].map((x, i) => [x, ys[i]]))), {}); // prettier-ignore
  for (const ys of [
    [0, 10, 0, 0],
    [0, 0, 10, 0],
  ]) {
    const r = await twice(ys);
    close("AUC with an X given twice", "error" in r ? r.error : r.areas?.[0].area, 12.5);
  }

  // What the data can't answer, said: an X that splits the 0s from the 1s but for a tie, an
  // outcome no one has, groups never at risk together.
  for (const [what, r, says] of [
    ["logistic, quasi-separated", await runAnalysis("logistic-regression", table(["Title", "X", "Y"], cells([[1, 0], [2, 0], [3, 0], [3, 1], [4, 1], [5, 1]])), {}), "an X splits the 0s from the 1s"], // prettier-ignore
    ["contingency, an empty column", await runAnalysis("chi-square", table(["Title", "Yes", "No"], cells([[0, 5], [0, 4]])), {}), "“Yes” holds no subject"], // prettier-ignore
    ["survival, one same time", await runAnalysis("survival", table(["Title", "Days", "A", "B"], [["", "3", "1", ""], ["", "3", "1", ""], ["", "3", "", "1"], ["", "3", "", "1"]]), { curveTest: "logrank", correction: "holm" } as AnalysisParams), "can't be compared"], // prettier-ignore
  ] as const)
    if (!("error" in r) || !r.error.includes(says)) out.push(`Edge ${what}: ${JSON.stringify(r)}`);

  // Every analysis case above, on its table cut short, flattened or emptied: refused in
  // Helix's words (or run), never with R's message.
  const variants: Record<string, (d: TableData) => TableData> = {
    "one row": (d) => ({ ...d, rows: d.rows.slice(0, 1) }),
    "two rows": (d) => ({ ...d, rows: d.rows.slice(0, 2) }),
    "every value 5": (d) => ({
      ...d,
      rows: d.rows.map((r) => r.map((c, i) => (i > 0 && c != null && Number.isFinite(Number(c)) ? "5" : c))),
    }),
    "every value 0": (d) => ({
      ...d,
      rows: d.rows.map((r) => r.map((c, i) => (i > 0 && c != null && Number.isFinite(Number(c)) ? "0" : c))),
    }),
    "each column constant": (d) => ({
      ...d,
      rows: d.rows.map((r) => r.map((c, i) => (i > 0 && c != null && Number.isFinite(Number(c)) ? String(i) : c))),
    }),
    "last column blank": (d) => ({ ...d, rows: d.rows.map((r) => r.map((c, i) => (i === r.length - 1 ? null : c))) }),
    "every other cell excluded": (d) => ({
      ...d,
      excluded: d.rows.flatMap((r, i) =>
        r.map((_, c) => (c > 0 && (i + c) % 2 === 0 ? `${i},${c}` : "")).filter(Boolean),
      ),
    }),
  };
  for (const [name, data, type, params] of ANALYSES)
    for (const [variant, make] of Object.entries(variants)) {
      const r = await runAnalysis(type, make(data), params);
      if ("error" in r && r.error.startsWith("Could not run"))
        out.push(`Edge ${type} ${JSON.stringify(params ?? {})} on ${name}, ${variant}: ${r.error}`);
    }
  return out;
}
