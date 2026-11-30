/// <reference types="node" />
// Checks of export: images at their size and resolution, written into the file.
import { deepStrictEqual, ok } from "node:assert/strict";
import { GRAPH_LIMITS } from "../../src/store/types";

import { largestAt, withDpi } from "../../src/lib/image-dpi";
import { crc32 } from "node:zlib";
import { check } from "./shared";

check("an exported image stays within what a Mac can draw", () => {
  const biggest = { width: GRAPH_LIMITS.width.max, height: GRAPH_LIMITS.height.max };
  deepStrictEqual(largestAt(biggest, 150), biggest);
  deepStrictEqual(largestAt(biggest, 300), biggest);
  const at600 = largestAt(biggest, 600);
  ok(at600.width < 1250 && Math.abs(at600.width / at600.height - 4 / 3) < 0.01, `${at600.width} × ${at600.height}`);
  ok(at600.width * at600.height * (600 / 96) ** 2 <= 7500 * 5625);
  // A size that fits is taken as it is, even one not rounded (a graph resized by hand).
  const odd = { width: 341.79, height: 460 };
  deepStrictEqual(largestAt(odd, 600), odd);
});

check("an exported image says its resolution, and none of the headers that say 72 DPI", async () => {
  const chunk = (name: string, data: number[]) => [
    0,
    0,
    0,
    data.length,
    ...[...name].map((c) => c.charCodeAt(0)),
    ...data,
    0,
    0,
    0,
    0,
  ];
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const png = [
    ...signature,
    ...chunk("IHDR", Array(13).fill(1)),
    ...chunk("eXIf", [7]),
    ...chunk("pHYs", Array(9).fill(2)),
    ...chunk("IDAT", [3]),
    ...chunk("IEND", []),
  ];
  const out = new Uint8Array(await withDpi(new Uint8Array(png), "png", 300).arrayBuffer());
  const names: string[] = [];
  for (let at = 8; at < out.length; at += 12 + out[at + 3])
    names.push(String.fromCharCode(...out.subarray(at + 4, at + 8)));
  deepStrictEqual(names, ["IHDR", "pHYs", "IDAT", "IEND"]);
  const phys = new DataView(out.buffer, 33);
  deepStrictEqual(
    [phys.getUint32(8), phys.getUint32(12), out[49], phys.getUint32(17)],
    [11811, 11811, 1, crc32(out.subarray(37, 50))],
  );
  // A JPEG: its JFIF header at 300 DPI, first; Exif and Photoshop's left out, a color profile kept.
  const segment = (marker: number, name: string) => [0xff, marker, 0, 6, ...[...name].map((c) => c.charCodeAt(0))];
  const jpeg = [
    0xff,
    0xd8,
    ...segment(0xe0, "JFIF"),
    ...segment(0xe1, "Exif"),
    ...segment(0xe2, "ICC_"),
    ...segment(0xed, "Phot"),
    0xff,
    0xdb,
    9,
  ];
  const jpg = [...new Uint8Array(await withDpi(new Uint8Array(jpeg), "jpeg", 300).arrayBuffer())];
  deepStrictEqual(jpg, [
    0xff,
    0xd8,
    0xff,
    0xe0,
    0,
    16,
    ...segment(0, "JFIF").slice(4),
    0,
    1,
    1,
    1,
    1,
    44,
    1,
    44,
    0,
    0,
    ...segment(0xe2, "ICC_"),
    0xff,
    0xdb,
    9,
  ]);
});
