import sanitizeHtml from "sanitize-html";
import TurndownService from "turndown";
import type { DocumentSnapshot } from "./export.js";

export type MarkdownProfile = "generic" | "obsidian_swrs_wiki";

export interface MarkdownAsset {
  work_item_id: string;
  attachment_id: string;
  original_file_name: string;
  mime_type: string;
  relative_path: string;
  bytes: number;
  sha256: string;
  source_uri?: string | undefined;
  asset_kind?: "work_item_attachment" | "module_attachment" | undefined;
  data_uri?: string | undefined;
}

export interface MarkdownQualityReport {
  passed: boolean;
  score: number;
  frontmatter_valid: boolean;
  heading_count: number;
  heading_level_jumps: number;
  work_item_expected: number;
  work_item_found: number;
  work_item_coverage: number;
  duplicate_work_item_markers: string[];
  table_count: number;
  inconsistent_table_rows: number;
  image_reference_count: number;
  broken_image_references: string[];
  empty_section_count: number;
  overlong_line_count: number;
  warnings: string[];
}

const allowedTags = [
  ...sanitizeHtml.defaults.allowedTags,
  "img", "table", "thead", "tbody", "tfoot", "tr", "th", "td", "caption", "colgroup", "col", "mark", "span", "sub", "sup"
];

export function sanitizePolarionHtml(value: string, assets: MarkdownAsset[] = []): string {
  return sanitizeHtml(value, {
    allowedTags,
    allowedAttributes: {
      a: ["href", "name", "title"],
      img: ["src", "alt", "title", "width", "height"],
      th: ["colspan", "rowspan", "scope"],
      td: ["colspan", "rowspan"],
      ol: ["start"],
      li: ["value"],
      "*": ["id", "style"]
    },
    allowedStyles: {
      "*": {
        color: [/^#[0-9a-f]{3,8}$/i, /^rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)$/i, /^[a-z]{3,20}$/i],
        "background-color": [/^#[0-9a-f]{3,8}$/i, /^rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)$/i, /^[a-z]{3,20}$/i]
      }
    },
    allowedSchemes: ["http", "https", "data", "mailto"],
    allowedSchemesByTag: { img: ["http", "https", "data"] },
    allowProtocolRelative: false,
    disallowedTagsMode: "discard",
    transformTags: {
      img: (tagName, attributes) => {
        const source = attributes.src ?? "";
        const normalizedSource = normalizeAssetToken(source);
        const asset = assets.find((candidate) =>
          normalizedSource.includes(normalizeAssetToken(candidate.attachment_id)) ||
          normalizedSource.includes(normalizeAssetToken(candidate.original_file_name))
        );
        return { tagName, attribs: asset ? { ...attributes, src: asset.relative_path } : attributes };
      }
    }
  });
}

function normalizeAssetToken(value: string): string {
  try {
    return decodeURIComponent(value).normalize("NFKC").toLowerCase();
  } catch {
    return value.normalize("NFKC").toLowerCase();
  }
}

function escapeMarkdownTableCell(value: string): string {
  return value
    .replace(/\r?\n+/g, "<br>")
    .replace(/\|/g, "\\|")
    .replace(/^\s+|\s+$/g, "") || " ";
}

function tableToMarkdown(table: HTMLElement, convertCell: (html: string) => string): string {
  const rows = Array.from(table.querySelectorAll("tr"));
  const grid: string[][] = [];
  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    const row = grid[rowIndex] ?? [];
    grid[rowIndex] = row;
    let columnIndex = 0;
    const cells = Array.from(rows[rowIndex]!.children).filter((child) => ["TD", "TH"].includes(child.tagName));
    for (const child of cells) {
      while (row[columnIndex] !== undefined) columnIndex += 1;
      const cell = child as HTMLElement;
      const rowSpan = Math.max(1, Number(cell.getAttribute("rowspan") ?? 1) || 1);
      const columnSpan = Math.max(1, Number(cell.getAttribute("colspan") ?? 1) || 1);
      const content = escapeMarkdownTableCell(convertCell(cell.innerHTML));
      for (let rowOffset = 0; rowOffset < rowSpan; rowOffset += 1) {
        const target = grid[rowIndex + rowOffset] ?? [];
        grid[rowIndex + rowOffset] = target;
        for (let columnOffset = 0; columnOffset < columnSpan; columnOffset += 1) {
          target[columnIndex + columnOffset] = content;
        }
      }
      columnIndex += columnSpan;
    }
  }
  const width = Math.max(1, ...grid.map((row) => row.length));
  const normalized = grid.map((row) => Array.from({ length: width }, (_, index) => row[index] ?? " "));
  if (normalized.length === 0) return "";
  return `\n\n${[
    `| ${normalized[0]!.join(" | ")} |`,
    `| ${Array.from({ length: width }, () => "---").join(" | ")} |`,
    ...normalized.slice(1).map((row) => `| ${row.join(" | ")} |`)
  ].join("\n")}\n\n`;
}

function createTurndown(assets: MarkdownAsset[], profile: MarkdownProfile): TurndownService {
  const service = new TurndownService({ headingStyle: "atx", bulletListMarker: "-", codeBlockStyle: "fenced", emDelimiter: "*" });
  const cellService = new TurndownService({ headingStyle: "atx", bulletListMarker: "-", codeBlockStyle: "fenced" });
  service.addRule("polarion-table", {
    filter: "table",
    replacement: (_content, node) => tableToMarkdown(node as HTMLElement, (html) => cellService.turndown(html))
  });
  service.addRule("polarion-image", {
    filter: "img",
    replacement: (_content, node) => {
      const image = node as HTMLElement;
      const source = image.getAttribute("src") ?? "";
      const alt = image.getAttribute("alt") ?? image.getAttribute("title") ?? "图片";
      const normalizedSource = normalizeAssetToken(source);
      const asset = assets.find((candidate) =>
        normalizedSource.includes(normalizeAssetToken(candidate.attachment_id)) ||
        normalizedSource.includes(normalizeAssetToken(candidate.original_file_name))
      );
      if (asset) return profile === "obsidian_swrs_wiki"
        ? `![[${asset.relative_path}|${alt}]]`
        : `![${alt}](<${asset.relative_path}>)`;
      return source ? `![${alt}](${source})` : `![${alt}]()`;
    }
  });
  service.addRule("polarion-subscript", { filter: "sub", replacement: (content) => `<sub>${content}</sub>` });
  service.addRule("polarion-superscript", { filter: "sup", replacement: (content) => `<sup>${content}</sup>` });
  service.addRule("polarion-color", {
    filter: (node) => node.nodeName === "SPAN" && Boolean((node as HTMLElement).getAttribute("style")),
    replacement: (content, node) => `<span style="${(node as HTMLElement).getAttribute("style")}">${content}</span>`
  });
  return service;
}

export function htmlToMarkdown(value: string, options: { assets?: MarkdownAsset[]; profile?: MarkdownProfile } = {}): string {
  const clean = sanitizePolarionHtml(value, options.assets ?? []);
  return createTurndown(options.assets ?? [], options.profile ?? "generic").turndown(clean)
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function yamlString(value: unknown): string {
  return JSON.stringify(String(value ?? ""));
}

function workItemHeadingLevel(outline: string | undefined): number {
  if (!outline) return 2;
  return Math.min(6, Math.max(2, outline.split(".").filter(Boolean).length + 1));
}

function isImage(name: string): boolean {
  return /\.(?:png|jpe?g|gif|svg|webp|bmp|tiff?)$/i.test(name);
}

export function renderDocumentMarkdown(snapshot: DocumentSnapshot, options: {
  profile: MarkdownProfile;
  assets?: MarkdownAsset[];
  tags?: string[];
}): string {
  const assets = options.assets ?? [];
  const title = snapshot.document.title ?? snapshot.source.document_location;
  const tags = [...new Set(["polarion", "swrs", ...(options.tags ?? [])])].sort();
  const lines = [
    "---",
    `title: ${yamlString(title)}`,
    `project: ${yamlString(snapshot.source.project_id)}`,
    `source_doc: ${yamlString(snapshot.source.document_location)}`,
    `source_uri: ${yamlString(snapshot.source.document_uri ?? "")}`,
    `updated: ${yamlString(snapshot.document.updated ?? "")}`,
    `work_item_count: ${snapshot.counts.work_items}`,
    `attachment_count: ${snapshot.counts.attachments}`,
    `output_profile: ${yamlString(options.profile)}`,
    `tags: [${tags.map(yamlString).join(", ")}]`,
    "---",
    "",
    `# ${title}`,
    "",
    `> 来源：Polarion 项目 \`${snapshot.source.project_id}\`，文档 \`${snapshot.source.document_location}\`。`,
    ""
  ];
  if (snapshot.document.home_page_content) {
    lines.push("## 文档首页", "", htmlToMarkdown(snapshot.document.home_page_content, { assets, profile: options.profile }), "");
  }
  let previousHeadingLevel = snapshot.document.home_page_content ? 2 : 1;
  for (const item of snapshot.work_items) {
    const id = item.id ?? "UNKNOWN";
    const headingLevel = Math.min(workItemHeadingLevel(item.outline_number), previousHeadingLevel + 1);
    previousHeadingLevel = headingLevel;
    const heading = "#".repeat(headingLevel);
    lines.push(
      `<!-- polarion-work-item:${id} -->`,
      `${heading} ${[item.outline_number, item.title].filter(Boolean).join(" ")} [${id}]`,
      "",
      `- Polarion ID：\`${id}\``,
      `- 类型：${item.type ?? "未知"}`,
      `- 状态：${item.status ?? "未知"}`,
      `- 更新时间：${item.updated ?? "未知"}`,
      `- 来源 URI：${item.uri ?? "未知"}`,
      ""
    );
    if (item.description) {
      lines.push(htmlToMarkdown(item.description, { assets: assets.filter((asset) => asset.work_item_id === id), profile: options.profile }), "");
    } else {
      lines.push("_无正文_", "");
    }
    const itemAssets = assets.filter((asset) => asset.work_item_id === id);
    if (item.attachments.length > 0) {
      lines.push("附件：", "");
      for (const attachment of item.attachments) {
        const asset = itemAssets.find((candidate) => candidate.attachment_id === attachment.id);
        const name = attachment.file_name ?? attachment.title ?? attachment.id ?? "未命名附件";
        if (!asset) lines.push(`- ${name}（未下载）`);
        else if (options.profile === "obsidian_swrs_wiki") lines.push(isImage(name) ? `- ![[${asset.relative_path}|${name}]]` : `- [[${asset.relative_path}|${name}]]`);
        else lines.push(isImage(name) ? `- ![${name}](<${asset.relative_path}>)` : `- [${name}](<${asset.relative_path}>)`);
      }
      lines.push("");
    }
  }
  return `${lines.join("\n").replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim()}\n`;
}

function splitTableRow(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let escaped = false;
  for (const character of line.trim().replace(/^\||\|$/g, "")) {
    if (escaped) { current += character; escaped = false; continue; }
    if (character === "\\") { current += character; escaped = true; continue; }
    if (character === "|") { cells.push(current.trim()); current = ""; continue; }
    current += character;
  }
  cells.push(current.trim());
  return cells;
}

export function validateMarkdown(markdown: string, input: {
  expectedWorkItemIds?: string[];
  availableAssetPaths?: string[];
  requireFrontmatter?: boolean;
} = {}): MarkdownQualityReport {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const expected = [...new Set(input.expectedWorkItemIds ?? [])].sort();
  const markerMatches = [...markdown.matchAll(/<!--\s*polarion-work-item:([^>\s]+)\s*-->/g)].map((match) => match[1]!);
  const markerCounts = new Map<string, number>();
  for (const marker of markerMatches) markerCounts.set(marker, (markerCounts.get(marker) ?? 0) + 1);
  const found = expected.filter((id) => markerCounts.has(id));
  const duplicates = [...markerCounts.entries()].filter(([, count]) => count > 1).map(([id]) => id).sort();
  const headings = lines.map((line, index) => ({ index, match: /^(#{1,6})\s+\S/.exec(line) })).filter((entry) => entry.match);
  let headingLevelJumps = 0;
  for (let index = 1; index < headings.length; index += 1) {
    if (headings[index]!.match![1]!.length > headings[index - 1]!.match![1]!.length + 1) headingLevelJumps += 1;
  }
  let inconsistentTableRows = 0;
  let tableCount = 0;
  for (let index = 0; index < lines.length - 1; index += 1) {
    if (!/^\s*\|.*\|\s*$/.test(lines[index]!) || !/^\s*\|(?:\s*:?-{3,}:?\s*\|)+\s*$/.test(lines[index + 1]!)) continue;
    tableCount += 1;
    const expectedColumns = splitTableRow(lines[index]!).length;
    index += 2;
    while (index < lines.length && /^\s*\|.*\|\s*$/.test(lines[index]!)) {
      if (splitTableRow(lines[index]!).length !== expectedColumns) inconsistentTableRows += 1;
      index += 1;
    }
  }
  const available = new Set((input.availableAssetPaths ?? []).map((value) => value.replaceAll("\\", "/").toLowerCase()));
  const standardImageRefs = [...markdown.matchAll(/!\[[^\]]*\]\(([^)\n]*)\)/g)].flatMap((match) => {
    const target = match[1]!.trim();
    const parsed = /^(?:<([^>]+)>|([^\s]+))(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?$/.exec(target);
    return parsed ? [parsed[1] ?? parsed[2]!] : [];
  });
  const imageRefs = [
    ...[...markdown.matchAll(/!\[\[[^\]]*?([^\]|]+)(?:\|[^\]]*)?\]\]/g)].map((match) => match[1]!),
    ...standardImageRefs
  ];
  const localImages = imageRefs.filter((reference) => !/^(?:https?:|data:)/i.test(reference));
  const brokenImages = localImages.filter((reference) => !available.has(reference.replaceAll("\\", "/").toLowerCase()));
  let emptySections = 0;
  for (let index = 0; index < headings.length; index += 1) {
    const start = headings[index]!.index + 1;
    const end = headings[index + 1]?.index ?? lines.length;
    const body = lines.slice(start, end).filter((line) => line.trim() && !line.trim().startsWith("<!--"));
    if (body.length === 0) emptySections += 1;
  }
  const frontmatterValid = !input.requireFrontmatter || (lines[0] === "---" && lines.slice(1).includes("---"));
  const coverage = expected.length === 0 ? 1 : found.length / expected.length;
  const overlong = lines.filter((line) => line.length > 2000).length;
  const warnings: string[] = [];
  if (!frontmatterValid) warnings.push("frontmatter_missing_or_unclosed");
  if (headingLevelJumps > 0) warnings.push("heading_level_jump");
  if (coverage < 1) warnings.push("work_item_coverage_incomplete");
  if (duplicates.length > 0) warnings.push("duplicate_work_item_marker");
  if (inconsistentTableRows > 0) warnings.push("inconsistent_table_columns");
  if (brokenImages.length > 0) warnings.push("broken_local_image_reference");
  if (emptySections > 0) warnings.push("empty_section");
  if (overlong > 0) warnings.push("overlong_line");
  const score = Math.max(0, Math.round(100 * coverage - headingLevelJumps * 2 - duplicates.length * 10 - inconsistentTableRows * 10 - brokenImages.length * 10 - emptySections - overlong));
  return {
    passed: frontmatterValid && coverage === 1 && duplicates.length === 0 && inconsistentTableRows === 0 && brokenImages.length === 0,
    score,
    frontmatter_valid: frontmatterValid,
    heading_count: headings.length,
    heading_level_jumps: headingLevelJumps,
    work_item_expected: expected.length,
    work_item_found: found.length,
    work_item_coverage: coverage,
    duplicate_work_item_markers: duplicates,
    table_count: tableCount,
    inconsistent_table_rows: inconsistentTableRows,
    image_reference_count: imageRefs.length,
    broken_image_references: brokenImages,
    empty_section_count: emptySections,
    overlong_line_count: overlong,
    warnings
  };
}
