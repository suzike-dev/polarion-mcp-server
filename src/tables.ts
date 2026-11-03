import { Parser } from "htmlparser2";
import { sha256Text, stableJson } from "./export.js";
import { validateIoTable } from "./io-validation.js";
import type { IoValidationProfile } from "./io-validation.js";

export interface TableCell { row: number; column: number; rowspan: number; colspan: number; tag: "td" | "th"; text: string; html: string; start: number; end: number; content_start: number; content_end: number; }
export interface TableEdit { table: number; row: number; column: number; text: string; }
export interface TableSourceItem { id?: string | undefined; uri?: string | undefined; module_uri?: string | undefined;
  unresolvable?: boolean | undefined; description?: string | undefined; updated?: string | undefined; }
export type TableStructureEdit =
  | { operation: "insert_row"; table: number; index: number; values: string[]; cell_tag?: "td" | "th" | undefined }
  | { operation: "delete_row"; table: number; index: number }
  | { operation: "insert_column"; table: number; index: number; values: string[] }
  | { operation: "delete_column"; table: number; index: number };
interface TableRow { index: number; start: number; end: number; content_start: number; content_end: number; group: number; }
export interface HtmlTable {
  index: number; rows: number; columns: number; cells: TableCell[];
  start: number; end: number; content_end: number; row_details: TableRow[];
  row_groups: Array<{ tag: string; content_end: number }>; has_column_layout: boolean;
}

export function readHtmlTables(html: string) {
  if (html.length > 500_000) throw new Error("Table source exceeds 500000 characters.");
  const tables: HtmlTable[] = [];
  let table: typeof tables[number] | undefined;
  let cell: TableCell | undefined;
  let row = -1;
  let activeRow: TableRow | undefined;
  let group = -1;
  let occupied = new Set<string>();
  const parser = new Parser({
    onopentag(name, attrs) {
      if (name === "table") {
        if (table) throw new Error("Nested tables require manual review; cell coordinates are ambiguous.");
        table = { index: tables.length, rows: 0, columns: 0, cells: [], start: parser.startIndex, end: -1, content_end: -1,
          row_details: [], row_groups: [], has_column_layout: false };
        tables.push(table); occupied = new Set(); row = -1; activeRow = undefined; group = -1;
      } else if (["thead", "tbody", "tfoot"].includes(name) && table) {
        if (group !== -1 || activeRow) throw new Error("Invalid table row group.");
        group = table.row_groups.length; table.row_groups.push({ tag: name, content_end: -1 });
      } else if ((name === "col" || name === "colgroup") && table) {
        table.has_column_layout = true;
      } else if (name === "tr" && table) {
        if (activeRow) throw new Error("Invalid nested table row.");
        row++; table.rows = row + 1;
        if (row >= 500) throw new Error("Table exceeds 500 rows.");
        activeRow = { index: row, start: parser.startIndex, content_start: parser.endIndex + 1, content_end: -1, end: -1, group };
        table.row_details.push(activeRow);
      } else if ((name === "td" || name === "th") && table) {
        if (!activeRow || cell) throw new Error("Invalid table row/cell structure.");
        const span = (value: string | undefined) => {
          if (value !== undefined && !/^[1-9][0-9]*$/.test(value)) throw new Error("Invalid table span.");
          const result = Number(value ?? 1);
          if (result > 50) throw new Error("Table span exceeds 50.");
          return result;
        };
        let column = 0;
        while (occupied.has(`${row}:${column}`)) column++;
        const rowspan = span(attrs.rowspan), colspan = span(attrs.colspan);
        if (column + colspan > 200 || row + rowspan > 500) throw new Error("Table grid exceeds supported bounds.");
        for (let r = row; r < row + rowspan; r++) for (let c = column; c < column + colspan; c++) {
          const key = `${r}:${c}`;
          if (occupied.has(key)) throw new Error("Overlapping merged cells.");
          occupied.add(key);
        }
        table.columns = Math.max(table.columns, column + colspan);
        cell = { row, column, rowspan, colspan, tag: name, text: "", html: "", start: parser.startIndex, end: -1, content_start: parser.endIndex + 1, content_end: -1 };
      } else if (cell && name === "br") {
        cell.text += "\n";
      }
    },
    ontext(value) { if (cell) cell.text += value; },
    onclosetag(name, implied) {
      if (table && ["td", "th", "tr", "table", "thead", "tbody", "tfoot"].includes(name) && implied) throw new Error("Table has implicit closing tags; repair markup before patching.");
      if ((name === "td" || name === "th") && cell && table) {
        cell.content_end = parser.startIndex;
        cell.end = parser.endIndex + 1;
        cell.html = html.slice(cell.content_start, cell.content_end);
        table.cells.push(cell); cell = undefined;
      } else if (name === "tr" && table && activeRow) {
        activeRow.content_end = parser.startIndex; activeRow.end = parser.endIndex + 1; activeRow = undefined;
      } else if (["thead", "tbody", "tfoot"].includes(name) && table && group !== -1) {
        table.row_groups[group]!.content_end = parser.startIndex; group = -1;
      } else if (name === "table" && table) {
        if (table.cells.some(entry => entry.row + entry.rowspan > table!.rows)) throw new Error("Rowspan extends past the last table row.");
        table.content_end = parser.startIndex; table.end = parser.endIndex + 1; table = undefined;
      } else if (cell && ["p", "div", "li"].includes(name)) {
        cell.text += "\n";
      }
    }
  }, { decodeEntities: true });
  parser.end(html);
  return tables;
}

function escapeText(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replace(/\r\n|\r|\n/g, "<br/>");
}

function patchHtml(html: string, patches: Array<{ start: number; end: number; replacement: string }>) {
  let output = html;
  for (const patch of [...patches].sort((a, b) => b.start - a.start)) output = output.slice(0, patch.start) + patch.replacement + output.slice(patch.end);
  return output;
}

function planStructureEdit(html: string, edit: TableStructureEdit) {
  const table = readHtmlTables(html)[edit.table];
  if (!table) throw new Error("Table index is out of range.");
  if (table.cells.some(cell => cell.rowspan !== 1 || cell.colspan !== 1) ||
      table.row_details.some(row => table.cells.filter(cell => cell.row === row.index).length !== table.columns)) {
    throw new Error("Row/column operations require a rectangular table without merged cells; no markup was changed.");
  }
  if (edit.operation.includes("column") && table.has_column_layout) throw new Error("Column operations with col/colgroup layout require explicit layout handling.");
  const dimension = edit.operation.includes("row") ? table.rows : table.columns;
  const insert = edit.operation.startsWith("insert");
  if (!Number.isInteger(edit.index) || edit.index < 0 || edit.index >= dimension + (insert ? 1 : 0)) throw new Error("Structural edit index is out of range.");
  const patches: Array<{ start: number; end: number; replacement: string }> = [];
  const makeCell = (tag: "td" | "th", text: string) => {
    if (text.length > 10000) throw new Error("Cell text exceeds 10000 characters.");
    return `<${tag}>${escapeText(text)}</${tag}>`;
  };
  if (edit.operation === "insert_row") {
    if (!edit.values.length || edit.values.length > 200 || (table.columns && edit.values.length !== table.columns)) throw new Error("Inserted row must provide exactly one value per column.");
    if (!table.rows && table.has_column_layout) throw new Error("Empty table with col/colgroup has an ambiguous column count.");
    const position = table.row_details[edit.index]?.start ?? table.row_details.at(-1)?.end ?? table.row_groups.at(-1)?.content_end ?? table.content_end;
    patches.push({ start: position, end: position, replacement: `<tr>${edit.values.map(value => makeCell(edit.cell_tag ?? "td", value)).join("")}</tr>` });
  } else if (edit.operation === "delete_row") {
    const target = table.row_details[edit.index]!;
    patches.push({ start: target.start, end: target.end, replacement: "" });
  } else if (edit.operation === "insert_column") {
    if (!table.rows || edit.values.length !== table.rows) throw new Error("Inserted column must provide exactly one value per existing row.");
    for (const row of table.row_details) {
      const cells = table.cells.filter(cell => cell.row === row.index);
      const adjacent = cells[edit.index] ?? cells.at(-1);
      const position = cells[edit.index]?.start ?? cells.at(-1)?.end ?? row.content_end;
      patches.push({ start: position, end: position, replacement: makeCell(adjacent?.tag ?? "td", edit.values[row.index]!) });
    }
  } else {
    for (const cell of table.cells.filter(cell => cell.column === edit.index)) patches.push({ start: cell.start, end: cell.end, replacement: "" });
  }
  const description = patchHtml(html, patches);
  const after = readHtmlTables(description)[edit.table]!;
  return { description, change: { ...edit, before_dimensions: { rows: table.rows, columns: table.columns },
    after_dimensions: { rows: after.rows, columns: after.columns },
    patches: patches.map(patch => ({ ...patch, before_html: html.slice(patch.start, patch.end) })) } };
}

export function planTableEdits(projectId: string, workItemId: string, html: string, updated: string | undefined, edits: TableEdit[],
  structure: TableStructureEdit[] = [], validation?: IoValidationProfile, documentLocation?: string) {
  if (edits.length && structure.length) throw new Error("Cell edits and structural operations use different coordinates; preview them in separate requests.");
  if (structure.length > 25) throw new Error("At most 25 structural operations are supported.");
  const tables = readHtmlTables(html);
  const used = new Set<string>();
  const changes = edits.map(edit => {
    const target = tables[edit.table]?.cells.find(candidate => candidate.row === edit.row && candidate.column === edit.column);
    if (!target) throw new Error("Cell not found. Merged cells must be addressed by their top-left coordinate.");
    const key = `${edit.table}:${edit.row}:${edit.column}`;
    if (used.has(key)) throw new Error("Duplicate cell edit.");
    used.add(key);
    if (edit.text.length > 10000) throw new Error("Cell text exceeds 10000 characters.");
    return { ...edit, before_text: target.text, before_html: target.html, after_html: escapeText(edit.text), start: target.content_start, end: target.content_end };
  }).sort((a, b) => a.start - b.start);
  let result = html;
  for (const change of [...changes].reverse()) result = result.slice(0, change.start) + change.after_html + result.slice(change.end);
  const structuralChanges: Array<ReturnType<typeof planStructureEdit>["change"]> = [];
  for (const edit of structure) {
    const planned = planStructureEdit(result, edit); result = planned.description; structuralChanges.push(planned.change);
  }
  const resultTables = readHtmlTables(result);
  const validationColumnsChanged = Boolean(validation && structure.some(edit => edit.table === validation.table && edit.operation.endsWith("column")));
  const validationBefore = validation && !validationColumnsChanged ? validateIoTable(tables, validation) : null;
  const validationAfter = validation ? validateIoTable(resultTables, validation) : null;
  const digest = sha256Text(stableJson({ projectId, workItemId, documentLocation: documentLocation ?? null, source_sha256: sha256Text(html), updated: updated ?? null, changes, structure, validation: validation ?? null }));
  return { tables, result_tables: resultTables, changes, structural_changes: structuralChanges, validation_before: validationBefore, validation_after: validationAfter,
    validation_before_note: validationColumnsChanged ? "not_checked_column_mapping_targets_result" : null,
    digest, expected_updated: updated ?? null, source_description: html, description: result,
    confirmation: `TABLE:${projectId}:${workItemId}:${digest}`, changed: result !== html };
}

export async function manageWorkItemTable(client: {
  getWorkItem(project: string, id: string): Promise<TableSourceItem>;
  updateWorkItem(input: { projectId: string; workItemId: string; description: string; expectedUpdated: string }): Promise<{ verified: boolean }>;
}, input: { projectId: string; workItemId: string; edits: TableEdit[]; execute: boolean; expectedDigest?: string | undefined; confirmation?: string | undefined;
  structure?: TableStructureEdit[] | undefined; validation?: IoValidationProfile | undefined;
  tableIndex?: number | undefined;
  documentLocation?: string | undefined; verifyScope?: ((item: TableSourceItem) => Promise<void>) | undefined;
  beforeWrite?: (plan: ReturnType<typeof planTableEdits>) => Promise<void> }) {
  const item = await client.getWorkItem(input.projectId, input.workItemId);
  if (item.id !== input.workItemId || item.unresolvable) throw new Error("Work item is missing or inaccessible.");
  await input.verifyScope?.(item);
  const plan = planTableEdits(input.projectId, input.workItemId, item.description ?? "", item.updated, input.edits, input.structure, input.validation, input.documentLocation);
  if (input.tableIndex !== undefined && (input.tableIndex < 0 || (plan.tables.length ? input.tableIndex >= plan.tables.length : input.tableIndex !== 0))) throw new Error("Requested table_index is out of range.");
  if (!input.execute) return { plan, executed: false, verified: false };
  if (!item.updated) throw new Error("Table write requires an updated timestamp for drift checking.");
  if (input.edits.length === 0 && !input.structure?.length) throw new Error("No table edits provided.");
  if (input.expectedDigest !== plan.digest || input.confirmation !== plan.confirmation) throw new Error("Table preview digest or confirmation changed; obtain a fresh preview.");
  if (plan.validation_after && plan.validation_after.status !== "passed") throw new Error("I/O validation did not pass; inspect the preview issues before writing.");
  if (!plan.changed) return { plan, executed: false, verified: true };
  await input.beforeWrite?.(plan);
  const result = await client.updateWorkItem({ projectId: input.projectId, workItemId: input.workItemId, description: plan.description, expectedUpdated: item.updated });
  return { plan, executed: true, verified: result.verified };
}
