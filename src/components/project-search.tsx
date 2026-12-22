// The project's search, at the top of the sidebar (Edit ▸ Find, ⌘F): while it holds text,
// the sidebar lists what it finds in place of the project's items (lib/search.ts). Its
// filters ("#t"…) are typed, or ticked in the funnel's native menu. A result clicked, or ↑↓,
// Return, ⌘G and ⇧⌘G stepping through them, opens its item and shows it there
// (store/use-search.tsx); Escape or the clear button gives the items back.
import * as React from "react";
import { flushSync } from "react-dom";
import {
  AlignCenterHorizontalSimpleIcon,
  ChartBarHorizontalIcon,
  ChartBarIcon,
  ChartDonutIcon,
  ChartLineDownIcon,
  ChartLineIcon,
  ChartPieIcon,
  ChartScatterIcon,
  FunnelSimpleIcon,
  GridFourIcon,
  GridNineIcon,
  LayoutIcon,
  MagnifyingGlassIcon,
  SigmaIcon,
  XCircleIcon,
  type Icon,
} from "@phosphor-icons/react";
import { cn } from "../ui/controls";
import { TagDots } from "../ui/layout";
import { useOutline, useProjectStore } from "../store/use-project-store";
import { useLayout } from "../store/use-layout";
import { showFound, useSearch } from "../store/use-search";
import { FILTERS, MAX_HITS, parseQuery, searchProject, type Filter, type Hit } from "../lib/search";
import { popupMenu } from "../native";
import { separator } from "../menus";
import { colorDot } from "../views/graphs/panel/style-menus";
import { titleCase } from "../lib/format";
import { TAG_COLORS, type NodeType, type TagColor } from "../store/types";
import type { EditCommand } from "../app-menu";
import type { GraphGlyph } from "../views/graphs";

const KIND_ICONS: Record<NodeType, Icon> = {
  table: GridNineIcon,
  analysis: SigmaIcon,
  graph: ChartLineIcon,
  figure: LayoutIcon,
};
// A graph's icon says what it draws.
const GLYPH_ICONS: Record<GraphGlyph, Icon> = {
  bars: ChartBarIcon,
  hbars: ChartBarHorizontalIcon,
  points: ChartScatterIcon,
  lines: ChartLineIcon,
  box: AlignCenterHorizontalSimpleIcon,
  pie: ChartPieIcon,
  donut: ChartDonutIcon,
  cells: GridFourIcon,
  survival: ChartLineDownIcon,
};
const COLOR: Record<NodeType, string> = {
  table: "text-table",
  analysis: "text-analysis",
  graph: "text-graph",
  figure: "text-figure",
};

/** An item's icon, in its kind's color: the sidebar's and the results'. */
export function NodeIcon({ type, glyph }: { type: NodeType; glyph?: GraphGlyph }) {
  const Drawn = glyph ? GLYPH_ICONS[glyph] : KIND_ICONS[type];
  return <Drawn className={cn("size-4 shrink-0", COLOR[type])} />;
}

/** A heading of the sidebar's list, as the Finder's (Favorites, Locations), or the results'
 *  count: the first right under the search field. */
export const SectionTitle = ({ children }: { children: string }) => (
  <div className="px-3 pt-3 pb-1 text-title text-secondary select-none first:pt-0">{children}</div>
);

/** The search field, then the results while it holds text, else `children` (the items).
 *  `button`: what stands beside the field, their line then as high as a toolbar; `done`: the
 *  search is closed, the keyboard back to the items. */
export function ProjectSearch({
  button,
  done,
  children,
}: {
  button: React.ReactNode;
  done: () => void;
  children: React.ReactNode;
}) {
  const { nodes, setActiveNode } = useProjectStore();
  const { tables, figures } = useOutline();
  const { sidebar, setLayout } = useLayout();
  const [query, setQuery] = useSearch();
  const [current, setCurrent] = React.useState(-1);
  const field = React.useRef<HTMLInputElement>(null);
  const order = React.useMemo(
    () => [...tables.flatMap((t) => [t.id, ...t.children.map((c) => c.id)]), ...figures.map((f) => f.id)],
    [tables, figures],
  );
  const hits = React.useMemo(() => searchProject(nodes, order, query), [nodes, order, query]);

  const focusField = () => setTimeout(() => field.current?.select()); // after the view shows
  const show = (i: number) => {
    const hit = hits[i];
    setCurrent(i);
    setActiveNode(hit.nodeId);
    if (hit.target) showFound(hit.nodeId, hit.target);
    setTimeout(() => field.current?.focus()); // the grid shown takes the keyboard
  };
  const step = (by: 1 | -1) => {
    if (!hits.length) return focusField();
    show(current < 0 ? (by === 1 ? 0 : hits.length - 1) : (current + by + hits.length) % hits.length);
  };
  // The funnel's menu: each filter ticked while the search holds it; a pick adds or takes it away.
  const { text, filters } = parseQuery(query);
  const toggle = (filter: Filter) => {
    const on = filters.includes(filter);
    const words = query
      .trim()
      .split(/\s+/)
      .filter((w) => w && w.toLowerCase() !== `#${filter}`);
    setQuery([...words, ...(on ? [] : [`#${filter}`])].join(" ") + (on ? "" : " "));
    setCurrent(-1);
    focusField();
  };
  const filterMenu = () => {
    const item = (f: Filter) => ({
      text: `${FILTERS[f]} (#${f})`,
      checked: filters.includes(f),
      action: () => toggle(f),
    });
    void popupMenu([
      ...(["t", "a", "g", "f"] as const).map(item),
      separator,
      ...(["n", "c"] as const).map(item),
      separator,
      ...(Object.keys(TAG_COLORS) as TagColor[]).map((c) => ({
        text: `${titleCase(c)} (#${c})`,
        icon: colorDot(TAG_COLORS[c], filters.includes(c)),
        action: () => toggle(c),
      })),
    ]);
  };
  const close = () => {
    setQuery("");
    setCurrent(-1);
    setTimeout(done); // once the items are back
  };

  // Edit ▸ Find, Find Next, Find Previous; the sidebar shows first when hidden.
  React.useEffect(() => {
    const onEdit = (e: Event) => {
      const cmd = (e as CustomEvent<EditCommand>).detail;
      if (!cmd.startsWith("find")) return;
      if (!sidebar) flushSync(() => setLayout({ sidebar: true })); // a hidden sidebar takes no keyboard
      if (cmd === "find") focusField();
      else step(cmd === "find-next" ? 1 : -1);
    };
    window.addEventListener("helix:edit", onEdit);
    return () => window.removeEventListener("helix:edit", onEdit);
  });

  // The results start at their top; the items come back with the one picked in sight.
  const list = React.useRef<HTMLDivElement>(null);
  const searching = query.trim() !== "";
  React.useEffect(() => {
    if (searching) list.current?.scrollTo(0, 0);
    else list.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
  }, [searching]);

  return (
    <>
      <div className={cn("flex shrink-0 items-center gap-1 pl-2", button ? "h-13 pr-3" : "pr-2 pb-2")}>
        <div className="flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-md bg-control px-2 text-secondary">
          <MagnifyingGlassIcon className="size-4 shrink-0" />
          <input
            ref={field}
            type="text"
            aria-label="Search"
            placeholder="Search"
            value={query}
            onInput={(e) => e.stopPropagation()} // nothing to keep on quitting (`setTyping`)
            onChange={(e) => {
              setQuery(e.target.value);
              setCurrent(-1);
            }}
            onKeyDown={(e) => {
              // ↓ or Return to the next result, ↑ or ⇧Return to the one before.
              if (e.key === "Enter") step(e.shiftKey ? -1 : 1);
              else if (query.trim() && (e.key === "ArrowDown" || e.key === "ArrowUp"))
                step(e.key === "ArrowDown" ? 1 : -1);
              else if (e.key === "Escape") close();
              else return;
              e.preventDefault();
            }}
            className="min-w-0 flex-1 bg-transparent text-regular text-primary outline-none placeholder:text-secondary"
          />
          <button
            type="button"
            tabIndex={-1}
            aria-label="Filters"
            title="Filters"
            onClick={filterMenu}
            className={cn(filters.length > 0 && "text-accent")}
          >
            <FunnelSimpleIcon className="size-4" />
          </button>
          {query && (
            <button type="button" tabIndex={-1} aria-label="Clear Search" onClick={close}>
              <XCircleIcon className="size-4" />
            </button>
          )}
        </div>
        {button}
      </div>
      {/* The field stays in sight: only what is under it scrolls. */}
      <div ref={list} className="min-h-0 flex-1 overflow-y-auto">
        {searching ? (
          <Results
            tables={tables}
            figures={figures}
            hits={hits}
            query={text}
            current={current}
            show={show}
            open={(id) => {
              setCurrent(-1);
              setActiveNode(id);
            }}
          />
        ) : (
          children
        )}
      </div>
    </>
  );
}

type Outline = ReturnType<typeof useOutline>["tables"];
type Item = Outline[number]["children"][number];

/** The results in the shape of the items' tree: the tables, their analyses and graphs under
 *  them, then the figures, each shown when it or what it holds has the text; under each item, a line per text
 *  found in it, and where. An item named with the text is a result itself; one shown only to
 *  place the others is gray. Every line opens what it shows. */
function Results({
  tables,
  figures,
  hits,
  query,
  current,
  show,
  open,
}: {
  tables: Outline;
  figures: Item[];
  hits: Hit[];
  query: string;
  current: number;
  show: (i: number) => void;
  open: (id: string) => void;
}) {
  const currentRow = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => {
    currentRow.current?.scrollIntoView({ block: "nearest" });
  }, [current]);
  // Each item's results, by their place in `hits`.
  const byItem = new Map<string, number[]>();
  hits.forEach((hit, i) => byItem.set(hit.nodeId, [...(byItem.get(hit.nodeId) ?? []), i]));

  // Each line starts `left` px from the edge: the icons where the tree has them, what is
  // found under the names.
  const line = (key: string, left: number, i: number | undefined, onClick: () => void, body: React.ReactNode) => (
    <button
      key={key}
      type="button"
      ref={i !== undefined && i === current ? currentRow : undefined}
      onClick={onClick}
      style={{ paddingLeft: left }}
      className={cn(
        "flex h-6 w-full min-w-0 items-center gap-1.5 pr-4 text-left text-regular",
        i !== undefined && i === current ? "bg-accent text-white [&>svg]:text-white" : "hover:bg-control",
      )}
    >
      {body}
    </button>
  );
  const item = (node: Item, left: number) => {
    const found = byItem.get(node.id) ?? [];
    const named = found.find((i) => hits[i].where === "Name");
    return [
      line(node.id, left, named, () => (named === undefined ? open(node.id) : show(named)), [
        <NodeIcon key="icon" type={node.type} glyph={node.glyph} />,
        named === undefined ? (
          <span key="name" className="truncate text-secondary">
            {node.name}
          </span>
        ) : (
          <Marked key="name" text={node.name} query={query} />
        ),
        <TagDots
          key="tags"
          colors={node.tags?.map((c) => TAG_COLORS[c]) ?? []}
          ringed={named !== undefined && named === current && "always"}
        />,
      ]),
      // What else holds the text, under the item's name.
      ...found
        .filter((i) => i !== named)
        .map((i) =>
          line(`${i}`, left + 22, i, () => show(i), [
            <Marked key="text" text={hits[i].text} query={query} />,
            <span key="where" className={cn("ml-auto shrink-0 text-small", i !== current && "text-secondary")}>
              {hits[i].where}
            </span>,
          ]),
        ),
    ];
  };

  return (
    <div className="pb-2">
      <SectionTitle>
        {!hits.length
          ? "No results"
          : hits.length >= MAX_HITS
            ? `${MAX_HITS} results or more`
            : `${hits.length} ${hits.length === 1 ? "result" : "results"}`}
      </SectionTitle>
      {tables.flatMap((table) => {
        const children = table.children.filter((c) => byItem.has(c.id));
        if (!byItem.has(table.id) && !children.length) return [];
        return [...item(table, 32), ...children.flatMap((c) => item(c, 40))];
      })}
      {figures.flatMap((figure) => (byItem.has(figure.id) ? item(figure, 32) : []))}
    </div>
  );
}

/** A result's text on one line, from a little before what was found, which is in bold. */
function Marked({ text, query }: { text: string; query: string }) {
  const line = text.replace(/\s+/g, " ");
  const at = line.toLowerCase().indexOf(query.toLowerCase());
  if (at < 0) return <span className="truncate">{line}</span>;
  const from = Math.max(0, at - 16);
  return (
    <span className="truncate">
      {from > 0 && "…"}
      {line.slice(from, at)}
      <strong className="text-strong">{line.slice(at, at + query.length)}</strong>
      {line.slice(at + query.length)}
    </span>
  );
}
