import * as z from "zod/v4";
import { createHash } from "node:crypto";
import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import { sha256Text, stableJson } from "./export.js";
import { readHtmlTables, planTableEdits } from "./tables.js";
import { validateAdvancedTableGrid } from "./advanced-tables.js";

export const tableExchangeSourceSchema = z.object({ project_id: z.string().min(1), work_item_id: z.string().min(1),
  table_index: z.number().int().min(0).max(500), description: z.string().max(500000), updated: z.string().optional(), document_location: z.string().optional() }).strict();
export type TableExchangeSource = z.input<typeof tableExchangeSourceSchema>;
const cellSchema = z.object({ row: z.number().int().min(0).max(499), column: z.number().int().min(0).max(199),
  rowspan: z.number().int().min(1).max(50), colspan: z.number().int().min(1).max(50), text: z.string().max(30000), html_sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const headerSchema = z.object({ schema_version: z.literal("1.0"), kind: z.literal("polarion_table_exchange"), project_id: z.string(), work_item_id: z.string(),
  table_index: z.number().int().nonnegative(), source_hash: z.string().regex(/^[a-f0-9]{64}$/), updated: z.string().nullable(), document_location: z.string().nullable(),
  rows: z.number().int().min(1).max(500), columns: z.number().int().min(1).max(200), base_digest: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const xmlEscape = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replace(/\r/g, "&#13;");
function columnName(column: number) { let value = column + 1, result = ""; while (value) { value--; result = String.fromCharCode(65 + value % 26) + result; value = Math.floor(value / 26); } return result; }
const address = (row: number, column: number) => `${columnName(column)}${row + 1}`;
function parseAddress(value: string) {
  const match = /^([A-Z]{1,3})([1-9]\d{0,6})$/.exec(value); if (!match) throw new Error("Invalid XLSX cell reference.");
  let column = 0; for (const letter of match[1]!) column = column * 26 + letter.charCodeAt(0) - 64;
  return { row: Number(match[2]) - 1, column: column - 1 };
}
function inlineCell(row: number, column: number, value: string) {
  if (value.length > 32767 || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(value)) throw new Error("Cell text is not representable as an XLSX string.");
  const excelLiteral = value.replace(/_x[0-9a-f]{4}_/gi, match => `_x005F_${match.slice(1)}`);
  return `<c r="${address(row, column)}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(excelLiteral)}</t></is></c>`;
}
function sourceMetadata(raw: TableExchangeSource) {
  const input = tableExchangeSourceSchema.parse(raw), table = readHtmlTables(input.description)[input.table_index];
  if (!table || !table.rows || !table.columns) throw new Error("XLSX exchange requires a nonempty table.");
  validateAdvancedTableGrid(table);
  const cells = table.cells.map(cell => cellSchema.parse({ row: cell.row, column: cell.column, rowspan: cell.rowspan, colspan: cell.colspan,
    text: cell.text, html_sha256: sha256Text(cell.html) }));
  const header = headerSchema.parse({ schema_version: "1.0", kind: "polarion_table_exchange", project_id: input.project_id, work_item_id: input.work_item_id,
    table_index: input.table_index, source_hash: sha256Text(input.description), updated: input.updated ?? null, document_location: input.document_location ?? null,
    rows: table.rows, columns: table.columns, base_digest: sha256Text(stableJson(cells)) });
  const merges = cells.filter(cell => cell.rowspan > 1 || cell.colspan > 1).map(cell => `${address(cell.row, cell.column)}:${address(cell.row + cell.rowspan - 1, cell.column + cell.colspan - 1)}`).sort();
  return { input, table, cells, header, merges };
}

/** Native OOXML workbook. Strings are inline strings, never Excel formulas. */
export function createTableWorkbook(source: TableExchangeSource) {
  const { table, cells, header, merges } = sourceMetadata(source);
  const rows = Array.from({ length: table.rows }, (_, row) => `<row r="${row + 1}">${cells.filter(cell => cell.row === row).map(cell => inlineCell(row, cell.column, cell.text)).join("")}</row>`).join("");
  const data = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="${NS}"><dimension ref="A1:${address(table.rows - 1, table.columns - 1)}"/><sheetData>${rows}</sheetData>${merges.length ? `<mergeCells count="${merges.length}">${merges.map(ref => `<mergeCell ref="${ref}"/>`).join("")}</mergeCells>` : ""}</worksheet>`;
  const metadata = ["polarion_table_exchange_v1", stableJson(header).trim(), ...cells.map(cell => JSON.stringify(cell))];
  const meta = `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="${NS}"><sheetData>${metadata.map((value, row) => `<row r="${row + 1}">${inlineCell(row, 0, value)}</row>`).join("")}</sheetData></worksheet>`;
  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8(`<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`),
    "_rels/.rels": strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    "xl/workbook.xml": strToU8(`<?xml version="1.0"?><workbook xmlns="${NS}" xmlns:r="${REL}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/><sheet name="_polarion_meta" sheetId="2" state="veryHidden" r:id="rId2"/></sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/worksheet" Target="worksheets/sheet2.xml"/></Relationships>`),
    "xl/worksheets/sheet1.xml": strToU8(data), "xl/worksheets/sheet2.xml": strToU8(meta)
  };
  return { data: Buffer.from(zipSync(files, { level: 6, mtime: new Date(1980, 0, 1) })), manifest: { ...header, cells }, sheet_names: ["Data", "_polarion_meta"] };
}

/** Inspect ZIP central directory before decompression to bound memory use. */
function inspectZip(bytes: Uint8Array) {
  if (bytes.length > 10_000_000) throw new Error("XLSX compressed size exceeds 10 MB.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); let eocd = -1;
  for (let pos = bytes.length - 22; pos >= Math.max(0, bytes.length - 65557); pos--) if (view.getUint32(pos, true) === 0x06054b50 && pos + 22 + view.getUint16(pos + 20, true) === bytes.length) { eocd = pos; break; }
  if (eocd < 0) throw new Error("Invalid ZIP end record.");
  const count = view.getUint16(eocd + 10, true), centralSize = view.getUint32(eocd + 12, true), start = view.getUint32(eocd + 16, true);
  if (view.getUint16(eocd + 4, true) || view.getUint16(eocd + 6, true) || count !== view.getUint16(eocd + 8, true) || count > 64 || !count || start + centralSize !== eocd) throw new Error("Unsupported multi-volume, ZIP64 or oversized ZIP directory.");
  let cursor = start, total = 0; const expected = new Map<string, number>();
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > eocd || view.getUint32(cursor, true) !== 0x02014b50) throw new Error("Invalid ZIP directory entry.");
    const flags = view.getUint16(cursor + 8, true), method = view.getUint16(cursor + 10, true), compressed = view.getUint32(cursor + 20, true), size = view.getUint32(cursor + 24, true);
    const nameSize = view.getUint16(cursor + 28, true), extra = view.getUint16(cursor + 30, true), comment = view.getUint16(cursor + 32, true), offset = view.getUint32(cursor + 42, true);
    if (cursor + 46 + nameSize + extra + comment > eocd) throw new Error("ZIP entry runs outside central directory.");
    const name = strFromU8(bytes.slice(cursor + 46, cursor + 46 + nameSize));
    if (flags & 1 || ![0, 8].includes(method) || size > 16_000_000 || (total += size) > 40_000_000 || size / Math.max(1, compressed) > 1000) throw new Error("Encrypted, unsupported or inflated XLSX ZIP entry.");
    if (name.includes("\\") || name.startsWith("/") || name.split("/").some(part => part === ".." || part.includes(":")) || expected.has(name)) throw new Error("Unsafe or duplicate ZIP entry path.");
    if (/externalLinks|vbaProject|activeX|embeddings|calcChain/i.test(name) || !/^(?:\[Content_Types\]\.xml|_rels\/\.rels|docProps\/[A-Za-z0-9]+\.xml|xl\/(?:workbook\.xml|styles\.xml|sharedStrings\.xml|_rels\/workbook\.xml\.rels|theme\/theme\d+\.xml|worksheets\/sheet\d+\.xml|worksheets\/_rels\/sheet\d+\.xml\.rels))$/.test(name)) throw new Error("Unsupported active/external XLSX package part.");
    if (offset + 30 > start || view.getUint32(offset, true) !== 0x04034b50) throw new Error("Invalid ZIP local entry.");
    const localNameLength = view.getUint16(offset + 26, true), localExtra = view.getUint16(offset + 28, true);
    const localName = strFromU8(bytes.slice(offset + 30, offset + 30 + localNameLength));
    if (localName !== name || offset + 30 + localNameLength + localExtra + compressed > start || view.getUint16(offset + 8, true) !== method) throw new Error("ZIP local/central headers disagree.");
    if (view.getUint16(offset + 6, true) !== flags || !(flags & 8) && (view.getUint32(offset + 18, true) !== compressed || view.getUint32(offset + 22, true) !== size)) throw new Error("ZIP local sizes/flags disagree with central directory.");
    expected.set(name, size); cursor += 46 + nameSize + extra + comment;
  }
  if (cursor !== eocd) throw new Error("ZIP central directory size mismatch.");
  return expected;
}
type Xml = Record<string, unknown>;
const array = (value: unknown): unknown[] => value === undefined ? [] : Array.isArray(value) ? value : [value];
function object(value: unknown): Xml { return value && typeof value === "object" && !Array.isArray(value) ? value as Xml : {}; }
function text(value: unknown): string { return typeof value === "string" || typeof value === "number" ? String(value) : typeof value === "object" && value ? text(object(value)["#text"]) : ""; }
function richString(value: unknown): string {
  const item = object(value); if (item.t !== undefined) return text(item.t);
  return array(item.r).map(run => text(object(run).t)).join("");
}
function readWorkbook(data: Uint8Array) {
  const expected = inspectZip(data), files = unzipSync(data), xml = new Map<string, Xml>();
  const parser = new XMLParser({ ignoreAttributes: false, removeNSPrefix: true, parseTagValue: false, parseAttributeValue: false, trimValues: false, processEntities: true });
  for (const [name, size] of expected) {
    const bytes = files[name]; if (!bytes || bytes.length !== size) throw new Error("Decompressed ZIP length mismatch.");
    const source = strFromU8(bytes);
    if (/<!DOCTYPE|<!ENTITY|<(?:\w+:)?f(?:\s|>|\/)/i.test(source)) throw new Error("XLSX formulas, DTDs and entities are forbidden.");
    if (XMLValidator.validate(source) !== true) throw new Error("Malformed XLSX XML.");
    const parsed = parser.parse(source) as Xml; xml.set(name, parsed);
    if (name.endsWith(".rels")) for (const relation of array(object(parsed.Relationships).Relationship)) {
      const r = object(relation);
      if (r["@_TargetMode"] === "External" || /^(?:[a-z]+:|\/\/)/i.test(String(r["@_Target"] ?? ""))) throw new Error("External workbook relationships are forbidden.");
    }
  }
  const workbook = object(xml.get("xl/workbook.xml")?.workbook), sheets = array(object(workbook.sheets).sheet).map(object);
  if (sheets.length !== 2 || sheets[0]?.["@_name"] !== "Data" || sheets[1]?.["@_name"] !== "_polarion_meta" || !["hidden", "veryHidden"].includes(String(sheets[1]?.["@_state"]))) throw new Error("Workbook sheet identity/hidden metadata scope changed.");
  if (workbook.definedNames !== undefined || workbook.externalReferences !== undefined) throw new Error("Workbook named formulas/external references are unsupported.");
  const relations = array(object(xml.get("xl/_rels/workbook.xml.rels")?.Relationships).Relationship).map(object);
  const targets = sheets.map(sheet => {
    const matches = relations.filter(relation => relation["@_Id"] === sheet["@_id"]);
    if (matches.length !== 1 || !String(matches[0]!["@_Type"]).endsWith("/worksheet")) throw new Error("Workbook sheet relationship missing or ambiguous.");
    const target = String(matches[0]!["@_Target"]);
    const path = target.startsWith("/xl/") ? target.slice(1) : `xl/${target}`;
    if (!/^xl\/worksheets\/sheet\d+\.xml$/.test(path) || !xml.has(path)) throw new Error("Worksheet target leaves supported workbook scope.");
    return object(xml.get(path)!.worksheet);
  });
  const shared = array(object(xml.get("xl/sharedStrings.xml")?.sst).si).map(richString);
  function cells(sheet: Xml) {
    const result = new Map<string, string>();
    for (const row of array(object(sheet.sheetData).row)) for (const cellValue of array(object(row).c)) {
      const cell = object(cellValue), ref = String(cell["@_r"] ?? ""); parseAddress(ref);
      if (result.has(ref)) throw new Error("Duplicate worksheet cell coordinate.");
      if (cell.f !== undefined) throw new Error("XLSX formulas are forbidden.");
      const type = String(cell["@_t"] ?? "n"); let value: string;
      if (type === "inlineStr") value = richString(cell.is);
      else if (type === "s") {
        const token = text(cell.v); if (!/^\d+$/.test(token) || shared[Number(token)] === undefined) throw new Error("Invalid shared-string index."); value = shared[Number(token)]!;
      } else if (["n", "str", "b"].includes(type)) {
        value = text(cell.v);
        if (type === "n" && value !== "" && !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value)) throw new Error("Invalid numeric worksheet value.");
        if (type === "b" && !["0", "1"].includes(value)) throw new Error("Invalid boolean worksheet value.");
      } else throw new Error("Unsupported worksheet cell type.");
      value = value.replace(/_x([0-9a-f]{4})_/gi, (_, code: string) => String.fromCharCode(Number.parseInt(code, 16)));
      if (value.length > 32767 || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(value)) throw new Error("Worksheet cell exceeds size limits or contains unsupported control characters.");
      result.set(ref, value);
    }
    return result;
  }
  return { data: cells(targets[0]!), metadata: cells(targets[1]!), dataSheet: targets[0]! };
}

/** Import only yields a guarded write plan; it never calls Polarion. */
export function planTableWorkbookImport(source: TableExchangeSource, workbookBytes: Uint8Array) {
  const expected = sourceMetadata(source), workbook = readWorkbook(workbookBytes);
  if (workbook.metadata.get("A1") !== "polarion_table_exchange_v1") throw new Error("Missing Polarion workbook metadata marker.");
  const header = headerSchema.parse(JSON.parse(workbook.metadata.get("A2") ?? "null"));
  if (stableJson(header) !== stableJson(expected.header)) throw new Error("Workbook source hash/identity/version drifted; export a fresh workbook.");
  if (workbook.metadata.size !== expected.cells.length + 2) throw new Error("Unexpected metadata range or missing base cells.");
  const base = expected.cells.map((_, i) => cellSchema.parse(JSON.parse(workbook.metadata.get(`A${i + 3}`) ?? "null")));
  if (stableJson(base) !== stableJson(expected.cells) || sha256Text(stableJson(base)) !== header.base_digest) throw new Error("Base-cell metadata changed or does not match the current source.");
  const merges = array(object(workbook.dataSheet.mergeCells).mergeCell).map(merge => String(object(merge)["@_ref"] ?? "")).sort();
  if (stableJson(merges) !== stableJson(expected.merges)) throw new Error("Worksheet merged ranges changed; use explicit HTML structure operations.");
  const dimension = String(object(workbook.dataSheet.dimension)["@_ref"] ?? "");
  if (dimension) for (const endpoint of dimension.split(":")) { const position = parseAddress(endpoint); if (position.row >= header.rows || position.column >= header.columns) throw new Error("Worksheet dimension leaves exported range."); }
  const anchors = new Map(base.map(cell => [address(cell.row, cell.column), cell]));
  for (const [ref, value] of workbook.data) {
    const position = parseAddress(ref);
    if (position.row >= header.rows || position.column >= header.columns) throw new Error("Worksheet cell leaves exported range.");
    if (!anchors.has(ref) && value !== "") throw new Error("Nonempty value in a covered merged cell would be lost.");
  }
  const edits = base.flatMap(cell => {
    const value = workbook.data.get(address(cell.row, cell.column)) ?? "";
    return value === cell.text ? [] : [{ table: expected.input.table_index, row: cell.row, column: cell.column, text: value }];
  });
  const plan = planTableEdits(expected.input.project_id, expected.input.work_item_id, expected.input.description, expected.input.updated, edits, [], undefined, expected.input.document_location);
  return { ...plan, source_hash: header.source_hash, workbook_manifest: header, imported_cell_changes: edits.length,
    rich_text_policy: "Unchanged cells retain exact original HTML; changed Excel cells replace only target inner HTML with escaped text.",
    workbook_sha256: sha256Bytes(workbookBytes) };
}
function sha256Bytes(bytes: Uint8Array) {
  // stableJson cannot represent arbitrary binary input faithfully.
  return createHash("sha256").update(bytes).digest("hex");
}
