// The sidebar: the project's tables, each with its analyses and graphs, as the Finder lists
// files: picked, renamed in place, folded, tagged, reordered by dragging, and the keyboard's
// once clicked (↑↓, ←→, Return).
import * as React from "react";
import { PlusCircleIcon, SidebarSimpleIcon } from "@phosphor-icons/react";
import { IconButton } from "../ui/controls";
import { NODE_ICONS, ProjectSearch } from "./project-search";
import { trackPointer } from "../ui/pointer";
import { SidePanel, SidebarItem } from "../ui/layout";
import { popupMenu } from "../native";
import { useOutline, useProjectActions, type OutlineNode } from "../store/use-project-store";
import { removeWithConfirm } from "../store/use-document";
import { NODE_NAMES, TAG_COLORS, type TagColor } from "../store/types";
import { colorDot } from "../views/graphs/panel/style-menus";
import { titleCase } from "../lib/format";
import { clampWidth, SIDEBAR_WIDTH, useLayout } from "../store/use-layout";

/** What's currently being dragged. Tables reorder among tables; children reorder
 *  only among siblings of the same table (never across tables, never into a table). */
type DragInfo = { kind: "table" | "child"; id: string; parentId: string | null };
type DropTarget = { id: string; position: "before" | "after" };
type RowDnd = { id: string; onPointerDown: (e: React.PointerEvent) => void };

/** Move `sourceId` to just before/after `targetId` within an ordered id list. */
function move(order: string[], sourceId: string, targetId: string, position: "before" | "after"): string[] {
  const without = order.filter((id) => id !== sourceId);
  const targetIdx = without.indexOf(targetId);
  if (targetIdx === -1) return order;
  const insertAt = position === "before" ? targetIdx : targetIdx + 1;
  return [...without.slice(0, insertAt), sourceId, ...without.slice(insertAt)];
}

const dropClass = (target: DropTarget | null, id: string): string => {
  if (target?.id !== id) return "";
  // Inset shadow draws a Finder-style insertion line without shifting layout.
  return target.position === "before"
    ? "shadow-[inset_0_2px_0_0_var(--color-accent)]"
    : "shadow-[inset_0_-2px_0_0_var(--color-accent)]";
};

// Reordering uses plain pointer events + elementFromPoint hit-testing on the rows'
// DOM `id`s (no HTML5 drag and drop: the native shell handles file drops itself).
const rowDomId = (kind: DragInfo["kind"], id: string, parentId: string | null) =>
  `sidebar-row:${kind}:${parentId ?? ""}:${id}`;

function parseRowDomId(domId: string): DragInfo | null {
  const m = domId.match(/^sidebar-row:(table|child):([^:]*):(.+)$/);
  return m ? { kind: m[1] as DragInfo["kind"], parentId: m[2] || null, id: m[3] } : null;
}

/** Shows or hides the sidebar (View ▸ Hide Sidebar, ⌘B). It sits at the sidebar's right
 *  edge, facing the inspector button; with the sidebar hidden, the shell shows it
 *  beside the traffic lights. */
export function SidebarToggle({ className }: { className?: string }) {
  const { sidebar, setLayout } = useLayout();
  return (
    <IconButton
      aria-label={sidebar ? "Hide Sidebar" : "Show Sidebar"}
      className={className}
      onClick={() => setLayout({ sidebar: !sidebar })}
    >
      <SidebarSimpleIcon />
    </IconButton>
  );
}

export function ProjectSidebar() {
  // The outline, not the whole project: editing a table or a graph doesn't redraw the sidebar.
  const { tables, activeNodeId } = useOutline();
  const {
    get,
    setActiveNode,
    renameNode,
    removeNode,
    duplicateNode,
    openSelector,
    reorderTables,
    reorderChildren,
    setTags,
  } = useProjectActions();
  const { sidebar, sidebarWidth, setLayout } = useLayout();

  const dragInfo = React.useRef<DragInfo | null>(null);
  const dropTargetRef = React.useRef<DropTarget | null>(null);
  const [dropTarget, setDropTarget] = React.useState<DropTarget | null>(null);
  const [draggingId, setDraggingId] = React.useState<string | null>(null);
  // Removes the drag's window listeners; set only while dragging.
  const cleanupRef = React.useRef<(() => void) | null>(null);

  // A drag cut short by unmounting (its row deleted) is torn down too.
  React.useEffect(() => () => cleanupRef.current?.(), []);

  const allowed = (src: DragInfo, kind: DragInfo["kind"], parentId: string | null) =>
    kind === "table" ? src.kind === "table" : src.kind === "child" && src.parentId === parentId;

  const setTarget = (next: DropTarget | null) => {
    dropTargetRef.current = next;
    setDropTarget((prev) => (prev?.id === next?.id && prev?.position === next?.position ? prev : next));
  };

  function endDrag() {
    cleanupRef.current?.();
    cleanupRef.current = null;
    dragInfo.current = null;
    setTarget(null);
    setDraggingId(null);
    document.body.style.cursor = "";
  }

  const onPointerMove = (e: PointerEvent) => {
    const src = dragInfo.current;
    if (!src) return;
    const row = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest(
      "[id^='sidebar-row:']",
    );
    const target = row ? parseRowDomId(row.id) : null;
    if (!row || !target || target.id === src.id || !allowed(src, target.kind, target.parentId)) {
      setTarget(null);
      return;
    }
    const rect = row.getBoundingClientRect();
    const position: DropTarget["position"] = e.clientY < rect.top + rect.height / 2 ? "before" : "after";
    setTarget({ id: target.id, position });
  };

  const onPointerUp = () => {
    const src = dragInfo.current;
    const target = dropTargetRef.current;
    if (src && target) {
      // The drag's window listeners outlive renders: they read the project as it is now.
      const { rootOrder, childOrder } = get();
      if (src.kind === "table") reorderTables(move(rootOrder, src.id, target.id, target.position));
      else if (src.parentId)
        reorderChildren(src.parentId, move(childOrder[src.parentId] ?? [], src.id, target.id, target.position));
    }
    endDrag();
  };

  const rowDnd = (kind: DragInfo["kind"], id: string, parentId: string | null): RowDnd => ({
    id: rowDomId(kind, id, parentId),
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      dragInfo.current = { kind, id, parentId };
      setDraggingId(id);
      document.body.style.cursor = "grabbing";
      cleanupRef.current = trackPointer(onPointerMove, (cancelled) => (cancelled ? endDrag() : onPointerUp()));
    },
  });

  const rowClass = (id: string): string =>
    [dropClass(dropTarget, id), draggingId === id ? "opacity-40" : ""].filter(Boolean).join(" ");

  // The table, analysis or graph whose name is edited in place; the sidebar keeps the
  // keyboard after.
  const [renaming, setRenaming] = React.useState<string | null>(null);
  const rename = (node: OutlineNode, name: string) => {
    if (name.trim() && name.trim() !== node.name) renameNode(node.id, name.trim());
    setRenaming(null);
    listRef.current?.focus();
  };

  // Tables whose analyses and graphs are hidden; with ⌥, a triangle folds or unfolds them all.
  const { foldedTables: collapsed, setFoldedTables: setCollapsed } = useLayout();
  const setOpen = (id: string, open: boolean, all = false) => {
    const next = new Set(collapsed);
    for (const t of all ? tables.map((t) => t.id) : [id]) {
      if (open) next.delete(t);
      else next.add(t);
    }
    setCollapsed(next);
  };
  // An analysis or graph that comes to show (a new one, one brought back by Undo) is
  // never hidden in its folded table.
  React.useEffect(() => {
    const table = tables.find((t) => t.children.some((c) => c.id === activeNodeId));
    if (table && collapsed.has(table.id)) setOpen(table.id, true);
  }, [activeNodeId]);

  // The keyboard, as in the Finder: ↑↓ move, ←→ fold and unfold (← from an analysis
  // or graph goes to its table), Return renames. ⌘⌫ deletes, from the Table menu.
  // The sidebar keeps the keyboard once used, as in the Finder: a table's grid, which
  // takes it when it shows, gets it back from a click in the table.
  const listRef = React.useRef<HTMLDivElement>(null);
  const select = (id: string) => {
    setActiveNode(id);
    setTimeout(() => listRef.current?.focus()); // after the view shows
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const node = tables.flatMap((t) => [t, ...t.children]).find((n) => n.id === activeNodeId);
    if (!node || e.metaKey || e.altKey || e.ctrlKey) return;
    const rows = tables.flatMap((t) => [t.id, ...(collapsed.has(t.id) ? [] : t.children.map((c) => c.id))]);
    const i = rows.indexOf(node.id);
    if (e.key === "ArrowDown") select(rows[Math.min(rows.length - 1, i + 1)]);
    else if (e.key === "ArrowUp") select(rows[Math.max(0, i - 1)]);
    else if (e.key === "ArrowLeft") node.parentId ? select(node.parentId) : setOpen(node.id, false);
    else if (e.key === "ArrowRight") setOpen(node.id, true);
    else if (e.key === "Enter") setRenaming(node.id);
    else return;
    e.preventDefault();
  };

  // The Finder's tags: each color ringed while the item has it; a pick adds or takes it away.
  const tagsMenu = (node: OutlineNode) => ({
    text: "Tags",
    items: (Object.keys(TAG_COLORS) as TagColor[]).map((color) => {
      const on = node.tags?.includes(color) ?? false;
      return {
        text: titleCase(color),
        icon: colorDot(TAG_COLORS[color], on),
        action: () =>
          setTags(
            node.id,
            (Object.keys(TAG_COLORS) as TagColor[]).filter((c) => (c === color ? !on : node.tags?.includes(c))),
          ),
      };
    }),
  });

  const tableMenu = (table: OutlineNode) =>
    void popupMenu([
      { text: "New Analysis…", action: () => openSelector({ kind: "new-analysis", tableId: table.id }) },
      { text: "New Graph…", action: () => openSelector({ kind: "new-graph", tableId: table.id }) },
      { item: "Separator" },
      { text: "Rename", action: () => setRenaming(table.id) },
      tagsMenu(table),
      {
        text: "Duplicate",
        items: [
          { text: "Table Only", action: () => duplicateNode(table.id) },
          { text: "Table, Analyses and Graphs", action: () => duplicateNode(table.id, true) },
        ],
      },
      // The last table stays: a project is never empty.
      {
        text: `Delete ${NODE_NAMES.table}…`,
        enabled: tables.length > 1,
        action: () => removeWithConfirm(table, removeNode),
      },
    ]);

  const childMenu = (child: OutlineNode) =>
    void popupMenu([
      { text: "Rename", action: () => setRenaming(child.id) },
      tagsMenu(child),
      { text: "Duplicate", action: () => duplicateNode(child.id) },
      { item: "Separator" },
      { text: `Delete ${NODE_NAMES[child.type]}…`, action: () => removeWithConfirm(child, removeNode) },
    ]);

  return (
    <SidePanel
      side="left"
      open={sidebar}
      width={sidebarWidth}
      minWidth={SIDEBAR_WIDTH.min}
      onResize={(width, open) => setLayout({ sidebar: open, sidebarWidth: clampWidth(width, SIDEBAR_WIDTH) })}
      header={<SidebarToggle />}
      scrolls={false}
      footer={
        <IconButton aria-label="New Table…" onClick={() => openSelector({ kind: "new-table" })}>
          <PlusCircleIcon />
        </IconButton>
      }
    >
      <ProjectSearch done={() => listRef.current?.focus()}>
        <div
          ref={listRef}
          role="tree"
          aria-label="Project"
          tabIndex={0}
          className="group px-2 pb-2 outline-none"
          onKeyDown={onKeyDown}
        >
          {tables.map((table) => (
            <SidebarItem
              key={table.id}
              icon={NODE_ICONS.table}
              tags={table.tags?.map((c) => TAG_COLORS[c])}
              title={table.name}
              selected={activeNodeId === table.id}
              renaming={renaming === table.id}
              onRename={(name) => rename(table, name)}
              open={!collapsed.has(table.id)}
              onToggle={(all) => setOpen(table.id, collapsed.has(table.id), all)}
              onClick={() => select(table.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                tableMenu(table);
              }}
              className={rowClass(table.id)}
              {...rowDnd("table", table.id, null)}
            >
              {table.children.map((child) => (
                <SidebarItem
                  key={child.id}
                  icon={NODE_ICONS[child.type]}
                  tags={child.tags?.map((c) => TAG_COLORS[c])}
                  title={child.name}
                  selected={activeNodeId === child.id}
                  renaming={renaming === child.id}
                  onRename={(name) => rename(child, name)}
                  onClick={() => select(child.id)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    childMenu(child);
                  }}
                  className={rowClass(child.id)}
                  {...rowDnd("child", child.id, table.id)}
                />
              ))}
            </SidebarItem>
          ))}
        </div>
      </ProjectSearch>
    </SidePanel>
  );
}
