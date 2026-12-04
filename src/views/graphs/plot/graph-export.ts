// Saving a graph or a figure as an image file, or copying it to the clipboard: each says
// how it is drawn (`Draw`), the rest is the same.
import { alert, pdfOf, pickSavePath, writeFile } from "../../../native";
import { loadPlotly } from "./plotly";
import type { Size } from "./sheet";
import { withoutSelection } from "./selection";
import { vectorTraces } from "./traces";
import { largestAt, PX_PER_INCH, stamped, svgStamped } from "../../../lib/image-stamp";
import { encodeTiff } from "../../../lib/tiff";

export type ExportFormat = "png" | "jpeg" | "tiff" | "svg" | "pdf";
export const EXPORT_FORMATS: { value: ExportFormat; label: string }[] = [
  { value: "png", label: "PNG" },
  { value: "jpeg", label: "JPG" },
  { value: "tiff", label: "TIFF" },
  { value: "svg", label: "SVG" },
  { value: "pdf", label: "PDF" },
];
const EXTENSION: Record<ExportFormat, string> = { png: "png", jpeg: "jpg", tiff: "tif", svg: "svg", pdf: "pdf" };
/** Whether a format draws shapes and texts, at any size: no resolution. */
export const isVector = (format: ExportFormat) => format === "svg" || format === "pdf";
/** A raster image's resolution, in dots per inch (SVG and PDF have none). */
export const RESOLUTIONS = ["150", "300", "600"] as const;
export type Resolution = (typeof RESOLUTIONS)[number];

// The folder of the last export, offered again for the next one this session.
let lastFolder: string | null = null;

// JPEG has no transparency: a transparent graph is drawn on white for it.
const WHITE = { paper_bgcolor: "#ffffff", plot_bgcolor: "#ffffff" };

const reason = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Why a raster image at `dpi` isn't made, if it isn't: told before drawing, as too large
 *  an image would hold up the whole Mac, or fail. */
function tooLarge(what: Exported, size: Size, dpi: Resolution) {
  const most = largestAt(size, Number(dpi));
  if (most.width >= size.width) return undefined;
  return what === "Graph"
    ? `At ${dpi} DPI, the largest graph Helix exports is ${most.width} × ${most.height} px. Choose a lower resolution, or make the graph smaller.`
    : `At ${dpi} DPI, a page is too large an image. Choose a lower resolution.`;
}

/** How an image is drawn: as an SVG, or a PNG or JPEG `scale` times its size in px (a
 *  data URL). */
export type Draw = (format: "svg" | "png" | "jpeg", scale: number) => Promise<string>;

/** The drawn graph `el`, without the selection ring, its points as sharp shapes. */
export const graphDraw =
  (el: HTMLElement, size: Size): Draw =>
  async (format, scale) => {
    const drawn = el as HTMLElement & { data: unknown[]; layout: object };
    const layout = format === "jpeg" ? { ...drawn.layout, ...WHITE } : drawn.layout;
    const figure = { data: vectorTraces(withoutSelection(drawn.data)), layout };
    return (await loadPlotly()).toImage(figure, { format, ...size, scale });
  };

/** What `draw` draws as an image file, Helix as its software: a raster one at `dpi`. Plotly writes no TIFF
 *  nor PDF: a TIFF takes the pixels of its PNG, a PDF is its SVG printed by macOS. */
async function toImage(draw: Draw, format: ExportFormat, dpi: Resolution) {
  const drawnAs = format === "tiff" ? "png" : format === "pdf" ? "svg" : format;
  const url = await draw(drawnAs, isVector(format) ? 1 : Number(dpi) / PX_PER_INCH);
  const image = await (await fetch(url)).blob();
  if (format === "svg") return new Blob([svgStamped(await image.text())], { type: "image/svg+xml" });
  if (format === "pdf") return pdfFrom(await image.text());
  if (format === "tiff") return tiffOf(image, Number(dpi));
  return stamped(new Uint8Array(await image.arrayBuffer()), drawnAs as "png" | "jpeg", Number(dpi));
}

/** An SVG as a PDF of its printed size: a px is 1/96 inch, a PDF's point 1/72. */
async function pdfFrom(svg: string) {
  const root = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;
  const [width, height] = [root.getAttribute("width"), root.getAttribute("height")].map(Number);
  if (!root.hasAttribute("viewBox")) root.setAttribute("viewBox", `0 0 ${width} ${height}`);
  const [w, h] = [width, height].map((px) => (px * 72) / PX_PER_INCH);
  root.setAttribute("width", String(w));
  root.setAttribute("height", String(h));
  const pdf = await pdfOf(new XMLSerializer().serializeToString(root), w, h);
  return new Blob([pdf], { type: "application/pdf" });
}

/** A PNG's pixels, exactly as drawn, as a TIFF at `dpi`. */
async function tiffOf(png: Blob, dpi: number) {
  const bitmap = await createImageBitmap(png, { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext("2d")!;
  context.drawImage(bitmap, 0, 0);
  bitmap.close(); // its size is then 0: the canvas keeps it
  const { width, height } = canvas;
  return encodeTiff(context.getImageData(0, 0, width, height).data, width, height, dpi);
}

/** What is exported, as alerts and the save panel name it. */
export type Exported = "Graph" | "Figure";

/** Saves what `draw` draws, of `size` px, as a file the user names (`name` proposed). */
export async function saveImage(
  draw: Draw,
  what: Exported,
  size: Size,
  format: ExportFormat,
  dpi: Resolution,
  name: string,
) {
  const why = !isVector(format) && tooLarge(what, size, dpi);
  if (why) return alert(`Couldn't Export the ${what}`, why, "error");
  try {
    const image = await toImage(draw, format, dpi);
    const ext = EXTENSION[format];
    // A file's name can't hold "/" (nor the Finder's ":"): a graph named "A / B" proposes "A - B".
    const fileName = `${name.replace(/[/:]/g, "-")}.${ext}`;
    const path = await pickSavePath(
      `Export ${what}`,
      lastFolder ? `${lastFolder}/${fileName}` : fileName,
      ext.toUpperCase(),
      ext,
    );
    if (!path) return;
    lastFolder = path.slice(0, path.lastIndexOf("/"));
    await writeFile(path, new Uint8Array(await image.arrayBuffer()));
  } catch (err) {
    alert(`Couldn't Export the ${what}`, reason(err), "error");
  }
}

/** Starts the clipboard write inside the click, with a promised image, as WebKit
 *  requires. Clipboard images must be raster: always PNG. */
export function copyImage(draw: Draw, what: Exported, size: Size, dpi: Resolution) {
  const why = tooLarge(what, size, dpi);
  if (why) return void alert(`Couldn't Copy the ${what}`, why, "error");
  navigator.clipboard
    .write([new ClipboardItem({ "image/png": toImage(draw, "png", dpi) })])
    .catch((err) => alert(`Couldn't Copy the ${what}`, reason(err), "error"));
}
