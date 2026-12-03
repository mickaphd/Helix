// The Format panel's native menus of colors, shapes, dashes and patterns: a graph's
// palette, a series' color, shape, dashes and pattern, every point's shape and every
// line's dashes, an outline's color, the selected points' style. Each line shows what
// it picks, drawn here as a picture.
import {
  GRAPH_CHOICES,
  GRAPH_LIMITS,
  isDotted,
  PALETTE_KINDS,
  undotted,
  SAME_AS_FILL,
  type FillPattern,
  type GraphPalette,
  type LineDash,
  type PointShape,
  type PointStyle,
} from "../../../store/types";
import { PALETTES, paletteNamed, swatchesOf, withOpacity } from "../../../lib/palettes";
import { keepPalette, loadMyPalettes } from "../../../store/my-palettes";
import { popupMenu, type Picture } from "../../../native";
import { separator } from "../../../menus";
import { TINT, visibleOutline } from "../plot/paint";
import { titleCase } from "../../../lib/format";

const HEIGHT = 36; // 18 points on Retina, a menu line's picture height
// Seen on a light menu and a dark one alike: the chosen item's ring in the accent
// color, the graph-wide shapes in macOS's mid gray.
const ring = () => getComputedStyle(document.documentElement).getPropertyValue("--accent");
const NEUTRAL = "#8E8E93";

function picture(width: number, draw: (g: CanvasRenderingContext2D) => void): Picture {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = HEIGHT;
  const g = canvas.getContext("2d")!;
  draw(g);
  return { rgba: new Uint8Array(g.getImageData(0, 0, width, HEIGHT).data.buffer), width, height: HEIGHT };
}

/** A picture's outline: the accent color's ring when chosen, else a thin edge. */
function outline(g: CanvasRenderingContext2D, chosen: boolean, path?: Path2D) {
  g.lineWidth = chosen ? 3 : 1;
  g.strokeStyle = chosen ? ring() : "rgba(0,0,0,0.25)";
  if (path) g.stroke(path);
  else g.stroke();
}

/** A palette's colors side by side, or a gradient's as one band; outlined when chosen. */
function strip(palette: GraphPalette, chosen: boolean): Picture {
  return picture(176, (g) => {
    const [x, y, w, h] = [4, 6, 168, 24];
    g.beginPath();
    g.roundRect(x, y, w, h, 5);
    g.save();
    g.clip();
    const { colors } = palette;
    if (palette.kind === "categorical") {
      colors.forEach((c, i) => {
        g.fillStyle = c;
        g.fillRect(x + (i * w) / colors.length, y, w / colors.length + 1, h);
      });
    } else {
      // Blended between its colors, as the heatmap draws it.
      const band = g.createLinearGradient(x, 0, x + w, 0);
      colors.forEach((c, i) => band.addColorStop(i / (colors.length - 1), c));
      g.fillStyle = band;
      g.fillRect(x, y, w, h);
    }
    g.restore();
    outline(g, chosen);
  });
}

/** Each point shape as an SVG path in a 36 × 36 box (a dotted one its ring's, drawn
 *  round `SHAPE_DOT`): drawn in the menus and the panel. */
const PATHS: Partial<Record<PointShape, string>> = {
  circle: "M30 18A12 12 0 1 1 6 18A12 12 0 1 1 30 18Z",
  square: "M8 8H28V28H8Z",
  diamond: "M18 4L32 18L18 32L4 18Z",
  "triangle-up": "M18 5L31 29H5Z",
  "triangle-down": "M5 7H31L18 31Z",
};
const SHAPES = GRAPH_CHOICES.pointShape;
export const SHAPE_PATHS = Object.fromEntries(SHAPES.map((s) => [s, PATHS[undotted(s)]!])) as Record<
  PointShape,
  string
>;
export const SHAPE_DOT = "M21 18A3 3 0 1 1 15 18A3 3 0 1 1 21 18Z";

/** `shape` in `color` (filled, or a ring round a dot), ringed when chosen. */
function mark(color: string, shape: PointShape, chosen: boolean): Picture {
  return picture(HEIGHT, (g) => {
    const path = new Path2D(SHAPE_PATHS[shape]);
    g.fillStyle = color;
    if (isDotted(shape)) {
      g.strokeStyle = color;
      g.lineWidth = 3;
      g.stroke(path);
      g.fill(new Path2D(SHAPE_DOT));
    } else g.fill(path);
    outline(g, chosen, path);
  });
}

/** A color's dot, as a menu line's picture (a tag's), ringed when chosen. */
export const colorDot = (color: string, chosen: boolean) => mark(color, "circle", chosen);

/** A menu line picking color `c`, ringed when it is `current`. */
const swatch = (c: string, current: string, pick: (color: string) => void) => ({
  text: "",
  icon: mark(c, "circle", c.toLowerCase() === current.toLowerCase()),
  action: () => pick(c),
});

/** Menu lines picking each shape, drawn in `color`. */
const shapeItems = (color: string, current: PointShape, pick: (shape: PointShape) => void) =>
  SHAPES.flatMap((shape, i) => [
    ...(isDotted(shape) && !isDotted(SHAPES[i - 1]) ? [separator] : []),
    { text: "", icon: mark(color, shape, shape === current), action: () => pick(shape) },
  ]);

/** Each line's dashes in a 36-pixel picture: on and off lengths. */
export const DASH_ARRAYS: Record<LineDash, number[]> = { solid: [], dash: [7, 4], dot: [2, 4], dashdot: [7, 3, 2, 3] };
const DASHES = Object.keys(DASH_ARRAYS) as LineDash[];

/** Each fill pattern as a path in an 8 × 8 tile, repeated (the menus' and the panel's). */
export const PATTERN_PATHS: Record<FillPattern, string> = {
  diagonal: "M0 8L8 0M-2 2L2 -2M6 10L10 6",
  "back-diagonal": "M0 0L8 8M-2 6L2 10M6 -2L10 2",
  crosshatch: "M0 8L8 0M-2 2L2 -2M6 10L10 6M0 0L8 8M-2 6L2 10M6 -2L10 2",
  horizontal: "M0 4H8",
  vertical: "M4 0V8",
  grid: "M0 4H8M4 0V8",
  dots: "M4.8 4A0.8 0.8 0 1 1 3.2 4A0.8 0.8 0 1 1 4.8 4Z",
};
const PATTERNS = Object.keys(PATTERN_PATHS) as FillPattern[];

/** The chosen item's ring round a square picture. */
function ringed(g: CanvasRenderingContext2D) {
  g.beginPath();
  g.roundRect(2, 2, 32, 32, 6);
  g.lineWidth = 3;
  g.strokeStyle = ring();
  g.stroke();
}

/** A line with `dash` in `color`, ringed when chosen. */
function dashLine(color: string, dash: LineDash, chosen: boolean): Picture {
  return picture(HEIGHT, (g) => {
    g.beginPath();
    g.moveTo(6, 18);
    g.lineTo(30, 18);
    g.setLineDash(DASH_ARRAYS[dash]);
    g.lineWidth = 3;
    g.strokeStyle = color;
    g.stroke();
    g.setLineDash([]);
    if (chosen) ringed(g);
  });
}

/** A chip tinted with `color` under `pattern`, as a patterned bar is drawn; ringed when chosen. */
function patterned(color: string, pattern: FillPattern | undefined, chosen: boolean): Picture {
  return picture(HEIGHT, (g) => {
    const tile = document.createElement("canvas");
    tile.width = tile.height = 8;
    const t = tile.getContext("2d")!;
    t.strokeStyle = color;
    t.lineWidth = 1.5;
    if (pattern) t.stroke(new Path2D(PATTERN_PATHS[pattern]));
    g.beginPath();
    g.roundRect(7, 7, 22, 22, 3);
    g.fillStyle = withOpacity(color, TINT);
    g.fill();
    g.fillStyle = g.createPattern(tile, "repeat")!;
    g.fill();
    g.lineWidth = 1;
    g.strokeStyle = color;
    g.stroke();
    if (chosen) ringed(g);
  });
}

/** One of `values` from a native menu, each written by `label`, the current one checked. */
export const chooseValue = <T>(values: readonly T[], current: T, label: (v: T) => string, pick: (v: T) => void) =>
  popupMenu(values.map((v) => ({ text: label(v), checked: v === current, action: () => pick(v) })));

/** A line's dashes, drawn in `color` (every line's: a neutral gray). */
export const chooseDash = (current: LineDash, pick: (dash: LineDash) => void, color = NEUTRAL) =>
  popupMenu(
    DASHES.map((dash) => ({ text: "", icon: dashLine(color, dash, dash === current), action: () => pick(dash) })),
  );

/** The palettes under their kind, then My Palettes (only gradients when `gradients`),
 *  then whether the graph takes the colors from the last; then making a palette, and
 *  editing the graph's own, or keeping it in My Palettes if this Mac doesn't have it
 *  (a colleague's). */
export async function choosePalette(
  current: GraphPalette,
  gradients: boolean,
  act: {
    pick: (palette: GraphPalette) => void;
    reverse: () => void;
    create: (mine: GraphPalette[]) => void;
    edit: (palette: GraphPalette, mine: GraphPalette[]) => void;
  },
) {
  const mine = await loadMyPalettes();
  const own = mine.find((p) => p.name === current.name);
  const fits = (p: GraphPalette) => !gradients || p.kind !== "categorical";
  const item = (p: GraphPalette, text: string) => ({
    text,
    icon: strip(p, p.name === current.name),
    action: () => act.pick(p),
  });
  const sections = [
    ...PALETTE_KINDS.map((kind) => ({
      title: titleCase(kind),
      items: PALETTES.filter((p) => p.kind === kind && fits(p)).map((p) => item(p, p.label)),
    })),
    { title: "My Palettes", items: mine.filter(fits).map((p) => item(p, p.name)) },
  ].filter(({ items }) => items.length);
  return popupMenu(
    [
      ...sections.flatMap(({ title, items }, i) => [
        ...(i > 0 ? [separator] : []),
        { text: title, enabled: false },
        ...items,
      ]),
      separator,
      { text: "Reverse Colors", checked: current.reversed === true, action: act.reverse },
      separator,
      { text: "New Palette…", action: () => act.create(mine) },
      own
        ? { text: "Edit Palette…", action: () => act.edit(own, mine) }
        : paletteNamed(current.name)
          ? []
          : { text: "Add to My Palettes", action: () => void keepPalette(current) },
    ].flat(),
  );
}

/** A series' color among the palette's swatches, the current one ringed. */
export const chooseSwatch = (palette: GraphPalette, current: string, pick: (color: string) => void) =>
  popupMenu(swatchesOf(palette).map((c) => swatch(c, current, pick)));

/** A pattern over a series' fill (or none), drawn in its `color`. */
export const choosePattern = (
  color: string,
  current: FillPattern | undefined,
  pick: (pattern: FillPattern | undefined) => void,
) =>
  popupMenu(
    [undefined, ...PATTERNS].map((pattern) => ({
      text: "",
      icon: patterned(color, pattern, pattern === current),
      action: () => pick(pattern),
    })),
  );

// Outlines and error bars are often black, gray or white, whatever the palette.
const NEUTRALS = ["#000000", "#808080", "#FFFFFF"];
/** The palette's swatches that aren't one of those. */
const ownColors = (palette: GraphPalette) => swatchesOf(palette).filter((c) => !NEUTRALS.includes(c.toUpperCase()));

/** Menu lines picking the color of an outline or error bars (`current`; none is
 *  `SAME_AS_FILL`): first the color they take by default (`same` names it), then black,
 *  gray and white, then the palette's swatches. */
function colorItems(palette: GraphPalette, current: string | undefined, same: string, pick: (color: string) => void) {
  const chosen = current ?? SAME_AS_FILL;
  const item = (c: string) => swatch(c, chosen, pick);
  return [
    { text: same, checked: chosen === SAME_AS_FILL, action: () => pick(SAME_AS_FILL) },
    separator,
    ...NEUTRALS.map(item),
    separator,
    ...ownColors(palette).map(item),
  ];
}

/** No color: an empty dot crossed out, ringed when chosen. */
const noColor = (chosen: boolean) =>
  picture(HEIGHT, (g) => {
    const path = new Path2D(SHAPE_PATHS.circle);
    g.fillStyle = "#FFFFFF";
    g.fill(path);
    outline(g, chosen, path);
    g.beginPath();
    g.moveTo(9, 27);
    g.lineTo(27, 9);
    g.lineWidth = 2;
    g.strokeStyle = "#E5484D";
    g.stroke();
  });

/** A drawing's color, in a menu of pictures alone (narrow, as its shapes' and dashes'):
 *  first what none means (`none`: a color, as the axes' ink, or no color at all, a crossed
 *  dot), then black, gray and white, then the palette's swatches. */
export function chooseDrawingColor(
  palette: GraphPalette,
  current: string | undefined,
  none: string | null,
  pick: (color: string | undefined) => void,
) {
  const first = {
    text: "",
    icon: none ? mark(none, "circle", !current) : noColor(!current),
    action: () => pick(undefined),
  };
  const colors = [...NEUTRALS, ...ownColors(palette)].filter((c) => c.toLowerCase() !== none?.toLowerCase());
  return popupMenu([first, ...colors.map((c) => swatch(c, current ?? "", pick))]);
}

/** The color of an outline or error bars, from a native menu. */
export const chooseColor = (
  palette: GraphPalette,
  current: string | undefined,
  same: string,
  pick: (color: string) => void,
) => popupMenu(colorItems(palette, current, same, pick));

/** A point's style as the points' menu shows it (the first point's). */
interface ShownPointStyle {
  color: string;
  shape: PointShape;
  size: number;
  fill: number;
  outline: number;
  outlineColor: string;
  label: boolean;
}
type PointActions = { style: (style: PointStyle) => void; resize: (by: number) => void; reset: () => void };

/** The selected points' menu, in the Selected points section's order: their color,
 *  shape, size, fill and outline color (as `current`, the first one's), their names
 *  shown or not, and a reset. A table's cells offer it too (Point Style). */
export const chooseSelectionStyle = (palette: GraphPalette, current: ShownPointStyle, act: PointActions) =>
  popupMenu(pointStyleItems(palette, current, act));

export function pointStyleItems(palette: GraphPalette, current: ShownPointStyle, act: PointActions) {
  return [
    {
      text: "Color",
      items: swatchesOf(palette).map((c) => swatch(c, current.color, (color) => act.style({ color }))),
    },
    { text: "Shape", items: shapeItems(current.color, current.shape, (shape) => act.style({ shape })) },
    // The Size stepper's + and −, as in the Selected points section.
    { text: "Bigger", enabled: current.size < GRAPH_LIMITS.pointSize.max, action: () => act.resize(1) },
    { text: "Smaller", enabled: current.size > GRAPH_LIMITS.pointSize.min, action: () => act.resize(-1) },
    // The Fill stepper's values, by 10 %.
    {
      text: "Fill",
      items: Array.from({ length: 11 }, (_, i) => 100 - i * 10).map((percent) => ({
        text: `${percent}%`,
        checked: Math.round(current.fill * 100) === percent,
        action: () => act.style({ fill: percent / 100 }),
      })),
    },
    {
      text: "Outline Color",
      items: colorItems(palette, current.outlineColor, "Same as Fill", (outlineColor) => {
        const outline = visibleOutline(current.outline, outlineColor);
        act.style({ outlineColor, ...(outline && { outline }) });
      }),
    },
    {
      text: "Show Label",
      checked: current.label,
      action: () => act.style({ label: current.label ? undefined : true }),
    },
    separator,
    { text: "Reset Style", action: act.reset },
  ];
}

/** Points' shape, drawn in `color` (every point's: a neutral gray). */
export const chooseShape = (current: PointShape, pick: (shape: PointShape) => void, color = NEUTRAL) =>
  popupMenu(shapeItems(color, current, pick));
