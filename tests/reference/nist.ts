/// <reference types="node" />
// NIST's certified datasets (tests/nist/): every one a Helix analysis fits gives the
// certified values.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runAnalysis } from "../../src/stats";
import type { AnalysisParams } from "../../src/stats/types";
import { tCrit95 } from "../../src/lib/student-t";
import { table } from "./tables";
import { statOf } from "./shared";

/** A file of NIST's Statistical Reference Datasets (tests/nist/, public domain): its data
 *  (the lines its header names) and its certified values, read as NIST prints them, never
 *  copied by hand: `value` the last number on the line holding `label`, `params` each
 *  parameter's estimate and standard deviation (B0…, b1…). */
function nistFile(name: string) {
  const lines = readFileSync(fileURLToPath(new URL(`../nist/${name}.dat`, import.meta.url)), "utf8").split(/\r?\n/);
  const [, from, to] = lines.join("\n").match(/Data\s*:?\s*\(?\s*lines\s+(\d+)\s+to\s+(\d+)/)!;
  const header = lines.slice(0, Number(from) - 1);
  const numbers = (line: string) => (line.match(/-?\d[\d.]*(E[+-]?\d+)?/gi) ?? []).map(Number);
  return {
    data: lines.slice(Number(from) - 1, Number(to)).map((l) => l.trim().split(/\s+/)),
    value: (label: RegExp) => numbers(header.find((l) => label.test(l))!).at(-1)!,
    params: () =>
      Object.fromEntries(
        header.flatMap((l) => {
          const [, key] = l.match(/^\s*([Bb]\d+)\b/) ?? [];
          return key ? [[key.toUpperCase(), numbers(l.slice(l.indexOf(key) + key.length)).slice(-2)]] : [];
        }),
      ) as Record<string, number[]>,
  };
}

/** NIST's certified values against Helix's results, every dataset of the StRD a Helix
 *  analysis can fit: the mean and SD (all 9 univariate sets), one-way ANOVA (all 11), linear
 *  regression (Norris; NoInt1 and 2 through the origin), polynomials (Pontius; Filip and
 *  Wampler 1 to 5 as multiple regressions on X's powers), multiple regression (Longley),
 *  and the nonlinear models Helix has (Misra1d: hyperbola and Michaelis-Menten; Rat42:
 *  logistic growth; MGH17: two-phase decay). To 9 significant digits, but 6 for a nonlinear
 *  fit (its convergence stops earlier) and as many as the data allow on the hardest sets,
 *  said where they are. */
export async function nistDisagreements(): Promise<string[]> {
  const out: string[] = [];
  const near = (what: string, got: number | null | undefined, certified: number, digits = 9) => {
    const off = certified === 0 ? Math.abs(got ?? NaN) : Math.abs((got ?? NaN) - certified) / Math.abs(certified);
    if (!(off <= 10 ** -digits)) out.push(`NIST ${what}: Helix ${got}, certified ${certified}`);
  };
  const coef = (r: Awaited<ReturnType<typeof runAnalysis>>, term: string) =>
    "error" in r ? undefined : r.coefficients?.find((c) => c.term === term);
  const xyOf = (rows: string[][]) =>
    table(
      ["Title", "X", "Y"],
      rows.map(([y, x]) => ["", x, y]),
    );

  // Where NIST's values (1000000000000.4…) can't be held exactly by a double, which every
  // program computes with, the certified value is met to as many digits as the data as
  // stored allow, and Helix must give the stored values' own result to 9: worked out with
  // exact fractions (Python's, 2026-11-24).
  const stored = (what: string, got: number | null | undefined, exact: number) =>
    near(`${what} (stored values)`, got, exact);

  // The mean and SD. NumAcc4's values are alike in their first 8 digits (10000000.2).
  for (const name of ["PiDigits", "Lottery", "Lew", "Mavro", "Michelso", "NumAcc1", "NumAcc2", "NumAcc3", "NumAcc4"]) {
    const f = nistFile(name);
    const desc = await runAnalysis(
      "descriptive-statistics",
      table(
        ["Title", "Y"],
        f.data.map(([v]) => ["", v]),
      ),
    );
    const g = "error" in desc ? undefined : desc.groups[0];
    near(`${name} mean`, g?.mean, f.value(/Sample Mean/));
    near(`${name} SD`, g?.sd, f.value(/Sample Standard Deviation/), name === "NumAcc4" ? 8 : 9);
  }
  const numAcc4 = await runAnalysis(
    "descriptive-statistics",
    table(
      ["Title", "Y"],
      nistFile("NumAcc4").data.map(([v]) => ["", v]),
    ),
  );
  stored("NumAcc4 SD", "error" in numAcc4 ? null : numAcc4.groups[0].sd, 0.10000000055879354);

  // One-way ANOVA, each group a column. SmLs07 to 09 hold values alike in their first 13
  // digits: a double holds each to within 0.00005, on differences of 0.1, so 4 digits of
  // the certified F are all the data as stored allow; their own F, to 9.
  const storedF: Record<string, [number, number]> = {
    SmLs07: [21.00081188781877, 0.4827682743479894],
    SmLs08: [201.01300409594845, 0.4718471083353959],
    SmLs09: [2001.1349262209505, 0.47072957244381347],
  };
  for (const name of ["SiRstv", "AtmWtAg", ...Array.from({ length: 9 }, (_, i) => `SmLs0${i + 1}`)]) {
    const f = nistFile(name);
    const byGroup = new Map<string, string[]>();
    for (const [g, v] of f.data) byGroup.set(g, [...(byGroup.get(g) ?? []), v]);
    const groups = [...byGroup.values()];
    const height = Math.max(...groups.map((g) => g.length));
    const data = table(
      ["Title", ...[...byGroup.keys()].map((g) => `G${g}`)],
      Array.from({ length: height }, (_, r) => ["", ...groups.map((g) => g[r] ?? "")]),
    );
    const digits = /SmLs0[789]/.test(name) ? 4 : 9;
    const [F, r2] = [f.value(/Between/), f.value(/R-Squared/)];
    if (groups.length === 2) {
      // Two groups: Student's t test, whose t² is the ANOVA's F.
      const t = await runAnalysis("compare-two-groups", data, {
        paired: false,
        gaussian: true,
        equalVariance: true,
        tails: "two-sided",
      } as AnalysisParams);
      near(`${name} t² (F)`, (statOf(t, "t") ?? NaN) ** 2, F, digits);
      near(`${name} R²`, statOf(t, "R squared"), r2, digits);
      continue;
    }
    const anova = await runAnalysis("anova", data, { posthoc: "none", equalSd: true });
    near(`${name} F`, statOf(anova, "F"), F, digits);
    near(`${name} R²`, statOf(anova, "R squared (eta squared)"), r2, digits);
    if (storedF[name]) {
      stored(`${name} F`, statOf(anova, "F"), storedF[name][0]);
      stored(`${name} R²`, statOf(anova, "R squared (eta squared)"), storedF[name][1]);
    }
  }

  // Norris: a line; each coefficient's SD from its 95% CI (t × SE).
  const ciHalf = (r: Awaited<ReturnType<typeof runAnalysis>>, what: string, df: number) =>
    ((statOf(r, `${what} 95% CI upper`) ?? NaN) - (statOf(r, `${what} 95% CI lower`) ?? NaN)) / 2 / tCrit95(df);
  const norris = nistFile("Norris");
  const line = await runAnalysis("linear-regression", xyOf(norris.data), { forceOrigin: false });
  const { B0, B1 } = norris.params();
  near("Norris slope", statOf(line, "Slope"), B1[0]);
  near("Norris intercept", statOf(line, "Y-intercept"), B0[0]);
  near("Norris R²", statOf(line, "R squared"), norris.value(/R-Squared/));
  near("Norris slope SD", ciHalf(line, "Slope", norris.data.length - 2), B1[1], 6);
  near("Norris intercept SD", ciHalf(line, "Intercept", norris.data.length - 2), B0[1], 6);
  // The same with Y 1000000000000 higher: the slope the stored values give.
  const high = await runAnalysis(
    "linear-regression",
    xyOf(norris.data.map(([y, x]) => [String(Number(y) + 1e12), x])),
    { forceOrigin: false },
  );
  stored("Norris slope, Y + 10¹²", statOf(high, "Slope"), 1.00211683280615);
  // NoInt1 and 2: a line through the origin, whose R² is NIST's (and R's) uncentered one.
  for (const name of ["NoInt1", "NoInt2"]) {
    const f = nistFile(name);
    const r = await runAnalysis("linear-regression", xyOf(f.data), { forceOrigin: true });
    near(`${name} slope`, statOf(r, "Slope"), f.params().B1[0]);
    near(`${name} slope SD`, ciHalf(r, "Slope", f.data.length - 1), f.params().B1[1], 6);
    near(`${name} R²`, statOf(r, "R squared"), f.value(/R-Squared/));
  }

  // Pontius: a quadratic.
  const pontius = nistFile("Pontius");
  const quadratic = await runAnalysis("nonlinear-regression", xyOf(pontius.data), { model: "quadratic" });
  for (const [term, [est, sd]] of Object.entries(pontius.params())) {
    near(`Pontius ${term}`, coef(quadratic, term)?.estimate, est);
    near(`Pontius ${term} SD`, coef(quadratic, term)?.stdError, sd);
  }

  // Polynomials as multiple regressions on X's powers (X1 = X, X2 = X², …): Wampler 1 to 5,
  // degree 5 (Wampler1 fits exactly, its SDs 0; Wampler3 to 8 digits, its intercept 1 taken
  // back from X's means among Ys up to 7700000; Wampler4 and 5, under much scatter, to the 7
  // and 5 R's lm finds too, X centered or not), and Filip, degree 10, so ill-conditioned that
  // many programs fail: Helix must give NIST's values or refuse, never others.
  for (const [name, degree, digits] of [
    ["Wampler1", 5, 9],
    ["Wampler2", 5, 9],
    ["Wampler3", 5, 8],
    ["Wampler4", 5, 7],
    ["Wampler5", 5, 5],
    ["Filip", 10, 7],
  ] as const) {
    const f = nistFile(name);
    const powers = Array.from({ length: degree }, (_, k) => `X${k + 1}`);
    const r = await runAnalysis(
      "multiple-regression",
      table(
        ["Title", "Y", ...powers],
        f.data.map(([y, x]) => ["", y, ...powers.map((_, k) => String(Number(x) ** (k + 1)))]),
      ),
      { dependent: "Y", predictors: powers },
    );
    if ("error" in r) {
      if (name !== "Filip") out.push(`NIST ${name}: Helix refused it (${r.error})`);
      continue;
    }
    for (const [term, [est, sd]] of Object.entries(f.params())) {
      const c = coef(r, term === "B0" ? "Intercept" : `X${term.slice(1)}`);
      near(`${name} ${term}`, c?.estimate, est, digits);
      near(`${name} ${term} SD`, c?.stdError, sd, digits - 3);
    }
    near(`${name} R²`, statOf(r, "R squared"), f.value(/R-Squared/), digits);
  }

  // Longley: six predictors, much alike.
  const longley = nistFile("Longley");
  const names = ["y", "x1", "x2", "x3", "x4", "x5", "x6"];
  const multi = await runAnalysis(
    "multiple-regression",
    table(
      ["Title", ...names],
      longley.data.map((r) => ["", ...r]),
    ),
    { dependent: "y", predictors: names.slice(1) },
  );
  ["Intercept", ...names.slice(1)].forEach((term, i) => {
    const [est, sd] = longley.params()[`B${i}`];
    near(`Longley ${term}`, coef(multi, term)?.estimate, est);
    near(`Longley ${term} SD`, coef(multi, term)?.stdError, sd);
  });
  near("Longley R²", statOf(multi, "R squared"), longley.value(/R-Squared/));

  // Nonlinear models, as Helix writes them:
  // Misra1d, y = b1·b2·x / (1 + b2·x): the hyperbola and Michaelis-Menten, Bmax = Vmax = b1,
  // Kd = Km = 1 / b2 (its SD by the delta method, 5 digits).
  const misra = nistFile("Misra1d");
  const { B1: m1, B2: m2 } = misra.params();
  for (const [model, top, half] of [
    ["hyperbola", "Bmax", "Kd"],
    ["michaelis-menten", "Vmax", "Km"],
  ] as const) {
    const r = await runAnalysis("nonlinear-regression", xyOf(misra.data), { model });
    near(`Misra1d ${top} (b1)`, coef(r, top)?.estimate, m1[0], 6);
    near(`Misra1d ${top} SD`, coef(r, top)?.stdError, m1[1], 6);
    near(`Misra1d 1 / ${half} (b2)`, 1 / (coef(r, half)?.estimate ?? NaN), m2[0], 6);
    near(`Misra1d ${half} SD`, coef(r, half)?.stdError, m2[1] / m2[0] ** 2, 5);
  }
  // Rat42, y = b1 / (1 + exp(b2 − b3·x)): logistic growth, YM = b1, K = b3, and
  // Y0 = b1 / (1 + exp(b2)).
  const rat = nistFile("Rat42");
  const { B1: r1, B2: r2, B3: r3 } = rat.params();
  const logistic = await runAnalysis("nonlinear-regression", xyOf(rat.data), { model: "logistic-growth" });
  near("Rat42 YM (b1)", coef(logistic, "YM")?.estimate, r1[0], 6);
  near("Rat42 YM SD", coef(logistic, "YM")?.stdError, r1[1], 6);
  near("Rat42 K (b3)", coef(logistic, "K")?.estimate, r3[0], 6);
  near("Rat42 K SD", coef(logistic, "K")?.stdError, r3[1], 6);
  near("Rat42 Y0", coef(logistic, "Y0")?.estimate, r1[0] / (1 + Math.exp(r2[0])), 6);
  // MGH17, y = b1 + b2·exp(−b4·x) + b3·exp(−b5·x), hard for good algorithms: two-phase
  // decay, Plateau = b1, KFast = b5, KSlow = b4, Y0 = b1 + b2 + b3, the fast phase b3 of
  // the fall Y0 − Plateau.
  const mgh = nistFile("MGH17");
  const { B1: g1, B2: g2, B3: g3, B4: g4, B5: g5 } = mgh.params();
  const decay = await runAnalysis("nonlinear-regression", xyOf(mgh.data), { model: "two-phase-decay" });
  // Its curve rises before it falls (b3 < 0), no decay's shape: Helix may say it can't fit
  // it, never fit it wrong.
  if ("error" in decay) return out;
  near("MGH17 Plateau (b1)", coef(decay, "Plateau")?.estimate, g1[0], 6);
  near("MGH17 Plateau SD", coef(decay, "Plateau")?.stdError, g1[1], 5);
  near("MGH17 KFast (b5)", coef(decay, "KFast")?.estimate, g5[0], 6);
  near("MGH17 KFast SD", coef(decay, "KFast")?.stdError, g5[1], 5);
  near("MGH17 KSlow (b4)", coef(decay, "KSlow")?.estimate, g4[0], 6);
  near("MGH17 KSlow SD", coef(decay, "KSlow")?.stdError, g4[1], 5);
  near("MGH17 Y0", coef(decay, "Y0")?.estimate, g1[0] + g2[0] + g3[0], 6);
  near("MGH17 PercentFast", coef(decay, "PercentFast")?.estimate, (100 * g3[0]) / (g2[0] + g3[0]), 6);
  return out;
}
