// File names from paths, as Helix shows them (window titles, Open Recent, alerts).

/** "/a/b/Tumor.hlx" → "Tumor.hlx" */
export const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** "/a/b/Tumor.hlx" → "Tumor" */
export const fileTitle = (path: string) => fileName(path).replace(/\.[^.]+$/, "");

/** "/a/b/Tumor.hlx" → "/a/b" */
export const folderOf = (path: string) => path.slice(0, path.lastIndexOf("/"));

/** `path` from the folder `from`: "/a/b", "/a/c/x.png" → "../c/x.png" */
export function relativePath(from: string, path: string) {
  const a = from.split("/").filter(Boolean);
  const b = path.split("/").filter(Boolean);
  let same = 0;
  while (same < a.length && same < b.length - 1 && a[same] === b[same]) same++;
  return [...a.slice(same).map(() => ".."), ...b.slice(same)].join("/");
}
