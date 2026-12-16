// Saving an export (a graph, a figure, a table) as a file the user names.
import { alert, pickSavePath, writeFile } from "../native";
import { folderOf } from "./paths";
import { reason } from "./format";

/** What is exported, as alerts and the save panel name it. */
export type Exported = "Graph" | "Figure" | "Table" | "Tables";

// The folder of the last export, offered again for the next one this session.
let lastFolder: string | null = null;

/** Makes the file, then asks where to save it (`name` proposed). */
export async function saveExport(
  what: Exported,
  name: string,
  ext: string,
  make: () => Promise<Uint8Array | string> | string,
) {
  try {
    const content = await make();
    // A file's name can't hold "/" (nor the Finder's ":"): "A / B" proposes "A - B".
    const fileName = `${name.replace(/[/:]/g, "-")}.${ext}`;
    const proposed = lastFolder ? `${lastFolder}/${fileName}` : fileName;
    const path = await pickSavePath(`Export ${what}`, proposed, ext.toUpperCase(), ext);
    if (!path) return;
    lastFolder = folderOf(path);
    await writeFile(path, content);
  } catch (err) {
    void alert(`Couldn't Export the ${what}`, reason(err), "error");
  }
}
