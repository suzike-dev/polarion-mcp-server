import * as z from "zod/v4";
import { makeDocumentSnapshot, sha256Text, stableJson } from "./export.js";
import type { DocumentSnapshot } from "./export.js";
import { buildSimulinkRequirementsPackage, createSimulinkTraceManifest } from "./simulink-package.js";
import type { SimulinkTraceArtifactEntry } from "./simulink-package.js";

const itemSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/),
  title: z.string().optional(), description: z.string().optional(), type: z.string().optional(),
  status: z.string().optional(), outline_number: z.string().optional(), uri: z.string().optional(),
  updated: z.string().optional(), unresolvable: z.boolean().optional(),
  assignees: z.array(z.object({}).passthrough()), comments: z.array(z.object({ child_comment_uris: z.array(z.string()), tags: z.array(z.string()) }).passthrough()),
  approvals: z.array(z.object({}).passthrough()), attachments: z.array(z.object({}).passthrough()),
  hyperlinks: z.array(z.object({ uri: z.string().optional(), role: z.string().optional() }).passthrough()),
  linked_work_items: z.array(z.object({ work_item_uri: z.string().optional() }).passthrough()),
  custom_fields: z.array(z.object({ key: z.string(), value: z.unknown() }))
}).passthrough();
const sourceSchema = z.object({ project_id: z.string().min(1), document_location: z.string().min(1),
  document_uri: z.string().optional(), source_revision: z.enum(["head", "baseline"]), baseline_revision: z.string().optional() }).passthrough();
const documentSchema = z.object({ id: z.string().optional(), title: z.string().optional(),
  home_page_content: z.string().optional(), unresolvable: z.boolean().optional() }).passthrough();

/** Accept complete exports only: a chapter-only artifact must never imply removals. */
export function parseSnapshotArtifact(value: unknown): DocumentSnapshot {
  const raw = z.object({ schema_version: z.literal("1.0"), source: sourceSchema, document: documentSchema,
    work_items: z.array(itemSchema).max(20000).optional(), source_work_items: z.array(itemSchema).max(20000).optional(),
    counts: z.object({ work_items: z.number().int().nonnegative() }).passthrough().optional(),
    focus_id: z.string().nullable().optional(),
    completeness: z.object({ total_document_items: z.number().int().nonnegative() }).passthrough().optional()
  }).passthrough().parse(value);
  if (raw.work_items && raw.source_work_items) throw new Error("Ambiguous snapshot format.");
  const items = raw.work_items ?? raw.source_work_items;
  const count = raw.work_items ? raw.counts?.work_items : raw.completeness?.total_document_items;
  if (!items || count !== items.length || (!raw.work_items && raw.focus_id !== null)) {
    throw new Error("A complete document snapshot or unfocused document context is required; partial scopes cannot imply removals.");
  }
  if (raw.document.unresolvable || items.some(item => item.unresolvable) || new Set(items.map(item => item.id)).size !== items.length) {
    throw new Error("Snapshot contains inaccessible objects or duplicate IDs.");
  }
  if (raw.source.source_revision === "baseline" && !raw.source.baseline_revision) throw new Error("Baseline snapshot is missing its revision.");
  return makeDocumentSnapshot({ projectId: raw.source.project_id, documentLocation: raw.source.document_location,
    document: raw.document, workItems: items as DocumentSnapshot["work_items"],
    baselineRevision: raw.source.source_revision === "baseline" ? raw.source.baseline_revision : undefined });
}

export function snapshotDigest(snapshot: DocumentSnapshot) { return sha256Text(stableJson(snapshot)); }

function changes(before: object, after: object, excluded: string[] = []) {
  const left = before as Record<string, unknown>, right = after as Record<string, unknown>;
  return [...new Set([...Object.keys(left), ...Object.keys(right)])].sort().filter(key =>
    !excluded.includes(key) && stableJson(left[key] ?? null) !== stableJson(right[key] ?? null)
  ).map(field => ({ field, before: left[field] ?? null, after: right[field] ?? null }));
}

export function compareSnapshots(before: DocumentSnapshot, after: DocumentSnapshot, traceEntries: SimulinkTraceArtifactEntry[] = []) {
  if (before.source.project_id !== after.source.project_id || before.source.document_location !== after.source.document_location) {
    throw new Error("Snapshots must belong to the same project and document; cross-project applicability requires explicit review.");
  }
  const beforePackage = buildSimulinkRequirementsPackage(before, []), afterPackage = buildSimulinkRequirementsPackage(after, []);
  const beforeMap = new Map(before.work_items.map(item => [item.id!, item])), afterMap = new Map(after.work_items.map(item => [item.id!, item]));
  const normalizedBefore = new Map(beforePackage.requirements.map(item => [item.id, item]));
  const normalizedAfter = new Map(afterPackage.requirements.map(item => [item.id, item]));
  const allIds = [...new Set([...beforeMap.keys(), ...afterMap.keys()])].sort();
  const entries = allIds.map(id => {
    const left = beforeMap.get(id), right = afterMap.get(id);
    const fieldChanges = left && right ? changes(left, right, ["id", "updated"]) : [];
    const normalizedChanges = left && right ? changes(normalizedBefore.get(id)!, normalizedAfter.get(id)!, ["id", "updated", "content_origin"]) : [];
    const status = !left ? "added" : !right ? "removed" : fieldChanges.length || normalizedChanges.length ? "changed" : left.updated !== right.updated ? "metadata_only" : "unchanged";
    return { id, status, moved: Boolean(left && right && (left.outline_number !== right.outline_number || normalizedBefore.get(id)?.parent_id !== normalizedAfter.get(id)?.parent_id)),
      field_changes: fieldChanges, effective_changes: normalizedChanges,
      before_updated: left?.updated ?? null, after_updated: right?.updated ?? null,
      before_sha256: left ? sha256Text(stableJson(left)) : null, after_sha256: right ? sha256Text(stableJson(right)) : null };
  });
  const changedIds = new Set(entries.filter(entry => ["added", "removed", "changed"].includes(entry.status)).map(entry => entry.id));
  const changedUris = new Set([...before.work_items, ...after.work_items].filter(item => changedIds.has(item.id!) && item.uri).map(item => item.uri!));
  const impactedLinks = [...before.work_items, ...after.work_items].flatMap(item => item.linked_work_items.filter(link =>
    changedIds.has(item.id!) || Boolean(link.work_item_uri && changedUris.has(link.work_item_uri))
  ).map(link => ({ owner_id: item.id!, ...link })));
  const trace = createSimulinkTraceManifest(before.source.project_id, traceEntries);
  const documentChanges = changes(before.document, after.document, ["updated", "updated_by"]);
  const contextChanged = documentChanges.some(change => change.field === "home_page_content");
  const affectedTrace = trace.entries.filter(entry => changedIds.has(entry.work_item_id) || contextChanged);
  const payload = { schema_version: "1.0", comparison: "raw_fields_and_effective_livedoc_content",
    source_before: before.source, source_after: after.source,
    before_snapshot_sha256: snapshotDigest(before), after_snapshot_sha256: snapshotDigest(after),
    counts: { added: entries.filter(e => e.status === "added").length, removed: entries.filter(e => e.status === "removed").length,
      changed: entries.filter(e => e.status === "changed").length, moved: entries.filter(e => e.moved).length,
      metadata_only: entries.filter(e => e.status === "metadata_only").length, unchanged: entries.filter(e => e.status === "unchanged").length },
    document_changes: documentChanges, entries,
    impact: { linked_work_items: [...new Map(impactedLinks.map(link => [stableJson(link), link])).values()],
      trace_review_candidates: affectedTrace.map(entry => ({ ...entry, reason: changedIds.has(entry.work_item_id) ? "requirement_changed" : "document_context_changed", evidence_status: "requires_review" })),
      unmatched_trace_entries: trace.entries.filter(entry => !allIds.includes(entry.work_item_id)),
      changed_without_supplied_trace: [...changedIds].filter(id => !trace.entries.some(entry => entry.work_item_id === id)),
      scope: "supplied_snapshots_and_trace_entries_only", transitive_impact_checked: false,
      note: "链接仅表示复核候选；不证明行为受影响、测试通过或项目适用。未提供追踪不等于实际无追踪。" },
    limitations: { attachment_bytes_compared: false, atomic_head_snapshot: false, project_applicability: "not_evaluated" }
  };
  return { ...payload, digest: sha256Text(stableJson(payload)) };
}
