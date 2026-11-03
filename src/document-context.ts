import type { DocumentSnapshot } from "./export.js";
import { buildSimulinkRequirementsPackage } from "./simulink-package.js";
import { sanitizePolarionHtml } from "./markdown.js";

/** Builds a provenance-preserving context, retaining raw source alongside normalized content. */
export function buildDocumentContext(snapshot: DocumentSnapshot, focusId?: string) {
  const ids = snapshot.work_items.map(item => item.id);
  if (ids.some(id => !id) || new Set(ids).size !== ids.length) throw new Error("Document has missing or duplicate work-item IDs; context is ambiguous.");
  const normalized = buildSimulinkRequirementsPackage(snapshot, []);
  normalized.requirements.sort((a, b) => a.outline_number.localeCompare(b.outline_number, "en", { numeric: true }) || a.id.localeCompare(b.id, "en"));
  const byId = new Map(normalized.requirements.map(item => [item.id, item]));
  if (focusId && !byId.has(focusId)) throw new Error(`Work item ${focusId} is not in this document.`);
  const ancestors: string[] = [];
  let parent = focusId ? byId.get(focusId)?.parent_id : undefined;
  while (parent) {
    if (ancestors.includes(parent) || parent === focusId) throw new Error("Cyclic document hierarchy.");
    ancestors.unshift(parent);
    parent = byId.get(parent)?.parent_id;
  }
  const scope = new Set<string>(focusId ? [focusId] : ids as string[]);
  if (focusId) {
    let changed = true;
    while (changed) {
      changed = false;
      for (const item of normalized.requirements) {
        if (item.parent_id && scope.has(item.parent_id) && !scope.has(item.id)) { scope.add(item.id); changed = true; }
      }
    }
  }
  const focusParent = focusId ? byId.get(focusId)?.parent_id : undefined;
  const siblings = focusId ? normalized.requirements.filter(item => item.parent_id === focusParent && item.id !== focusId).map(item => ({ id: item.id, title: item.summary, outline_number: item.outline_number })) : [];
  const items = normalized.requirements.filter(item => scope.has(item.id));
  const assets = [...normalized.audit.resolved_inline_assets, ...normalized.audit.unresolved_inline_assets].filter(asset => scope.has(asset.work_item_id));
  const externalReferences = new Map<string, Set<string>>();
  const recordLinks = (html: string, owner: string) => {
    for (const match of html.matchAll(/\bhref\s*=\s*["']((?:https?|svn):\/\/[^"']+)["']/gi)) {
      const url = match[1]!;
      const owners = externalReferences.get(url) ?? new Set<string>();
      owners.add(owner); externalReferences.set(url, owners);
    }
  };
  for (const item of snapshot.work_items.filter(item => scope.has(item.id!))) recordLinks(item.description ?? "", item.id!);
  // Preserve document-wide content too: unassigned paragraphs must not disappear at chapter boundaries.
  recordLinks(snapshot.document.home_page_content ?? "", "document");
  return {
    schema_version: "1.0", source: snapshot.source, focus_id: focusId ?? null,
    hierarchy_source: "outline_numbers", ancestors: ancestors.map(id => byId.get(id)!), siblings,
    items, source_work_items: snapshot.work_items.filter(item => scope.has(item.id!)),
    document: snapshot.document,
    document_home_page_html: sanitizePolarionHtml(snapshot.document.home_page_content ?? ""),
    document_content_scope: "whole_document_including_unassigned_paragraphs",
    assets, external_references: [...externalReferences].map(([url, owners]) => ({ url, owners: [...owners], access_status: "not_checked" })),
    completeness: {
      scoped_items: items.length, total_document_items: snapshot.work_items.length,
      source_empty_items: normalized.audit.truly_empty.filter(item => scope.has(item.id)),
      unresolved_images: assets.filter(asset => !asset.resolved && asset.kind !== "embedded_image"),
      attachment_bytes_checked: false, external_references_checked: false,
      note: "本工具提供正文与引用清单，不下载附件或外部资料；未解析图片和未检查引用保留为缺口。层级按大纲推导，文档级正文另行完整保留。"
    }
  };
}
