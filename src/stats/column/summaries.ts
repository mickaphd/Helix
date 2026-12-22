// Tests on a table of summaries: each data set typed as its mean, SD (or SEM) and N. The
// unpaired t tests and the one-way ANOVAs need nothing more, so R computes them exactly from
// these, by their own formulas (`R_SUMMARIES`), each giving what t.test, var.test, aov and
// oneway.test give on values: the tests' own code (`summaryCode`) then runs as on values.
import type { AnalysisOutcome, Column, GroupDescriptives } from "../types";
import { evalNamedVector } from "../webr";
import { dataGroups, describedBy, outcomeOf, pairsOf, rVec, type ColumnTestSpec, type Summarized } from "../shared";

/** A table of summaries' data set at row `r` (`name`: how results name it): its mean, SD and
 *  N; else what it lacks; none when it holds no mean there. */
export function summaryAt(c: Column, r: number, name = c.name): Summarized | string | undefined {
  const mean = c.byRow[r];
  if (mean == null) return undefined;
  const sd = c.spread?.sd[r];
  const n = c.spread?.n[r];
  if (n == null || !Number.isInteger(n) || n < 2)
    return `“${name}”'s N ${n == null ? "is missing" : `is ${n}`}: a test needs a whole number of 2 or more.`;
  if (sd == null) return `“${name}” has no SD (or SEM): a test needs it.`;
  if (sd < 0) return `“${name}”'s SD is ${sd}: an SD can't be below 0.`;
  return { name, values: [mean], mean, sd, n };
}

/** Each data set holding a mean, with its SD and N; else what one lacks. */
export function summarizedGroups(columns: Column[]): Summarized[] | string {
  const groups: Summarized[] = [];
  for (const c of dataGroups(columns)) {
    const g = summaryAt(c, c.rows[0]);
    if (typeof g === "string") return g;
    if (g) groups.push(g);
  }
  return groups;
}

/** R: `pool(C)`, the N, mean and SD of the values of cells `C`, each `c(mean, variance, n)`. */
const R_POOL =
  "pool<-function(C){if(!length(C))return(c(0,NA,NA));x<-matrix(unlist(C),3);N<-sum(x[3,]);M<-sum(x[3,]*x[1,])/N;" +
  "c(N,M,sqrt((sum((x[3,]-1)*x[2,])+sum(x[3,]*(x[1,]-M)^2))/(N-1)))}";

/** Each group's N, mean, SD and SEM, of the values of its cells (R's `c(mean, variance, n)`
 *  each), described as `describe` does: a table of summaries' groups over its rows. */
export async function pooledGroups(groups: { name: string; cells: string[] }[]): Promise<GroupDescriptives[]> {
  const v = await evalNamedVector(
    `${R_POOL};P<-list(${groups.map((g) => `list(${g.cells.join(",")})`).join(",")});` +
      'unlist(lapply(seq_along(P),function(i){p<-pool(P[[i]]);setNames(c(p,p[3]/sqrt(p[1])),paste0(c("n_","m_","s_","e_"),i-1))}))',
  );
  return describedBy(v, groups);
}

/** R, from `n`, `m`, `s` (each group's N, mean and SD): `tsum`, an unpaired t test as
 *  t.test gives it (`eq`: Student's, else Welch's); `vsum`, the F test of two variances as
 *  var.test gives it, the larger on top; `sa`, the one-way ANOVA's table as aov's summary
 *  gives it (`s2`: the variances); `wsum`, Welch's ANOVA as oneway.test gives it. */
const R_SUMMARIES = `
tsum<-function(eq,alt){d<-m[1]-m[2];v<-s^2/n;if(eq){df<-sum(n)-2;se<-sqrt(sum((n-1)*s^2)/df*sum(1/n))}else{se<-sqrt(sum(v));df<-sum(v)^2/sum(v^2/(n-1))}
t<-d/se;h<-qt(if(alt=="two.sided")0.975 else 0.95,df)*se
list(statistic=t,parameter=df,estimate=m,p.value=switch(alt,two.sided=2*pt(-abs(t),df),less=pt(t,df),greater=pt(t,df,lower.tail=FALSE)),
conf.int=switch(alt,two.sided=c(d-h,d+h),less=c(-Inf,d+h),greater=c(d-h,Inf)))}
vsum<-function(){i<-order(-s);F<-s[i[1]]^2/s[i[2]]^2;d<-n[i]-1;q<-pf(F,d[1],d[2]);list(statistic=F,parameter=d,p.value=2*min(q,1-q))}
sa<-function(){N<-sum(n);ss<-c(sum(n*(m-sum(n*m)/N)^2),sum((n-1)*s2));df<-c(length(m)-1,N-length(m));ms<-ss/df
data.frame(Df=df,"Sum Sq"=ss,"Mean Sq"=ms,"F value"=c(ms[1]/ms[2],NA),"Pr(>F)"=c(pf(ms[1]/ms[2],df[1],df[2],lower.tail=FALSE),NA),check.names=FALSE)}
wsum<-function(){k<-length(m);w<-n/s2;W<-sum(w);h<-sum((1-w/W)^2/(n-1));F<-sum(w*(m-sum(w*m)/W)^2)/(k-1)/(1+2*(k-2)*h/(k^2-1))
dfd<-(k^2-1)/(3*h);list(statistic=F,parameter=c(k-1,dfd),p.value=pf(F,k-1,dfd,lower.tail=FALSE))}
`;

/** R declaring the groups' N, mean and SD. */
export const declared = (groups: Summarized[]) =>
  `n<-${rVec(groups.map((g) => g.n))};m<-${rVec(groups.map((g) => g.mean))};s<-${rVec(groups.map((g) => g.sd))}`;

/** R: each group's N, mean, SD and SEM, as `R_DESCRIBE` names them. */
export const R_DESCRIBE_SUMMARIES = `setNames(c(n,m,s,s/sqrt(n)),paste0(rep(c("n_","m_","s_","e_"),each=length(n)),seq_along(n)-1))`;

/** A column test on a table of summaries, as `runColumnTest` on values. */
export async function runOnSummaries<P>(
  columns: Column[],
  spec: ColumnTestSpec<P>,
  params?: P,
): Promise<AnalysisOutcome> {
  const read = summarizedGroups(columns);
  if (typeof read === "string") return { error: read };
  if (read.length < spec.minGroups)
    return { error: `This test needs at least ${spec.minGroups} data sets holding a mean.` };
  const groups = spec.maxGroups ? read.slice(0, spec.maxGroups) : read;
  const code = spec.summaryCode?.(groups, params);
  if (code === undefined)
    return {
      error: "This test needs the values themselves: a table of summaries holds each data set's mean, SD and N.",
    };
  const lack = groups.every((g) => g.sd === 0)
    ? "Every data set's SD is 0: there is no scatter within them to compare them on."
    : spec.summaryCheck?.(groups, params);
  if (lack) return { error: lack };
  const v = await evalNamedVector(`${R_SUMMARIES}${declared(groups)}\n${code}`);
  const pairs = pairsOf(spec, groups, params);
  const d = await evalNamedVector(
    `${declared(groups)};c(${R_DESCRIBE_SUMMARIES}${pairs.map(([i, j]) => `,d_${i}_${j}=m[${i + 1}]-m[${j + 1}]`).join("")})`,
  );
  const diff = (i: number, j: number) => d[`d_${i}_${j}`] ?? null;
  const outcome = outcomeOf(spec, params, groups, columns, v, { groups: describedBy(d, groups), diff }, pairs);
  return { ...outcome, notes: `${outcome.notes ?? ""} Computed from each data set's mean, SD and N as typed.`.trim() };
}
