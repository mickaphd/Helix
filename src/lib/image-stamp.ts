// What Helix writes into the images it exports: a raster one's resolution (and how large an
// image it allows), and in every one, Helix as the software that made it (its version
// read from package.json: each release writes its own).
import { version } from "../../package.json";

type Bytes = Uint8Array<ArrayBuffer>;

/** The software that made a file, as it says so. */
export const SOFTWARE = `Helix ${version}`;

// Plotly draws a pixel per 1/96 inch: a graph's size, in px, is its printed size.
export const PX_PER_INCH = 96;
// The most pixels an exported image may have: the largest graph (2400 × 1800 px) at 300 DPI,
// about 170 MB to draw. At 600 DPI, that is a graph up to about 1200 × 900 px.
const MAX_PIXELS = 7500 * 5625;

/** The largest graph, in the proportions of `size`, whose image at `dpi` stays within
 *  what a Mac draws comfortably: `size` itself when it fits. */
export function largestAt(size: { width: number; height: number }, dpi: number) {
  const k = (Math.sqrt(MAX_PIXELS / (size.width * size.height)) * PX_PER_INCH) / dpi;
  return k >= 1 ? size : { width: Math.floor(size.width * k), height: Math.floor(size.height * k) };
}

/** The image with its resolution written in, so other apps place it at its printed
 *  size (without it they take 72 DPI), and Helix as its software: a PNG's pHYs and tEXt
 *  chunks, a JPEG's JFIF header and Exif's. The headers macOS adds that say 72 DPI (its
 *  Exif, Photoshop's) are left out. */
export function stamped(bytes: Bytes, format: "png" | "jpeg", dpi: number) {
  return new Blob(format === "png" ? pngStamped(bytes, dpi) : jpegStamped(bytes, dpi), { type: `image/${format}` });
}

/** An SVG with Helix as its software, in its metadata (XMP's CreatorTool). */
export const svgStamped = (svg: string) =>
  svg.replace(
    /<svg[^>]*>/,
    (open) =>
      `${open}<metadata><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:xmp="http://ns.adobe.com/xap/1.0/"><rdf:Description xmp:CreatorTool="${SOFTWARE}"/></rdf:RDF></metadata>`,
  );

const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0));
const nameAt = (bytes: Bytes, at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));

/** A PNG's chunks, its pHYs (pixels per meter) and its software (tEXt) right after its
 *  header, IHDR. */
function pngStamped(png: Bytes, dpi: number): Bytes[] {
  const ppm = Math.round(dpi / 0.0254);
  const phys = new Uint8Array(21);
  const view = new DataView(phys.buffer);
  view.setUint32(0, 9);
  phys.set(ascii("pHYs"), 4);
  view.setUint32(8, ppm);
  view.setUint32(12, ppm);
  phys[16] = 1; // the unit: the meter
  view.setUint32(17, crc32(phys.subarray(4, 17)));
  const words = ascii(`Software\0${SOFTWARE}`);
  const text = new Uint8Array(12 + words.length);
  const textView = new DataView(text.buffer);
  textView.setUint32(0, words.length);
  text.set([...ascii("tEXt"), ...words], 4);
  textView.setUint32(8 + words.length, crc32(text.subarray(4, 8 + words.length)));
  // 8 bytes of signature, then IHDR (25), then the other chunks.
  const chunks = [png.subarray(0, 33), phys, text];
  const length = new DataView(png.buffer, png.byteOffset);
  for (let at = 33; at < png.length;) {
    const end = at + 12 + length.getUint32(at);
    if (!["pHYs", "eXIf"].includes(nameAt(png, at + 4))) chunks.push(png.subarray(at, end));
    at = end;
  }
  return chunks;
}

/** A JPEG's parts: its JFIF header saying `dpi`, its Exif saying its software, then its
 *  other headers (APP0 to APP15: a color profile…) and the image. */
function jpegStamped(jpeg: Bytes, dpi: number): Bytes[] {
  const density = [dpi >> 8, dpi & 255];
  // APP0, 16 bytes long: "JFIF", version 1.1, the unit (the inch), X and Y densities, no thumbnail.
  const jfif = new Uint8Array([0xff, 0xe0, 0, 16, ...ascii("JFIF"), 0, 1, 1, 1, ...density, ...density, 0, 0]);
  // APP1: "Exif", then a little-endian TIFF header and its one directory, one tag: Software
  // (0x131, ASCII), its words (with their 0) after it, 26 bytes in.
  const words = [...ascii(SOFTWARE), 0];
  const u16 = (v: number) => [v & 255, v >> 8];
  const u32 = (v: number) => [...u16(v & 0xffff), ...u16(v >>> 16)];
  const tiff = [
    0x49,
    0x49,
    42,
    0,
    ...u32(8),
    ...u16(1),
    ...u16(0x131),
    ...u16(2),
    ...u32(words.length),
    ...u32(26),
    ...u32(0),
    ...words,
  ];
  const exif = new Uint8Array([
    0xff,
    0xe1,
    ...[(8 + tiff.length) >> 8, (8 + tiff.length) & 255],
    ...ascii("Exif"),
    0,
    0,
    ...tiff,
  ]);
  const parts = [jpeg.subarray(0, 2), jfif, exif];
  let at = 2;
  while (jpeg[at] === 0xff && jpeg[at + 1] >= 0xe0 && jpeg[at + 1] <= 0xef) {
    const end = at + 2 + ((jpeg[at + 2] << 8) | jpeg[at + 3]);
    if (!["JFIF", "Exif", "Phot"].includes(nameAt(jpeg, at + 4))) parts.push(jpeg.subarray(at, end));
    at = end;
  }
  parts.push(jpeg.subarray(at));
  return parts;
}

/** The CRC-32 a PNG chunk ends with. */
export function crc32(bytes: Bytes) {
  let c = ~0;
  for (const b of bytes) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}
