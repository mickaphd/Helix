// The project's graphs to pick from, in a native menu: under their table, in sidebar order
// (Match's example, a graph placed on a figure).
import { popupMenu } from "../../native";
import { separator } from "../../menus";
import type { OutlineNode } from "../../store/use-project-store";
import type { ProjectNode } from "../../store/types";
import { GRAPHS } from ".";

type Tables = (OutlineNode & { children: OutlineNode[] })[];

/** The graphs Helix can draw (one from a newer Helix can't be read), but `except`, under their table. */
export const graphsByTable = (tables: Tables, nodes: Record<string, ProjectNode>, except?: string) =>
  tables
    .map((t) => ({
      table: t.name,
      graphs: t.children.filter((c) => c.id !== except && Object.hasOwn(GRAPHS, nodes[c.id]?.graphType ?? "")),
    }))
    .filter((t) => t.graphs.length);

/** The menu of `groups`' graphs; `checked`: the one ticked. */
export const chooseGraph = (groups: ReturnType<typeof graphsByTable>, pick: (id: string) => void, checked?: string) =>
  popupMenu(
    groups.flatMap(({ table, graphs }, i) => [
      ...(i > 0 ? [separator] : []),
      { text: table, enabled: false },
      ...graphs.map((g) => ({ text: g.name, checked: g.id === checked, action: () => pick(g.id) })),
    ]),
  );
