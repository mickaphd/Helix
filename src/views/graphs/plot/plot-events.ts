// What the user does on a drawn graph, as Plotly reports it, turned into what it means:
// a point clicked (⌘ or ⇧ adds it), points dragged over (⌘ or ⇧ held as the drag starts
// adds them), a text moved by hand, a shape drawn by hand, a press a drawing takes, a
// click that hit nothing, Escape, ⌫, a right-click.
// The graph view says what each does; this module alone knows how Plotly reports them.
import * as React from "react";
import { followText, textUnder, type PlotElement, type PlotMove } from "./plotly";
import type { PlotShape } from "../drawings/drawings";
import { typedIn } from "../../../lib/typing";
import { movedText } from "./texts";
import { keysOf } from "./selection";
import { rightPress, withCommand } from "../../../lib/platform";

interface PlotHandlers {
  /** A point clicked, by key; `add`: with ⌘ or ⇧. False when the view doesn't pick it (a
   *  drawing tool in hand): the click then counts as one that hit nothing. */
  click: (key: string, add: boolean) => boolean;
  /** The points a drag went over; `add`: ⌘ or ⇧ held as it started. */
  drag: (keys: string[], add: boolean) => void;
  /** A text dropped where it now stays: the legend (or color legend), the note, or a point's name. */
  moved: (text: NonNullable<ReturnType<typeof movedText>>) => void;
  /** A shape Plotly just drew with a drawing tool. */
  drawn: (shape: PlotShape) => void;
  /** A press on the plot with the pointer in hand: true when a drawing takes it (it is then
   *  moved, resized or picked, and no point is picked). */
  press: (e: React.MouseEvent) => boolean;
  /** A double-click that no drawing took. */
  opened: (e: React.MouseEvent) => void;
  /** ⌫ or Delete, outside a field being typed in. */
  erase: () => void;
  /** An arrow key, outside a field being typed in: by how many px; true when it moved something. */
  nudge: (dx: number, dy: number) => boolean;
  /** A click on the plot that hit no point. */
  missed: (e: React.MouseEvent) => void;
  /** Escape, outside a field being typed in. */
  escape: () => void;
  /** A right-click, over a point (its key) or not. */
  menu: (key: string | null, e: React.MouseEvent) => void;
}

// Each arrow key's direction, in px of the plot (y down).
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** Follows a drawn graph: `listen` once per element Plotly draws into, `props` on that
 *  element. The handlers are read when an event comes, so they may change on every render. */
export function usePlotEvents(handlers: PlotHandlers) {
  const latest = React.useRef(handlers);
  React.useEffect(() => {
    latest.current = handlers;
  });
  const hovered = React.useRef<string | null>(null);
  const pointClicked = React.useRef(false);
  // A press a drawing took: its click picks nothing else.
  const taken = React.useRef(false);
  const dragAdds = React.useRef(false);
  // Pressed on the plot and not yet a click: only then is Plotly's report of dragged-over
  // points the user's. It reports an empty one too when a redraw clears its rectangle.
  const pressed = React.useRef(false);
  // Escape pressed during a drag: a text goes back where it was, points dragged over aren't picked.
  const cancelled = React.useRef(false);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typedIn(e.target)) return;
      // An arrow the sidebar took (it moves its selection) is its own.
      const arrow = !e.defaultPrevented && !e.metaKey && !e.ctrlKey && !e.altKey && ARROWS[e.key];
      if (arrow) {
        const step = e.shiftKey ? 10 : 1;
        if (latest.current.nudge(arrow[0] * step, arrow[1] * step)) e.preventDefault();
      } else if (e.key === "Escape") {
        cancelled.current = pressed.current;
        latest.current.escape();
      } else if ((e.key === "Backspace" || e.key === "Delete") && !e.metaKey && !e.ctrlKey) latest.current.erase();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const drawn = React.useRef<PlotElement>(null);
  const listen = (el: PlotElement) => {
    drawn.current = el;
    el.on("plotly_click", (e) => {
      const [key] = keysOf(e.points);
      if (key) pointClicked.current = latest.current.click(key, withCommand(e.event) || e.event.shiftKey);
    });
    el.on("plotly_hover", (e) => (hovered.current = keysOf(e.points)[0] ?? null));
    el.on("plotly_unhover", () => (hovered.current = null));
    // Without an event: the drag was undone (Plotly's own double-click), nothing picked.
    el.on("plotly_selected", (e) => {
      if (!e || !pressed.current) return;
      pressed.current = false;
      latest.current.drag(cancelled.current ? [] : keysOf(e.points), dragAdds.current);
    });
    // A text moved by hand; a color legend's move comes as a restyle of its trace.
    const names = () => (el.layout.annotations ?? []).map((a) => a.name);
    const onMove = (moved: PlotMove) => {
      const shape = drawnShape(moved);
      if (shape) return latest.current.drawn(shape);
      const text = movedText(moved as Record<string, number | undefined>, names());
      if (!text) return;
      pressed.current = false; // the press moved a text: no points were dragged over
      if (!cancelled.current) latest.current.moved(text);
    };
    el.on("plotly_relayout", onMove);
    el.on("plotly_restyle", ([moved]) => onMove(moved));
  };

  // A right press (or Control-click) never reaches Plotly: it would start a drag and cover
  // the window, a cover macOS never lifts after a context menu.
  const props = {
    // A field being typed in (a drawing's words) is left before the press does anything: what
    // it holds is kept first, and ⌫ then deletes what is picked.
    onPointerDownCapture: () => document.activeElement instanceof HTMLElement && document.activeElement.blur(),
    onMouseDownCapture: (e: React.MouseEvent) => {
      if (rightPress(e)) return e.stopPropagation();
      pointClicked.current = false;
      taken.current = latest.current.press(e);
      // The second press of a double-click: what it is on opens its settings.
      if (!taken.current && e.detail === 2) {
        latest.current.opened(e);
        taken.current = true;
      }
      if (taken.current) {
        e.preventDefault();
        return e.stopPropagation();
      }
      cancelled.current = false;
      if (drawn.current && textUnder(drawn.current, e.target) !== undefined)
        followText(drawn.current, e, () => (cancelled.current = true));
      pressed.current = true;
      dragAdds.current = withCommand(e) || e.shiftKey;
    },
    // Plotly says which point was clicked just after the click itself: only then is it known
    // to have hit none.
    onClick: (e: React.MouseEvent) => {
      if (!taken.current) setTimeout(() => pointClicked.current || latest.current.missed(e));
      taken.current = false;
      pressed.current = false;
    },
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      latest.current.menu(hovered.current, e);
    },
  };
  return { listen, props };
}

// A shape drawn by hand: Plotly reports every shape, the new one last.
const drawnShape = (moved: PlotMove) => (Array.isArray(moved.shapes) ? (moved.shapes.at(-1) as PlotShape) : undefined);

/** Calls `drawn` with each shape drawn by hand on a plot of drawings alone (a figure's page),
 *  as `listen` does for a graph. Called after each draw: a plot drawn anew forgets who listened. */
export function listenDrawn(el: PlotElement, drawn: (shape: PlotShape) => void) {
  el.removeAllListeners("plotly_relayout");
  el.on("plotly_relayout", (moved) => {
    const shape = drawnShape(moved);
    if (shape) drawn(shape);
  });
}
