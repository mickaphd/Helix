// Modal dialog on the native <dialog> element: focus trapping, Esc and the
// backdrop come from the browser engine. A dialog that can be dismissed has a
// Cancel button, before its other buttons, as on macOS; Return presses its default one.
import * as React from "react";
import { Button } from "./controls";
import { composing } from "../lib/typing";

interface DialogProps {
  open: boolean;
  /** Omit to make the dialog impossible to dismiss (e.g. while a task runs). */
  onClose?: () => void;
  /** Its default button's action, which Return presses too, as on macOS. */
  onReturn?: () => void;
  title: string;
  description?: React.ReactNode;
  footer?: React.ReactNode;
  /** A button on the left, away from the others, as macOS puts Delete. */
  start?: React.ReactNode;
  /** A press outside it cancels it too: a choice holding no work (a list to pick from). */
  closesOutside?: boolean;
  /** Wider, for a list with its detail beside it. */
  wide?: boolean;
  children?: React.ReactNode;
}

export function Dialog({
  open,
  onClose,
  onReturn,
  title,
  description,
  footer,
  start,
  closesOutside,
  wide,
  children,
}: DialogProps) {
  const ref = React.useRef<HTMLDialogElement>(null);

  React.useLayoutEffect(() => {
    const dialog = ref.current!;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault(); // `open` stays the single source of truth
        onClose?.();
      }}
      // A press on the backdrop reaches the dialog itself, outside its box.
      onMouseDown={(e) => {
        if (!closesOutside || e.target !== e.currentTarget) return;
        const r = e.currentTarget.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) onClose?.();
      }}
      onKeyDown={(e) => {
        // A focused button takes Return itself (Cancel cancels).
        if (!onReturn || e.key !== "Enter" || composing(e)) return;
        if (e.target instanceof HTMLButtonElement) return;
        e.preventDefault();
        onReturn();
      }}
      className={`m-auto ${wide ? "w-[680px]" : "w-[460px]"} rounded-xl bg-surface p-5 text-primary shadow-2xl ring-1 ring-separator`}
    >
      {open && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 className="text-large-strong">{title}</h2>
            {description && <p className="text-regular text-secondary">{description}</p>}
          </div>
          {children}
          {(onClose || footer) && (
            <div className="flex justify-end gap-2">
              {start && <div className="mr-auto">{start}</div>}
              {onClose && <Button onClick={onClose}>Cancel</Button>}
              {footer}
            </div>
          )}
        </div>
      )}
    </dialog>
  );
}
