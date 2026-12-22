// How numbers and P values are written everywhere (results, graph notes, brackets), and
// names in menus and pickers.

/** What an error says. */
export const reason = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** A number as Helix shows it: 4 significant figures, "—" when missing; under 0.0001, always
 *  in e notation ("1.559e-7"), as one note may hold 0.0003551 and 0.0000001559. */
export function num(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return "—";
  // A one-sided 95% CI is open on one side.
  if (!Number.isFinite(value)) return value > 0 ? "∞" : "−∞";
  if (value !== 0 && Math.abs(value) < 1e-4) return value.toExponential(3).replace(/\.?0+e/, "e");
  return Number.isInteger(value) ? String(value) : Number(value.toPrecision(4)).toString();
}

/** A P value: like `num`, but "<0.0001" below 0.0001. */
export const pValue = (p: number | null | undefined) => (p != null && p < 0.0001 ? "<0.0001" : num(p));

/** "P = 0.0123", or "P < 0.0001", for notes on a graph. */
export const pText = (p: number | null | undefined) => (p != null && p < 0.0001 ? "P < 0.0001" : `P = ${num(p)}`);

/** A line's equation as results and graphs write it: "Y = 2.927*X − 0.3322" (no intercept
 *  through the origin, or of 0). */
export function lineEquation(slope: number, intercept: number | null | undefined): string {
  const term = `Y = ${num(slope)}*X`;
  return !intercept ? term : `${term} ${intercept < 0 ? "−" : "+"} ${num(Math.abs(intercept))}`;
}

/** A number placed by hand (a drag, a click on a graph): 6 significant figures, finer than
 *  a pixel, so a file keeps 0.136429, not 0.13642857142857143. */
export const placed = (n: number) => Number(n.toPrecision(6));

/** A count and its noun: "1 row", "3 rows". */
export const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

/** "A, B and C": a list as a sentence says it. */
export const andList = (items: string[]) =>
  items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}` : (items[0] ?? "");

/** Whether a P value is significant: under 0.05. */
export const isSignificant = (p: number | null | undefined): p is number => p != null && !Number.isNaN(p) && p < 0.05;

/** Prism's summary of a P value: "****" (below 0.0001) to "*" (below 0.05), else
 *  "ns"; "—" when there is none. */
export function pStars(p: number | null | undefined): string {
  if (p == null || Number.isNaN(p)) return "—";
  return p < 0.0001 ? "****" : p < 0.001 ? "***" : p < 0.01 ? "**" : p < 0.05 ? "*" : "ns";
}

// Small words stay lowercase inside a title, as in macOS menus.
const MINOR = new Set(["a", "an", "and", "as", "at", "by", "for", "in", "of", "on", "or", "the", "to", "vs"]);

/** A name as menus, pickers and labels show it ("Compare One Group to a Value"): each
 *  word capitalized, hyphenated parts too, except small words inside and one-letter
 *  symbols ("t"). Capitals already there ("ANOVA") stay. */
export function titleCase(text: string): string {
  return text.replace(/[A-Za-z][\w']*/g, (word, at: number) =>
    at > 0 && (MINOR.has(word) || word.length === 1) ? word : word[0].toUpperCase() + word.slice(1),
  );
}
