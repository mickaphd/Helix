/** Whether text is typed in `el`: a field (a grid cell's too), or an item's note. */
export const typedIn = (el: EventTarget | null): el is HTMLElement =>
  el instanceof HTMLInputElement ||
  el instanceof HTMLTextAreaElement ||
  (el instanceof HTMLElement && el.isContentEditable);

/** Whether a key belongs to an input method choosing its characters (WebKit's 229: the Return
 *  that ends it comes after). */
export const composing = (e: React.KeyboardEvent) => e.nativeEvent.isComposing || e.keyCode === 229;
