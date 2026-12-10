// A figure as an image: one SVG of the page, white, each graph's own SVG (as its export
// draws it) nested at its place and size, each image in its own (a data URL), the page's
// drawings over them; a PNG or JPEG draws that SVG in pixels.
import { graphDraw, type Draw } from "../graphs/plot/graph-export";
import type { Size } from "../graphs/plot/sheet";
import type { Rect } from "./figure";
import { dataUrlOf, type Loaded } from "./images";

const SVG = "http://www.w3.org/2000/svg";

/** An SVG data URL's markup. */
const markupOf = (url: string) => decodeURIComponent(url.slice(url.indexOf(",") + 1));

/** What a page holds, placed at `at`: a graph drawn in `el` at its own `size`, or an image. */
export type Tile = { at: Rect } & ({ el: HTMLElement; size: Size } | { image: Loaded });

/** Draws the page (`size`): its `tiles` in order, then the plot of the drawings `layer`, as
 *  large as the page. */
export const pageDraw =
  (size: Size, tiles: Tile[], layer: HTMLElement | null): Draw =>
  async (format, scale) => {
    const page = document.implementation.createDocument(SVG, "svg", null).documentElement;
    page.setAttribute("width", String(size.width));
    page.setAttribute("height", String(size.height));
    page.setAttribute("viewBox", `0 0 ${size.width} ${size.height}`);
    const white = page.appendChild(document.createElementNS(SVG, "rect"));
    for (const [k, v] of Object.entries({ width: "100%", height: "100%", fill: "#ffffff" })) white.setAttribute(k, v);
    const place = async (el: HTMLElement, own: Size, at: Rect) => {
      const svg = new DOMParser().parseFromString(markupOf(await graphDraw(el, own)("svg", 1)), "image/svg+xml");
      const nested = page.appendChild(page.ownerDocument.importNode(svg.documentElement, true)) as Element;
      for (const [k, v] of Object.entries({ x: at.x, y: at.y, width: at.width, height: at.height }))
        nested.setAttribute(k, String(v));
      nested.setAttribute("viewBox", `0 0 ${own.width} ${own.height}`);
    };
    for (const tile of tiles) {
      if ("el" in tile) await place(tile.el, tile.size, tile.at);
      else {
        const image = page.appendChild(document.createElementNS(SVG, "image"));
        const href = await dataUrlOf(tile.image);
        for (const [k, v] of Object.entries({ ...tile.at, href, preserveAspectRatio: "none" }))
          image.setAttribute(k, String(v));
      }
    }
    if (layer) await place(layer, size, { x: 0, y: 0, ...size });
    const markup = new XMLSerializer().serializeToString(page);
    const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
    if (format === "svg") return url;
    // In pixels: the SVG drawn on a canvas `scale` times its size.
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(size.width * scale);
    canvas.height = Math.round(size.height * scale);
    canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL(`image/${format}`);
  };
