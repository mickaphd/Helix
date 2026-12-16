// A ZIP archive of text files, compressed by the system (CompressionStream): what an Excel
// workbook is (table-file.ts). No date: the file system keeps it.
import { crc32 } from "./image-stamp";

/** `files` (path → text) as an archive. */
export async function zipped(files: Record<string, string>): Promise<Uint8Array<ArrayBuffer>> {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const directory: Uint8Array<ArrayBuffer>[] = [];
  let at = 0;
  for (const [path, text] of Object.entries(files)) {
    const name = new TextEncoder().encode(path);
    const raw = new TextEncoder().encode(text);
    const stream = new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    const packed = new Uint8Array(await new Response(stream).arrayBuffer());
    // What both the file's header and its line of the directory say: version 2.0, no flag,
    // Deflate, 1 January 1980, its checksum and sizes, its name's length.
    const about = [
      [20],
      [0],
      [8],
      [0],
      [0x21],
      [crc32(raw), 4],
      [packed.length, 4],
      [raw.length, 4],
      [name.length],
      [0],
    ];
    parts.push(fields([0x04034b50, 4], ...about), name, packed);
    directory.push(fields([0x02014b50, 4], [20], ...about, [0], [0], [0], [0, 4], [at, 4]), name);
    at += 30 + name.length + packed.length;
  }
  const count = Object.keys(files).length;
  const size = directory.reduce((n, part) => n + part.length, 0);
  const end = fields([0x06054b50, 4], [0], [0], [count], [count], [size, 4], [at, 4], [0]);
  return new Uint8Array(await new Blob([...parts, ...directory, end]).arrayBuffer());
}

/** Numbers one after the other, little-endian, each on 2 bytes or as many as it says. */
function fields(...numbers: number[][]) {
  const view = new DataView(new ArrayBuffer(numbers.reduce((n, [, bytes = 2]) => n + bytes, 0)));
  let at = 0;
  for (const [value, bytes = 2] of numbers) {
    if (bytes === 4) view.setUint32(at, value, true);
    else view.setUint16(at, value, true);
    at += bytes;
  }
  return new Uint8Array(view.buffer);
}
