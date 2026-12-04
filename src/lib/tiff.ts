// A TIFF image (TIFF 6.0, baseline): what journals ask for. Its pixels as drawn, in RGB (with
// their alpha when some are see-through), its resolution written in, compressed without loss
// (Deflate with the horizontal predictor), by the compressor the system has (CompressionStream);
// Helix as its software.
import { SOFTWARE } from "./image-stamp";

const TAG = {
  width: 256,
  height: 257,
  bitsPerSample: 258,
  compression: 259,
  photometric: 262,
  stripOffsets: 273,
  samplesPerPixel: 277,
  rowsPerStrip: 278,
  stripByteCounts: 279,
  xResolution: 282,
  yResolution: 283,
  planarConfiguration: 284,
  resolutionUnit: 296,
  software: 305,
  predictor: 317,
  extraSamples: 338,
} as const;
const [ASCII, SHORT, LONG, RATIONAL] = [2, 3, 4, 5];

/** `rgba` (`width` × `height` pixels, a row after another) as a TIFF file at `dpi`: RGB, with
 *  its alpha only when a pixel isn't opaque (a transparent background). */
export async function encodeTiff(rgba: Uint8ClampedArray, width: number, height: number, dpi: number): Promise<Blob> {
  let alpha = false;
  for (let i = 3; i < rgba.length && !alpha; i += 4) alpha = rgba[i] < 255;
  const samples = alpha ? 4 : 3;
  // Each sample less the one before it on its row (the predictor): a graph's flat colors
  // become runs of zeros, which compress tenfold.
  const row = width * samples;
  const raw = new Uint8Array(row * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      for (let s = 0; s < samples; s++) {
        const at = y * row + x * samples + s;
        const v = rgba[(y * width + x) * 4 + s];
        raw[at] = x ? v - rgba[(y * width + x - 1) * 4 + s] : v;
      }
  const strip = new Uint8Array(
    await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer(),
  );

  // The file: its header, then its directory of tags (in their order), the values that
  // don't fit in a tag, and the pixels.
  const software = [...SOFTWARE].map((c) => c.charCodeAt(0)).concat(0);
  const entries: [number, number, number, number][] = [
    [TAG.width, LONG, 1, width],
    [TAG.height, LONG, 1, height],
    [TAG.bitsPerSample, SHORT, samples, 0], // 8 each, written after the directory
    [TAG.compression, SHORT, 1, 8], // Deflate
    [TAG.photometric, SHORT, 1, 2], // RGB
    [TAG.stripOffsets, LONG, 1, 0],
    [TAG.samplesPerPixel, SHORT, 1, samples],
    [TAG.rowsPerStrip, LONG, 1, height],
    [TAG.stripByteCounts, LONG, 1, strip.length],
    [TAG.xResolution, RATIONAL, 1, 0],
    [TAG.yResolution, RATIONAL, 1, 0],
    [TAG.planarConfiguration, SHORT, 1, 1],
    [TAG.resolutionUnit, SHORT, 1, 2], // the inch
    [TAG.software, ASCII, software.length, 0],
    [TAG.predictor, SHORT, 1, 2],
    ...(alpha ? [[TAG.extraSamples, SHORT, 1, 2] as [number, number, number, number]] : []), // its alpha, unassociated
  ];
  const directory = 8;
  const bits = directory + 2 + entries.length * 12 + 4;
  const resolution = bits + samples * 2 + (samples % 2) * 2;
  const words = resolution + 16;
  const pixels = words + software.length + (software.length % 2);
  // Where the tags whose values lie outside the directory point.
  const offsets: Record<number, number> = {
    [TAG.bitsPerSample]: bits,
    [TAG.stripOffsets]: pixels,
    [TAG.xResolution]: resolution,
    [TAG.yResolution]: resolution + 8,
    [TAG.software]: words,
  };

  const file = new Uint8Array(pixels + strip.length);
  const view = new DataView(file.buffer);
  file.set([0x49, 0x49, 42, 0]); // "II": little-endian, then 42
  view.setUint32(4, directory, true);
  view.setUint16(directory, entries.length, true);
  entries.forEach(([tag, type, count, value], i) => {
    const e = directory + 2 + i * 12;
    view.setUint16(e, tag, true);
    view.setUint16(e + 2, type, true);
    view.setUint32(e + 4, count, true);
    const offset = offsets[tag];
    if (offset !== undefined) view.setUint32(e + 8, offset, true);
    else if (type === SHORT) view.setUint16(e + 8, value, true);
    else view.setUint32(e + 8, value, true);
  });
  for (let s = 0; s < samples; s++) view.setUint16(bits + s * 2, 8, true);
  for (const r of [resolution, resolution + 8]) {
    view.setUint32(r, dpi, true);
    view.setUint32(r + 4, 1, true);
  }
  file.set(software, words);
  file.set(strip, pixels);
  return new Blob([file], { type: "image/tiff" });
}
