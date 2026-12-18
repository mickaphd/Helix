// The sidebar's folders of tables. A folder is only said by its tables (`folder`, on each):
// one without a table is gone, and an older Helix, which keeps what it doesn't know of a
// table, shows them all and loses nothing. It stands where its first table does, its others
// following it. Pure: what each edit changes, for the store to keep (`FolderEdit`).
import type { TableFolder } from "../store/types";

type Table = { id: string; folder?: TableFolder };
/** What the list shows at its first level: a table alone, or a folder and its tables. */
export type Entry<T extends Table> = { folder?: TableFolder; tables: T[] };
/** An edit of the folders: the folder each table named now has (null: none), and, when
 *  tables moved, the tables in order. */
export type FolderEdit = { folders: Record<string, TableFolder | null>; order?: string[] };

/** The tables, those of a folder together, its name and color its first table's. */
export function entriesOf<T extends Table>(tables: T[]): Entry<T>[] {
  const entries: Entry<T>[] = [];
  for (const table of tables) {
    const held = table.folder && entries.find((e) => e.folder?.id === table.folder!.id);
    if (held) held.tables.push(table);
    else entries.push({ folder: table.folder, tables: [table] });
  }
  return entries;
}

const idsOf = (entries: Entry<Table>[]) => entries.flatMap((e) => e.tables.map((t) => t.id));

/** Every table of `id`'s folder given `folder` (its new name or color), or none, each staying
 *  where it shows. */
export const refolded = (tables: Table[], id: string, folder: TableFolder | null): FolderEdit => ({
  folders: Object.fromEntries(tables.filter((t) => t.folder?.id === id).map((t) => [t.id, folder])),
  order: idsOf(entriesOf(tables)),
});

/** Table `id` put in `folder`, after its tables (a new one: where the table is). */
export function putIn(tables: Table[], id: string, folder: TableFolder): FolderEdit {
  const order = idsOf(entriesOf(tables)).filter((t) => t !== id);
  const last = tables.findLast((t) => t.id !== id && t.folder?.id === folder.id);
  if (!last) return { folders: { [id]: folder } };
  order.splice(order.indexOf(last.id) + 1, 0, id);
  return { folders: { [id]: folder }, order };
}

/** Table `id` taken out of its folder, to just after it. */
export function takeOut(tables: Table[], id: string): FolderEdit {
  const entries = entriesOf(tables);
  const from = entries.find((e) => e.tables.some((t) => t.id === id));
  return {
    folders: { [id]: null },
    order: entries.flatMap((e) => {
      const ids = e.tables.map((t) => t.id);
      return e === from ? [...ids.filter((t) => t !== id), id] : ids;
    }),
  };
}

/** Table `id` dropped before or after table `target`, so in its folder, or out of any. */
export function droppedBeside(tables: Table[], id: string, target: string, position: "before" | "after"): FolderEdit {
  const order = idsOf(entriesOf(tables)).filter((t) => t !== id);
  order.splice(order.indexOf(target) + (position === "after" ? 1 : 0), 0, id);
  return { folders: { [id]: tables.find((t) => t.id === target)?.folder ?? null }, order };
}

/** What stands at the list's first level (a folder by its id, else a table by its own) moved
 *  before or after another: a folder with its tables, a table out of any folder. */
export function droppedAround(tables: Table[], id: string, target: string, position: "before" | "after"): FolderEdit {
  const is = (e: Entry<Table>, id: string) => (e.folder?.id ?? e.tables[0].id) === id;
  const whole = entriesOf(tables).find((e) => e.folder?.id === id);
  const moved = whole ?? { tables: tables.filter((t) => t.id === id) };
  const folders = whole ? {} : { [id]: null };
  const rest = entriesOf(tables.filter((t) => !moved.tables.includes(t)));
  const at = rest.findIndex((e) => is(e, target));
  // A folder holding only the table moved has nothing left to stand before.
  if (at < 0) return { folders };
  rest.splice(at + (position === "after" ? 1 : 0), 0, moved);
  return { folders, order: idsOf(rest) };
}
