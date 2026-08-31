import type { DocumentSnapshot } from "./export.js";
import { sha256Text, stableJson } from "./export.js";
import { sanitizePolarionHtml } from "./markdown.js";
import type { MarkdownAsset } from "./markdown.js";
import { isSafeTraceUrl } from "./trace.js";
import type { PolarionExportArtifact } from "./types.js";

export type SimulinkArtifactType = "model" | "test" | "requirement_set";

export interface SimulinkRequirementRecord {
  id: string;
  summary: string;
  description_html: string;
  polarion_type: string;
  requirement_type: "Container" | "Functional" | "Informational";
  outline_number: string;
  parent_id?: string | undefined;
  status: string;
  updated: string;
  source_uri: string;
  content_origin: {
    work_item_description: boolean;
    livedoc_fragment: boolean;
    resolved_asset_count: number;
  };
}

export interface InlineAssetReference {
  work_item_id: string;
  kind: "module_attachment" | "work_item_attachment" | "remote_image" | "embedded_image";
  source: string;
  file_name: string;
  resolved: boolean;
  relative_path?: string | undefined;
}

export interface SimulinkRequirementsPackage {
  schema_version: "1.0";
  source: DocumentSnapshot["source"];
  document: DocumentSnapshot["document"];
  requirements: SimulinkRequirementRecord[];
  audit: {
    total_work_items: number;
    effective_content_nonempty: number;
    effective_content_empty: number;
    source_empty_but_livedoc_present: number;
    resolved_inline_assets: InlineAssetReference[];
    unresolved_inline_assets: InlineAssetReference[];
    truly_empty: Array<{ id: string; title: string; type: string; outline_number: string }>;
  };
}

export interface SimulinkTraceArtifactEntry {
  work_item_id: string;
  artifact_type: SimulinkArtifactType;
  artifact_uri: string;
  role: "implements" | "verifies" | "references";
  model_element?: string | undefined;
  test_id?: string | undefined;
  artifact_sha256?: string | undefined;
}

export interface ModuleAssetRecoveryPlan {
  schema_version: "1.0";
  status: "no_missing_assets" | "mapping_required";
  source: SimulinkRequirementsPackage["source"];
  native_pdf?: PolarionExportArtifact | undefined;
  expected_assets: Array<{
    file_name: string;
    reference_count: number;
    work_item_ids: string[];
    source_tokens: string[];
    module_attachment_path: string;
  }>;
  instructions: string[];
}

function normalizeToken(value: string): string {
  try { return decodeURIComponent(value).normalize("NFKC").toLowerCase(); }
  catch { return value.normalize("NFKC").toLowerCase(); }
}

function htmlText(value: string): string {
  return value
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, " ").trim();
}

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

export function splitLiveDocFragments(value: string): Map<string, string> {
  const result = new Map<string, string>();
  const marker = /<h[1-6]\b[^>]*\bid=(?:"[^"]*params=id=([A-Za-z0-9][A-Za-z0-9_.-]{0,99})[^"]*"|'[^']*params=id=([A-Za-z0-9][A-Za-z0-9_.-]{0,99})[^']*')[^>]*>[\s\S]*?<\/h[1-6]>/gi;
  const matches = [...value.matchAll(marker)];
  for (let index = 0; index < matches.length; index += 1) {
    const id = matches[index]![1] ?? matches[index]![2]!;
    const start = matches[index]!.index! + matches[index]![0].length;
    const end = matches[index + 1]?.index ?? value.length;
    result.set(id, value.slice(start, end));
  }
  return result;
}

function numericOutline(value: string): string {
  return /^\d+(?:\.\d+)*/.exec(value)?.[0] ?? "";
}

function requirementType(value: string): SimulinkRequirementRecord["requirement_type"] {
  if (value.toLowerCase() === "heading") return "Container";
  if (value.toLowerCase() === "softwarerequirement") return "Functional";
  return "Informational";
}

function assetFileName(source: string): string {
  const token = source.replace(/^(?:attachment|workitemimg):/i, "").split(/[?#]/, 1)[0] ?? "";
  try { return decodeURIComponent(token).split(/[\\/]/).at(-1) ?? token; }
  catch { return token.split(/[\\/]/).at(-1) ?? token; }
}

function assetKind(source: string): InlineAssetReference["kind"] {
  if (/^attachment:/i.test(source)) return "module_attachment";
  if (/^workitemimg:/i.test(source)) return "work_item_attachment";
  if (/^data:image\//i.test(source)) return "embedded_image";
  return "remote_image";
}

function richContent(raw: string, workItemId: string, assets: MarkdownAsset[], references: InlineAssetReference[]): string {
  const rewritten = raw.replace(/<img\b[^>]*\bsrc=(?:"([^"]+)"|'([^']+)')[^>]*>/gi, (tag, doubleSource: string | undefined, singleSource: string | undefined) => {
    const source = doubleSource ?? singleSource ?? "";
    const fileName = assetFileName(source);
    const normalized = normalizeToken(source);
    const kind = assetKind(source);
    const asset = assets.find((candidate) => {
      if (kind === "module_attachment") {
        if (candidate.asset_kind !== "module_attachment") return false;
      } else if (candidate.work_item_id !== workItemId || candidate.asset_kind === "module_attachment") return false;
      return normalized.includes(normalizeToken(candidate.attachment_id)) || normalized.includes(normalizeToken(candidate.original_file_name)) || normalizeToken(fileName) === normalizeToken(candidate.original_file_name);
    });
    const reference: InlineAssetReference = {
      work_item_id: workItemId,
      kind,
      source,
      file_name: fileName,
      resolved: Boolean(asset),
      ...(asset ? { relative_path: asset.relative_path } : {})
    };
    references.push(reference);
    if (reference.kind === "embedded_image") return tag;
    if (asset) return tag.replace(source, asset.data_uri ?? asset.relative_path);
    return `<p><em>[图片未取得：${escapeHtml(fileName || source)}]</em></p>`;
  });
  return sanitizePolarionHtml(rewritten, assets).trim();
}

export function buildSimulinkRequirementsPackage(snapshot: DocumentSnapshot, assets: MarkdownAsset[]): SimulinkRequirementsPackage {
  const fragments = splitLiveDocFragments(snapshot.document.home_page_content ?? "");
  const root = snapshot.work_items.find((item) => item.type?.toLowerCase() === "heading" && !numericOutline(item.outline_number ?? ""));
  const headings = snapshot.work_items
    .filter((item) => item.id && item.type?.toLowerCase() === "heading" && numericOutline(item.outline_number ?? ""))
    .map((item) => ({ id: item.id!, outline: numericOutline(item.outline_number ?? "") }));
  const references: InlineAssetReference[] = [];
  let sourceEmptyButLiveDoc = 0;
  const requirements = snapshot.work_items.map((item): SimulinkRequirementRecord => {
    const id = item.id ?? "UNKNOWN";
    const ownRaw = item.description ?? "";
    const fragmentRaw = fragments.get(id) ?? "";
    const ownHasContent = htmlText(ownRaw).length > 0 || /<img\b/i.test(ownRaw);
    const fragmentHasContent = htmlText(fragmentRaw).length > 0 || /<img\b/i.test(fragmentRaw);
    if (!ownHasContent && fragmentHasContent) sourceEmptyButLiveDoc += 1;
    const before = references.length;
    const own = richContent(ownRaw, id, assets, references);
    const fragment = richContent(fragmentRaw, id, assets, references);
    const sections: string[] = [];
    if (own) sections.push(own);
    if (fragment) {
      if (own) sections.push("<hr><p><strong>LiveDoc 文档内补充内容</strong></p>");
      sections.push(fragment);
    }
    const alreadyResolved = new Set(references.slice(before).filter((reference) => reference.resolved).map((reference) => reference.relative_path));
    const galleryAssets = assets.filter((asset) =>
      asset.work_item_id === id && asset.asset_kind !== "module_attachment" && asset.mime_type.startsWith("image/") && !alreadyResolved.has(asset.relative_path)
    );
    if (galleryAssets.length > 0) {
      sections.push("<hr><p><strong>附件图片</strong></p>", ...galleryAssets.map((asset) => `<p><img src="${escapeHtml(asset.data_uri ?? asset.relative_path)}" alt="${escapeHtml(asset.original_file_name)}"><br><em>${escapeHtml(asset.original_file_name)}</em></p>`));
      for (const asset of galleryAssets) references.push({
        work_item_id: id, kind: "work_item_attachment", source: asset.attachment_id,
        file_name: asset.original_file_name, resolved: true, relative_path: asset.relative_path
      });
    }
    const outline = numericOutline(item.outline_number ?? "");
    const isHeading = item.type?.toLowerCase() === "heading";
    const parent = headings
      .filter((candidate) => candidate.id !== id && (outline.startsWith(`${candidate.outline}.`) || (!isHeading && outline === candidate.outline)))
      .sort((left, right) => right.outline.length - left.outline.length)[0]?.id ?? (root?.id !== id ? root?.id : undefined);
    return {
      id,
      summary: item.title ?? id,
      description_html: sanitizePolarionHtml(sections.join("\n"), assets),
      polarion_type: item.type ?? "unknown",
      requirement_type: requirementType(item.type ?? ""),
      outline_number: item.outline_number ?? "",
      ...(parent ? { parent_id: parent } : {}),
      status: item.status ?? "unknown",
      updated: item.updated ?? "",
      source_uri: item.uri ?? "",
      content_origin: {
        work_item_description: ownHasContent,
        livedoc_fragment: fragmentHasContent,
        resolved_asset_count: references.slice(before).filter((reference) => reference.resolved).length
      }
    };
  });
  const trulyEmpty = requirements.filter((item) => htmlText(item.description_html).length === 0 && !/<img\b/i.test(item.description_html));
  return {
    schema_version: "1.0",
    source: snapshot.source,
    document: snapshot.document,
    requirements,
    audit: {
      total_work_items: requirements.length,
      effective_content_nonempty: requirements.length - trulyEmpty.length,
      effective_content_empty: trulyEmpty.length,
      source_empty_but_livedoc_present: sourceEmptyButLiveDoc,
      resolved_inline_assets: references.filter((reference) => reference.resolved),
      unresolved_inline_assets: references.filter((reference) => !reference.resolved && reference.kind !== "embedded_image"),
      truly_empty: trulyEmpty.map((item) => ({ id: item.id, title: item.summary, type: item.polarion_type, outline_number: item.outline_number }))
    }
  };
}

export function createSimulinkTraceManifest(projectId: string, entries: SimulinkTraceArtifactEntry[]) {
  const normalized = entries.map((entry) => ({ ...entry })).sort((left, right) =>
    `${left.work_item_id}|${left.artifact_type}|${left.artifact_uri}|${left.role}`.localeCompare(`${right.work_item_id}|${right.artifact_type}|${right.artifact_uri}|${right.role}`)
  );
  for (const entry of normalized) {
    if (!isSafeTraceUrl(entry.artifact_uri)) throw new Error(`追踪工件必须使用安全的 HTTP(S) 导航 URL：${entry.work_item_id}`);
    if (entry.artifact_type === "model" && entry.role !== "implements") throw new Error("模型工件必须使用 implements 角色。");
    if (entry.artifact_type === "test" && entry.role !== "verifies") throw new Error("测试工件必须使用 verifies 角色。");
  }
  const requirementIds = [...new Set(normalized.map((entry) => entry.work_item_id))];
  const payload = {
    schema_version: "1.0" as const,
    project_id: projectId,
    entries: normalized,
    coverage: {
      requirement_count: requirementIds.length,
      requirements_with_model: requirementIds.filter((id) => normalized.some((entry) => entry.work_item_id === id && entry.artifact_type === "model")).length,
      requirements_with_test: requirementIds.filter((id) => normalized.some((entry) => entry.work_item_id === id && entry.artifact_type === "test")).length
    }
  };
  return { ...payload, digest: sha256Text(stableJson(payload)).slice(0, 16) };
}

export function createModuleAssetRecoveryPlan(
  requirementsPackage: SimulinkRequirementsPackage,
  nativePdf?: PolarionExportArtifact
): ModuleAssetRecoveryPlan {
  const grouped = new Map<string, InlineAssetReference[]>();
  for (const reference of requirementsPackage.audit.unresolved_inline_assets.filter((asset) => asset.kind === "module_attachment")) {
    grouped.set(reference.file_name, [...(grouped.get(reference.file_name) ?? []), reference]);
  }
  const project = encodeURIComponent(requirementsPackage.source.project_id);
  const document = requirementsPackage.source.document_location.split("/").map(encodeURIComponent).join("/");
  const expectedAssets = [...grouped.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([fileName, references]) => ({
    file_name: fileName,
    reference_count: references.length,
    work_item_ids: [...new Set(references.map((reference) => reference.work_item_id))].sort(),
    source_tokens: [...new Set(references.map((reference) => reference.source))].sort(),
    module_attachment_path: `/polarion/module-attachment/${project}/${document}/${encodeURIComponent(fileName)}`
  }));
  return {
    schema_version: "1.0",
    status: expectedAssets.length === 0 ? "no_missing_assets" : "mapping_required",
    source: requirementsPackage.source,
    ...(nativePdf ? { native_pdf: nativePdf } : {}),
    expected_assets: expectedAssets,
    instructions: expectedAssets.length === 0 ? ["无需恢复模块级图片。"] : [
      "从 native_pdf 中只读提取与 expected_assets 对应的图片，输出到隔离目录。",
      "恢复清单必须记录 file_name、path、bytes 和 sha256；不得仅按同名工作项附件猜测。",
      "重新调用 Simulink Requirements 需求包工具并传入 module_asset_manifest_path 与 require_complete_images=true。"
    ]
  };
}
