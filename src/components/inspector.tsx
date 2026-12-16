// The right panel: each item's note, or its settings (a graph's Format, a grouped table's
// Groups, an XY table's Replicates), full height like the sidebar, and the building blocks
// its sections share.
import * as React from "react";
import { Button, cn, IconButton } from "../ui/controls";
import {
  CaretRightIcon,
  MinusIcon,
  NoteBlankIcon,
  NoteIcon,
  PlusIcon,
  SlidersHorizontalIcon,
} from "@phosphor-icons/react";
import { SidePanel, Toolbar } from "../ui/layout";
import { clampWidth, INSPECTOR_WIDTH, useLayout } from "../store/use-layout";
import { clamp, type ProjectNode } from "../store/types";
import { useProjectActions } from "../store/use-project-store";
import { Warnings } from "./warnings";

type View = "notes" | "settings";

/** A view with the right panel: its toolbar and content on the left, the panel on the right,
 *  showing the item's note or its `settings`, as chosen. Settings chosen, an item without any
 *  (a Column table) shows no panel: its note opens only when asked for. The panel's two
 *  buttons, Notes then Settings, stay at the window's top right: in the panel when it's
 *  shown, in the toolbar when it's hidden. */
export function WithInspector({
  title,
  tags,
  tools,
  node,
  settings,
  children,
}: {
  title: string;
  tags: string[];
  /** What the view is worked on with (the drawing tools), in its toolbar. */
  tools?: React.ReactNode;
  node: ProjectNode;
  settings?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { inspector, panel, inspectorWidth, setLayout, setInspectorHere, setSettingsHere } = useLayout();
  const hasSettings = settings !== undefined;
  const shown: View = panel === "settings" ? "settings" : "notes";
  const open = inspector && (shown === "notes" || hasSettings);
  // The window knows it has a right panel (`fitWidths` keeps room for it where it shows),
  // and the View menu offers the settings where there are some.
  React.useLayoutEffect(() => {
    setInspectorHere(true);
    setSettingsHere(hasSettings);
    return () => {
      setInspectorHere(false);
      setSettingsHere(false);
    };
  }, [setInspectorHere, setSettingsHere, hasSettings]);
  const buttons = <PanelButtons shown={open ? shown : null} hasNote={Boolean(node.notes)} hasSettings={hasSettings} />;
  return (
    <div className="flex h-full">
      <div className="flex min-w-0 flex-1 flex-col">
        <Toolbar
          title={title}
          tags={tags}
          notice={<Warnings />}
          actions={
            <>
              {tools}
              {tools && !open && <div className="h-4 w-px shrink-0 bg-separator" />}
              {!open && buttons}
            </>
          }
        />
        {children}
      </div>
      <SidePanel
        side="right"
        open={open}
        width={inspectorWidth}
        minWidth={INSPECTOR_WIDTH.min}
        onResize={(width, open) => setLayout({ inspector: open, inspectorWidth: clampWidth(width, INSPECTOR_WIDTH) })}
        header={buttons}
      >
        {shown === "settings" && hasSettings ? settings : <Notes node={node} />}
      </SidePanel>
    </div>
  );
}

/** Notes, then Settings (also View ▸ Show Notes ⌥⌘N, Show Inspector ⌥⌘I): each shows the
 *  panel with its view, or hides it when shown (pressed, as the drawing tool in hand). The note's icon has
 *  lines once the item has a note. */
function PanelButtons({ shown, hasNote, hasSettings }: { shown: View | null; hasNote: boolean; hasSettings: boolean }) {
  const { setLayout } = useLayout();
  const button = (view: View, label: string, icon: React.ReactNode, enabled = true) => (
    <IconButton
      aria-label={`${shown === view ? "Hide" : "Show"} ${label}`}
      aria-pressed={shown === view}
      disabled={!enabled}
      onClick={() => setLayout(shown === view ? { inspector: false } : { inspector: true, panel: view })}
    >
      {icon}
    </IconButton>
  );
  return (
    <div className="flex shrink-0 gap-1">
      {button("notes", "Notes", hasNote ? <NoteIcon /> : <NoteBlankIcon />)}
      {button("settings", "Inspector", <SlidersHorizontalIcon />, hasSettings)}
    </div>
  );
}

/** The item's note: plain text, saved in the project as it is typed (one Undo step for a
 *  burst of typing; ⌘Z in the field is the field's own). */
function Notes({ node }: { node: ProjectNode }) {
  const { setNotes } = useProjectActions();
  return (
    <textarea
      aria-label="Notes"
      value={node.notes ?? ""}
      onChange={(e) => setNotes(node.id, e.target.value)}
      placeholder="Write a note…"
      className="block h-full w-full resize-none bg-transparent px-3 py-2 text-regular outline-none placeholder:text-secondary"
    />
  );
}

/** How the sections of a panel (`all`, in their order) fold: each by its title, every one
 *  with ⌥; open or not as this Mac last had them, for every graph, figure and table. */
export function useFold(all: readonly string[]) {
  const { openSections: open, setOpenSections } = useLayout();
  return (title: string) => ({
    collapsed: !open.has(title),
    onToggle: (every: boolean) => {
      const opening = !open.has(title);
      const next = new Set(open);
      for (const t of every ? all : [title]) {
        if (opening) next.add(t);
        else next.delete(t);
      }
      setOpenSections(next);
    },
  });
}

/** A titled inspector group with a hairline divider. Clicking the title
 *  collapses or expands it (`all`: with ⌥, its siblings too). */
export function Section({
  title,
  icon,
  action,
  collapsed,
  onToggle,
  children,
}: {
  title: string;
  /** Shown before the title, as the sidebar's icons. */
  icon?: React.ReactNode;
  action?: React.ReactNode;
  collapsed: boolean;
  onToggle: (all: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="border-b border-separator px-3 py-1 last:border-b-0">
      <div className="flex h-6 items-center justify-between">
        <button
          type="button"
          onClick={(e) => onToggle(e.altKey)}
          className="flex items-center gap-1.5 text-small-strong uppercase tracking-wide text-primary"
        >
          <CaretRightIcon className={cn("size-3.5 text-secondary transition-transform", !collapsed && "rotate-90")} />
          {icon && <span className="text-secondary [&_svg]:size-4">{icon}</span>}
          {title}
        </button>
        {action}
      </div>
      {!collapsed && <div className="flex flex-col gap-1.5 pt-1 pb-2">{children}</div>}
    </div>
  );
}

/** A setting: its name, then its control (the name names the controls for VoiceOver).
 *  `help`, what it does, said on hover (macOS's help tag), for a setting whose name doesn't
 *  say it all. */
export function Row({ label, help, children }: { label: string; help?: string; children: React.ReactNode }) {
  const id = React.useId();
  return (
    <div role="group" aria-labelledby={id} title={help} className="flex flex-col">
      <span id={id} className="flex min-h-6 items-center text-small text-secondary">
        {label}
      </span>
      {children}
    </div>
  );
}

/** A sentence among the settings: one line of it is as tall as a setting's. */
export const Hint = ({ children }: { children: React.ReactNode }) => (
  <p className="py-[5px] text-small text-secondary">{children}</p>
);

/** A setting's line, its name then its control: as tall as a stepper's buttons, so every
 *  line is, whatever its control (a switch, a color, a picture). Every text of a panel (a
 *  name over its control, a group's title, a `Hint`) takes that height: they all stand evenly. */
export const SETTING_LINE = "flex min-h-6 items-center justify-between gap-2";

/** A stepper's columns, −, its value and +: what the series' buttons line up on too. */
export const STEPPER_COLUMNS = "grid shrink-0 grid-cols-[1.5rem_2.25rem_1.5rem] items-center gap-1";

/** A minimalist −/value/+ stepper (native +/- buttons) for a bounded numeric option.
 *  `step` may be fractional, so results are rounded to avoid float drift (0.5 + 0.5 …). */
export function Stepper({
  label,
  value,
  min,
  max,
  step,
  help,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  help?: string;
  onChange: (v: number) => void;
}) {
  const round = (n: number) => Math.round(n / step) * step;
  const name = label.replace(/ \(.*\)$/, "").toLowerCase(); // for VoiceOver, without its unit
  return (
    <div className={SETTING_LINE} title={help}>
      <span className="text-small text-secondary">{label}</span>
      <div className={STEPPER_COLUMNS}>
        <Button
          size="icon"
          disabled={value <= min}
          onClick={() => onChange(clamp(round(value - step), { min, max }))}
          aria-label={`Decrease ${name}`}
        >
          <MinusIcon className="size-3.5" />
        </Button>
        <span className="text-center text-small tabular-nums">{value}</span>
        <Button
          size="icon"
          disabled={value >= max}
          onClick={() => onChange(clamp(round(value + step), { min, max }))}
          aria-label={`Increase ${name}`}
        >
          <PlusIcon className="size-3.5" />
        </Button>
      </div>
    </div>
  );
}

/** A row of a section's list (a graph's drawings, a figure's graphs): its icon, its name and
 *  what follows (`after`), a line as the sidebar's: in the accent color from edge to edge
 *  when picked. A click picks it. */
export function ItemRow({
  icon,
  name,
  after,
  picked,
  ...props
}: {
  icon: React.ReactNode;
  name: string;
  after?: React.ReactNode;
  picked: boolean;
} & Pick<React.ComponentProps<"button">, "onClick" | "onDoubleClick" | "onContextMenu">) {
  return (
    <button
      type="button"
      className={cn(
        "flex h-6 w-full min-w-0 items-center gap-1.5 px-3 text-left text-regular",
        picked && "bg-accent text-white",
      )}
      {...props}
    >
      <span className={cn("[&>svg]:size-4", picked ? "[&>svg]:text-white" : "text-secondary")}>{icon}</span>
      <span className="min-w-0 flex-1 truncate">{name}</span>
      {after}
    </button>
  );
}
