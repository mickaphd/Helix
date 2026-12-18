// A note's words in bold, italic, underlined: its text in runs, each in one style. The text
// alone is the note (`notes`: what search reads, and an older Helix); its runs say how it is
// written, as long as they are of that text.
import { TEXT_STYLES, type NoteRun, type TextStyle } from "../store/types";

export const textOf = (runs: NoteRun[]) => runs.map((r) => r.text).join("");

/** `runs` with neighbors of one style joined; none when no word has a style. */
export function styledRuns(runs: NoteRun[]): NoteRun[] | undefined {
  const joined: NoteRun[] = [];
  for (const { text, style } of runs) {
    const last = joined.at(-1);
    if (!text) continue;
    if (last && (last.style ?? []).join() === (style ?? []).join()) last.text += text;
    else joined.push({ text, ...(style?.length && { style }) });
  }
  return joined.some((r) => r.style) ? joined : undefined;
}

const TAGS: Record<TextStyle, string> = { bold: "B", italic: "I", underline: "U" };

/** What an edited note holds, as runs: WebKit starts a line with a block or a <br>, the last
 *  <br> of a line only holding it open. */
export function runsIn(root: HTMLElement): NoteRun[] {
  const runs: NoteRun[] = [];
  let [any, opened, closed] = [false, false, false]; // something before; a block just opened; just closed
  const add = (text: string, style: TextStyle[]) => {
    if (closed) runs.push({ text: "\n" });
    runs.push({ text, style });
    [any, opened, closed] = [true, false, false];
  };
  const isBlock = (n: Node) => n.nodeName === "DIV" || n.nodeName === "P";
  const endsLine = (n: Node): boolean => {
    for (let at: Node | null = n; at && at !== root; at = at.parentNode) {
      if (at.nextSibling) return isBlock(at.nextSibling);
      if (at.parentNode && isBlock(at.parentNode)) return true;
    }
    return true;
  };
  const walk = (node: Node, style: TextStyle[]) => {
    for (const n of node.childNodes) {
      if (n instanceof Text) {
        if (n.data) add(n.data, style);
      } else if (n.nodeName === "BR") add(endsLine(n) ? "" : "\n", style);
      else if (isBlock(n)) {
        if (any && !opened) runs.push({ text: "\n" });
        [any, opened, closed] = [true, true, false];
        walk(n, style);
        [opened, closed] = [false, true];
      } else walk(n, [...new Set([...style, ...TEXT_STYLES.filter((s) => TAGS[s] === n.nodeName)])]);
    }
  };
  walk(root, []);
  // Each style once, in their order.
  return runs.map(({ text, style }) => ({ text, style: TEXT_STYLES.filter((s) => style?.includes(s)) }));
}

/** Writes `runs` in an edited note. */
export function writeRuns(root: HTMLElement, runs: NoteRun[]) {
  root.replaceChildren(
    ...runs.map(({ text, style = [] }) =>
      style.reduce<Node>((inside, s) => {
        const tag = document.createElement(TAGS[s]);
        tag.append(inside);
        return tag;
      }, document.createTextNode(text)),
    ),
    // A last line left empty shows.
    ...(textOf(runs).endsWith("\n") ? [document.createElement("br")] : []),
  );
}
