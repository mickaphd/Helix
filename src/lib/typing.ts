/** Whether text is typed in `el`: a field (a grid cell's too), or an item's note. */
export const typedIn = (el: EventTarget | null): el is HTMLElement =>
  el instanceof HTMLInputElement ||
  el instanceof HTMLTextAreaElement ||
  (el instanceof HTMLElement && el.isContentEditable);
