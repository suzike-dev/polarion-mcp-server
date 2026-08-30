import { createHash } from "node:crypto";
import { extname } from "node:path";
import type { MarkdownQualityReport } from "./markdown.js";
import { validateDocx } from "./docx.js";

export interface EvidenceArtifactInput {
  path: string;
  bytes: Uint8Array;
}

export interface EvidenceArtifactRecord {
  path: string;
  format: string;
  bytes: number;
  sha256: string;
  valid: boolean;
  validation: string;
}

export interface ExportEvidenceReport {
  schema_version: "1.0";
  generated_at: string;
  source: {
    project_id?: string | undefined;
    document_location?: string | undefined;
  };
  counts: {
    artifacts: number;
    valid_artifacts: number;
    invalid_artifacts: number;
    bytes: number;
    work_items?: number | undefined;
    attachments?: number | undefined;
    tables?: number | undefined;
    images?: number | undefined;
  };
  completeness: {
    artifact_validation: number;
    work_item_coverage?: number | undefined;
    broken_images?: number | undefined;
  };
  quality?: MarkdownQualityReport | undefined;
  artifacts: EvidenceArtifactRecord[];
}

function validateArtifact(bytes: Uint8Array, format: string): { valid: boolean; validation: string; parsed?: unknown } {
  const buffer = Buffer.from(bytes);
  if (buffer.byteLength === 0) return { valid: false, validation: "empty_file" };
  if (format === ".pdf") return buffer.subarray(0, 5).toString("ascii") === "%PDF-"
    ? { valid: true, validation: "pdf_header_valid" }
    : { valid: false, validation: "pdf_header_invalid" };
  if (format === ".docx") {
    const result = validateDocx(buffer);
    return { valid: result.valid, validation: result.valid ? "docx_openxml_valid" : `docx_invalid:${result.errors.join(",")}` };
  }
  const text = buffer.toString("utf8");
  if (format === ".json") {
    try { return { valid: true, validation: "json_parse_valid", parsed: JSON.parse(text) }; }
    catch { return { valid: false, validation: "json_parse_invalid" }; }
  }
  if ([".html", ".htm"].includes(format)) return /<!doctype html|<html[\s>]/i.test(text)
    ? { valid: true, validation: "html_document_marker_valid" }
    : { valid: false, validation: "html_document_marker_missing" };
  if ([".md", ".markdown"].includes(format)) return text.trim().length > 0
    ? { valid: true, validation: "markdown_non_empty" }
    : { valid: false, validation: "markdown_empty" };
  return { valid: true, validation: "binary_non_empty" };
}

export function buildEvidenceReport(input: {
  artifacts: EvidenceArtifactInput[];
  generatedAt: string;
  projectId?: string | undefined;
  documentLocation?: string | undefined;
  quality?: MarkdownQualityReport | undefined;
}): ExportEvidenceReport {
  let workItems: number | undefined;
  let attachments: number | undefined;
  const artifacts = input.artifacts.map((artifact) => {
    const format = extname(artifact.path).toLowerCase() || "binary";
    const validation = validateArtifact(artifact.bytes, format);
    if (format === ".json" && validation.parsed && typeof validation.parsed === "object" && !Array.isArray(validation.parsed)) {
      const counts = (validation.parsed as { counts?: unknown }).counts;
      if (counts && typeof counts === "object" && !Array.isArray(counts)) {
        const candidate = counts as { work_items?: unknown; attachments?: unknown };
        if (typeof candidate.work_items === "number") workItems = candidate.work_items;
        if (typeof candidate.attachments === "number") attachments = candidate.attachments;
      }
    }
    return {
      path: artifact.path,
      format,
      bytes: artifact.bytes.byteLength,
      sha256: createHash("sha256").update(artifact.bytes).digest("hex"),
      valid: validation.valid,
      validation: validation.validation
    };
  }).sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0);
  const valid = artifacts.filter((artifact) => artifact.valid).length;
  const imageCount = artifacts.filter((artifact) => /^\.(?:png|jpe?g|gif|svg|webp|bmp|tiff?)$/i.test(artifact.format)).length;
  return {
    schema_version: "1.0",
    generated_at: input.generatedAt,
    source: {
      ...(input.projectId ? { project_id: input.projectId } : {}),
      ...(input.documentLocation ? { document_location: input.documentLocation } : {})
    },
    counts: {
      artifacts: artifacts.length,
      valid_artifacts: valid,
      invalid_artifacts: artifacts.length - valid,
      bytes: artifacts.reduce((sum, artifact) => sum + artifact.bytes, 0),
      ...(workItems !== undefined ? { work_items: workItems } : {}),
      ...(attachments !== undefined ? { attachments } : {}),
      ...(input.quality ? { tables: input.quality.table_count, images: imageCount } : imageCount > 0 ? { images: imageCount } : {})
    },
    completeness: {
      artifact_validation: artifacts.length === 0 ? 0 : valid / artifacts.length,
      ...(input.quality ? { work_item_coverage: input.quality.work_item_coverage, broken_images: input.quality.broken_image_references.length } : {})
    },
    ...(input.quality ? { quality: input.quality } : {}),
    artifacts
  };
}

export function renderEvidenceMarkdown(report: ExportEvidenceReport): string {
  const lines = [
    "# Polarion 导出证据报告",
    "",
    `- 生成时间：${report.generated_at}`,
    `- 项目：${report.source.project_id ?? "未指定"}`,
    `- 文档：${report.source.document_location ?? "未指定"}`,
    `- 产物：${report.counts.artifacts}`,
    `- 有效产物：${report.counts.valid_artifacts}`,
    `- 无效产物：${report.counts.invalid_artifacts}`,
    `- 总字节数：${report.counts.bytes}`,
    `- 表格：${report.counts.tables ?? "未计算"}`,
    `- 图片资源：${report.counts.images ?? "未计算"}`,
    `- 工作项覆盖率：${report.completeness.work_item_coverage ?? "未计算"}`,
    `- 缺失图片引用：${report.completeness.broken_images ?? "未计算"}`,
    "",
    "## 产物清单",
    "",
    "| 格式 | 字节数 | 校验 | SHA-256 | 路径 |",
    "| --- | ---: | --- | --- | --- |",
    ...report.artifacts.map((artifact) => `| ${artifact.format} | ${artifact.bytes} | ${artifact.validation} | \`${artifact.sha256}\` | \`${artifact.path.replaceAll("|", "\\|")}\` |`)
  ];
  return `${lines.join("\n")}\n`;
}
