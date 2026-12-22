/// <reference types="node" />
// The sample project: HLX-101, a made-up compound against pancreatic cancer, told in twelve
// tables as a paper tells it (cells; mice, omics, patients, each a folder), each drawn in several graphs
// sized as a paper's panels, then laid out in two figures. Every graph takes Okabe-Ito's
// colors (the heatmap, a gradient, Viridis), each arm the same color throughout; every bar
// shows its points. Realistic data from a fixed seed. A showcase, not the test base: every
// variant of every test is checked by the reference tests. `npm run sample` writes it to
// `samples/Helix Sample.hlx`; `npm test` checks that every analysis in it runs, every graph
// draws and every star it shows is a comparison of its analysis.
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { serializeProjectFile, type ProjectFilePayload } from "../src/store/project-file";
import {
  TAG_COLORS,
  type Drawing,
  type Figure,
  type GraphOptions,
  type GraphType,
  type ProjectNode,
  type TableData,
  type TableFolder,
  type TableType,
  type TagColor,
} from "../src/store/types";
import { newGraphOptions } from "../src/views/graphs";
import { pairKey } from "../src/lib/columns";
import type { AnalysisParams, AnalysisType } from "../src/stats/types";

// ── Reproducible random data ─────────────────────────────────────────────

/** Uniform in [0, 1) (mulberry32) from `seed`, the same numbers on every run. */
function generator(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const random = generator(20261207);
/** Normal with mean `m` and standard deviation `sd` (Box-Muller). */
const normal = (m = 0, sd = 1) => m + sd * Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
const fixed = (v: number, digits = 2) => v.toFixed(digits);
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

// ── Project building ─────────────────────────────────────────────────────

const nodes: Record<string, ProjectNode> = {};
const rootOrder: string[] = [];
const childOrder: Record<string, string[]> = {};

function table(id: string, name: string, tableType: TableType, data: TableData, notes: string) {
  nodes[id] = { id, type: "table", name, parentId: null, tableType, data, notes };
  rootOrder.push(id);
  childOrder[id] = [];
}
function analysis(table: string, id: string, name: string, type: AnalysisType, params?: AnalysisParams) {
  nodes[id] = { id, type: "analysis", name, parentId: table, analysisType: type, analysisParams: params };
  childOrder[table].push(id);
}
/** A graph of `table`, `width` × `height` px as a paper's panel (Okabe-Ito, a new graph's). */
function graph(
  table: string,
  id: string,
  name: string,
  graphType: GraphType,
  [width, height]: [number, number],
  options: Partial<GraphOptions> = {},
) {
  nodes[id] = {
    id,
    type: "graph",
    name,
    parentId: table,
    graphType,
    graphOptions: { ...newGraphOptions(graphType), width, height, ...options },
  };
  childOrder[table].push(id);
}
function figure(id: string, name: string, content: Figure, notes: string) {
  nodes[id] = { id, type: "figure", name, parentId: null, figure: content, notes };
  rootOrder.push(id);
}
/** An item's note, as typed in its right panel. */
const note = (id: string, notes: string) => void (nodes[id].notes = notes);
/** An item's tags, in the Finder's order (as a file keeps them). */
const tag = (id: string, ...tags: TagColor[]) =>
  void (nodes[id].tags = (Object.keys(TAG_COLORS) as TagColor[]).filter((c) => tags.includes(c)));
/** Rows from columns of values (`null` = empty cell), with optional row titles. */
function rows(columns: (string | null)[][], titles: (string | null)[] = []): (string | null)[][] {
  const height = Math.max(...columns.map((c) => c.length));
  return range(height).map((r) => [titles[r] ?? null, ...columns.map((c) => c[r] ?? null)]);
}
/** A grouped table: `values[g][r][k]` is replicate k of group g at row r. */
function groupedData(groups: string[], titles: string[], values: string[][][]): TableData {
  const replicates = values[0][0].length;
  const columns = ["Title", ...groups.flatMap((g) => range(replicates).map((k) => `${g}:Y${k + 1}`))];
  const body = titles.map((title, r) => [title, ...groups.flatMap((_, g) => values[g][r])]);
  return { columns, rows: body, groups: groups.length, replicates };
}

// The treatment arms, in this order in every table, so each takes the same Okabe-Ito color
// everywhere (its place's): black for the vehicle, orange for HLX-101, sky blue for
// gemcitabine, bluish green for both. A table holding some of them names theirs (`arms`).
const VEHICLE = "Vehicle";
const DRUG = "HLX-101";
const GEM = "Gemcitabine";
const COMBO = "HLX-101 + Gem";
const ARMS = [VEHICLE, DRUG, GEM, COMBO];
const OKABE_ITO = ["#000000", "#E69F00", "#56B4E9", "#009E73", "#F0E442", "#0072B2", "#D55E00", "#CC79A7"];
/** The arms' own colors, for a graph whose series aren't all four in their order. */
const arms = (...names: string[]) => ({
  series: Object.fromEntries(names.map((n) => [n, { color: OKABE_ITO[ARMS.indexOf(n)] }])),
});
/** Bars half-opaque under points a little larger than a new graph's, to read at a glance. */
const BARS = { fill: 0.5, pointSize: 7, error: "sem" as const };
/** A text drawn by hand. */
const text = (x0: number, y0: number, words: string, fontSize?: number): Drawing => ({
  kind: "text",
  x0,
  y0,
  text: words,
  width: 1.5,
  dash: "solid",
  ...(fontSize && { fontSize }),
});

// ── Cells ────────────────────────────────────────────────────────────────

{
  const logDose = range(11).map((i) => -9 + i * 0.5);
  // Viability falls from 100% to a floor as the dose rises; three wells at each dose.
  const curve = (ic50: number, hill: number, floor: number) => (x: number) =>
    floor + (100 - floor) / (1 + 10 ** ((x - ic50) * hill));
  const wells = (at: (x: number) => number) => range(3).map(() => logDose.map((x) => fixed(at(x) + normal(0, 3), 1)));
  table(
    "t-viab",
    "Cell viability (%)",
    "xy",
    {
      columns: ["Title", "log[drug] (M)", ...[DRUG, GEM].flatMap((drug) => range(3).map((k) => `${drug}:Y${k + 1}`))],
      rows: rows([logDose.map((x) => fixed(x, 1)), ...wells(curve(-6.8, 1.1, 4)), ...wells(curve(-5.6, 0.9, 15))]),
      groups: 2,
      replicates: 3,
    },
    "MIA PaCa-2 cells, 72 h with each drug; viability by CellTiter-Glo, as a percent of untreated wells. Three wells per dose.",
  );
  analysis("t-viab", "a-viab", "Dose-response (IC50)", "nonlinear-regression", {
    ys: [DRUG, GEM],
    model: "sigmoidal-4pl-logx",
  });
  graph("t-viab", "g-viab", "Dose-response curves", "xy-scatter", [330, 300], {
    regAnalysisId: "a-viab",
    regShowEquation: false, // the IC50s are in the analysis; the panel stays clear
    error: "sd",
    pointSize: 7,
    xLabel: "log[drug] (M)",
    yLabel: "Viability (%)",
    ...arms(DRUG, GEM),
    legend: { x: 0.03, y: 0.03 }, // bottom left, where no well is
  });
}

// ── Mice ─────────────────────────────────────────────────────────────────

{
  const means = [1180, 720, 860, 420];
  const mice = means.map((m) => range(10).map(() => fixed(normal(m, m * 0.18), 0)));
  mice[0][6] = "2950"; // a vehicle tumor measured with the skin fold: excluded
  mice[3][2] = "1630"; // a combination mouse that missed two doses: excluded
  table(
    "t-volume",
    "Tumor volume, day 21 (mm³)",
    "column",
    {
      columns: ["Title", ...ARMS],
      rows: rows(
        mice,
        range(10).map((i) => `Mouse ${i + 1}`),
      ),
      excluded: ["6,1", "2,4"],
    },
    "Orthotopic MIA PaCa-2 tumors, 10 mice per arm, caliper volume at day 21. Excluded: vehicle mouse 7 " +
      "(measured with the skin fold) and combination mouse 3 (missed two doses). They stay in the table, in blue.",
  );
  analysis("t-volume", "a-volume-desc", "Descriptive statistics", "descriptive-statistics");
  analysis("t-volume", "a-volume", "One-way ANOVA + Tukey", "anova", { posthoc: "tukey", equalSd: true });
  const vsVehicle = [DRUG, GEM, COMBO].map((arm) => pairKey(VEHICLE, arm));
  graph("t-volume", "g-volume-bars", "Bars and points", "individual", [220, 400], {
    ...BARS,
    bars: true,
    yLabel: "Tumor volume (mm³)",
    sigAnalysisId: "a-volume",
    sigPairs: vsVehicle,
  });
  graph("t-volume", "g-volume-violin", "Violin plot", "box-violin", [220, 400], {
    kind: "violin",
    showPoints: true,
    pointSize: 6,
    yLabel: "Tumor volume (mm³)",
  });
  graph("t-volume", "g-volume-box", "Box and whiskers", "box-violin", [220, 400], {
    whiskers: "tukey",
    showPoints: true,
    pointSize: 6,
    yLabel: "Tumor volume (mm³)",
  });
  graph("t-volume", "g-volume-hbars", "Horizontal bars", "column-hbars", [400, 260], {
    ...BARS,
    showPoints: true,
    yLabel: "Tumor volume (mm³)", // the value axis's title, drawn under it on lying bars
    sigAnalysisId: "a-volume",
    sigPairs: [pairKey(VEHICLE, COMBO), pairKey(DRUG, COMBO)],
  });
  note("g-volume-bars", "Mean ± SEM, each dot a mouse. Tukey's test against the vehicle.");
  // The two cells excluded for a reason of their own: none left that ROUT would call an outlier.
  analysis("t-volume", "a-volume-rout", "Outliers (ROUT, Q = 1%)", "outliers", { q: 1 });
  note("a-volume-rout", "Run after the two exclusions: the other mice hold no outlier.");
}

{
  // HLX-101's mice weighed before and after dosing: no weight lost, the drug is tolerated.
  const before = range(10).map(() => normal(22.4, 1.3));
  const weights = [before, before.map((w) => w + normal(0.4, 0.6))].map((day) => day.map((w) => fixed(w, 1)));
  table(
    "t-weight",
    "Body weight, HLX-101 (g)",
    "column",
    {
      columns: ["Title", "Day 0", "Day 21"],
      rows: rows(
        weights,
        range(10).map((i) => `Mouse ${i + 1}`),
      ),
    },
    "The ten HLX-101 mice weighed before the first dose and at day 21: each row a mouse, so the test is paired.",
  );
  analysis("t-weight", "a-weight", "Paired t test", "compare-two-groups", {
    paired: true,
    gaussian: true,
    equalVariance: true,
    ratio: false,
    tails: "two-sided",
  });
  graph("t-weight", "g-weight", "Before and after", "individual", [200, 340], {
    ...BARS,
    bars: true,
    yLabel: "Body weight (g)",
    series: { "Day 0": { color: OKABE_ITO[1] }, "Day 21": { color: OKABE_ITO[1] } },
    sigAnalysisId: "a-weight",
    sigPairs: [pairKey("Day 0", "Day 21")],
  });
}

{
  const days = ["Day 0", "Day 7", "Day 14", "Day 21", "Day 28"];
  const rates = [0.085, 0.055, 0.065, 0.035];
  // Five mice per arm, each followed every week: its own growth around its arm's.
  const values = rates.map((rate) => {
    const mice = range(5).map(() => ({ start: normal(110, 12), rate: rate * normal(1, 0.08) }));
    return days.map((_, d) => mice.map((m) => fixed(m.start * Math.exp(m.rate * d * 7), 0)));
  });
  table(
    "t-growth",
    "Tumor growth (mm³)",
    "grouped",
    groupedData(ARMS, days, values),
    "The same five mice per arm measured weekly; dosing from day 0 to day 21.",
  );
  analysis("t-growth", "a-growth", "Two-way RM ANOVA + Tukey", "two-way-anova", {
    design: "repeated-measures",
    posthoc: "tukey",
    posthocTarget: "groups",
    sphericity: false,
  });
  graph("t-growth", "g-growth", "Growth curves", "grouped-lines", [340, 300], {
    error: "sem",
    pointSize: 6,
    yLabel: "Tumor volume (mm³)",
    legend: { x: 0.04, y: 1 },
    // The dosing period, shaded under the curves.
    drawings: [
      {
        kind: "rect",
        x0: -0.3,
        y0: 0,
        x1: 3,
        y1: 1250,
        width: 0,
        dash: "solid",
        fill: "#56B4E9",
        opacity: 0.12,
        behind: true,
      },
      text(2.6, 1180, "Dosing"),
    ],
  });
  const atDay28 = (a: string, b: string) => pairKey(`${a} (Day 28)`, `${b} (Day 28)`);
  graph("t-growth", "g-growth-bars", "Bars and points by day", "grouped-scatter", [520, 300], {
    ...BARS,
    bars: true,
    pointSize: 5,
    yLabel: "Tumor volume (mm³)",
    sigAnalysisId: "a-growth",
    sigPairs: [atDay28(VEHICLE, DRUG), atDay28(VEHICLE, COMBO)],
  });
}

{
  const days = ["Day 0", "Day 3", "Day 7", "Day 14"];
  const means = [
    [12, 14, 13, 15],
    [12, 46, 92, 58],
  ];
  const values = means.map((byDay) => byDay.map((m) => range(4).map(() => fixed(Math.max(1, normal(m, m * 0.15)), 1))));
  values[1][2][3] = "31.0"; // a hemolyzed sample: excluded
  table(
    "t-il6",
    "IL-6 in plasma (pg/mL)",
    "grouped",
    groupedData([VEHICLE, DRUG], days, values),
    "ELISA on plasma, four mice per arm and day. The hemolyzed day 7 sample of HLX-101 mouse 4 is excluded.",
  );
  nodes["t-il6"].data!.excluded = ["2,8"];
  analysis("t-il6", "a-il6", "Two-way ANOVA + Šídák", "two-way-anova", {
    design: "ordinary",
    posthoc: "sidak",
    posthocTarget: "groups",
  });
  const sameDay = (day: string) => pairKey(`${VEHICLE} (${day})`, `${DRUG} (${day})`);
  graph("t-il6", "g-il6-hbars", "Horizontal bars", "grouped-hbars", [380, 320], {
    ...BARS,
    showPoints: true,
    pointSize: 6,
    yLabel: "IL-6 (pg/mL)",
    sigAnalysisId: "a-il6",
    sigPairs: ["Day 3", "Day 7", "Day 14"].map(sameDay),
  });
  graph("t-il6", "g-il6-scatter", "Interleaved scatter", "grouped-scatter", [360, 300], {
    pointSize: 7,
    error: "sem",
    yLabel: "IL-6 (pg/mL)",
    sigAnalysisId: "a-il6",
    sigPairs: ["Day 7", "Day 14"].map(sameDay),
  });
}

{
  const hours = ["0.25", "0.5", "1", "2", "4", "6", "8", "12"];
  const mice = range(3).map(() => {
    const [c0, k] = [normal(105, 8), normal(0.32, 0.03)];
    return hours.map((h) => fixed(c0 * Math.exp(-k * Number(h)) * normal(1, 0.06) + 2, 1));
  });
  table(
    "t-pk",
    "HLX-101 in plasma (ng/mL)",
    "xy",
    {
      columns: ["Title", "Hours", ...range(3).map((k) => `${DRUG}:Y${k + 1}`)],
      rows: rows([hours, ...mice]),
      groups: 1,
      replicates: 3,
    },
    "A single 30 mg/kg intravenous dose; three mice sampled at each time.",
  );
  analysis("t-pk", "a-pk", "One-phase decay (half-life)", "nonlinear-regression", { model: "one-phase-decay" });
  graph("t-pk", "g-pk", "Clearance", "xy-scatter", [320, 280], {
    regAnalysisId: "a-pk",
    error: "sd",
    pointSize: 7,
    xLabel: "Hours after the dose",
    yLabel: "HLX-101 (ng/mL)",
    yScale: "log10",
    ...arms(DRUG),
    note: { x: 0, y: 105 }, // the fit's values bottom left, under the curve
  });
}

{
  // One row per mouse: the day it died (1) or left the study alive at day 60 (0, censored).
  const mice = ARMS.flatMap((_, g) =>
    range(15).map(() => {
      const day = Math.round(-Math.log(1 - random()) * [22, 38, 30, 62][g]) + 1;
      return { group: g, day: Math.min(day, 60), event: day >= 60 || random() < 0.1 ? 0 : 1 };
    }),
  );
  table(
    "t-surv",
    "Overall survival",
    "survival",
    {
      columns: ["Title", "Days", ...ARMS],
      rows: mice.map((m) => [null, String(m.day), ...ARMS.map((_, g) => (m.group === g ? String(m.event) : null))]),
    },
    "Fifteen mice per arm, followed 60 days. 1: died that day; 0: alive when last seen (censored).",
  );
  analysis("t-surv", "a-surv", "Log-rank test", "survival", { curveTest: "logrank", correction: "holm" });
  graph("t-surv", "g-surv", "Kaplan-Meier curves", "survival", [460, 440], {
    xLabel: "Days",
    legend: { x: 0.62, y: 1 },
    survivalAtRisk: true,
    // Half the mice gone: the medians read off this line.
    drawings: [
      { kind: "line", x0: 0, y0: 50, x1: 60, y1: 50, width: 1, dash: "dash", color: "#999999", behind: true },
      text(57, 56, "50%"),
    ],
  });
}

// ── Omics ────────────────────────────────────────────────────────────────

// The genes HLX-101 changes most: up (cell-cycle arrest, apoptosis), then down (proliferation).
const TOP_GENES = ["CDKN1A", "GADD45A", "BAX", "PMAIP1", "TP53I3", "MYC", "CCND1", "E2F1", "MKI67", "TOP2A"];

{
  const genes = range(1500).map((i) => {
    const top = i < TOP_GENES.length;
    const changed = top || random() < 0.08;
    const sign = top ? (i < 5 ? 1 : -1) : random() < 0.55 ? 1 : -1;
    const log2FC = top ? sign * (3 + random()) : changed ? sign * Math.abs(normal(1.6, 0.6)) : normal(0, 0.3);
    const p = changed ? 10 ** -(1.5 + Math.abs(log2FC) * Math.max(0.5, normal(2, 0.6))) : random();
    return { gene: TOP_GENES[i] ?? `GENE${String(i + 1).padStart(4, "0")}`, log2FC, p };
  });
  // Benjamini-Hochberg adjusted P values, as DESeq2 exports them.
  const order = range(genes.length).sort((a, b) => genes[a].p - genes[b].p);
  const padj: number[] = [];
  let running = 1;
  for (let k = order.length - 1; k >= 0; k--) {
    running = Math.min(running, (genes[order[k]].p * order.length) / (k + 1));
    padj[order[k]] = running;
  }
  table(
    "t-rnaseq",
    "RNA-seq, HLX-101 vs. vehicle",
    "multiple",
    {
      columns: ["Title", "Gene", "log2 fold change", "Adjusted P"],
      rows: genes.map((g, i) => [null, g.gene, fixed(g.log2FC, 3), padj[i].toExponential(2)]),
    },
    "DESeq2 results for 1,500 genes, tumors of HLX-101-treated vs. vehicle mice (three each), pasted from its export.",
  );
  graph("t-rnaseq", "g-rnaseq", "Volcano plot", "volcano", [360, 340], {
    volcanoX: "log2 fold change",
    volcanoY: "Adjusted P",
    volcanoLabel: "Gene",
    volcanoLabelCount: 0,
    pointSize: 5,
    series: { down: { color: "#0072B2" }, up: { color: "#D55E00" } },
    // The top genes named, CDKN1A (p21, the arrest HLX-101 causes) pointed at.
    points: Object.fromEntries(TOP_GENES.map((_, r) => [`#${r}`, { size: 8, outline: 1, label: true }])),
  });
}

{
  const samples = [1, 2, 3].map((k) => `Vehicle ${k}`).concat([1, 2, 3].map((k) => `HLX-101 ${k}`));
  // Each gene's expression as a z-score across the six tumors: the up genes rise with HLX-101.
  table(
    "t-genes",
    "Top 10 genes (z-scores)",
    "multiple",
    {
      columns: ["Title", ...samples],
      rows: TOP_GENES.map((gene, g) => [
        gene,
        ...samples.map((_, s) => fixed((s < 3 ? -1 : 1) * (g < 5 ? 1 : -1) * normal(1, 0.25), 2)),
      ]),
    },
    "The ten genes HLX-101 changes most, each tumor's expression as a z-score across the six.",
  );
  graph("t-genes", "g-genes", "Heatmap", "heatmap", [330, 340]);
}

// ── Patients ─────────────────────────────────────────────────────────────

{
  const names = ["Age", "CA 19-9 (U/mL)", "Ki-67 (%)", "Tumor size (mm)"];
  const patients = range(40).map(() => {
    const ki67 = Math.max(3, normal(30, 12));
    const ca199 = Math.exp(normal(4.8 + ki67 / 60, 0.7));
    const size = 18 + 0.5 * ki67 + normal(0, 5);
    return [fixed(normal(64, 9), 0), fixed(ca199, 0), fixed(ki67, 1), fixed(size, 1)];
  });
  table(
    "t-markers",
    "Patient biomarkers",
    "multiple",
    {
      columns: ["Title", ...names],
      rows: patients.map((p, i) => [`P${String(i + 1).padStart(2, "0")}`, ...p]),
    },
    "Forty patients of the biomarker cohort at inclusion: one row per patient. The phase 2 trial is another cohort.",
  );
  analysis("t-markers", "a-markers-normal", "Normality and lognormality test", "shapiro-wilk");
  note("a-markers-normal", "CA 19-9 is not normal but lognormal, as its QQ plot shows: log it before a t test.");
  analysis("t-markers", "a-markers-cor", "Correlation matrix (Spearman)", "correlation-matrix", {
    method: "spearman",
  });
  analysis("t-markers", "a-markers", "Linear regression (size vs. Ki-67)", "linear-regression", {
    x: "Ki-67 (%)",
    y: "Tumor size (mm)",
    forceOrigin: false,
  });
  graph("t-markers", "g-markers", "Tumor size vs. Ki-67", "xy-scatter", [320, 300], {
    regAnalysisId: "a-markers",
    xVariable: "Ki-67 (%)",
    yVariable: "Tumor size (mm)",
    pointSize: 7,
    pointFill: 0.6,
    series: { "Tumor size (mm)": { color: OKABE_ITO[5] } },
  });
  graph("t-markers", "g-markers-ki67", "Ki-67 distribution", "histogram", [300, 260], {
    xVariable: "Ki-67 (%)",
    binWidth: 10,
    fill: 0.6,
    xLabel: "Ki-67 (%)",
    yLabel: "Patients",
    series: { "Ki-67 (%)": { color: OKABE_ITO[5] } },
  });
  // CA 19-9 is far from normal (a long right tail): its points bow away from the line.
  graph("t-markers", "g-markers-qq", "CA 19-9 normality (QQ)", "qq-plot", [300, 280], {
    sets: ["CA 19-9 (U/mL)"],
    pointSize: 6,
    yLabel: "CA 19-9 (U/mL)",
    series: { "CA 19-9 (U/mL)": { color: OKABE_ITO[5] } },
  });
}

{
  const subtypes = ["Classical", "Quasi-mesenchymal", "Exocrine-like"];
  table(
    "t-subtypes",
    "Molecular subtype",
    "column",
    { columns: ["Title", ...subtypes], rows: [["Patients", "18", "15", "7"]] },
    "The forty patients' tumors by molecular subtype (Collisson), read from the biopsy RNA.",
  );
  graph("t-subtypes", "g-subtypes", "Donut", "donut", [300, 260], {
    series: Object.fromEntries(subtypes.map((name, i) => [name, { color: OKABE_ITO[5 + i] }])),
  });
}

{
  table(
    "t-response",
    "Objective response (RECIST)",
    "contingency",
    {
      columns: ["Title", "Responder", "Non-responder"],
      rows: [
        [DRUG, "19", "31"],
        ["Placebo", "7", "43"],
      ],
    },
    "Phase 2 trial, 100 patients (not the biomarker cohort): best response by RECIST 1.1 at week 24.",
  );
  analysis("t-response", "a-response", "Fisher's exact test", "chi-square");
  graph("t-response", "g-response", "Stacked bars", "grouped-stacked", [280, 340], {
    stackAs: "percent",
    yLabel: "Patients (%)",
    series: { Responder: { color: OKABE_ITO[1] }, "Non-responder": { color: OKABE_ITO[0] } },
    fill: 0.6,
  });
}

// ── Figures ──────────────────────────────────────────────────────────────

/** A panel letter, bold by its size, just above its panel's top left corner. */
const letter = (x: number, y: number, which: string) => text(x - 8, y - 4, which, 20);
/** A figure's legend, one text of its lines, centered on an A4 page around `y`. */
const legend = (y: number, lines: string[]) => text(397, y, lines.join("\n"), 10);
/** In the page's bottom right corner: none of this is real. */
const MADE_UP: Drawing[] = [
  { kind: "rect", x0: 534, y0: 1040, x1: 764, y1: 1096, width: 1, dash: "dash", color: OKABE_ITO[6] },
  {
    ...text(
      649,
      1068,
      "Fictional data, for demonstration only.\nHLX-101 does not exist: every value\nin this project was made up.",
      9,
    ),
    color: OKABE_ITO[6],
  },
];
/** What a legend says of the stars over a graph's bars, as Helix draws them. */
const STARS = "* P < 0.05, ** P < 0.01, *** P < 0.001, **** P < 0.0001.";
/** Panels placed on an A4 page with their letters: [graph, x, y, width]. */
function page(panels: [string, number, number, number][], legendAt: number, lines: string[]): Figure {
  return {
    page: "a4",
    landscape: false,
    panels: panels.map(([graph, x, y, width]) => ({ graph, x, y, width })),
    drawings: [...panels.map(([, x, y], i) => letter(x, y, "ABCD"[i])), legend(legendAt, lines), ...MADE_UP],
  };
}

figure(
  "f-mice",
  "Figure 1, cells and mice",
  page(
    [
      ["g-viab", 70, 80, 320],
      ["g-growth", 430, 80, 320],
      ["g-volume-bars", 70, 420, 200],
      ["g-surv", 430, 420, 320],
    ],
    830,
    [
      "Figure 1. HLX-101 slows pancreatic tumors.",
      "A, viability of MIA PaCa-2 cells (mean ± SD of three wells) and the 4PL fits. B, tumor growth (mean ± SEM, 5 mice per arm).",
      "C, tumor volume at day 21 (mean ± SEM, each dot a mouse; Tukey's test). D, survival, with the mice at risk.",
      STARS,
    ],
  ),
  "Drag a graph from the sidebar to add it; the letters and the legend are drawings (Drawings bar).",
);
figure(
  "f-mechanism",
  "Figure 2, mechanism and patients",
  page(
    [
      ["g-rnaseq", 70, 80, 340],
      ["g-genes", 440, 80, 300],
      ["g-il6-hbars", 70, 460, 340],
      ["g-response", 440, 460, 240],
    ],
    800,
    [
      "Figure 2. HLX-101 arrests the cell cycle and raises responses.",
      "A, RNA-seq of treated vs. vehicle tumors (FDR < 0.05, |log2 FC| > 1). B, the ten genes changed most (z-scores).",
      "C, plasma IL-6 (mean ± SEM; Šídák's test). D, objective responses in the phase 2 trial (Fisher's exact test).",
      STARS,
    ],
  ),
  "Two figures of the paper, each graph following its table live: change a value, the figure follows.",
);

// ── Tags ─────────────────────────────────────────────────────────────────

// Red, the key results; green, in a figure; purple, shared with the clinical team.
tag("a-volume", "red");
tag("a-surv", "red");
tag("a-response", "red", "purple");
for (const g of ["g-viab", "g-growth", "g-volume-bars", "g-surv", "g-rnaseq", "g-genes", "g-il6-hbars", "g-response"])
  tag(g, "green");
tag("g-markers", "purple");

// ── Folders ──────────────────────────────────────────────────────────────

// The tables in the sidebar's folders, one per part of the paper; the cells' stay in none.
const folder = (name: string, color: TagColor, ...tables: string[]) => {
  const into: TableFolder = { id: `folder-${name.toLowerCase()}`, name, color };
  for (const id of tables) nodes[id].folder = into;
};
folder("Mice", "blue", "t-volume", "t-weight", "t-growth", "t-il6", "t-pk", "t-surv");
folder("Omics", "purple", "t-rnaseq", "t-genes");
folder("Patients", "orange", "t-markers", "t-subtypes", "t-response");

// ── Output ───────────────────────────────────────────────────────────────

export const sampleProject: ProjectFilePayload = { nodes, rootOrder, childOrder, activeNodeId: "f-mice" };

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const folder = new URL("../samples/", import.meta.url);
  mkdirSync(folder, { recursive: true });
  writeFileSync(new URL("Helix Sample.hlx", folder), serializeProjectFile(sampleProject));
  const count = (type: string) => Object.values(nodes).filter((n) => n.type === type).length;
  console.log(
    `samples/Helix Sample.hlx: ${count("table")} tables, ${count("analysis")} analyses, ${count("graph")} graphs, ` +
      `${count("figure")} figures.`,
  );
}
