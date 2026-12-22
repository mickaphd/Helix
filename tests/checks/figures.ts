// Figures: made, named, changed and undone as any item; the graphs they hold follow their
// graphs (deleted, brought back); read from a file never trusted; their geometry.
import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { serializeProjectFile } from "../../src/store/project-file";
import { fileName, fileTitle, folderOf, relativePath } from "../../src/lib/paths";
import { searchProject } from "../../src/lib/search";
import { makeInitialState, reducer } from "../../src/store/project";
import type { Figure, ProjectNode } from "../../src/store/types";
import {
  defaultPage,
  fitted,
  graphSize,
  meets,
  pageOf,
  placedAt,
  rectOf,
  resized,
  carried,
  drawingRect,
  snapped,
  through,
} from "../../src/views/figures/figure";
import { drawingsLayout } from "../../src/views/graphs/drawings/drawings";
import { check, fileOf, payload, read } from "./shared";

const figureNode = (id: string, figure: Figure): ProjectNode => ({
  id,
  type: "figure",
  name: "Figure",
  parentId: null,
  figure,
});
const empty: Figure = { page: "a4", landscape: false, panels: [] };
const loaded = () =>
  reducer(makeInitialState(), { type: "load", ...read(serializeProjectFile(payload)).project, filePath: null });

check("a figure is made, named, changed, duplicated and undone as any item", () => {
  let s = loaded();
  s = reducer(s, { type: "create", node: figureNode("f1", empty) });
  s = reducer(s, { type: "create", node: figureNode("f2", empty) });
  deepStrictEqual([s.nodes.f1.name, s.nodes.f2.name, s.rootOrder], ["Figure 1", "Figure 2", ["t1", "f1", "f2"]]);
  ok(!("f1" in s.childOrder)); // a figure holds no analyses or graphs of its own
  s = reducer(s, { type: "updateFigure", id: "f1", figure: { ...empty, landscape: true }, at: 0 });
  strictEqual(s.past.at(-1)?.label, "Figure Change");
  s = reducer(s, { type: "duplicate", id: "f1", copies: { f1: "f3" } });
  deepStrictEqual(
    [s.nodes.f3.name, s.nodes.f3.figure, s.rootOrder],
    ["Figure 1 copy", s.nodes.f1.figure, ["t1", "f1", "f3", "f2"]],
  );
  s = reducer(s, { type: "undo" });
  s = reducer(s, { type: "undo" });
  strictEqual(s.nodes.f1.figure!.landscape, false);
});

check("a graph deleted leaves its figures, and comes back to them with Undo", () => {
  let s = loaded();
  const panels = [{ graph: "g1", x: 10, y: 20, width: 300 }];
  s = reducer(s, { type: "create", node: figureNode("f1", { ...empty, panels }) });
  s = reducer(s, { type: "remove", id: "g1" });
  deepStrictEqual(s.nodes.f1.figure!.panels, []);
  s = reducer(s, { type: "undo" });
  deepStrictEqual(s.nodes.f1.figure!.panels, panels);
  s = reducer(s, { type: "remove", id: "t1" }); // its table, and so the graph
  deepStrictEqual(s.nodes.f1.figure!.panels, []);
});

check("a figure is read from a file as saved, and put straight when it isn't sound", () => {
  const sound: Figure = {
    ...empty,
    landscape: true,
    panels: [{ graph: "g1", x: -12.5, y: 40, width: 320 }],
    drawings: [{ kind: "text", x0: 20, y0: 30, text: "A", width: 1.5, dash: "solid", fontSize: 20 }],
  };
  const file = fileOf();
  file.project.nodes.f1 = figureNode("f1", sound);
  file.project.rootOrder.push("f1");
  const { project, updated } = read(JSON.stringify(file));
  deepStrictEqual([project.nodes.f1.figure, project.rootOrder, updated], [sound, ["t1", "f1"], false]);

  file.project.nodes.f1.figure = {
    page: "A5",
    landscape: "yes",
    panels: [
      { graph: "g1", x: 0, y: 0, width: 99999 },
      { graph: "gone", x: 0, y: 0, width: 300 }, // a graph the file hasn't
      { graph: "t1", x: 0, y: 0, width: 300 }, // not a graph
      { graph: "g1", x: "left", y: 0, width: 300 },
    ],
    drawings: [
      { kind: "text", x0: 0, y0: 0 },
      { kind: "blob", x0: 0, y0: 0 },
    ], // no words, no kind
  };
  file.project.nodes.f1.parentId = "t1"; // a figure belongs to no table
  const repaired = read(JSON.stringify(file));
  deepStrictEqual(repaired.project.nodes.f1.figure, {
    page: "a4",
    landscape: false,
    panels: [{ graph: "g1", x: 0, y: 0, width: 2000 }],
  });
  deepStrictEqual([repaired.project.nodes.f1.parentId, repaired.updated], [null, true]);

  // What a newer Helix writes of a figure or a panel, this one keeps.
  file.project.nodes.f1.figure = { ...sound, margin: 12, panels: [{ ...sound.panels[0], label: "A" }] };
  deepStrictEqual(read(JSON.stringify(file)).project.nodes.f1.figure, file.project.nodes.f1.figure);
});

check("the search finds figures by name and their drawings' words, and #f lists them", () => {
  let s = loaded();
  const drawings: Figure["drawings"] = [{ kind: "text", x0: 20, y0: 30, text: "Panel B", width: 1.5, dash: "solid" }];
  s = reducer(s, { type: "create", node: figureNode("f1", { ...empty, drawings }) });
  deepStrictEqual(
    searchProject(s.nodes, s.rootOrder, "#f").map((h) => h.nodeId),
    ["f1"],
  );
  deepStrictEqual(
    searchProject(s.nodes, ["t1", "f1"], "figure 1").map((h) => h.where),
    ["Name"],
  );
  deepStrictEqual(searchProject(s.nodes, ["f1"], "panel b")[0].target, { drawing: 0 });
});

check("a figure's drawings lie on hidden axes in px of the page, y down", () => {
  const drawings: Figure["drawings"] = [{ kind: "rect", x0: 10, y0: 20, x1: 30, y1: 40, width: 1.5, dash: "solid" }];
  const layout = drawingsLayout({ width: 794, height: 1123 }, drawings!, 13, "select");
  deepStrictEqual([layout.xaxis.range, layout.yaxis.range, layout.dragmode], [[0, 794], [1123, 0], false]);
  deepStrictEqual((layout.shapes[0] as { x0: number; y1: number }).y1, 40);
  strictEqual(drawingsLayout({ width: 1, height: 1 }, [], 13, "rect").dragmode, "drawrect");
});

check("a figure's page, a graph placed on it, moved to the magnets and resized", () => {
  deepStrictEqual(
    [defaultPage("en-US"), defaultPage("fr-FR"), defaultPage("en-GB"), defaultPage("es-MX")],
    ["letter", "a4", "a4", "letter"],
  );
  deepStrictEqual(pageOf({ ...empty, landscape: true }), { width: 1123, height: 794 });
  // At half the page inside its margins at most, its center where it was dropped, never off the page.
  const graph = payload.nodes.g1; // 640 × 460
  const own = graphSize(graph);
  deepStrictEqual(placedAt({ graph: "g1" }, own, { x: 400, y: 500 }, empty), {
    graph: "g1",
    x: 222,
    y: 372,
    width: 357,
  });
  strictEqual(placedAt({ graph: "g1" }, own, { x: 0, y: 0 }, empty).x, 0);
  // An edge within reach is drawn to the nearest line, each way, and says which.
  const other = { x: 100, y: 100, width: 200, height: 100 };
  const page = { width: 794, height: 1123 };
  deepStrictEqual(snapped({ x: 303, y: 500, width: 100, height: 50 }, [other], page, 5), {
    rect: { x: 300, y: 500, width: 100, height: 50 },
    guides: { x: 300, y: undefined },
  });
  deepStrictEqual(snapped({ x: 145, y: 120, width: 110, height: 60 }, [other], page, 5).guides, { x: 200, y: 150 }); // centers
  strictEqual(snapped({ x: 320, y: 500, width: 100, height: 50 }, [other], page, 5).rect.x, 320);
  // Drawings moved or resized with the graphs picked with them, words included.
  const letter = { kind: "text", x0: 100, y0: 100, text: "A", width: 1.5, dash: "solid" } as const;
  const arrow = { kind: "arrow", x0: 300, y0: 100, x1: 200, y1: 150, width: 1.5, dash: "solid" } as const;
  deepStrictEqual(drawingRect(letter, { width: 10, height: 20 }), { x: 95, y: 90, width: 10, height: 20 });
  const all = drawingRect(arrow);
  deepStrictEqual(all, { x: 200, y: 100, width: 100, height: 50 });
  deepStrictEqual(carried(letter, all, { ...all, x: 210, y: 95 }, 13), { ...letter, x0: 110, y0: 95 });
  const twice = { x: 200, y: 100, width: 200, height: 100 };
  deepStrictEqual(carried(arrow, all, twice, 13), { ...arrow, x0: 400, x1: 200, y1: 200 });
  deepStrictEqual(carried(letter, all, twice, 13), { ...letter, x0: 0, y0: 100, fontSize: 26 });
  // ⇧-click in the Inspector: all from the last one picked, again from it the next time.
  const rows = [0, 1, ~0, ~1, 2];
  deepStrictEqual(through(rows, [1], ~1), [~0, ~1, 1]);
  deepStrictEqual(through(rows, [~0, ~1, 1], 0), [0, 1]);
  deepStrictEqual(through(rows, [], 2), [2]);
  deepStrictEqual(through(rows, [9], 2), [2]);
  // A corner pulled: the proportions kept, the opposite corner still, within the limits;
  // the corner's nearer edge drawn to another's.
  const square = { width: 1000, height: 1000 };
  const limits = { min: 40, max: 2000 };
  deepStrictEqual(resized(other, { x: 1, y: 1 }, 37, [], square, 5, limits), {
    rect: { x: 100, y: 100, width: 237, height: 118.5 },
    guides: {},
  });
  deepStrictEqual(resized(other, { x: -1, y: -1 }, -50, [], square, 5, limits).rect, {
    x: 50,
    y: 75,
    width: 250,
    height: 125,
  });
  const beside = { x: 400, y: 600, width: 100, height: 100 };
  deepStrictEqual(resized(other, { x: 1, y: 1 }, 97, [beside], square, 5, limits), {
    rect: { x: 100, y: 100, width: 300, height: 150 },
    guides: { x: 400 },
  });
  strictEqual(resized(other, { x: 1, y: 1 }, -1000, [], square, 5, limits).rect.width, 40);
  // At its limits short of the line: no line shown.
  deepStrictEqual(resized(other, { x: 1, y: 1 }, 97, [beside], square, 5, { min: 40, max: 298 }).guides, {});
  // Graphs picked together move and scale with what surrounds them.
  const two = { 0: { x: 0, y: 0, width: 100, height: 50 }, 1: { x: 100, y: 0, width: 100, height: 50 } };
  deepStrictEqual(fitted(two, { x: 0, y: 0, width: 200, height: 50 }, { x: 10, y: 20, width: 400, height: 100 }), {
    0: { x: 10, y: 20, width: 200, height: 100 },
    1: { x: 210, y: 20, width: 200, height: 100 },
  });
  deepStrictEqual(
    [meets(other, { x: 250, y: 150, width: 10, height: 10 }), meets(other, { x: 300, y: 100, width: 10, height: 10 })],
    [true, false],
  );
});

check("an image on a figure is kept where it is, from the project's folder too, never in the file", () => {
  deepStrictEqual(
    [
      relativePath("/a/b/P.hlx", "/a/b/x.png"),
      relativePath("/a/b/P.hlx", "/a/c/d/x.png"),
      relativePath("/a/b/P.hlx", "/x.png"),
    ],
    ["x.png", "../c/d/x.png", "../../x.png"],
  );
  // A PC's paths, read on a Mac too.
  deepStrictEqual(
    [
      relativePath("C:\\Lab\\P.hlx", "C:\\Lab\\Images\\x.png"),
      relativePath("C:\\Lab\\P.hlx", "D:\\x.png"),
      relativePath("\\\\lab\\data\\a\\P.hlx", "\\\\lab\\data\\x.png"),
      relativePath("/a/P.hlx", "C:\\Lab\\x.png"),
    ],
    ["Images/x.png", undefined, "../x.png", undefined],
  );
  deepStrictEqual(
    [fileTitle("C:\\Lab\\Tumor.hlx"), folderOf("C:\\Lab\\Tumor.hlx"), fileName("/a/b\\c.hlx")],
    ["Tumor", "C:/Lab", "b\\c.hlx"],
  );
  const image = { path: "/Users/me/Lab/Images/blot.png", width: 800, height: 400 };
  const file = fileOf();
  file.project.nodes.f1 = figureNode("f1", { ...empty, panels: [{ image, x: 10, y: 20, width: 300 }] });
  file.project.rootOrder.push("f1");
  const { project, updated } = read(JSON.stringify(file));
  deepStrictEqual([project.nodes.f1.figure!.panels, updated], [[{ image, x: 10, y: 20, width: 300 }], false]);
  // Written in a folder, it is found from there first.
  const saved = read(serializeProjectFile(project, "/Users/me/Lab/Projects/Blots.hlx")).project;
  strictEqual(saved.nodes.f1.figure!.panels[0].image!.relative, "../Images/blot.png");
  // Found nowhere, it keeps the place it had from the project, wherever that is saved.
  const moved = read(serializeProjectFile(saved, "/Users/bob/Lab/Projects/Blots.hlx")).project;
  deepStrictEqual(moved.nodes.f1.figure!.panels[0].image, { ...image, relative: "../Images/blot.png" });
  // Its height keeps the image's proportions; one without a path or a size is left out.
  strictEqual(rectOf(saved.nodes.f1.figure!.panels[0], saved.nodes).height, 150);
  file.project.nodes.f1.figure.panels = [
    { image: { path: "/x.png" }, x: 0, y: 0, width: 300 },
    { image: { ...image, width: 0 }, x: 0, y: 0, width: 300 },
    { image, graph: "g1", x: 0, y: 0, width: 300 },
  ];
  deepStrictEqual(read(JSON.stringify(file)).project.nodes.f1.figure!.panels, [{ image, x: 0, y: 0, width: 300 }]);
});
