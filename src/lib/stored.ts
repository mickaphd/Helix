// What Helix keeps on this Mac between launches (local storage, one for every window): this
// Mac's choices, never a project's. Storage may be off or full: a value not read is its
// default, one not kept is simply not kept.

/** What is kept under `key`, as `read` takes it (undefined: nothing kept, or not of use).
 *  Kept as JSON; an older plain text is read as it is. */
export function readStored<T>(key: string, read: (saved: unknown) => T | undefined): T | undefined {
  try {
    const text = localStorage.getItem(key);
    if (text === null) return undefined;
    let saved: unknown = text;
    try {
      saved = JSON.parse(text);
    } catch {
      // plain text, kept before JSON
    }
    return read(saved);
  } catch {
    return undefined;
  }
}

/** Keeps `value` under `key`, as JSON. */
export function writeStored(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Not kept: the next launch starts from the default.
  }
}

/** A list of texts kept (its other entries left out), for `readStored`. */
export const texts = (kept: unknown): string[] | undefined =>
  Array.isArray(kept) ? kept.filter((t): t is string => typeof t === "string") : undefined;
