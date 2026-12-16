// A table as a file other apps open: CSV (RFC 4180: commas, decimal points, UTF-8), for R,
// Python and any spreadsheet, or an Excel workbook, its numbers real numbers, one sheet per
// table. Both hold the column names on one line, then the rows as typed.
import type { TableData } from "../store/types";
import { excludedKey, seriesKeyOf } from "./columns";
import { isGrouped, leadOf } from "./dataset";
import { parseCell } from "./numeric";
import { zipped } from "./zip";

type ExportCell = { text: string; excluded?: boolean; title?: boolean };
type NamedTable = { name: string; data: TableData };

/** The table's lines, its names first, its excluded values blank unless `withExcluded`.
 *  Left out: the rows under the last value, the columns after it (a grouped table keeps its
 *  groups whole), and the row titles when there are none. */
export function tableLines(data: TableData, withExcluded: boolean): ExportCell[][] {
  const excluded = new Set(data.excluded);
  const grouped = isGrouped(data);
  const lead = leadOf(data);
  const rows = data.rows.map((row, r) =>
    data.columns.map((_, c): ExportCell => {
      const out = excluded.has(excludedKey(r, c));
      const text = (row[c] ?? "").trim();
      if (c === 0) return { text, title: true };
      return !out ? { text } : withExcluded ? { text, excluded: true } : { text: "" };
    }),
  );
  // What the table holds decides, excluded or not: the choice never changes its shape.
  const holds = (r: number, c: number) => Boolean(data.rows[r][c]?.trim());
  const height = data.rows.findLastIndex((row, r) => row.some((_, c) => holds(r, c))) + 1;
  const used = (c: number) => data.rows.some((_, r) => holds(r, c));
  const width = grouped ? data.columns.length : data.columns.findLastIndex((_, c) => used(c)) + 1;
  const first = used(0) ? 0 : 1;
  const names = data.columns.map((name, c) => {
    const group = seriesKeyOf(name);
    return { text: grouped && c >= lead && name !== group ? `${group}: ${name.slice(group.length + 1)}` : name };
  });
  return [names, ...rows.slice(0, height)].map((line) => line.slice(first, Math.max(width, first)));
}

/** The table as CSV. */
export function csvOf(data: TableData, withExcluded: boolean): string {
  const quoted = ({ text }: ExportCell) => (/[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);
  return tableLines(data, withExcluded)
    .map((line) => line.map(quoted).join(",") + "\r\n")
    .join("");
}

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
const TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml";

/** `text` inside XML: the characters it doesn't allow left out, a cell's longest at most. */
const xml = (text: string) =>
  text
    .replace(/[^\t\n\r -퟿-�\u{10000}-\u{10FFFF}]/gu, "")
    .slice(0, 32767)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

// The cells' styles, by their place in the workbook's list.
const [PLAIN, BOLD, EXCLUDED] = [0, 1, 2];
const STYLES = `${XML}<styleSheet xmlns="${MAIN}"><fonts count="3"><font><sz val="11"/><name val="Arial"/></font><font><b/><sz val="11"/><name val="Arial"/></font><font><i/><sz val="11"/><color rgb="FF2563EB"/><name val="Arial"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf xfId="0"/><xf xfId="0" fontId="1" applyFont="1"/><xf xfId="0" fontId="2" applyFont="1"/></cellXfs></styleSheet>`;

/** Column `c`'s letters: A… Z, AA… */
const letters = (c: number): string =>
  (c >= 26 ? letters(Math.floor(c / 26) - 1) : "") + String.fromCharCode(65 + (c % 26));

/** A sheet: the names in bold, in sight while scrolling, each column as wide as it needs. */
function sheetOf(lines: ExportCell[][]): string {
  const cell = ({ text, excluded, title }: ExportCell, r: number, c: number) => {
    if (!text) return "";
    const at = `r="${letters(c)}${r + 1}" s="${r === 0 ? BOLD : excluded ? EXCLUDED : PLAIN}"`;
    const number = r === 0 ? null : parseCell(text);
    // A row titled "007" keeps its zeros.
    return number === null || (title && String(number) !== text)
      ? `<c ${at} t="inlineStr"><is><t xml:space="preserve">${xml(text)}</t></is></c>`
      : `<c ${at}><v>${number}</v></c>`;
  };
  const widths = lines[0].map((_, c) =>
    Math.min(40, 3 + lines.reduce((most, line) => Math.max(most, line[c].text.length), 5)),
  );
  const cols = widths.map((w, c) => `<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"/>`).join("");
  const rows = lines.map((line, r) => `<row r="${r + 1}">${line.map((v, c) => cell(v, r, c)).join("")}</row>`);
  return `${XML}<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${cols && `<cols>${cols}</cols>`}<sheetData>${rows.join("")}</sheetData></worksheet>`;
}

/** Each table's name as Excel takes a sheet's: 31 characters at most, none of []:*?/\, no
 *  quote at an end, not "History", no two alike in any case ("Table 1 (2)"). */
export function sheetNames(names: string[]): string[] {
  const taken = new Set(["history"]);
  return names.map((name) => {
    const plain =
      name
        .replace(/[[\]:*?/\\]/g, "-")
        .replace(/^'+|'+$/g, "")
        .trim() || "Table";
    let sheet = plain.slice(0, 31).trim();
    for (let n = 2; taken.has(sheet.toLowerCase()); n++) {
      const end = ` (${n})`;
      sheet = plain.slice(0, 31 - end.length).trim() + end;
    }
    taken.add(sheet.toLowerCase());
    return sheet;
  });
}

/** The tables as an Excel workbook, a sheet each. */
export function xlsxOf(tables: NamedTable[], withExcluded: boolean) {
  const names = sheetNames(tables.map((t) => t.name));
  const each = (line: (n: number, name: string) => string) => names.map((name, i) => line(i + 1, name)).join("");
  return zipped({
    "[Content_Types].xml": `${XML}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${TYPE}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${TYPE}.styles+xml"/>${each((n) => `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="${TYPE}.worksheet+xml"/>`)}</Types>`,
    "_rels/.rels": `${XML}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${OFFICE}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `${XML}<workbook xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheets>${each((n, name) => `<sheet name="${xml(name)}" sheetId="${n}" r:id="rId${n}"/>`)}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `${XML}<Relationships xmlns="${PACKAGE}/relationships">${each((n) => `<Relationship Id="rId${n}" Type="${OFFICE}/worksheet" Target="worksheets/sheet${n}.xml"/>`)}<Relationship Id="rId${names.length + 1}" Type="${OFFICE}/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": STYLES,
    ...Object.fromEntries(
      tables.map((t, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetOf(tableLines(t.data, withExcluded))]),
    ),
  });
}
