/// <reference types="node" />
// Checks of analyses: run on the data asked, their wizards' questions and answers.
import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { type TableData, DEFAULT_GRAPH_OPTIONS, type TableType } from "../../src/store/types";
import { newGroupedTable, writeBlock } from "../../src/views/tables/table-data";
import { readTable, setColumns } from "../../src/lib/dataset";
import { incompleteRows, missingColumn } from "../../src/stats/shared";
import { WIZARDS, TRANSFORM_WIZARD, type Answers, toggled } from "../../src/views/analyses/wizards";
import { deriveComparisons } from "../../src/views/graphs/overlays/significance-overlay";
import { headline } from "../../src/views/analyses/analysis-results-view";
import { runAnalysis } from "../../src/stats";
import type { AnalysisOutcome, AnalysisParams, LinearRegressionParams, AnovaParams } from "../../src/stats/types";
import { followTable } from "../../src/store/references";
import { addRegression } from "../../src/views/graphs/overlays/regression-overlay";
import { pairKey } from "../../src/lib/columns";
import type { GraphFigure } from "../../src/views/graphs/plot/plotly";
import { paintOf } from "../../src/views/graphs/plot/paint";
import { check, treatments, analysis } from "./shared";

check("an analysis runs on the data sets chosen, in their order", async () => {
  const column = readTable(treatments(["Control", "Drug A", "Drug B"]));
  deepStrictEqual(
    setColumns(column, ["Drug B", "Control"]).map((c) => c.name),
    ["Drug B", "Control"],
  );
  const grouped = readTable(newGroupedTable(3, 2));
  deepStrictEqual(
    setColumns(grouped, ["C", "A"]).map((c) => c.name),
    ["C:Y1", "C:Y2", "A:Y1", "A:Y2"],
  );
  const params = {
    paired: false,
    gaussian: true,
    equalVariance: true,
    ratio: false,
    tails: "two-sided",
    sets: ["Control", "Drug C"],
  };
  deepStrictEqual(
    await runAnalysis("compare-two-groups", treatments(["Control", "Drug A"]), params as AnalysisParams),
    {
      error: missingColumn("Drug C"),
    },
  );
});

check("a result's heading says whether the test itself is significant", () => {
  const row = (label: string, value: number) => ({ label, value, p: true });
  strictEqual(headline([row("P value", 0.01), row("F test P value", 0.4)]), 0.01);
  strictEqual(headline([row("P value (Fisher's exact test)", 0.2)]), 0.2);
  strictEqual(headline([row("Control — P value", 0.03)]), 0.03);
  strictEqual(headline([row("Control — P value", 0.01), row("Drug — P value", 0.3)]), null);
  strictEqual(headline([row("Group P value", 0.01), row("Row P value", 0.3)]), null);
});

check("a graph's stars compare the two groups its t test chose, with the test's own P value", () => {
  const outcome = {
    testType: "compare-two-groups",
    stats: [
      { label: "F test P value", value: 0.4, p: true },
      { label: "P value", value: 0.01, p: true },
    ],
    groups: [{ name: "Control" }, { name: "Drug B" }],
  } as unknown as AnalysisOutcome;
  deepStrictEqual(
    deriveComparisons(outcome).map((c) => [c.group1, c.group2, c.p]),
    [["Control", "Drug B", 0.01]],
  );
});

check("a matched test counts as left out only the rows holding some of its values", () => {
  const data = {
    columns: ["Title", "A", "B", "C"],
    rows: [
      [null, "1", "2", "3"],
      [null, "4", null, "6"],
      [null, "7", "8", "9"],
      [null, null, null, null],
      [null, null, null, null],
    ],
  };
  const columns = readTable(data).columns;
  strictEqual(incompleteRows(columns), 1);
});

check("an analysis whose chosen column is gone says so, whatever the test", async () => {
  const xy = treatments(["X", "Y1", "Y2"]);
  const cases: [Parameters<typeof runAnalysis>[0], object][] = [
    ["linear-regression", { y: "Gone", forceOrigin: false }],
    ["nonlinear-regression", { y: "Gone", model: "line" }],
    ["correlation", { method: "pearson", mode: "two-datasets", datasets: ["Y1", "Gone"] }],
    ["multiple-regression", { dependent: "Y1", predictors: ["X", "Gone"] }],
  ];
  for (const [type, params] of cases) {
    deepStrictEqual(await runAnalysis(type, xy, params as AnalysisParams), { error: missingColumn("Gone") }, type);
  }
});

check("a wizard asks which data sets only when there is a choice", () => {
  const ids = (type: keyof typeof WIZARDS, data: TableData, a = {}) =>
    WIZARDS[type]!.questions(a, readTable(data)).flatMap((q) => (q ? [q.id] : []));
  const three = treatments(["Control", "Drug A", "Drug B"]);
  deepStrictEqual(ids("compare-two-groups", three).slice(0, 2), ["set1", "set2"]);
  ok(!ids("compare-two-groups", treatments(["Control", "Drug A"])).includes("set1"));
  deepStrictEqual(ids("descriptive-statistics", treatments(["Control"])), []);
  deepStrictEqual(ids("descriptive-statistics", three), ["sets"]);
  const answers = {
    set1: "Drug B",
    set2: "Control",
    paired: "unpaired",
    gaussian: "yes",
    variance: "equal",
    tails: "two-sided",
  };
  deepStrictEqual(WIZARDS["compare-two-groups"]!.finish(answers, readTable(three)).params?.sets, ["Drug B", "Control"]);
  const many = WIZARDS["compare-many-groups"]!.questions({}, readTable(treatments(["A", "B", "C", "D"])))[0];
  ok(many && many.kind === "names" && many.min === 3);
  let grouped = newGroupedTable(3, 1);
  grouped = writeBlock(grouped, 0, 0, [["r1", "1", "2", "3"]], "grouped");
  deepStrictEqual(
    WIZARDS["multiple-t-tests"]!.questions({}, readTable(grouped))
      .slice(0, 2)
      .map((q) => q && q.kind === "choice" && q.options.map((o) => o.value)),
    [
      ["A", "B", "C"],
      ["A", "B", "C"],
    ],
  );
});

check("an XY table without numbers in X or Y says which, in every XY analysis", async () => {
  const table = (x: (string | null)[], y: (string | null)[]): TableData => ({
    columns: ["Title", "Time", "Y1"],
    rows: x.map((v, r) => [null, v, y[r]]),
  });
  const cases: [TableData, string][] = [
    [
      table([null, null, null], ["1", "2", "3"]),
      "“Time”, the X column, is empty. Type the X values (times, doses…) in it.",
    ],
    [
      table(["Day 1", "Day 2", null], ["1", "2", "3"]),
      "“Time”, the X column, holds text (“Day 1”). X values must be numbers.",
    ],
    [table(["1", "2", "3"], [null, null, null]), "No Y column holds numbers yet."],
  ];
  for (const [data, message] of cases) {
    for (const [type, params] of [
      ["linear-regression", undefined],
      ["nonlinear-regression", { model: "line" }],
      ["area-under-curve", undefined],
      ["correlation", undefined],
    ] as const) {
      deepStrictEqual(await runAnalysis(type, data, params as AnalysisParams | undefined), { error: message }, type);
    }
  }
});

check("comparing groups asks equal SDs, then offers the comparisons that fit and a control", () => {
  const wizard = WIZARDS["compare-many-groups"]!;
  const table = readTable({ columns: ["Title", "A", "B", "C"], rows: [["", "1", "2", "3"]] });
  const asked = (a: Record<string, string>) => wizard.questions(a, table).flatMap((q) => (q ? [q] : []));
  const offered = (a: Record<string, string>) => {
    const q = asked(a).find((q) => q.id === "posthoc");
    return q?.kind === "choice" ? q.options.map((o) => o.value) : [];
  };
  const unpaired = { paired: "unpaired", gaussian: "yes" };
  const pairwise = ["bonferroni", "sidak", "holm-sidak", "fisher"];
  deepStrictEqual(offered({ ...unpaired, equalSd: "yes" }), ["none", "tukey", "dunnett", ...pairwise]);
  deepStrictEqual(offered({ ...unpaired, equalSd: "no" }), ["none", "games-howell", "t3"]);
  deepStrictEqual(offered({ paired: "paired", gaussian: "yes" }), ["none", "tukey", ...pairwise]);
  // Subjects missing values: a mixed-effects model is asked (sphericity then assumed, not asked).
  const gapped = readTable({
    columns: ["Title", "A", "B", "C"],
    rows: [
      ["", "1", "2", "3"],
      ["", "2", null, "4"],
    ],
  });
  const paired = { paired: "paired", gaussian: "yes" };
  const ids = (t: typeof table, a: Answers) => wizard.questions(a, t).flatMap((q) => (q ? [q.id] : []));
  ok(!ids(table, paired).includes("mixed") && ids(table, paired).includes("sphericity"));
  ok(ids(gapped, paired).includes("mixed") && !ids(gapped, paired).includes("sphericity"));
  ok(ids(gapped, { ...paired, mixed: "no" }).includes("sphericity"));
  deepStrictEqual(wizard.finish({ ...paired, mixed: "yes", posthoc: "none" }, gapped).params, {
    posthoc: "none",
    mixed: true,
  });
  // Geometric means are asked of an unpaired ANOVA alone, and kept only from it.
  ok(asked(unpaired).some((q) => q.id === "lognormal"));
  ok(!asked({ paired: "paired", gaussian: "yes" }).some((q) => q.id === "lognormal"));
  strictEqual(
    (wizard.finish({ ...unpaired, lognormal: "yes", equalSd: "yes", posthoc: "none" }, table).params as AnovaParams)
      .lognormal,
    true,
  );
  strictEqual(
    (
      wizard.finish({ paired: "paired", gaussian: "yes", lognormal: "yes", posthoc: "none" }, table)
        .params as AnovaParams
    ).lognormal,
    undefined,
  );
  // A correction of chosen pairs asks which (all ticked), and keeps the ticked ones by key.
  const pairsQ = asked({ ...unpaired, equalSd: "yes", posthoc: "sidak" }).find((q) => q.id === "compared");
  deepStrictEqual(pairsQ?.kind === "names" ? pairsQ.options : [], ["A vs. B", "A vs. C", "B vs. C"]);
  deepStrictEqual(
    wizard.finish({ ...unpaired, equalSd: "yes", posthoc: "sidak", compared: ["A vs. C"] } as Answers, table).params,
    { posthoc: "sidak", equalSd: true, compared: [pairKey("A", "C")] },
  );
  deepStrictEqual(
    wizard.finish(
      { ...unpaired, equalSd: "yes", posthoc: "sidak", compared: ["A vs. B", "A vs. C", "B vs. C"] } as Answers,
      table,
    ).params,
    { posthoc: "sidak", equalSd: true },
  );
  ok(!asked({ paired: "paired", gaussian: "yes" }).some((q) => q.id === "equalSd"));
  ok(asked({ paired: "paired", gaussian: "yes" }).some((q) => q.id === "sphericity"));
  ok(!asked({ ...unpaired }).some((q) => q.id === "sphericity"));
  deepStrictEqual(wizard.finish({ paired: "paired", gaussian: "yes", sphericity: "no", posthoc: "tukey" }, table), {
    type: "rm-anova",
    params: { posthoc: "tukey", sphericity: false },
  });
  ok(asked({ ...unpaired, equalSd: "yes", posthoc: "dunnett" }).some((q) => q.id === "control"));
  deepStrictEqual(wizard.finish({ ...unpaired, equalSd: "yes", posthoc: "dunnett", control: "B" }, table), {
    type: "anova",
    params: { posthoc: "dunnett", equalSd: true, control: "B" },
  });
  deepStrictEqual(wizard.finish({ ...unpaired, equalSd: "no", posthoc: "t3", control: "B" }, table).params, {
    posthoc: "t3",
    equalSd: false,
  });
});

check("a two-way ANOVA of one value per cell asks nothing and runs the ordinary one", () => {
  const wizard = WIZARDS["two-way-anova"]!;
  const single = readTable({
    columns: ["Title", "A:Y1", "A:Y2", "B:Y1", "B:Y2"],
    rows: [["a", "1", null, "2", null]],
    groups: 2,
    replicates: 2,
  });
  deepStrictEqual(wizard.questions({}, single).filter(Boolean), []);
  deepStrictEqual(wizard.finish({}, single).params, { design: "ordinary", posthoc: "none", posthocTarget: "groups" });
  const replicated = readTable({
    columns: ["Title", "A:Y1", "A:Y2", "B:Y1", "B:Y2"],
    rows: [["a", "1", "3", "2", null]],
    groups: 2,
    replicates: 2,
  });
  ok(wizard.questions({}, replicated).some((q) => q && q.id === "design"));
  // Repeated measures ask about sphericity; not assuming it is what new analyses take.
  ok(wizard.questions({ design: "repeated-measures" }, replicated).some((q) => q && q.id === "sphericity"));
  ok(!wizard.questions({ design: "ordinary" }, replicated).some((q) => q && q.id === "sphericity"));
  deepStrictEqual(wizard.finish({ design: "repeated-measures", sphericity: "no" }, replicated).params, {
    design: "repeated-measures",
    posthoc: "none",
    posthocTarget: "groups",
    sphericity: false,
  });
  // Dunnett and Games-Howell follow the ordinary design alone; Dunnett asks its control,
  // a group or a row.
  const methods = (design: string) => {
    const q = wizard.questions({ design }, replicated).find((q) => q && q.id === "posthoc");
    return q && q.kind === "choice" ? q.options.map((o) => o.value) : [];
  };
  ok(methods("ordinary").includes("dunnett") && methods("ordinary").includes("games-howell"));
  ok(!methods("repeated-measures").includes("dunnett") && !methods("repeated-measures").includes("games-howell"));
  const control = (posthocTarget: string) => {
    const q = wizard
      .questions({ design: "ordinary", posthoc: "dunnett", posthocTarget }, replicated)
      .find((q) => q && q.id === "control");
    return q && q.kind === "choice" ? q.options.map((o) => o.value) : [];
  };
  deepStrictEqual(control("groups"), ["A", "B"]);
  deepStrictEqual(control("rows"), ["a"]);
  deepStrictEqual(
    wizard.finish({ design: "ordinary", posthoc: "dunnett", posthocTarget: "rows", control: "a" }, replicated).params,
    { design: "ordinary", posthoc: "dunnett", posthocTarget: "rows", control: "a" },
  );
});

check("fitting a curve asks its kind, then its model, then what to compare", () => {
  const wizard = WIZARDS["nonlinear-regression"]!;
  const table = readTable({ columns: ["Title", "X", "A", "B"], rows: [["", "1", "2", "3"]] });
  const asked = (a: Answers) => wizard.questions(a, table).flatMap((q) => (q ? [q] : []));
  const options = (a: Answers, id: string) => {
    const q = asked(a).find((q) => q.id === id);
    return q?.kind === "choice" ? q.options.map((o) => o.value) : [];
  };
  ok(options({ kind: "dose" }, "model").includes("asymmetric-5pl-logx"));
  ok(!options({ kind: "other" }, "model").includes("sigmoidal-4pl-logx"));
  deepStrictEqual(options({ ys: ["A"], kind: "dose" }, "compareWith"), ["none", "B"]);
  ok(!asked({ ys: ["A"], kind: "other" }).some((q) => q.id === "compareWith"));
  ok(!asked({ ys: ["A"], kind: "dose", compareWith: "none" }).some((q) => q.id === "compare"));
  // Several data sets are each fitted: none is compared.
  ok(!asked({ ys: ["A", "B"], kind: "dose" }).some((q) => q.id === "compareWith"));
  deepStrictEqual(wizard.finish({ ys: ["A", "B"], kind: "dose", model: "sigmoidal-4pl-logx" }, table).params, {
    ys: ["A", "B"],
    model: "sigmoidal-4pl-logx",
  });
  deepStrictEqual(
    wizard.finish({ ys: ["A"], kind: "dose", model: "inhibitor-3pl-logx", compareWith: "B", compare: "ec50" }, table),
    {
      type: "nonlinear-regression",
      params: { y: "A", model: "inhibitor-3pl-logx", compareWith: "B", compare: "ec50" },
    },
  );
  // Outliers are looked for in a curve fitted on its own, not in two compared.
  ok(asked({ ys: ["A"], kind: "other" }).some((q) => q.id === "rout"));
  ok(!asked({ ys: ["A"], kind: "dose", compareWith: "B" }).some((q) => q.id === "rout"));
  ok(asked({ ys: ["A"], kind: "dose", compareWith: "none" }).some((q) => q.id === "rout"));
  deepStrictEqual(wizard.finish({ ys: ["A"], kind: "other", model: "line", rout: "yes" }, table).params, {
    y: "A",
    model: "line",
    rout: true,
  });
  deepStrictEqual(wizard.finish({ ys: ["A"], kind: "other", model: "line", compareWith: "B" }, table).params, {
    y: "A",
    model: "line",
  });
  // Another effective concentration, of a dose-response curve fitted on its own (an IC of an inhibitor's).
  deepStrictEqual(options({ ys: ["A"], kind: "dose", model: "inhibitor-3pl-logx", compareWith: "none" }, "ecx"), [
    "none",
    "10",
    "20",
    "80",
    "90",
  ]);
  ok(!asked({ ys: ["A"], kind: "other" }).some((q) => q.id === "ecx"));
  ok(!asked({ ys: ["A"], kind: "dose", compareWith: "B" }).some((q) => q.id === "ecx"));
  deepStrictEqual(
    wizard.finish({ ys: ["A"], kind: "dose", model: "sigmoidal-4pl-logx", compareWith: "none", ecx: "80" }, table)
      .params,
    { y: "A", model: "sigmoidal-4pl-logx", ecx: 80 },
  );
});

check("data sets ticked again keep the table's order", () => {
  const options = ["A", "B", "C"];
  deepStrictEqual(toggled(options, ["A", "C"], "B", true), ["A", "B", "C"]);
  deepStrictEqual(toggled(options, ["A", "B", "C"], "A", false), ["B", "C"]);
});

check("a linear regression takes two variables of a Multiple Variables table", async () => {
  const data: TableData = {
    columns: ["Title", "Age", "Height", "Weight"],
    rows: [[null, "1", "2", "9"], [null, "2", "4", "7"], [null, "3", "5", "6"], [null, "4", "9", "1"]], // prettier-ignore
  };
  const wizard = WIZARDS["linear-regression"]!;
  const ids = (a: Answers, type?: TableType) =>
    wizard.questions(a, readTable(data), type).flatMap((q) => (q ? [q.id] : []));
  deepStrictEqual(ids({}), ["ys", "origin"]);
  deepStrictEqual(ids({ x: "Height" }, "multiple"), ["x", "y", "origin"]);
  const params = wizard.finish({ x: "Height", y: "Weight", origin: "no" }, readTable(data), "multiple").params!;
  deepStrictEqual(params, { x: "Height", y: "Weight", forceOrigin: false });
  deepStrictEqual(await runAnalysis("linear-regression", data, { ...params, x: "Gone" } as AnalysisParams), {
    error: missingColumn("Gone"),
  });
  const node = { ...analysis, analysisParams: params };
  deepStrictEqual(followTable(node, { renamed: { Height: "Size" } }, []).analysisParams, { ...params, x: "Size" });
  // Its line is drawn on the scatter of its two variables only.
  const { columns } = readTable(data);
  const drawn = (x: number, y: number) => {
    const fig: GraphFigure = { data: [], layout: {} };
    const options = { ...DEFAULT_GRAPH_OPTIONS, regShowLine: true, regShowBand: false };
    addRegression(fig, [columns[x], columns[y]], options, params as LinearRegressionParams, paintOf(options, 1));
    return fig.data.length;
  };
  strictEqual(drawn(1, 2), 1);
  strictEqual(drawn(0, 2), 0);
  strictEqual(drawn(1, 0), 0);
  // An XY table's data sets regressed together: a line each, in its color, a note line each.
  const xy = readTable({ columns: ["Title", "X", "A", "B"], rows: [[null, "1", "2", "9"], [null, "2", "4", "7"], [null, "3", "5", "6"]] }); // prettier-ignore
  const fig: GraphFigure = { data: [], layout: {} };
  const options = { ...DEFAULT_GRAPH_OPTIONS, regShowLine: true, regShowBand: false, regShowEquation: true };
  const paint = paintOf(options, 2);
  addRegression(fig, xy.columns, options, { ys: ["A", "B"], forceOrigin: false }, paint);
  deepStrictEqual(
    (fig.data as { line: { color: string } }[]).map((t) => t.line.color),
    [paint.color("A", 0), paint.color("B", 1)],
  );
  const note = (fig.layout.annotations as { text: string }[])[0].text;
  ok(note.startsWith("A: Y = ") && note.includes("<br>B: Y = "));
});

check("a two-group test keeps only the answers to the questions it asked", () => {
  const table = readTable(treatments(["A", "B"]));
  const finish = (a: Answers) => WIZARDS["compare-two-groups"]!.finish({ tails: "two-sided", ...a }, table).params;
  const unpaired = { paired: false, gaussian: true, equalVariance: true, ratio: false, tails: "two-sided" };
  // "ratio" answered while paired, then Back to unpaired: not a ratio test, nor a lognormal one.
  deepStrictEqual(finish({ paired: "unpaired", gaussian: "yes", ratio: "ratio" }), unpaired);
  deepStrictEqual(finish({ paired: "unpaired", gaussian: "yes", lognormal: "yes" }), { ...unpaired, lognormal: true });
  deepStrictEqual(finish({ paired: "paired", gaussian: "yes", lognormal: "yes", ratio: "ratio" }), {
    ...unpaired,
    paired: true,
    ratio: true,
  });
  deepStrictEqual(finish({ paired: "unpaired", gaussian: "no", lognormal: "yes" }), { ...unpaired, gaussian: false });
});

check("a contingency table's test is asked on a 2 × 2 and on 2 columns of 3 rows or more", () => {
  const wizard = WIZARDS["chi-square"]!;
  const shaped = (rows: number, cols: number) =>
    readTable({
      columns: ["Title", ...Array.from({ length: cols }, (_, c) => `C${c}`)],
      rows: Array.from({ length: rows }, (_, r) => [`R${r}`, ...Array.from({ length: cols }, () => "3")]),
    });
  const tests = (rows: number, cols: number) =>
    wizard
      .questions({}, shaped(rows, cols))
      .flatMap((q) => (q && q.kind === "choice" ? q.options.map((o) => o.value) : []));
  deepStrictEqual(tests(2, 2), ["fisher", "yates", "chi-square"]);
  deepStrictEqual(tests(4, 2), ["chi-square", "trend"]);
  deepStrictEqual(tests(3, 3), []);
  deepStrictEqual(wizard.finish({ test: "trend" }, shaped(4, 2)), { type: "chi-square", params: { test: "trend" } });
});

check("Transform or Normalize asks how, then a percent's control (never X) or a z-score's span", () => {
  const xy = readTable({ columns: ["Title", "X", "A", "B"], rows: [[null, "1", "2", "3"]] });
  const asked = (a: Answers) => TRANSFORM_WIZARD.questions(a, xy, "xy").filter(Boolean);
  deepStrictEqual(asked({}).length, 1);
  const control = asked({ kind: "percent-of-control" })[1];
  deepStrictEqual(control && control.kind === "choice" && control.options.map((o) => o.value), ["A", "B"]);
  deepStrictEqual(TRANSFORM_WIZARD.finish({ kind: "percent-of-control", control: "B" }), {
    kind: "percent-of-control",
    control: "B",
  });
  deepStrictEqual(TRANSFORM_WIZARD.finish({ kind: "z-score", within: "row" }), { kind: "z-score", within: "row" });
  deepStrictEqual(TRANSFORM_WIZARD.finish({ kind: "ln", control: "B" }), { kind: "ln" });
});
