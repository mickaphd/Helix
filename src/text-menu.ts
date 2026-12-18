// What a right-click offers in a text field, Helix's own native menu (never WebKit's, whose
// Font, Speech, Share… do nothing here): Cut, Copy, Paste, Select All, the special
// characters, and a text's style where the text has one. Edit ▸ Special Characters is the
// same submenu.
import { typedIn } from "./lib/typing";
import { popupMenu } from "./native";
import { separator as sep } from "./menus";
import { TEXT_ALIGNS, TEXT_STYLES, type Drawing, type TextAlign, type TextStyle } from "./store/types";

// Superscripts and subscripts are Unicode's own characters (mm³, CO₂), so they read the
// same everywhere (grid, menus, graphs, files); a character without one stays as it is.
const SUPERSCRIPTS = pairs(
  "0123456789+-−=()abcdefghijklmnoprstuvwxyzABDEGHIJKLMNOPRTUVW",
  "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁻⁼⁽⁾ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖʳˢᵗᵘᵛʷˣʸᶻᴬᴮᴰᴱᴳᴴᴵᴶᴷᴸᴹᴺᴼᴾᴿᵀᵁⱽᵂ",
);
const SUBSCRIPTS = pairs("0123456789+-−=()aehijklmnoprstuvx", "₀₁₂₃₄₅₆₇₈₉₊₋₋₌₍₎ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ");
function pairs(from: string, to: string): Record<string, string> {
  const into = [...to];
  return Object.fromEntries([...from].map((c, i) => [c, into[i]]));
}
// The Greek letters science writes most, then its symbols (µ, the micro sign units take),
// each with its name.
// prettier-ignore
const GREEK = [
  ["α", "Alpha"], ["β", "Beta"], ["γ", "Gamma"], ["δ", "Delta"], ["ε", "Epsilon"], ["η", "Eta"],
  ["θ", "Theta"], ["κ", "Kappa"], ["λ", "Lambda"], ["π", "Pi"], ["ρ", "Rho"], ["σ", "Sigma"],
  ["τ", "Tau"], ["φ", "Phi"], ["χ", "Chi"], ["ψ", "Psi"], ["ω", "Omega"],
  null, ["Δ", "Capital Delta"], ["Σ", "Capital Sigma"], ["Ω", "Capital Omega"],
] as const;
// prettier-ignore
const SYMBOLS = [
  ["µ", "Micro"], ["±", "Plus or Minus"], ["×", "Times"], ["°", "Degree"],
  ["≤", "Less Than or Equal To"], ["≥", "Greater Than or Equal To"],
] as const;

/** Types `text` where text is typed (a grid cell too: its idle field starts typing), as the
 *  keyboard would (its Undo, its edit). */
const insert = (text: string) => typedIn(document.activeElement) && document.execCommand("insertText", false, text);
/** A menu line typing character `c`, named. */
const character = ([c, name]: readonly [string, string]) => ({ text: `${c}\t${name}`, action: () => insert(c) });
/** The selected characters as superscripts or subscripts, selected still. */
function retype(map: Record<string, string>) {
  const field = document.activeElement;
  const mapped = (text: string) => [...text].map((c) => map[c] ?? c).join("");
  if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
    const [from, to] = [field.selectionStart ?? 0, field.selectionEnd ?? 0];
    if (from === to) return;
    const text = mapped(field.value.slice(from, to));
    insert(text);
    field.setSelectionRange(from, from + text.length);
  } else {
    // In a note.
    const selection = window.getSelection();
    const text = mapped(String(selection ?? ""));
    if (!text || !insert(text)) return;
    for (const _ of text) selection!.modify("extend", "backward", "character");
  }
}

/** Special Characters: Superscript and Subscript (with their shortcuts in the menu bar),
 *  the Greek letters and the symbols. */
export const specialCharacters = (shortcuts: boolean) => ({
  text: "Special Characters",
  items: [
    { text: "Superscript", ...(shortcuts && { accelerator: "Ctrl+CmdOrCtrl+=" }), action: () => retype(SUPERSCRIPTS) },
    { text: "Subscript", ...(shortcuts && { accelerator: "Ctrl+CmdOrCtrl+-" }), action: () => retype(SUBSCRIPTS) },
    sep,
    { text: "Greek Letters", items: GREEK.map((c) => (c ? character(c) : sep)) },
    { text: "Symbols", items: SYMBOLS.map(character) },
  ],
});

export const STYLE_NAMES: Record<TextStyle, string> = { bold: "Bold", italic: "Italic", underline: "Underline" };

/** `style` with `s` switched on or off, in the order of `TEXT_STYLES`; none: undefined. */
export function toggledStyle(style: TextStyle[] | undefined, s: TextStyle): TextStyle[] | undefined {
  const on = style?.includes(s) ? style.filter((t) => t !== s) : [...(style ?? []), s];
  const out = TEXT_STYLES.filter((t) => on.includes(t));
  return out.length ? out : undefined;
}

/** A text's style, for a field's menu: Bold, Italic, Underline, each checked while on. */
export const styleItems = (style: TextStyle[] | undefined, set: (style: TextStyle[] | undefined) => void) =>
  TEXT_STYLES.map((s) => ({
    text: STYLE_NAMES[s],
    checked: Boolean(style?.includes(s)),
    action: () => set(toggledStyle(style, s)),
  }));

export const ALIGN_NAMES: Record<TextAlign, string> = { left: "Align Left", center: "Center", right: "Align Right" };

/** Whether where its words are set shows: a text on one line fills its box. */
export const canAlign = (d: Drawing) => Boolean(d.text) && (d.kind !== "text" || d.text!.includes("\n"));

/** Where a drawing's words are set, for a menu: the one it has checked. */
export const alignItems = (d: Drawing, set: (align: Drawing["align"]) => void) =>
  TEXT_ALIGNS.map((a) => ({
    text: ALIGN_NAMES[a],
    checked: (d.align ?? "center") === a,
    enabled: canAlign(d),
    action: () => set(a === "center" ? undefined : a),
  }));

/** What a drawing's words take, for a menu: their style, then where they are set. */
export const wordsItems = (d: Drawing, change: (patch: Pick<Drawing, "textStyle" | "align">) => void) => [
  ...styleItems(d.textStyle, (textStyle) => change({ textStyle })),
  sep,
  ...alignItems(d, (align) => change({ align })),
];

/** Shows a text field's menu: what edits it, then `more` (a text's style). */
export function fieldMenu(field: HTMLElement, more: ReturnType<typeof styleItems | typeof wordsItems> = []) {
  field.focus();
  const editable = !field.matches("[readonly], :disabled");
  void popupMenu([
    ...(editable
      ? [{ item: "Cut" as const }, { item: "Copy" as const }, { item: "Paste" as const }]
      : [{ item: "Copy" as const }]),
    { item: "SelectAll" as const },
    ...(editable ? [sep, specialCharacters(false)] : []),
    ...(more.length ? [sep, ...more] : []),
  ]);
}

/** A field one types text in (not a checkbox, a radio button…). */
const isTextField = (el: EventTarget | null): el is HTMLInputElement | HTMLTextAreaElement =>
  el instanceof HTMLTextAreaElement ||
  (el instanceof HTMLInputElement && ["text", "search", "number", "email", "url", ""].includes(el.type));

/** From now on, a right-click that no part of the window answered (a table's cells, the
 *  sidebar, a graph… have their own menus) shows a text field's menu in a text field, Copy
 *  over text selected, and nothing elsewhere: never WebKit's menu. */
export function catchContextMenus() {
  window.addEventListener("contextmenu", (e) => {
    if (e.defaultPrevented) return;
    e.preventDefault();
    if (isTextField(e.target)) fieldMenu(e.target);
    else if (String(window.getSelection() ?? "")) void popupMenu([{ item: "Copy" }]);
  });
}
