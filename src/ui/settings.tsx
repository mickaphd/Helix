// What the right panel's sections are made of: a section, a setting's line, a stepper, a list's row.
import * as React from "react";
import { CaretRightIcon, MinusIcon, PlusIcon } from "@phosphor-icons/react";
import { Button, cn } from "./controls";

/** A titled inspector group with a hairline divider. Clicking its title, anywhere on its
 *  line, collapses or expands it (`all`: with ⌥, its siblings too). */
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
  // Held at the top, 1 px out of sight: that is how it is known to be.
  const [stuck, setStuck] = React.useState(false);
  const head = React.useCallback((el: HTMLDivElement) => {
    const observer = new IntersectionObserver(
      ([e]) => setStuck(e.intersectionRatio < 1 && e.boundingClientRect.top < e.intersectionRect.top),
      { threshold: 1 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <div data-section={title.replace(/ \(.*\)$/, "")} className="border-b border-separator last:border-b-0">
      {/* In sight while what it holds scrolls under it. */}
      <div
        ref={head}
        className={cn(
          "sticky -top-px z-10 flex h-8 items-center",
          stuck && "bg-surface shadow-[0_1px_0_var(--color-separator)]",
        )}
      >
        <button
          type="button"
          onClick={(e) => onToggle(e.altKey)}
          className="flex h-full min-w-0 flex-1 items-center gap-1.5 px-3 text-title text-primary"
        >
          <CaretRightIcon className={cn("size-3.5 text-secondary transition-transform", !collapsed && "rotate-90")} />
          {icon && <span className="text-secondary [&_svg]:size-4">{icon}</span>}
          {title}
        </button>
        {/* Its words on the settings' edge. */}
        {action && <div className="mr-1.5 flex">{action}</div>}
      </div>
      {!collapsed && <div className="flex flex-col gap-1.5 px-3 pb-3">{children}</div>}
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
  const to = (n: number) => onChange(Math.min(max, Math.max(min, Math.round(n / step) * step)));
  const name = label.replace(/ \(.*\)$/, "").toLowerCase(); // for VoiceOver, without its unit
  return (
    <div className={SETTING_LINE} title={help}>
      <span className="text-small text-secondary">{label}</span>
      <div className={STEPPER_COLUMNS}>
        <Button size="icon" disabled={value <= min} onClick={() => to(value - step)} aria-label={`Decrease ${name}`}>
          <MinusIcon className="size-3.5" />
        </Button>
        <span className="text-center text-small tabular-nums">{value}</span>
        <Button size="icon" disabled={value >= max} onClick={() => to(value + step)} aria-label={`Increase ${name}`}>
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
