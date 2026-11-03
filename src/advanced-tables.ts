import * as z from "zod/v4";
import sanitizeHtml from "sanitize-html";
import { Parser } from "htmlparser2";
import { sha256Text, stableJson } from "./export.js";
import { readHtmlTables } from "./tables.js";
import type { HtmlTable, TableCell } from "./tables.js";

const index = z.number().int().min(0).max(500);
const common = { table: index };
export const advancedTableOperationSchema = z.discriminatedUnion("operation", [
  z.object({ ...common, operation: z.literal("insert_row"), index, values: z.array(z.string().max(10000)).max(200), cell_tag: z.enum(["td", "th"]).default("td") }).strict(),
  z.object({ ...common, operation: z.literal("delete_row"), index }).strict(),
  z.object({ ...common, operation: z.literal("insert_column"), index, values: z.array(z.string().max(10000)).max(500) }).strict(),
  z.object({ ...common, operation: z.literal("delete_column"), index }).strict(),
  z.object({ ...common, operation: z.literal("merge_cells"), row: index, column: index, end_row: index, end_column: index }).strict(),
  z.object({ ...common, operation: z.literal("split_cell"), row: index, column: index }).strict(),
  z.object({ ...common, operation: z.literal("rich_text"), row: index, column: index, html: z.string().max(100000) }).strict()
]);
export const advancedTableInputSchema = z.object({ project_id: z.string().min(1), work_item_id: z.string().min(1),
  document_location: z.string().optional(), updated: z.string().optional(), description: z.string().max(500000),
  operations: z.array(advancedTableOperationSchema).min(1).max(50) }).strict();
export type AdvancedTableInput = z.input<typeof advancedTableInputSchema>;
type Operation = z.output<typeof advancedTableOperationSchema>;
type Patch = { start: number; end: number; replacement: string };

export function escapeTableText(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replace(/\r\n|\r|\n/g, "<br/>");
}
function rawCell(html: string, cell: TableCell, rowspan = cell.rowspan, colspan = cell.colspan, body = cell.html) {
  let opening = html.slice(cell.start, cell.content_start);
  for (const [name, count, original] of [["rowspan", rowspan, cell.rowspan], ["colspan", colspan, cell.colspan]] as const) {
    if (count === original) continue;
    const attribute = new RegExp(`\\s+${name}\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s>]+)`, "i");
    opening = opening.replace(attribute, "");
    if (count !== 1) opening = opening.replace(/>$/, ` ${name}="${count}">`);
  }
  return `${opening}${body}${html.slice(cell.content_end, cell.end)}`;
}
function apply(html: string, patches: Patch[]) {
  const grouped = new Map<string, Patch>();
  for (const patch of patches) {
    const key = `${patch.start}:${patch.end}`, prior = grouped.get(key);
    if (prior) {
      if (patch.start !== patch.end) throw new Error("Overlapping table replacement plan.");
      prior.replacement += patch.replacement;
    } else grouped.set(key, { ...patch });
  }
  const ordered = [...grouped.values()].sort((a, b) => a.start - b.start || a.end - b.end);
  for (let i = 1; i < ordered.length; i++) if (ordered[i]!.start < ordered[i - 1]!.end) throw new Error("Overlapping table patches.");
  let output = html;
  for (const patch of ordered.reverse()) output = output.slice(0, patch.start) + patch.replacement + output.slice(patch.end);
  return output;
}
export function validateAdvancedTableGrid(table: HtmlTable) {
  const occupied = new Set<string>();
  for (const cell of table.cells) for (let r = cell.row; r < cell.row + cell.rowspan; r++) {
    if (table.row_details[r]?.group !== table.row_details[cell.row]?.group) throw new Error("Rowspan cannot cross thead/tbody/tfoot row groups.");
    for (let c = cell.column; c < cell.column + cell.colspan; c++) occupied.add(`${r}:${c}`);
  }
  if (occupied.size !== table.rows * table.columns) throw new Error("Advanced table operations require a complete rectangular logical grid.");
}
function insertion(table: HtmlTable, row: number, column: number) {
  return table.cells.filter(cell => cell.row === row && cell.column >= column).sort((a, b) => a.column - b.column)[0]?.start ?? table.row_details[row]!.content_end;
}
function anchor(table: HtmlTable, row: number, column: number) {
  const cell = table.cells.find(candidate => candidate.row === row && candidate.column === column);
  if (!cell) throw new Error("Cell must be addressed by its top-left anchor."); return cell;
}
export function sanitizeTableRichText(input: string) {
  const dangerous = new Set(["script", "style", "iframe", "object", "embed", "svg", "math", "form", "input", "button", "link", "meta", "base", "table", "tr", "td", "th"]);
  const parser = new Parser({ onopentag(name, attributes) {
    if (dangerous.has(name)) throw new Error(`Forbidden rich-text element: ${name}`);
    for (const [key, value] of Object.entries(attributes)) {
      const normalizedUrl = value.replace(/[\u0000-\u0020]/g, "");
      if (/^on/i.test(key) || key === "srcdoc" || /(?:javascript|vbscript):/i.test(normalizedUrl) || /expression\s*\(/i.test(value)) throw new Error("Executable rich-text attributes are forbidden.");
      if (["href", "src"].includes(key) && /^(?:data|file|blob)\s*:/i.test(value)) throw new Error("Unsupported rich-text URL scheme.");
    }
  } }, { decodeEntities: true }); parser.end(input);
  return sanitizeHtml(input, { allowedTags: ["p", "div", "br", "strong", "b", "em", "i", "u", "s", "sub", "sup", "span", "ul", "ol", "li", "pre", "code", "a", "img"],
    allowedAttributes: { a: ["href", "title"], img: ["src", "alt", "title", "width", "height"], span: ["style"] },
    allowedStyles: { span: { color: [/^#[a-f0-9]{3,8}$/i], "background-color": [/^#[a-f0-9]{3,8}$/i] } },
    allowedSchemes: ["http", "https", "mailto"], allowedSchemesByTag: { img: ["http", "https"] }, allowProtocolRelative: false });
}

function operation(html: string, edit: Operation) {
  const table = readHtmlTables(html)[edit.table]; if (!table) throw new Error("Table index is out of range.");
  validateAdvancedTableGrid(table);
  const patches: Patch[] = [];
  const replace = (cell: TableCell, value: string) => patches.push({ start: cell.start, end: cell.end, replacement: value });
  const add = (position: number, value: string) => patches.push({ start: position, end: position, replacement: value });
  const make = (tag: "td" | "th", text = "") => `<${tag}>${escapeTableText(text)}</${tag}>`;
  if (edit.operation === "rich_text") {
    const cell = anchor(table, edit.row, edit.column);
    patches.push({ start: cell.content_start, end: cell.content_end, replacement: sanitizeTableRichText(edit.html) });
  } else if (edit.operation === "merge_cells") {
    if (edit.row > edit.end_row || edit.column > edit.end_column || edit.end_row >= table.rows || edit.end_column >= table.columns) throw new Error("Invalid merge rectangle.");
    for (let row = edit.row; row <= edit.end_row; row++) if (table.row_details[row]!.group !== table.row_details[edit.row]!.group) throw new Error("Cannot merge across thead/tbody/tfoot boundaries.");
    const cells = table.cells.filter(cell => cell.row <= edit.end_row && cell.row + cell.rowspan > edit.row && cell.column <= edit.end_column && cell.column + cell.colspan > edit.column);
    if (cells.some(cell => cell.row < edit.row || cell.column < edit.column || cell.row + cell.rowspan > edit.end_row + 1 || cell.column + cell.colspan > edit.end_column + 1)) throw new Error("Merge rectangle cuts through an existing merged cell.");
    const first = anchor(table, edit.row, edit.column);
    const body = [...cells].sort((a, b) => a.row - b.row || a.column - b.column).map(cell => cell.html).filter(Boolean).join("<br/>");
    replace(first, rawCell(html, first, edit.end_row - edit.row + 1, edit.end_column - edit.column + 1, body));
    for (const cell of cells) if (cell !== first) replace(cell, "");
  } else if (edit.operation === "split_cell") {
    const cell = anchor(table, edit.row, edit.column); replace(cell, rawCell(html, cell, 1, 1));
    for (let row = cell.row; row < cell.row + cell.rowspan; row++) for (let column = cell.column; column < cell.column + cell.colspan; column++) {
      if (row === cell.row && column === cell.column) continue;
      add(insertion(table, row, column), make(cell.tag));
    }
  } else {
    const rows = edit.operation.endsWith("row"), insert = edit.operation.startsWith("insert"), size = rows ? table.rows : table.columns;
    if (edit.index < 0 || edit.index >= size + (insert ? 1 : 0)) throw new Error("Structural index is out of range.");
    if (!rows && table.has_column_layout) throw new Error("Explicit col/colgroup layout requires separate layout reconciliation.");
    if (edit.operation === "insert_row") {
      if (!edit.values.length || table.columns && edit.values.length !== table.columns) throw new Error("Inserted row values must cover each logical column.");
      const crossing = table.cells.filter(cell => cell.row < edit.index && cell.row + cell.rowspan > edit.index);
      for (const cell of crossing) replace(cell, rawCell(html, cell, cell.rowspan + 1));
      const content = edit.values.map((value, column) => {
        if (crossing.some(cell => column >= cell.column && column < cell.column + cell.colspan)) {
          if (value !== "") throw new Error("Values inside expanded merged cells must be empty."); return "";
        } return make(edit.cell_tag, value);
      }).join("");
      const position = table.row_details[edit.index]?.start ?? table.row_details.at(-1)?.end ?? table.row_groups.at(-1)?.content_end ?? table.content_end;
      add(position, `<tr>${content}</tr>`);
    } else if (edit.operation === "delete_row") {
      const row = table.row_details[edit.index]!;
      for (const cell of table.cells) {
        if (cell.row < edit.index && cell.row + cell.rowspan > edit.index) replace(cell, rawCell(html, cell, cell.rowspan - 1));
        else if (cell.row === edit.index && cell.rowspan > 1) add(insertion(table, edit.index + 1, cell.column), rawCell(html, cell, cell.rowspan - 1));
      }
      patches.push({ start: row.start, end: row.end, replacement: "" });
    } else if (edit.operation === "insert_column") {
      if (!table.rows || edit.values.length !== table.rows) throw new Error("Inserted column values must cover each logical row.");
      const crossing = table.cells.filter(cell => cell.column < edit.index && cell.column + cell.colspan > edit.index);
      for (const cell of crossing) replace(cell, rawCell(html, cell, cell.rowspan, cell.colspan + 1));
      for (let row = 0; row < table.rows; row++) {
        if (crossing.some(cell => row >= cell.row && row < cell.row + cell.rowspan)) {
          if (edit.values[row] !== "") throw new Error("Values inside expanded merged cells must be empty."); continue;
        }
        const tag = table.cells.find(cell => cell.row === row)?.tag ?? "td";
        add(insertion(table, row, edit.index), make(tag, edit.values[row]!));
      }
    } else {
      for (const cell of table.cells.filter(cell => cell.column <= edit.index && cell.column + cell.colspan > edit.index)) {
        replace(cell, cell.colspan > 1 ? rawCell(html, cell, cell.rowspan, cell.colspan - 1) : "");
      }
    }
  }
  const description = apply(html, patches), after = readHtmlTables(description)[edit.table]!;
  validateAdvancedTableGrid(after);
  return { description, change: { operation: edit, before_dimensions: { rows: table.rows, columns: table.columns },
    after_dimensions: { rows: after.rows, columns: after.columns }, patches: patches.map(patch => ({ ...patch, before_html: html.slice(patch.start, patch.end) })) } };
}

export function planAdvancedTableEdits(rawInput: AdvancedTableInput) {
  const input = advancedTableInputSchema.parse(rawInput); let description = input.description;
  const changes: Array<ReturnType<typeof operation>["change"]> = [];
  for (const edit of input.operations) { const result = operation(description, edit); description = result.description; changes.push(result.change); }
  const sourceHash = sha256Text(input.description);
  const digest = sha256Text(stableJson({ ...input, source_hash: sourceHash, description }));
  return { description, source_description: input.description, source_hash: sourceHash, digest, changes,
    expected_updated: input.updated ?? null, changed: description !== input.description,
    confirmation: `ADVANCED_TABLE:${input.project_id}:${input.work_item_id}:${digest}` };
}
