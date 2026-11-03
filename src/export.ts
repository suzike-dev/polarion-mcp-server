import { createHash } from "node:crypto";
import type { PolarionDocument, PolarionWorkItem } from "./types.js";
import { sanitizePolarionHtml } from "./markdown.js";
import type { MarkdownAsset } from "./markdown.js";

export type SnapshotFormat = "json" | "html" | "markdown" | "pdf" | "docx";

export interface DocumentSnapshot {
  schema_version: "1.0";
  source: {
    project_id: string;
    document_location: string;
    document_uri?: string | undefined;
    source_revision: "head" | "baseline";
    baseline_revision?: string | undefined;
  };
  document: PolarionDocument;
  counts: {
    work_items: number;
    attachments: number;
  };
  work_items: PolarionWorkItem[];
}

export interface BatchPlanItem {
  key: string;
  project_id: string;
  document_location: string;
  output_directory: string;
}

export interface BatchPlan {
  schema_version: "1.0";
  instance?: string | undefined;
  formats: SnapshotFormat[];
  markdown_profile?: "generic" | "obsidian_swrs_wiki" | undefined;
  include_attachments: boolean;
  limits: {
    max_documents: number;
    max_work_items_per_document: number;
    max_total_work_items: number;
    max_attachments: number;
    max_attachment_bytes: number;
  };
  execution: {
    max_retries: number;
    throttle_ms: number;
    continue_on_error: boolean;
  };
  documents: BatchPlanItem[];
}

export interface BatchManifestEntry {
  key: string;
  project_id: string;
  document_location: string;
  status: "pending" | "completed" | "failed";
  attempts: number;
  work_item_count?: number | undefined;
  attachment_count?: number | undefined;
  downloaded_attachment_count?: number | undefined;
  artifacts?: unknown[] | undefined;
  error_code?: string | undefined;
  error_message?: string | undefined;
  attachment_progress?: { processed: number; total: number; bytes: number; downloaded_this_attempt: number; reused_this_attempt: number } | undefined;
  pause_reason?: "attachment_budget" | "cancelled" | undefined;
}

export interface BatchManifest {
  schema_version: "1.0";
  run_id: string;
  request_digest: string;
  status: "running" | "completed" | "partial" | "paused";
  started_at: string;
  completed_at?: string | undefined;
  plan: BatchPlan;
  entries: BatchManifestEntry[];
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, child]) => child !== undefined)
        .sort(([left], [right]) => compareText(left, right))
        .map(([key, child]) => [key, canonical(child)])
    );
  }
  return value;
}

export function stableJson(value: unknown): string {
  return `${JSON.stringify(canonical(value), null, 2)}\n`;
}

export function sha256Text(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function makeDocumentSnapshot(input: {
  projectId: string;
  documentLocation: string;
  document: PolarionDocument;
  workItems: PolarionWorkItem[];
  baselineRevision?: string | undefined;
}): DocumentSnapshot {
  return {
    schema_version: "1.0",
    source: {
      project_id: input.projectId,
      document_location: input.documentLocation,
      ...(input.document.uri ? { document_uri: input.document.uri } : {}),
      source_revision: input.baselineRevision ? "baseline" : "head",
      ...(input.baselineRevision ? { baseline_revision: input.baselineRevision } : {})
    },
    document: input.document,
    counts: {
      work_items: input.workItems.length,
      attachments: input.workItems.reduce((sum, item) => sum + item.attachments.length, 0)
    },
    work_items: input.workItems
  };
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function renderSnapshotHtml(snapshot: DocumentSnapshot, assets: MarkdownAsset[] = []): string {
  const rows = snapshot.work_items.map((item) => {
    const id = escapeHtml(item.id ?? "");
    const title = escapeHtml(item.title ?? "");
    const description = sanitizePolarionHtml(item.description ?? "", assets.filter((asset) => asset.work_item_id === item.id));
    const metadata = [item.type, item.status, item.outline_number].filter(Boolean).map(escapeHtml).join(" · ");
    return `<article id="${id}"><h2>${id} ${title}</h2><p class="meta">${metadata}</p><section class="rich">${description || "<p><em>无正文</em></p>"}</section></article>`;
  }).join("\n");
  const homePage = snapshot.document.home_page_content ? sanitizePolarionHtml(snapshot.document.home_page_content, assets) : "";
  return `<!doctype html>\n<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:"><title>${escapeHtml(snapshot.document.title ?? snapshot.source.document_location)}</title><style>body{font-family:system-ui,sans-serif;max-width:1100px;margin:2rem auto;padding:0 1rem;color:#172033}h1{border-bottom:2px solid #2b6cb0;padding-bottom:.5rem}article{margin:2rem 0;padding:1rem;border:1px solid #d8dee9;border-radius:8px}.meta{color:#586174}.rich{overflow-wrap:anywhere}.rich table{border-collapse:collapse;max-width:100%;display:block;overflow:auto}.rich th,.rich td{border:1px solid #aeb7c5;padding:.35rem .55rem}.rich img{max-width:100%;height:auto}.rich pre{white-space:pre-wrap;background:#f7f9fc;padding:1rem;border-radius:6px}</style></head><body><h1>${escapeHtml(snapshot.document.title ?? snapshot.source.document_location)}</h1><p>项目：${escapeHtml(snapshot.source.project_id)} · 文档：${escapeHtml(snapshot.source.document_location)} · 工作项：${snapshot.counts.work_items} · 附件：${snapshot.counts.attachments}</p>${homePage ? `<section><h2>文档首页内容</h2><div class="rich">${homePage}</div></section>` : ""}${rows}</body></html>\n`;
}

function safeSegment(value: string): string {
  return value.replace(/[^A-Za-z0-9_.-]+/g, "_").replace(/^\.+|\.+$/g, "").slice(0, 80) || "document";
}

export function createBatchPlan(input: {
  instance?: string | undefined;
  documents: Array<{ project_id: string; document_location: string }>;
  formats: SnapshotFormat[];
  includeAttachments: boolean;
  markdownProfile?: "generic" | "obsidian_swrs_wiki" | undefined;
  limits: BatchPlan["limits"];
  execution: BatchPlan["execution"];
}): { plan: BatchPlan; digest: string } {
  if (input.documents.length > input.limits.max_documents) {
    throw new Error(`文档数量 ${input.documents.length} 超过上限 ${input.limits.max_documents}。`);
  }
  const seen = new Set<string>();
  const documents = input.documents.map((document) => ({
    project_id: document.project_id.trim(),
    document_location: document.document_location.trim()
  })).sort((left, right) => compareText(`${left.project_id}\u0000${left.document_location}`, `${right.project_id}\u0000${right.document_location}`)).map((document) => {
    const identity = `${document.project_id}\u0000${document.document_location}`;
    if (seen.has(identity)) throw new Error(`批量计划包含重复文档：${document.project_id}/${document.document_location}`);
    seen.add(identity);
    const key = sha256Text(identity).slice(0, 16);
    return {
      key,
      project_id: document.project_id,
      document_location: document.document_location,
      output_directory: `documents/${safeSegment(document.project_id)}-${key}`
    };
  });
  const plan: BatchPlan = {
    schema_version: "1.0",
    ...(input.instance ? { instance: input.instance } : {}),
    formats: [...new Set(input.formats)].sort(),
    ...(input.formats.includes("markdown") ? { markdown_profile: input.markdownProfile ?? "obsidian_swrs_wiki" } : {}),
    include_attachments: input.includeAttachments,
    limits: input.limits,
    execution: input.execution,
    documents
  };
  return { plan, digest: sha256Text(stableJson(plan)) };
}

export function createBatchManifest(runId: string, requestDigest: string, plan: BatchPlan, startedAt: string): BatchManifest {
  return {
    schema_version: "1.0",
    run_id: runId,
    request_digest: requestDigest,
    status: "running",
    started_at: startedAt,
    plan,
    entries: plan.documents.map((document) => ({
      key: document.key,
      project_id: document.project_id,
      document_location: document.document_location,
      status: "pending",
      attempts: 0
    }))
  };
}

export function classifyExportError(error: unknown): string {
  if (error && typeof error === "object" && "code" in error && ["source_changed", "cache_integrity_failed", "cache_artifact_missing"].includes(String(error.code))) return String(error.code);
  const message = error instanceof Error ? error.message : String(error);
  if (/permission|forbidden|unauthori[sz]ed|access denied|403/i.test(message)) return "permission_denied";
  if (/not found|does not exist|不存在|404/i.test(message)) return "not_found";
  if (/limit|上限|too many|too large|exceed/i.test(message)) return "limit_exceeded";
  if (/timeout|timed out|ECONNRESET|temporar/i.test(message)) return "transient_transport";
  return "export_failed";
}
