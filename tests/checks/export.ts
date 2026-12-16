/// <reference types="node" />
// Checks of export: images at their size and resolution, written into the file.
import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { GRAPH_LIMITS } from "../../src/store/types";

import { largestAt, SOFTWARE, stamped, svgStamped } from "../../src/lib/image-stamp";
import { crc32, inflateRawSync, inflateSync } from "node:zlib";
import { encodeTiff } from "../../src/lib/tiff";
import { csvOf, sheetNames, tableLines, xlsxOf } from "../../src/lib/table-file";
import { check, grouped, twoColumns } from "./shared";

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
  const out = new Uint8Array(await stamped(new Uint8Array(png), "png", 300).arrayBuffer());
  const names: string[] = [];
  for (let at = 8; at < out.length; at += 12 + out[at + 3])
    names.push(String.fromCharCode(...out.subarray(at + 4, at + 8)));
  deepStrictEqual(names, ["IHDR", "pHYs", "tEXt", "IDAT", "IEND"]);
  // Helix as its software: "Software", a 0, then its name and version.
  const text = String.fromCharCode(...out.subarray(62, 62 + out[57]));
  deepStrictEqual([text, SOFTWARE.startsWith("Helix 1.")], [`Software\0${SOFTWARE}`, true]);
  strictEqual(new DataView(out.buffer).getUint32(62 + out[57]), crc32(out.subarray(58, 62 + out[57])));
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
  const stampedJpg = [...new Uint8Array(await stamped(new Uint8Array(jpeg), "jpeg", 300).arrayBuffer())];
  // Its Exif after the JFIF header: one tag, Software, saying Helix.
  const exifLength = (stampedJpg[22] << 8) | stampedJpg[23];
  const exif = stampedJpg.slice(20, 22 + exifLength);
  deepStrictEqual([exif[0], exif[1], String.fromCharCode(...exif.slice(4, 8))], [0xff, 0xe1, "Exif"]);
  deepStrictEqual(String.fromCharCode(...exif.slice(36, 36 + SOFTWARE.length)), SOFTWARE);
  const jpg = [...stampedJpg.slice(0, 20), ...stampedJpg.slice(22 + exifLength)];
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

check("an SVG says Helix made it, in its metadata", () => {
  const svg = svgStamped('<svg xmlns="http://www.w3.org/2000/svg" width="10"><g/></svg>');
  ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="10"><metadata>'));
  ok(svg.includes(`xmp:CreatorTool="${SOFTWARE}"`) && svg.endsWith("<g/></svg>"));
});

check("a TIFF holds the pixels as drawn, its resolution, and its alpha only when some are see-through", async () => {
  // Reads a TIFF back: its tags, and its strip inflated, the predictor undone.
  const readTiff = (bytes: Uint8Array) => {
    const view = new DataView(bytes.buffer, bytes.byteOffset);
    deepStrictEqual([bytes[0], bytes[1], view.getUint16(2, true)], [0x49, 0x49, 42]);
    const dir = view.getUint32(4, true);
    const tags = new Map<number, number>();
    for (let i = 0; i < view.getUint16(dir, true); i++) {
      const e = dir + 2 + i * 12;
      const type = view.getUint16(e + 2, true);
      tags.set(view.getUint16(e, true), type === 3 ? view.getUint16(e + 8, true) : view.getUint32(e + 8, true));
    }
    const [width, height, samples] = [tags.get(256)!, tags.get(257)!, tags.get(277)!];
    const offset = tags.get(273)!;
    const raw = inflateSync(bytes.subarray(offset, offset + tags.get(279)!));
    for (let y = 0; y < height; y++)
      for (let i = samples; i < width * samples; i++)
        raw[y * width * samples + i] += raw[y * width * samples + i - samples];
    const res = tags.get(282)!;
    return { width, height, samples, raw, tags, dpi: view.getUint32(res, true) / view.getUint32(res + 4, true) };
  };
  const pixels = (alpha: number) =>
    new Uint8ClampedArray([
      255,
      0,
      0,
      255,
      10,
      200,
      30,
      255,
      10,
      200,
      30,
      alpha,
      0,
      0,
      0,
      255,
      250,
      250,
      250,
      255,
      1,
      2,
      3,
      255,
    ]);
  const opaqueBytes = new Uint8Array(await (await encodeTiff(pixels(255), 3, 2, 300)).arrayBuffer());
  const opaque = readTiff(opaqueBytes);
  // Helix as its software (tag 305: where its words lie, with their 0).
  const words = opaque.tags.get(305)!;
  strictEqual(String.fromCharCode(...opaqueBytes.subarray(words, words + SOFTWARE.length + 1)), `${SOFTWARE}\0`);
  deepStrictEqual([opaque.width, opaque.height, opaque.samples, opaque.dpi], [3, 2, 3, 300]);
  deepStrictEqual([opaque.tags.get(259), opaque.tags.get(317), opaque.tags.get(296)], [8, 2, 2]); // Deflate, predictor, inch
  deepStrictEqual(
    [...opaque.raw],
    [...pixels(255)].filter((_, i) => i % 4 !== 3),
  );
  ok(!opaque.tags.has(338));
  const clear = readTiff(new Uint8Array(await (await encodeTiff(pixels(0), 3, 2, 600)).arrayBuffer()));
  deepStrictEqual([clear.samples, clear.dpi, clear.tags.get(338)], [4, 600, 2]);
  deepStrictEqual([...clear.raw], [...pixels(0)]);
});

check("a table exports as CSV: its names on one line, excluded values blank unless asked", () => {
  const data = {
    columns: ["Title", 'Dose, "high"', "B", "C"],
    rows: [
      ["day 1", "1.5", "2", ""],
      [null, " 3 ", "two\nlines", null],
      ["", "", "", ""],
    ],
    excluded: ["0,2"],
  };
  strictEqual(csvOf(data, false), 'Title,"Dose, ""high""",B\r\nday 1,1.5,\r\n,3,"two\nlines"\r\n');
  strictEqual(csvOf(data, true).split("\r\n")[1], "day 1,1.5,2");
  // No row titles: no column for them.
  strictEqual(csvOf(twoColumns, false), "A,B\r\n1,2\r\n3,4\r\n");
  // A grouped table says each sub-column's group, and keeps them all.
  deepStrictEqual(
    tableLines(grouped(), false).map((line) => line.map((c) => c.text)),
    [
      ["Title", "A: Y1", "A: Y2", "A: Y3", "Treated: Y1", "Treated: Y2", "Treated: Y3"],
      ["r1", "a1", "a2", "a3", "", "b2", "b3"],
    ],
  );
});

check("tables export as an Excel workbook: a sheet each, numbers as numbers", async () => {
  deepStrictEqual(sheetNames(["A/B", "a-b", "x".repeat(40), "x".repeat(35), "'History'", " "]), [
    "A-B",
    "a-b (2)",
    "x".repeat(31),
    "x".repeat(27) + " (2)",
    "History (2)",
    "Table",
  ]);
  const data = {
    columns: ["Title", "A & <B>"],
    rows: [
      ["007", "1e3"],
      ["2", "n\u0001/a"],
    ],
    excluded: ["0,1"],
  };
  const bytes = Buffer.from(
    await xlsxOf(
      [
        { name: "One", data },
        { name: "Two", data: twoColumns },
      ],
      true,
    ),
  );
  // Read back from the archive's directory: each file whole, its checksum right.
  const files: Record<string, string> = {};
  const end = bytes.length - 22;
  strictEqual(bytes.readUInt32LE(end), 0x06054b50);
  for (let at = bytes.readUInt32LE(end + 16), n = 0; n < bytes.readUInt16LE(end + 10); n++) {
    const [sum, packed, size] = [16, 20, 24].map((o) => bytes.readUInt32LE(at + o));
    const named = bytes.readUInt16LE(at + 28);
    const from = bytes.readUInt32LE(at + 42) + 30 + named;
    const raw = inflateRawSync(bytes.subarray(from, from + packed));
    ok(raw.length === size && crc32(raw) === sum);
    files[bytes.toString("utf8", at + 46, at + 46 + named)] = raw.toString();
    at += 46 + named;
  }
  strictEqual(Object.keys(files).length, 7);
  ok(files["xl/workbook.xml"].includes('name="One"') && files["xl/workbook.xml"].includes('name="Two"'));
  const sheet = files["xl/worksheets/sheet1.xml"];
  ok(sheet.includes("A &amp; &lt;B&gt;"));
  ok(sheet.includes('<c r="B2" s="2"><v>1000</v></c>'), "an excluded value, a number in its own style");
  ok(sheet.includes(">007<") && sheet.includes('<c r="A3" s="0"><v>2</v></c>') && sheet.includes(">n/a<"));
});
