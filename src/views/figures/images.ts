// The images placed on figures, never copied into the project: found from the project's
// folder first, then where they were, read once per place, shown from a blob (held once),
// exported as a data URL made then (PNG or JPEG as they are, a TIFF as a PNG: what an SVG
// anywhere shows).
import * as React from "react";
import { alert, chooseImages, firstFound, readImage } from "../../native";
import { fileName, folderOf } from "../../lib/paths";
import { IMAGE_TYPES, type PanelImage, type ProjectNode } from "../../store/types";

/** Images dropped from the Finder: `detail` their paths and where (px of the window). A
 *  figure in sight takes them (and says so: `preventDefault`). */
export const DROP_IMAGES = "helix:drop-images";
export type DroppedImages = CustomEvent<{ paths: string[]; at: { x: number; y: number } }>;

/** An image read: its blob, and its URL to show it. */
export type Loaded = { blob: Blob; url: string };

/** Where to look for `image`, in order. */
const placesOf = (image: PanelImage, project: string | null) =>
  [...new Set([image.relative && project && `${folderOf(project)}/${image.relative}`, image.path])].filter(
    (p): p is string => Boolean(p),
  );

/** The items of the project just read at `project`, each image where it is now (its folder may
 *  have moved with the project), so a save writes that; one found nowhere is left as it is. */
export async function located(nodes: Record<string, ProjectNode>, project: string) {
  const out = { ...nodes };
  for (const node of Object.values(nodes)) {
    if (!node.figure?.panels.some((p) => p.image)) continue;
    const panels = node.figure.panels.map(async (p) => {
      const path = p.image && (await firstFound(placesOf(p.image, project)));
      return path ? { ...p, image: { ...p.image!, path, relative: undefined } } : p;
    });
    out[node.id] = { ...node, figure: { ...node.figure, panels: await Promise.all(panels) } };
  }
  return out;
}

// Each image read (null: found nowhere), by its places, a new map each time (what React
// redraws with); and who to tell when one is.
let read = new Map<string, Loaded | null>();
const reading = new Set<string>();
const listeners = new Set<() => void>();

const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg" };
const extensionOf = (path: string) => path.slice(path.lastIndexOf(".") + 1).toLowerCase();
export const isImage = (path: string) => IMAGE_TYPES.includes(extensionOf(path));

/** An image's bytes as a blob, if WebKit can show them. */
async function loaded(path: string, bytes: ArrayBuffer): Promise<Loaded> {
  const blob = new Blob([bytes], { type: MIME[extensionOf(path)] ?? "image/tiff" });
  const url = URL.createObjectURL(blob);
  await decoded(url).catch((e: unknown) => {
    URL.revokeObjectURL(url);
    throw e;
  });
  return { blob, url };
}

/** An image as a data URL, for an export: a PNG or JPEG as it is, a TIFF as a PNG. */
export async function dataUrlOf({ blob, url }: Loaded): Promise<string> {
  if (blob.type !== "image/tiff")
    return new Promise((done, fail) => {
      const reader = new FileReader();
      reader.onload = () => done(reader.result as string);
      reader.onerror = fail;
      reader.readAsDataURL(blob);
    });
  const image = await decoded(url);
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  canvas.getContext("2d")!.drawImage(image, 0, 0);
  return canvas.toDataURL("image/png");
}

async function decoded(url: string) {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}

/** Reads the image at its first place that holds one, once. */
function load(places: string[]) {
  const key = places.join("\n");
  if (read.has(key) || reading.has(key)) return;
  reading.add(key);
  void (async () => {
    let found: Loaded | null = null;
    for (const path of places) {
      found = await readImage(path)
        .then((bytes) => loaded(path, bytes))
        .catch(() => null);
      if (found) break;
    }
    reading.delete(key);
    read = new Map(read).set(key, found);
    tellAll();
  })();
}

// Those found nowhere are looked for again when the window comes to the front: the
// user may have put them back meanwhile.
const tellAll = () => listeners.forEach((tell) => tell());
if (typeof window !== "undefined")
  window.addEventListener("focus", () => {
    const missing = [...read].filter(([, image]) => image === null);
    if (!missing.length) return;
    read = new Map([...read].filter(([, image]) => image !== null));
    tellAll();
  });

const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => listeners.delete(tell);
};

/** The images of `images` (undefined: none, or being read; null: found nowhere), redrawn
 *  as each is read. */
export function useImages(images: (PanelImage | undefined)[], project: string | null) {
  const all = React.useSyncExternalStore(subscribe, () => read);
  const places = images.map((image) => (image ? placesOf(image, project) : []));
  React.useEffect(() => places.forEach((p) => p.length && load(p)));
  return places.map((p) => all.get(p.join("\n")));
}

/** An image chosen on the disk, as a figure keeps it: where it is, and its size. */
export async function imageAt(path: string): Promise<PanelImage | null> {
  try {
    const url = URL.createObjectURL(new Blob([await readImage(path)]));
    const { naturalWidth: width, naturalHeight: height } = await decoded(url).finally(() => URL.revokeObjectURL(url));
    return width && height ? { path, width, height } : null;
  } catch {
    return null;
  }
}

export const imageName = (image: PanelImage) => fileName(image.path);

/** `image` looked for in an Open panel: the one chosen, or null if none was (or it can't be read). */
export async function locate(image: PanelImage): Promise<PanelImage | null> {
  const [path] = await chooseImages(`Locate “${imageName(image)}”`, IMAGE_TYPES, false);
  if (!path) return null;
  const found = await imageAt(path);
  if (!found) void alert("Couldn't Read the Image", fileName(path), "error");
  return found;
}
