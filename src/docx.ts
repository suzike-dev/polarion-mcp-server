import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType
} from "docx";
import { unzipSync } from "fflate";
import type { DocumentSnapshot } from "./export.js";
import { htmlToMarkdown } from "./markdown.js";
import type { MarkdownAsset } from "./markdown.js";

export interface DocxAsset extends MarkdownAsset {
  data: Buffer;
}

export interface DocxValidation {
  valid: boolean;
  entry_count: number;
  required_entries_present: boolean;
  embedded_image_count: number;
  errors: string[];
}

const CONTENT_WIDTH = 9026;
const border = { style: BorderStyle.SINGLE, size: 1, color: "B8C2CC" } as const;
const borders = { top: border, bottom: border, left: border, right: border } as const;

function plainInline(value: string): string {
  return value
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "[图片]")
    .replace(/!\[\[[^\]]+\]\]/g, "[图片]")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/<\/?(?:span|sub|sup)[^>]*>/gi, "")
    .replace(/[*_`~]/g, "")
    .replace(/\\([|\\])/g, "$1")
    .trim();
}

function splitTableRow(line: string): string[] {
  const body = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  const cells: string[] = [];
  let current = "";
  let escaped = false;
  for (const char of body) {
    if (escaped) {
      current += char;
      escaped = false;
    } else if (char === "\\") {
      escaped = true;
    } else if (char === "|") {
      cells.push(plainInline(current));
      current = "";
    } else current += char;
  }
  cells.push(plainInline(current));
  return cells;
}

function tableFromRows(rows: string[][]): Table {
  const columns = Math.max(1, ...rows.map((row) => row.length));
  const base = Math.floor(CONTENT_WIDTH / columns);
  const widths = Array.from({ length: columns }, (_, index) => index === columns - 1 ? CONTENT_WIDTH - base * (columns - 1) : base);
  return new Table({
    width: { size: CONTENT_WIDTH, type: WidthType.DXA },
    columnWidths: widths,
    borders,
    rows: rows.map((row, rowIndex) => new TableRow({
      children: widths.map((width, columnIndex) => new TableCell({
        width: { size: width, type: WidthType.DXA },
        borders,
        margins: { top: 80, bottom: 80, left: 120, right: 120 },
        ...(rowIndex === 0 ? { shading: { fill: "D9EAF7", type: ShadingType.CLEAR } } : {}),
        children: [new Paragraph({ children: [new TextRun({ text: row[columnIndex] ?? "", bold: rowIndex === 0 })] })]
      }))
    }))
  });
}

function imageDimensions(data: Buffer): { width: number; height: number } {
  if (data.length >= 24 && data.subarray(1, 4).toString("ascii") === "PNG") {
    return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
  }
  if (data.length >= 10 && data.subarray(0, 3).toString("ascii") === "GIF") {
    return { width: data.readUInt16LE(6), height: data.readUInt16LE(8) };
  }
  if (data.length >= 26 && data.subarray(0, 2).toString("ascii") === "BM") {
    return { width: Math.abs(data.readInt32LE(18)), height: Math.abs(data.readInt32LE(22)) };
  }
  if (data.length >= 4 && data[0] === 0xff && data[1] === 0xd8) {
    let offset = 2;
    while (offset + 8 < data.length) {
      if (data[offset] !== 0xff) { offset += 1; continue; }
      const marker = data[offset + 1]!;
      const length = data.readUInt16BE(offset + 2);
      if (length < 2) break;
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
        return { width: data.readUInt16BE(offset + 7), height: data.readUInt16BE(offset + 5) };
      }
      offset += length + 2;
    }
  }
  return { width: 800, height: 450 };
}

function imageParagraph(asset: DocxAsset, alt: string): Paragraph | undefined {
  const extension = asset.original_file_name.split(".").pop()?.toLowerCase();
  const type = extension === "jpeg" ? "jpg" : extension;
  if (type !== "png" && type !== "jpg" && type !== "gif" && type !== "bmp") return undefined;
  const dimensions = imageDimensions(asset.data);
  const scale = Math.min(1, 620 / Math.max(1, dimensions.width), 500 / Math.max(1, dimensions.height));
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    children: [new ImageRun({
      type,
      data: asset.data,
      transformation: { width: Math.max(1, Math.round(dimensions.width * scale)), height: Math.max(1, Math.round(dimensions.height * scale)) },
      altText: { title: alt || asset.original_file_name, description: asset.original_file_name, name: asset.original_file_name }
    })]
  });
}

function markdownBlocks(markdown: string, assets: DocxAsset[]): Array<Paragraph | Table> {
  const lines = markdown.replaceAll("\r\n", "\n").split("\n");
  const result: Array<Paragraph | Table> = [];
  const assetByPath = new Map(assets.map((asset) => [asset.relative_path.replaceAll("\\", "/").toLowerCase(), asset]));
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!.trim();
    if (!line) continue;
    if (/^\|.*\|$/.test(line) && index + 1 < lines.length && /^\|(?:\s*:?-{3,}:?\s*\|)+$/.test(lines[index + 1]!.trim())) {
      const rows = [splitTableRow(line)];
      index += 2;
      while (index < lines.length && /^\|.*\|$/.test(lines[index]!.trim())) {
        rows.push(splitTableRow(lines[index]!.trim()));
        index += 1;
      }
      index -= 1;
      result.push(tableFromRows(rows));
      continue;
    }
    const image = /^!\[([^\]]*)\]\((?:<)?([^)>\s]+)(?:>)?(?:\s+["'][^"']*["'])?\)$/.exec(line);
    if (image) {
      const asset = assetByPath.get(image[2]!.replaceAll("\\", "/").toLowerCase());
      const paragraph = asset ? imageParagraph(asset, image[1]!) : undefined;
      result.push(paragraph ?? new Paragraph({ children: [new TextRun(`[图片：${image[1] || image[2]}]`)] }));
      continue;
    }
    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    if (heading) {
      const levels = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6];
      result.push(new Paragraph({ heading: levels[heading[1]!.length - 1]!, children: [new TextRun(plainInline(heading[2]!))] }));
      continue;
    }
    const bullet = /^[-*+]\s+(.+)$/.exec(line);
    result.push(new Paragraph({
      ...(bullet ? { numbering: { reference: "bullet-list", level: 0 } } : {}),
      children: [new TextRun(plainInline(bullet?.[1] ?? line))]
    }));
  }
  return result;
}

function metadataTable(item: DocumentSnapshot["work_items"][number]): Table {
  const rows = [
    ["工作项 ID", item.id ?? ""], ["类型", item.type ?? ""], ["状态", item.status ?? ""],
    ["章节编号", item.outline_number ?? ""], ["更新时间", item.updated ?? ""], ["来源 URI", item.uri ?? ""]
  ];
  return tableFromRows(rows);
}

export async function renderDocumentDocx(snapshot: DocumentSnapshot, assets: DocxAsset[] = []): Promise<Buffer> {
  const children: Array<Paragraph | Table> = [
    new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(snapshot.document.title ?? snapshot.document.id ?? "Polarion 文档")] }),
    new Paragraph({ children: [new TextRun(`项目：${snapshot.source.project_id}`)] }),
    new Paragraph({ children: [new TextRun(`文档位置：${snapshot.source.document_location}`)] }),
    new Paragraph({ children: [new TextRun(`工作项：${snapshot.counts.work_items}；附件：${snapshot.counts.attachments}`)] })
  ];
  if (snapshot.document.home_page_content) {
    children.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun("文档首页")] }));
    children.push(...markdownBlocks(htmlToMarkdown(snapshot.document.home_page_content, { profile: "generic", assets }), assets));
  }
  let previousLevel = 1;
  for (const item of snapshot.work_items) {
    const requested = Math.min(6, Math.max(1, item.outline_number?.split(".").filter(Boolean).length ?? 2));
    const level = Math.min(requested, previousLevel + 1);
    previousLevel = level;
    const levels = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6];
    children.push(new Paragraph({ heading: levels[level - 1]!, children: [new TextRun(`${item.outline_number ? `${item.outline_number} ` : ""}${item.title ?? item.id ?? "未命名工作项"}`)] }));
    children.push(metadataTable(item));
    if (item.description) children.push(...markdownBlocks(htmlToMarkdown(item.description, { profile: "generic", assets: assets.filter((asset) => asset.work_item_id === item.id) }), assets));
    if (item.custom_fields.length > 0) {
      children.push(new Paragraph({ children: [new TextRun({ text: "自定义字段", bold: true })] }));
      children.push(tableFromRows([["字段", "值"], ...item.custom_fields.map((field) => [field.key, typeof field.value === "string" ? field.value : JSON.stringify(field.value)])]));
    }
  }
  const doc = new Document({
    creator: "Polarion MCP Server",
    title: snapshot.document.title ?? snapshot.document.id ?? "Polarion document",
    subject: `${snapshot.source.project_id} / ${snapshot.source.document_location}`,
    features: { updateFields: true },
    styles: {
      default: { document: { run: { font: "Arial", size: 22 } } },
      paragraphStyles: [
        { id: "Heading1", name: "Heading 1", basedOn: "Normal", next: "Normal", quickFormat: true, run: { font: "Arial", size: 32, bold: true, color: "17365D" }, paragraph: { spacing: { before: 240, after: 120 }, outlineLevel: 0 } },
        { id: "Heading2", name: "Heading 2", basedOn: "Normal", next: "Normal", quickFormat: true, run: { font: "Arial", size: 28, bold: true, color: "1F4E79" }, paragraph: { spacing: { before: 200, after: 100 }, outlineLevel: 1 } }
      ]
    },
    numbering: { config: [{ reference: "bullet-list", levels: [{ level: 0, format: "bullet", text: "•", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720, hanging: 360 } } } }] }] },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, right: 1440, bottom: 1134, left: 1440 } } },
      headers: { default: new Header({ children: [new Paragraph({ children: [new ExternalHyperlink({ children: [new TextRun({ text: "Polarion 来源", style: "Hyperlink" })], link: snapshot.source.document_uri ?? "https://polarion.invalid/" })] })] }) },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun("第 "), new TextRun({ children: [PageNumber.CURRENT] }), new TextRun(" 页")] })] }) },
      children
    }]
  });
  return Buffer.from(await Packer.toBuffer(doc));
}

export function validateDocx(data: Buffer): DocxValidation {
  const errors: string[] = [];
  let entries: Record<string, Uint8Array> = {};
  try {
    entries = unzipSync(new Uint8Array(data));
  } catch {
    errors.push("invalid_zip_container");
  }
  const required = ["[Content_Types].xml", "_rels/.rels", "word/document.xml"];
  const requiredPresent = required.every((name) => Object.hasOwn(entries, name));
  if (!requiredPresent) errors.push("missing_required_openxml_entry");
  const documentXml = entries["word/document.xml"] ? Buffer.from(entries["word/document.xml"]!).toString("utf8") : "";
  if (documentXml && (!documentXml.includes("<w:document") || !documentXml.includes("<w:body"))) errors.push("invalid_word_document_xml");
  return {
    valid: errors.length === 0,
    entry_count: Object.keys(entries).length,
    required_entries_present: requiredPresent,
    embedded_image_count: Object.keys(entries).filter((name) => name.startsWith("word/media/")).length,
    errors
  };
}
