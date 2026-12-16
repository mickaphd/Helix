// Form controls. Thin wrappers over native HTML elements, so they get
// macOS behavior for free (native <select> popups, keyboard, accessibility).
import type * as React from "react";
import { CaretUpDownIcon } from "@phosphor-icons/react";

export const cn = (...classes: (string | false | null | undefined)[]) => classes.filter(Boolean).join(" ");

// Each stands out more while pressed.
const BUTTON = {
  default: "bg-control hover:bg-separator active:bg-primary/20",
  accent: "bg-accent text-white hover:brightness-110 active:brightness-85",
  ghost: "hover:bg-control active:bg-separator",
};

// Sizes are props, not classes: two classes for the same property (px-3 and px-0) don't
// override each other by their order in `className`, so the result would be a guess.
const SIZE = {
  regular: "h-7 px-3 text-regular",
  small: "h-5 px-1.5 text-small", // an inline action, like a section's Reset
  icon: "size-6", // a square holding one icon
};

export function Button({
  variant = "default",
  size = "regular",
  className,
  ...props
}: React.ComponentProps<"button"> & { variant?: keyof typeof BUTTON; size?: keyof typeof SIZE }) {
  return (
    <button
      type="button"
      className={cn(
        "inline-flex items-center justify-center gap-1.5 rounded-md disabled:opacity-40",
        SIZE[size],
        BUTTON[variant],
        className,
      )}
      {...props}
    />
  );
}

/** Borderless toolbar button holding a single icon, sized and weighted like an SF Symbol.
 *  Its `aria-label` is also its tooltip. */
export const IconButton = ({ className, ...props }: React.ComponentProps<"button">) => (
  <button
    type="button"
    title={props["aria-label"]}
    className={cn(
      "inline-flex size-7 items-center justify-center rounded-md text-secondary disabled:opacity-40 aria-pressed:bg-control aria-pressed:text-primary [&>svg]:size-[18px]",
      BUTTON.ghost,
      className,
    )}
    {...props}
  />
);

const FIELD = "h-7 w-full rounded-md bg-control px-2 text-regular outline-none focus:ring-2 focus:ring-accent";

export const Input = ({ className, ...props }: React.ComponentProps<"input">) => (
  <input className={cn(FIELD, className)} {...props} />
);

/** A text field of as many lines as its text holds (Return starts a new one). */
export const TextLines = ({ className, ...props }: React.ComponentProps<"textarea">) => (
  <textarea
    rows={Math.min(String(props.value ?? "").split("\n").length, 6)}
    wrap="off"
    className={cn(FIELD, "h-auto resize-none py-1", className)}
    {...props}
  />
);

/** A number field whose value is `null` while empty or invalid. */
export function NumberInput({
  value,
  onChange,
  ...props
}: Omit<React.ComponentProps<"input">, "value" | "onChange"> & {
  value: number | null;
  onChange: (value: number | null) => void;
}) {
  return (
    <input
      type="number"
      className={FIELD}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value === "" || isNaN(e.target.valueAsNumber) ? null : e.target.valueAsNumber)}
      {...props}
    />
  );
}

export function Checkbox({
  checked,
  disabled,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <input
      type="checkbox"
      className="size-3.5 accent-accent focus-visible:outline-none disabled:opacity-40"
      checked={checked}
      disabled={disabled}
      onChange={(e) => onChange(e.target.checked)}
    />
  );
}

/** A checkbox drawn as an on/off switch. */
export function Switch({
  checked,
  disabled,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <input
      type="checkbox"
      role="switch"
      checked={checked}
      disabled={disabled}
      onChange={(e) => onChange(e.target.checked)}
      className="relative h-4 w-7 shrink-0 cursor-pointer appearance-none rounded-full bg-separator transition-colors checked:bg-accent disabled:cursor-default disabled:opacity-40 before:absolute before:top-0.5 before:left-0.5 before:size-3 before:rounded-full before:bg-white before:shadow before:transition-transform checked:before:translate-x-3"
    />
  );
}

interface Option<T extends string = string> {
  value: T;
  label: React.ReactNode;
  /** The heading it is listed under, in a `Select` (after those without one). */
  group?: string;
}

/** A vertical list of radio buttons. */
export function RadioList<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (value: T) => void;
  options: Option<T>[];
}) {
  return (
    <div role="radiogroup" className="flex flex-col gap-2">
      {options.map((o) => (
        <label key={o.value} className="flex items-center gap-2 text-regular">
          <input
            type="radio"
            className="accent-accent focus-visible:outline-none"
            checked={value === o.value}
            onChange={() => onChange(o.value)}
          />
          {o.label}
        </label>
      ))}
    </div>
  );
}

/** Native popup menu, drawn as the panel's other popup buttons (⌃⌄). `placeholder` adds an
 *  empty first entry (value ""). */
export function Select<T extends string>({
  value,
  onChange,
  options,
  placeholder,
}: {
  value: T | "";
  onChange: (value: T) => void;
  options: Option<T>[];
  placeholder?: string;
}) {
  const entry = (o: Option<T>) => (
    <option key={o.value} value={o.value}>
      {o.label}
    </option>
  );
  return (
    <div className="relative">
      <select
        className={cn(FIELD, "appearance-none pr-6")}
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.filter((o) => !o.group).map(entry)}
        {[...new Set(options.flatMap((o) => o.group ?? []))].map((group) => (
          <optgroup key={group} label={group}>
            {options.filter((o) => o.group === group).map(entry)}
          </optgroup>
        ))}
      </select>
      <CaretUpDownIcon className="pointer-events-none absolute top-1/2 right-2 size-3.5 -translate-y-1/2 text-secondary" />
    </div>
  );
}

/** Mutually exclusive buttons in one pill (macOS segmented control). */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (value: T) => void;
  options: Option<T>[];
}) {
  return (
    <div className="flex rounded-md bg-control p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cn(
            "h-6 flex-1 rounded-[5px] px-2 text-small",
            value === o.value && "bg-chosen text-primary shadow-sm",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A label on the left, its control on the right. */
export const Field = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <label className="flex items-center justify-between gap-4 text-regular">
    {label}
    <div className="w-40">{children}</div>
  </label>
);
