// File names from paths, as Helix shows them (window titles, Open Recent, alerts). A path
// of Windows ("C:\Lab\Tumor.hlx") is read on a Mac too: a project may come from a PC.

/** Where a Windows path starts: a drive, or a shared folder ("\\server\share"). */
const WINDOWS = /^([a-z]:(?=[\\/])|\\\\[^\\]+\\[^\\]+)/i;

/** `path` with "/" between its folders, which Windows takes too; a Mac's own is left as it
 *  is ("\" may be in its names). */
const slashed = (path: string) => (WINDOWS.test(path) ? path.replaceAll("\\", "/") : path);

/** "/a/b/Tumor.hlx" → "Tumor.hlx" */
export const fileName = (path: string) => slashed(path).split("/").pop()!;

/** "/a/b/Tumor.hlx" → "Tumor" */
export const fileTitle = (path: string) => fileName(path).replace(/\.[^.]+$/, "");

/** "/a/b/Tumor.hlx" → "/a/b" */
export const folderOf = (path: string) => slashed(path).replace(/\/[^/]*$/, "");

/** `path` from the file `file`'s folder: "/a/b/Tumor.hlx", "/a/c/x.png" → "../c/x.png";
 *  none between two disks of Windows, or from a Mac to a PC. */
export function relativePath(file: string, path: string): string | undefined {
  const disk = (p: string) => WINDOWS.exec(p)?.[0].toLowerCase();
  if (disk(file) !== disk(path)) return undefined;
  const a = folderOf(file).split("/").filter(Boolean);
  const b = slashed(path).split("/").filter(Boolean);
  let same = 0;
  while (same < a.length && same < b.length - 1 && a[same] === b[same]) same++;
  return [...a.slice(same).map(() => ".."), ...b.slice(same)].join("/");
}
