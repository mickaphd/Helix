// Open Recent: the projects last opened or saved, newest first. One list for every
// window (local storage), also handed to macOS for the Dock icon's menu.
import { setRecentDocuments } from "../native";
import { readStored, texts, writeStored } from "../lib/stored";

const KEY = "helix.recent";
export const MAX_RECENTS = 10;

/** The list kept, its paths only: anything else stored there is left out. */
export const loadRecents = (): string[] => readStored(KEY, texts) ?? [];

export function saveRecents(paths: string[]) {
  writeStored(KEY, paths);
  setRecentDocuments(paths);
}
