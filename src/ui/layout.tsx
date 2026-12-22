// Window layout: side panels (sidebar, inspector), toolbars, and sidebar rows. The
// window's title bar is hidden (see tauri.conf.json), so the panel tops and every
// toolbar double as drag areas; the traffic lights sit centered in them.
import * as React from "react";
import { CaretRightIcon } from "@phosphor-icons/react";
import { cn } from "./controls";
import { composing } from "../lib/typing";

/** Top bar of a pane: a title, tags saying what it is (gray pills), a `notice` beside them,
 *  and buttons on the right. Short of room, the tags go and the title stays. Dragging it
 *  moves the window. Its left inset is `--toolbar-inset`: room for the traffic lights when
 *  the sidebar is hidden. */
export function Toolbar({
  title,
  tags = [],
  notice,
  actions,
}: {
  title: string;
  tags?: string[];
  notice?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div
      data-tauri-drag-region
      className="flex h-13 shrink-0 items-center gap-2 pr-3 pl-[var(--toolbar-inset,16px)] transition-[padding] duration-200"
    >
      <div className="@container pointer-events-none flex min-w-0 flex-1 items-center gap-2">
        <h1 className="truncate text-strong">{title}</h1>
        {tags.map((tag) => (
          <span
            key={tag}
            className="shrink-0 @max-3xs:hidden rounded-full bg-control px-2 py-0.5 text-small-strong text-secondary"
          >
            {tag}
          </span>
        ))}
        <div className="pointer-events-auto flex shrink-0">{notice}</div>
      </div>
      {actions}
    </div>
  );
}

/** What scrolls under a toolbar: a hairline parts them once it has scrolled, as macOS does. */
export function Scrolled({ className, ...props }: React.ComponentProps<"div">) {
  const [scrolled, setScrolled] = React.useState(false);
  return (
    <div
      {...props}
      onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 0)}
      className={cn("-mt-px overflow-auto border-t", scrolled ? "border-separator" : "border-transparent", className)}
    />
  );
}

/** The line between a panel and the content, px: part of its width. */
const HAIRLINE = 1;

/** A full-height panel on one side of the window: the sidebar (left) or the inspector
 *  (right), `width` wide, or folded away. Its inner edge drags to resize, like a native
 *  split view: `onResize` gets the wanted width, and folds the panel when it is dragged
 *  past half its minimum (back to its width before the drag, for when it opens again).
 *  The content keeps its width while folding. The header, if any, holds the panel's button, at
 *  its right end. Its content scrolls, unless it scrolls a part of its own (`scrolls` false). */
export function SidePanel({
  side,
  open,
  width,
  minWidth,
  onResize,
  header,
  footer,
  scrolls = true,
  children,
}: {
  side: "left" | "right";
  open: boolean;
  width: number;
  minWidth: number;
  onResize: (width: number, open: boolean) => void;
  header: React.ReactNode;
  footer?: React.ReactNode;
  scrolls?: boolean;
  children: React.ReactNode;
}) {
  const [resizing, setResizing] = React.useState(false);
  // Its width glides only as it folds or unfolds: in a window being resized, it would lag
  // behind what it holds.
  const [shown, setShown] = React.useState(open);
  const [folding, setFolding] = React.useState(false);
  if (open !== shown) {
    setShown(open);
    setFolding(!resizing);
  }
  const start = React.useRef({ x: 0, width });
  const inner = React.useRef<HTMLDivElement>(null);
  // A double-click on the edge fits the panel to what it holds (the sidebar to its
  // longest name), as the Finder's columns do: its width as wide as its content would be.
  const fit = () => {
    const panel = inner.current;
    if (!panel) return;
    panel.style.width = "max-content";
    const wanted = Math.ceil(panel.getBoundingClientRect().width) + HAIRLINE;
    panel.style.width = `${width - HAIRLINE}px`;
    onResize(Math.max(wanted, minWidth), true);
  };
  const resizeTo = (e: React.PointerEvent) => {
    const moved = side === "left" ? e.clientX - start.current.x : start.current.x - e.clientX;
    const wanted = start.current.width + moved;
    if (wanted < minWidth / 2) onResize(start.current.width, false);
    else onResize(wanted, true);
  };
  // The resize cursor stays on while the pointer strays over other elements.
  const setResizingTo = (on: boolean) => {
    setResizing(on);
    document.body.style.cursor = on ? "col-resize" : "";
  };

  return (
    <aside
      inert={!open && !resizing}
      style={{ width: open ? width : 0 }}
      className={cn(
        "relative flex shrink-0 overflow-hidden",
        side === "right" && "justify-end",
        open && (side === "left" ? "border-r border-separator" : "border-l border-separator"),
        folding && "transition-[width] duration-200",
      )}
      onTransitionEnd={(e) => e.target === e.currentTarget && setFolding(false)}
    >
      {/* Beside its hairline, never under it: as much room on both sides. */}
      <div ref={inner} style={{ width: width - HAIRLINE }} className="flex h-full shrink-0 flex-col">
        {header && (
          <div data-tauri-drag-region className="flex h-13 shrink-0 items-center justify-end px-3">
            {header}
          </div>
        )}
        {scrolls ? (
          <Scrolled className="min-h-0 flex-1">{children}</Scrolled>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">{children}</div>
        )}
        {footer && <div className="shrink-0 px-2 py-2">{footer}</div>}
      </div>
      <div
        className={cn("absolute inset-y-0 w-1.5 cursor-col-resize", side === "left" ? "right-0" : "left-0")}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          start.current = { x: e.clientX, width };
          setResizingTo(true);
        }}
        onPointerMove={(e) => resizing && resizeTo(e)}
        onPointerUp={() => setResizingTo(false)}
        onPointerCancel={() => setResizingTo(false)}
        onDoubleClick={fit}
      />
    </aside>
  );
}

type SidebarItemProps = Omit<React.ComponentProps<"div">, "title" | "onToggle"> & {
  icon: React.ReactNode;
  /** Its tags' colors, as dots after its name (the Finder's). */
  tags?: string[];
  title: string;
  selected: boolean;
  /** Whether its children show, for a row that has some; `onToggle`'s `all`: with ⌥,
   *  every row like it too. */
  open?: boolean;
  onToggle?: (all: boolean) => void;
  /** Its name being edited in place, and what to do with the name typed (unchanged if
   *  Escape). */
  renaming?: boolean;
  onRename?: (name: string) => void;
};

/** A sidebar row. With children, it gets a disclosure triangle. The selected row is
 *  gray from edge to edge, and blue while the sidebar has the keyboard; its list is the
 *  `group` that holds the focus. */
export function SidebarItem({
  icon,
  tags,
  title,
  selected,
  open = true,
  onToggle,
  renaming,
  onRename,
  children,
  className,
  ...props
}: SidebarItemProps) {
  const hasChildren = React.Children.count(children) > 0;
  return (
    <>
      <div
        role="treeitem"
        aria-selected={selected}
        aria-expanded={hasChildren ? open : undefined}
        className={cn(
          "flex h-6 items-center gap-1.5 pr-[calc(16px-var(--inset,0px))] pl-[calc(12px+var(--indent,0px)-var(--inset,0px))] text-regular",
          selected && "bg-separator group-focus:bg-accent group-focus:text-white",
          className,
        )}
        {...props}
      >
        <button
          type="button"
          tabIndex={-1}
          aria-label={open ? "Collapse" : "Expand"}
          onClick={(e) => {
            e.stopPropagation();
            onToggle?.(e.altKey);
          }}
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          className={cn("text-secondary", selected && "group-focus:text-white", !hasChildren && "invisible")}
        >
          <CaretRightIcon className={cn("size-3.5 transition-transform", open && "rotate-90")} />
        </button>
        <span className={cn(selected && "group-focus:[&>svg]:text-white")}>{icon}</span>
        {renaming ? (
          <NameField name={title} onDone={onRename!} />
        ) : (
          <span className="truncate" title={title}>
            {title}
          </span>
        )}
        {tags && <TagDots colors={tags} ringed={selected && "focus"} />}
      </div>
      {hasChildren && open && <div className="[--indent:8px]">{children}</div>}
    </>
  );
}

/** A folder of the sidebar's list: its name, then its rows, on a light tint of its `color`;
 *  folded, its name and how many it holds. A click on its name folds or unfolds it (`all`:
 *  with ⌥), a double-click renames it. Its rows stay in line with the others. */
export function SidebarFolder({
  title,
  color,
  count,
  open,
  onToggle,
  renaming,
  onRename,
  onDoubleClick,
  className,
  children,
  header,
  ...props
}: Omit<React.ComponentProps<"div">, "title" | "onToggle"> & {
  title: string;
  color: string;
  count: number;
  open: boolean;
  onToggle: (all: boolean) => void;
  renaming: boolean;
  onRename: (name: string) => void;
  /** Its name's row: what drags it. */
  header: React.ComponentProps<"div">;
}) {
  return (
    <div
      role="group"
      className={cn("mx-2 my-1 overflow-hidden rounded-md [--inset:8px]", className)}
      style={{ background: `color-mix(in srgb, ${color} var(--folder), transparent)` }}
      {...props}
    >
      <div
        role="treeitem"
        aria-selected={false}
        aria-expanded={open}
        className="flex h-6 items-center gap-1.5 pr-[calc(16px-var(--inset))] pl-[calc(12px-var(--inset))] text-regular"
        onClick={(e) => renaming || onToggle(e.altKey)}
        onDoubleClick={onDoubleClick}
        {...header}
      >
        <CaretRightIcon className={cn("size-3.5 shrink-0 text-secondary transition-transform", open && "rotate-90")} />
        {renaming ? (
          <NameField name={title} onDone={onRename} />
        ) : (
          <span className="truncate text-title" title={title}>
            {title}
          </span>
        )}
        {!open && <span className="ml-auto text-small text-secondary tabular-nums">{count}</span>}
      </div>
      {open && children}
    </div>
  );
}

/** An item's tags, as dots after its name (the Finder's), ringed in white on a row in the
 *  accent color so a blue dot still shows: always, or while its list has the keyboard. */
export function TagDots({ colors, ringed }: { colors: string[]; ringed?: "always" | "focus" | false }) {
  if (!colors.length) return null;
  return (
    // A little more room between them while ringed, so the rings don't touch.
    <span
      className={cn("flex shrink-0 gap-0.5", ringed === "always" && "gap-1", ringed === "focus" && "group-focus:gap-1")}
    >
      {colors.map((color) => (
        <span
          key={color}
          className={cn(
            "size-2 rounded-full",
            ringed === "always" && "ring-1 ring-white",
            ringed === "focus" && "group-focus:ring-1 group-focus:ring-white",
          )}
          style={{ background: color }}
        />
      ))}
    </span>
  );
}

/** A name edited in place, as in the Finder: Return or a click away keeps it, Escape
 *  puts it back. The keys and clicks stay in the field (a right-click: a text field's menu). */
function NameField({ name, onDone }: { name: string; onDone: (name: string) => void }) {
  return (
    <input
      autoFocus
      aria-label="Name"
      defaultValue={name}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={(e) => onDone(e.currentTarget.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") e.currentTarget.value = name;
        // The keyboard goes back to the list; a click away takes it where it goes.
        if (e.key === "Escape" || (e.key === "Enter" && !composing(e)))
          e.currentTarget.closest<HTMLElement>("[role=tree]")?.focus();
      }}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
      className="h-5 min-w-0 flex-1 rounded-sm bg-surface px-1 text-primary outline-none ring-2 ring-accent"
    />
  );
}

export function EmptyState({ title, description }: { title: string; description: string }) {
  return (
    <div data-tauri-drag-region className="flex h-full flex-col items-center justify-center gap-1">
      <p className="text-strong">{title}</p>
      <p className="text-regular text-secondary">{description}</p>
    </div>
  );
}
