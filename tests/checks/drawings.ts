/// <reference types="node" />
// Checks of what is drawn by hand on a graph: read, drawn by Plotly, picked, moved, resized.
import type { Corner } from "../../src/ui/picked";
import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { serializeProjectFile } from "../../src/store/project-file";
import { DRAWING_FONT_SIZE, GRAPH_LIMITS, type Drawing } from "../../src/store/types";
import { withOpacity } from "../../src/lib/palettes";
import {
  drawingAt,
  drawingIndex,
  drawingOf,
  drawingParts,
  drawMode,
  handlesOf,
  moved,
  newText,
  drawingsShown,
  previewUpdate,
  resized,
  textResized,
} from "../../src/views/graphs/drawings/drawings";
import { clipOf, pastedFrom } from "../../src/views/graphs/drawings/drawing-clipboard";
import { drawingNames } from "../../src/views/graphs/panel/drawings-section";
import { newGraphOptions } from "../../src/views/graphs";
import { pieOnSheet } from "../../src/views/graphs/plot/layouts";
import { check, read, fileOf, figureOf, twoColumns } from "./shared";

check("drawings are read safely, each on its own, and saved as they are", () => {
  const file = fileOf();
  const line = { kind: "line", x0: 1, y0: 2, x1: 3, y1: 4, width: 2, dash: "dash", color: "#D55E00", text: "Drug" };
  const drawings = [
    line,
    {
      kind: "rect",
      x0: 30,
      y0: 0,
      x1: 60,
      y1: 15,
      width: 1,
      dash: "solid",
      fill: "#B5D4F4",
      opacity: 0.3,
      text: "Drug",
    },
    { kind: "ellipse", x0: 0, y0: 0, x1: 1, y1: 1, width: 1, dash: "solid", note: "a field a newer Helix wrote" },
    { kind: "arrow", X0: 5, Y0: 6, X1: 7, Y1: 8, Width: 1.5, Dash: "solid" }, // names in another case
    { kind: "text", x0: 2, y0: 3, text: "Peak", fontSize: 99, textColor: "#000000", width: 1, dash: "solid" },
    // Left out, each alone: an unknown kind (as a freehand path, never released), a line with
    // one end, a text without words, a place that isn't a number, not an object.
    {
      kind: "path",
      x0: 0,
      y0: 0,
      points: [
        [0, 0],
        [1, 1],
      ],
    },
    { kind: "line", x0: 0, y0: 0 },
    { kind: "text", x0: 0, y0: 0, text: "" },
    { kind: "rect", x0: "0", y0: 0, x1: 1, y1: 1 },
    7,
    // Put straight: thickness, dashes, colors and opacity within their limits or lists.
    { kind: "line", x0: 0, y0: 0, x1: 1, y1: 1, width: 99, dash: "zigzag", color: "red", opacity: 3 },
  ];
  file.project.nodes.g1.graphOptions.drawings = drawings;
  const { project, updated } = read(JSON.stringify(file));
  const got = project.nodes.g1.graphOptions!.drawings!;
  deepStrictEqual(
    got.map((d) => d.kind),
    ["line", "rect", "ellipse", "arrow", "text", "line"],
  );
  deepStrictEqual(got[0], line);
  strictEqual(got[1].text, "Drug");
  strictEqual((got[2] as { note?: string }).note, "a field a newer Helix wrote");
  deepStrictEqual([got[3].x0, got[3].y1, got[3].width], [5, 8, 1.5]);
  strictEqual(got[4].fontSize, DRAWING_FONT_SIZE.max); // 99 → 72
  deepStrictEqual(got[5], {
    kind: "line",
    x0: 0,
    y0: 0,
    x1: 1,
    y1: 1,
    width: GRAPH_LIMITS.lineWidth.max,
    dash: "solid",
    opacity: 1,
  });
  strictEqual(updated, true); // repaired as it was read: it opens to be saved
  // Saved and read again: the same drawings, the file sound.
  const again = read(serializeProjectFile(project));
  deepStrictEqual(again.project.nodes.g1.graphOptions!.drawings, got);
  strictEqual(again.updated, false);
});

check(
  "drawings are drawn by Plotly at their values: shapes as they are, texts and arrows at their log10 on a log axis",
  () => {
    const style = { width: 2, dash: "dash", color: "#378ADD" } as const;
    const drawings: Drawing[] = [
      { kind: "line", x0: 1, y0: 10, x1: 2, y1: 100, ...style, text: "Along" },
      { kind: "rect", x0: 1, y0: 10, x1: 2, y1: 100, ...style, fill: "#B5D4F4", opacity: 0.5, text: "Drug" },
      { kind: "ellipse", x0: 1, y0: 10, x1: 2, y1: 100, ...style },
      { kind: "arrow", x0: 1, y0: 10, x1: 2, y1: 100, ...style },
      { kind: "text", x0: 1, y0: 10, text: "Note", ...style, fontSize: 14 },
    ];
    type Part = Record<string, unknown> & { line?: unknown; label?: { text: string } };
    const parts = (log: { x: boolean; y: boolean }) =>
      drawingParts(drawings, log, 12) as { shapes: Part[]; annotations: Part[] };
    const flat = parts({ x: false, y: false });
    // An arrow is Plotly's own, from its tail to its end, its line drawing only its words;
    // a line's or a shape's words its label.
    deepStrictEqual(
      flat.shapes.map((s) => [s.type, s.label?.text]),
      [
        ["line", "Along"],
        ["rect", "Drug"],
        ["circle", undefined],
        ["line", undefined],
      ],
    );
    deepStrictEqual(flat.shapes[0].line, { color: "#378ADD", width: 2, dash: "dash" });
    strictEqual(flat.shapes[1].fillcolor, withOpacity("#B5D4F4", 0.5));
    const [arrow, text] = flat.annotations;
    deepStrictEqual([arrow.x, arrow.y, arrow.ax, arrow.ay, arrow.showarrow], [2, 100, 1, 10, true]);
    deepStrictEqual(flat.shapes[3].line, { width: 0 });
    deepStrictEqual([text.x, text.y, text.text, text.showarrow], [1, 10, "Note", false]);
    // Each named by its place in the list (an arrow's line and head alike).
    deepStrictEqual(
      [...flat.shapes, ...flat.annotations].map((p) => p.name),
      ["drawing:0", "drawing:1", "drawing:2", "drawing:3", "drawing:3", "drawing:4"],
    );
    deepStrictEqual(
      [drawingIndex("drawing:12"), drawingIndex("note"), drawingIndex(undefined)],
      [12, undefined, undefined],
    );
    // On log axes: shapes at their values still, texts and arrows at their log10.
    const log = parts({ x: true, y: true });
    deepStrictEqual([log.shapes[0].x1, log.shapes[0].y1], [2, 100]);
    deepStrictEqual([log.annotations[0].x, log.annotations[0].y], [Math.log10(2), 2]);
    deepStrictEqual([log.annotations[1].x, log.annotations[1].y], [0, 1]);
    // A drag's preview moves one drawing alone on the plot, its shape and its head: their places.
    const drawn = {
      shapes: [{ name: "a reference line" }, { name: "drawing:3" }],
      annotations: [{ name: "drawing:3" }],
    };
    deepStrictEqual(Object.keys(previewUpdate(drawn, 3, drawings[3], { x: false, y: false }, 12)), [
      ...["shapes[1].x0", "shapes[1].y0", "shapes[1].x1", "shapes[1].y1"],
      ...["annotations[0].x", "annotations[0].y", "annotations[0].xref", "annotations[0].yref"],
      ...["annotations[0].ax", "annotations[0].ay"],
    ]);
    // Drawn hidden, so that they never widen an axis, then shown with the axes kept as drawn.
    deepStrictEqual(drawingsShown(drawn, { x: [0, 5], y: [1, 2] }), {
      "shapes[1].visible": true,
      "annotations[0].visible": true,
      "xaxis.range": [0, 5],
      "xaxis.autorange": false,
      "yaxis.range": [1, 2],
      "yaxis.autorange": false,
    });
    deepStrictEqual(drawingsShown({ shapes: [{ name: "a reference line" }] }, { x: [0, 5] }), {});
    // A text beyond the axes, which Plotly would leave out, is anchored across the plot area.
    const above = { annotations: [{ name: "drawing:0", x: 1, y: 2.5, showarrow: false }] };
    deepStrictEqual(drawingsShown(above, { x: [0, 5], y: [1, 2] }), {
      "annotations[0].visible": true,
      "annotations[0].xref": "x",
      "annotations[0].x": 1,
      "annotations[0].yref": "y domain",
      "annotations[0].y": 1.5,
      "xaxis.range": [0, 5],
      "xaxis.autorange": false,
      "yaxis.range": [1, 2],
      "yaxis.autorange": false,
    });
  },
);

check("a shape drawn by hand with a tool becomes a drawing of its kind, at the values Plotly gives", () => {
  // Each tool's way of drawing in Plotly: an arrow as a line, a text by a click.
  deepStrictEqual((["select", "line", "arrow", "rect", "ellipse", "text"] as const).map(drawMode), [
    undefined,
    "drawline",
    "drawline",
    "drawrect",
    "drawcircle",
    false,
  ]);
  const box = { type: "rect", x0: 1, y0: 2, x1: 3, y1: 4 };
  deepStrictEqual(drawingOf("rect", box), { kind: "rect", x0: 1, y0: 2, x1: 3, y1: 4, width: 1.5, dash: "solid" });
  strictEqual(drawingOf("arrow", { ...box, type: "line" })?.kind, "arrow");
  strictEqual(drawingOf("ellipse", { ...box, type: "circle" })?.kind, "ellipse");
  // Nothing to place: no drawing.
  strictEqual(drawingOf("line", { type: "line", x0: 1, y0: 2 }), undefined);
  strictEqual(drawingOf("select", box), undefined);
  deepStrictEqual(newText(5, 100), { kind: "text", x0: 5, y0: 100, width: 1.5, dash: "solid" });
});

check("a drawing is picked where it lies, dragged by as much as the pointer, resized by its handles", () => {
  const base = { width: 1, dash: "solid" } as const;
  const drawings: Drawing[] = [
    { kind: "rect", x0: 0, y0: 0, x1: 10, y1: 10, ...base },
    { kind: "line", x0: 0, y0: 20, x1: 10, y1: 20, ...base },
    { kind: "ellipse", x0: 20, y0: 0, x1: 30, y1: 10, ...base },
    { kind: "text", x0: 5, y0: 40, text: "Note", ...base },
    { kind: "rect", x0: 8, y0: 8, x1: 12, y1: 12, ...base }, // over the first: drawn last, picked first
  ];
  // 10 px a unit, and a text's box as Plotly drew it.
  const toPx = (x: number, y: number) => ({ x: x * 10, y: y * 10 });
  const fromPx = (p: { x: number; y: number }) => ({ x: p.x / 10, y: p.y / 10 });
  const textBox = (k: number) => (k === 3 ? ([40, 390, 60, 410] as [number, number, number, number]) : undefined);
  const at = (x: number, y: number) => drawingAt(drawings, { x, y }, toPx, textBox);
  deepStrictEqual(
    [at(50, 50), at(100, 100), at(50, 203), at(250, 50), at(201, 1), at(50, 400), at(50, 300)],
    [0, 4, 1, 2, undefined, 3, undefined],
  );
  // Dragged: every place moved as much on screen (on a log axis too, the view's conversions).
  deepStrictEqual(moved(drawings[1], 20, -50, toPx, fromPx), { ...drawings[1], x0: 2, y0: 15, x1: 12, y1: 15 });
  deepStrictEqual(moved(drawings[3], 10, 0, toPx, fromPx), { ...drawings[3], x0: 6 });
  // An arrow key: a px (⇧: 10), on a log axis as much on screen (10^(px / 100) a step here).
  deepStrictEqual(moved(drawings[0], 1, 0, toPx, fromPx), { ...drawings[0], x0: 0.1, x1: 10.1 });
  const logPx = (x: number, y: number) => ({ x: Math.log10(x) * 100, y });
  const logFrom = (p: { x: number; y: number }) => ({ x: 10 ** (p.x / 100), y: p.y });
  const nudged = moved({ ...drawings[0], x0: 10, x1: 100 }, 10, 0, logPx, logFrom);
  // (to 6 significant figures, as everything placed by hand: a thousandth of a px)
  strictEqual(Math.round((Math.log10(nudged.x0) * 100 - 100) * 1e3), 10e3);
  strictEqual(Math.round((Math.log10(nudged.x1!) * 100 - 200) * 1e3), 10e3);
  // A line's two ends, a shape's four corners (a text's: below); a handle sets its two places.
  deepStrictEqual(
    drawings.map((d) => handlesOf(d).length),
    [4, 2, 4, 0, 4],
  );
  deepStrictEqual(resized(drawings[0], ["x1", "y0"], { x: 15, y: -2 }), { ...drawings[0], x1: 15, y0: -2 });
});

check("a text's corner dragged writes it bigger or smaller by whole px, its opposite corner staying put", () => {
  const text: Drawing = { kind: "text", x0: 5, y0: 40, text: "Note", width: 1.5, dash: "solid" };
  // 10 px a unit; 40 × 20 px at 10 px: its corners at 30–70, 390–410.
  const toPx = (x: number, y: number) => ({ x: x * 10, y: y * 10 });
  const fromPx = (p: { x: number; y: number }) => ({ x: p.x / 10, y: p.y / 10 });
  const size = { width: 40, height: 20, fontSize: 10 };
  const to = ([cx, cy]: readonly [-1 | 1, -1 | 1], x: number, y: number) =>
    textResized(text, { x: cx, y: cy } as Corner, { x, y }, size, toPx, fromPx);
  // Twice as big from its right bottom corner: 80 × 40, its left top still at 30, 390.
  deepStrictEqual(to([1, 1], 40, 20), { ...text, x0: 7, y0: 41, fontSize: 20 });
  // From its left top: its right bottom still at 70, 410.
  deepStrictEqual(to([-1, -1], -40, -20), { ...text, x0: 3, y0: 39, fontSize: 20 });
  // Within its limits; as it was while the corner went less than half a px of letters.
  deepStrictEqual([to([1, 1], 4000, 2000).fontSize, to([1, 1], -400, -200).fontSize], [72, 8]);
  strictEqual(to([1, 1], 1, 0), text);
  // Its preview says its size too.
  const update = previewUpdate(
    { annotations: [{ name: "drawing:0" }] },
    0,
    to([1, 1], 40, 20),
    { x: false, y: false },
    10,
  );
  deepStrictEqual(update, {
    "annotations[0].x": 7,
    "annotations[0].y": 41,
    "annotations[0].xref": "x",
    "annotations[0].yref": "y",
    "annotations[0].font.size": 20,
  });
});

check("the Drawings section names each drawing by its words, else its kind and number", () => {
  const d = (kind: Drawing["kind"], text?: string): Drawing => ({
    kind,
    x0: 0,
    y0: 0,
    width: 1.5,
    dash: "solid",
    text,
  });
  deepStrictEqual(drawingNames([d("arrow"), d("rect", " Dosing "), d("arrow"), d("text", "p < 0.05"), d("rect")]), [
    "Arrow 1",
    "Dosing",
    "Arrow 2",
    "p < 0.05",
    "Rectangle 2",
  ]);
});

check("a shape behind the data lies under it, is picked by its outline alone, and is read as such", () => {
  const base = { width: 1, dash: "solid" } as const;
  const rect: Drawing = { kind: "rect", x0: 0, y0: 0, x1: 10, y1: 10, ...base, behind: true };
  const layers = (d: Drawing) => (drawingParts([d], { x: false, y: false }, 13).shapes[0] as { layer: string }).layer;
  deepStrictEqual([layers(rect), layers({ ...rect, behind: undefined })], ["below", "above"]);
  // Its inside left to the data's points; its outline picks it.
  const toPx = (x: number, y: number) => ({ x: x * 10, y: y * 10 });
  const at = (x: number, y: number) => drawingAt([rect], { x, y }, toPx, () => undefined);
  deepStrictEqual([at(50, 50), at(2, 50), at(50, 98)], [undefined, 0, 0]);
  // A text or an arrow can't lie under the data: a file saying so is put straight.
  const file = fileOf();
  file.project.nodes.g1.graphOptions.drawings = [
    rect,
    { kind: "text", x0: 1, y0: 1, text: "A", ...base, behind: true },
  ];
  const got = read(JSON.stringify(file)).project.nodes.g1.graphOptions!.drawings!;
  deepStrictEqual([got[0].behind, got[1].behind], [true, undefined]);
});

check("a rectangle or an ellipse may have no outline (filled alone); a line always shows", () => {
  const file = fileOf();
  const base = { x0: 0, y0: 0, x1: 1, y1: 1, width: 0, dash: "solid" };
  file.project.nodes.g1.graphOptions.drawings = [
    { kind: "rect", ...base, fill: "#56B4E9" },
    { kind: "ellipse", ...base },
    { kind: "line", ...base },
  ];
  const got = read(JSON.stringify(file)).project.nodes.g1.graphOptions!.drawings!;
  deepStrictEqual(
    got.map((d) => d.width),
    [0, 0, GRAPH_LIMITS.lineWidth.min],
  );
});

check("a pie takes drawings anywhere on its sheet, its hidden axes' 0 to 100, and stays where it is", () => {
  const options = { ...newGraphOptions("pie"), width: 300, height: 260 };
  const fig = figureOf("pie", twoColumns, options);
  // Names outside the slices widened the margins: the pie keeps the place they left it.
  const drawn = { l: 60, r: 30, t: 16, b: 26 };
  const { data, layout } = pieOnSheet(fig, options, drawn)!;
  const { domain, automargin } = data[0] as { domain: { x: number[]; y: number[] }; automargin: boolean };
  deepStrictEqual([domain.x[0] * 300, domain.x[1] * 300], [60, 270]);
  ok(Math.abs(domain.y[0] * 260 - 26) < 1e-9 && Math.abs(domain.y[1] * 260 - 244) < 1e-9 && !automargin);
  deepStrictEqual(layout.margin, { l: 0, r: 0, t: 0, b: 0 });
  // A title keeps its room above.
  const titled = { ...options, title: "Subtypes" };
  const over = pieOnSheet(figureOf("pie", twoColumns, titled), titled, { ...drawn, t: 44 })!;
  strictEqual((over.layout.margin as { t: number }).t, 44);
  strictEqual((over.data[0] as { domain: { y: number[] } }).domain.y[1], 1);
  strictEqual(pieOnSheet(figureOf("mean-error", twoColumns, options), options, drawn), undefined);
});

check("drawings are copied in px and pasted aside of those there, on any axes, with all their style", () => {
  // A plot area of 200 by 100 px: X from 0 to 20, Y log from 1 to 100, up.
  const toPx = (x: number, y: number) => ({ x: x * 10, y: 100 - 50 * Math.log10(y) });
  const fromPx = (p: { x: number; y: number }) => ({ x: p.x / 10, y: 10 ** ((100 - p.y) / 50) });
  const graph = { size: { width: 200, height: 100 }, fontSize: 12, behind: true };
  const px = (p: { x: number; y: number }) => p;
  const same = (x: number, y: number) => ({ x, y });
  const page = { size: { width: 800, height: 1000 }, fontSize: 13 };
  const arrow = { kind: "arrow", x0: 2, y0: 10, x1: 6, y1: 10, width: 3, dash: "solid", color: "#D55E00" } as Drawing;
  const words = { kind: "text", x0: 4, y0: 10, text: "a\nb", align: "left", width: 1.5, dash: "solid" } as Drawing;
  const clip = clipOf([arrow, words], 12, toPx);

  // Beside the original, then beside the first copy; a text of the graph's own size stays so.
  const one = pastedFrom(clip, [arrow, words], graph, toPx, fromPx);
  deepStrictEqual(one[0], { ...arrow, x0: 3, y0: 6.30957, x1: 7, y1: 6.30957 });
  deepStrictEqual(one[1], { ...words, x0: 5, y0: 6.30957 });
  strictEqual(pastedFrom(clip, [arrow, words, ...one], graph, toPx, fromPx)[0].x0, 4);
  // Cut, they come back where they were.
  deepStrictEqual(pastedFrom(clip, [], graph, toPx, fromPx), [arrow, words]);
  // On a figure: as many px, the text at the size it had.
  deepStrictEqual(pastedFrom(clip, [], page, same, px), [
    { ...arrow, x0: 20, y0: 50, x1: 60, y1: 50 },
    { ...words, x0: 40, y0: 50, fontSize: 12 },
  ]);

  // From a place the graph doesn't have: at its center. Near the far corner: the other way.
  const far = { kind: "rect", x0: 600, y0: 700, x1: 640, y1: 720, width: 1.5, dash: "solid", behind: true } as Drawing;
  const brought = pastedFrom(clipOf([far], 13, same), [], graph, same, px)[0];
  deepStrictEqual([brought.x0, brought.y0, brought.x1, brought.y1, brought.behind], [80, 40, 120, 60, true]);
  const corner = { ...far, x0: 170, y0: 85, x1: 198, y1: 98 };
  strictEqual(pastedFrom(clipOf([corner], 13, same), [corner], graph, same, px)[0].x0, 160);
  // Nothing lies under a figure's data; what isn't a drawing pastes nothing.
  strictEqual(pastedFrom(clipOf([far], 13, same), [], page, same, px)[0].behind, undefined);
  for (const other of ["", "12\t13", "{}", '[{"kind":"spiral","x0":1,"y0":2}]'])
    deepStrictEqual(pastedFrom(other, [], page, same, px), []);
});

check("a text is picked wherever its words stand, out of the plot area too, where no shape shows", () => {
  const style = { width: 1.5, dash: "solid" } as const;
  const drawings: Drawing[] = [
    { kind: "text", x0: 50, y0: 0, text: "a", ...style },
    { kind: "rect", x0: 0, y0: -20, x1: 100, y1: 20, ...style },
  ];
  const same = (x: number, y: number) => ({ x, y });
  const box = (k: number) => (k === 0 ? ([40, -10, 60, 10] as [number, number, number, number]) : undefined);
  strictEqual(drawingAt(drawings, { x: 50, y: -5 }, same, box, false), 0);
  strictEqual(drawingAt(drawings, { x: 20, y: -5 }, same, box, false), undefined);
  strictEqual(drawingAt(drawings, { x: 20, y: 5 }, same, box), 1);
});
