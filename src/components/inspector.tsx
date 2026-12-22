// The right panel: each item's note, or its settings (a graph's Format, a grouped table's
// Groups, an XY table's Replicates), full height like the sidebar; ui/settings.tsx is what its
// sections are made of.
import * as React from "react";
import { IconButton } from "../ui/controls";
import { NoteBlankIcon, NoteIcon, SlidersHorizontalIcon } from "@phosphor-icons/react";
import { SidePanel, Toolbar } from "../ui/layout";
import { clampWidth, INSPECTOR_WIDTH, useLayout } from "../store/use-layout";
import type { ProjectNode } from "../store/types";
import { Notes } from "./notes";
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

/** Shows the settings of `section` (`group`: of one thing in it), whatever is folded or hidden:
 *  scrolled to, and lit for a moment. */
export function useReveal() {
  const { openSections, setOpenSections, setLayout } = useLayout();
  return (section: string, group?: string) => {
    setOpenSections(new Set([...openSections, section]));
    setLayout({ inspector: true, panel: "settings" });
    // Once it shows (the panel opened, the section unfolded): looked for at each frame, a second at most.
    const started = performance.now();
    const show = () => {
      const whole = document.querySelector<HTMLElement>(`[data-section="${section}"]`);
      const inside = group ? whole?.querySelector<HTMLElement>(`[data-group="${group}"]`) : whole;
      if (!inside && performance.now() - started < 1000) return void requestAnimationFrame(show);
      const part = inside || whole;
      part?.scrollIntoView({ block: "start" });
      // Lit across the whole panel (a group beyond its section's 12 px margins), held, then faded
      // as a whole: only its color changes, never its shape.
      const lit = (c: string) => ({
        background: c,
        borderRadius: 0,
        boxShadow: part === whole ? "none" : `-12px 0 ${c}, 12px 0 ${c}`,
      });
      const on = lit("color-mix(in srgb, var(--accent) 14%, transparent)");
      part?.animate([on, { ...on, offset: 0.5 }, lit("transparent")], 1800);
    };
    requestAnimationFrame(show);
  };
}
