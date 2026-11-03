import * as z from "zod/v4";
import { createHash } from "node:crypto";
import { readExportArtifact, writeExportArtifact } from "./artifacts.js";
import { sha256Text, stableJson } from "./export.js";
import type { DocumentSnapshot } from "./export.js";
import { buildSimulinkRequirementsPackage } from "./simulink-package.js";
import { htmlToMarkdown } from "./markdown.js";
import { snapshotDigest } from "./snapshot-diff.js";

const entrySchema = z.object({ id: z.string().min(1), state: z.enum(["active", "removed_from_source"]),
  sha256: z.string().regex(/^[a-f0-9]{64}$/), path: z.string().min(1) }).strict();
const manifestSchema = z.object({ schema_version: z.literal("1.0"), kind: z.literal("polarion_knowledge_sync"),
  source: z.object({ project_id: z.string(), document_location: z.string() }).passthrough(),
  snapshot_sha256: z.string().regex(/^[a-f0-9]{64}$/), entries: z.array(entrySchema).max(40001),
  document_entry: entrySchema, completeness: z.object({}).passthrough()
}).strict();
export type KnowledgeManifest = z.infer<typeof manifestSchema>;

export function parseKnowledgeManifest(value: unknown): KnowledgeManifest {
  const manifest = manifestSchema.parse(value);
  if (new Set(manifest.entries.map(entry => entry.id)).size !== manifest.entries.length) throw new Error("Knowledge manifest contains duplicate IDs.");
  if (manifest.document_entry.id !== "_document" || manifest.document_entry.state !== "active") throw new Error("Invalid document context entry.");
  return manifest;
}

export async function syncKnowledgeSnapshot(exportRoot: string, snapshot: DocumentSnapshot, previous?: KnowledgeManifest) {
  if (previous && (previous.source.project_id !== snapshot.source.project_id || previous.source.document_location !== snapshot.source.document_location)) {
    throw new Error("Knowledge manifest belongs to a different project or document.");
  }
  // Validate every previous artifact before publishing anything, including retired nodes.
  // Manual changes are a conflict; no generated or human content is overwritten.
  if (previous) for (const entry of [...previous.entries, previous.document_entry]) {
    const existing = await readExportArtifact(exportRoot, entry.path);
    if (createHash("sha256").update(existing.data).digest("hex") !== entry.sha256) throw new Error(`Knowledge artifact was modified: ${entry.id}. Preserve the edit and reconcile before syncing.`);
  }
  const normalized = buildSimulinkRequirementsPackage(snapshot, []);
  const identity = sha256Text(stableJson({ project_id: snapshot.source.project_id, document_location: snapshot.source.document_location })).slice(0, 24);
  const directory = `knowledge/${identity}`;
  const previousMap = new Map(previous?.entries.map(entry => [entry.id, entry]));
  const entries: KnowledgeManifest["entries"] = [];
  const changes: Array<{ id: string; action: string }> = [];
  async function writeNode(id: string, body: string, old?: KnowledgeManifest["document_entry"]) {
    const hash = sha256Text(body);
    if (old?.sha256 === hash) return { id, state: "active" as const, sha256: hash, path: old.path };
    const artifact = await writeExportArtifact({ exportRoot, outputDirectory: `${directory}/nodes`, fileName: `${id}-${hash}.md`, data: Buffer.from(body) });
    return { id, state: "active" as const, sha256: artifact.sha256, path: artifact.path };
  }
  for (const item of normalized.requirements) {
    const frontMatter = { polarion_id: item.id, project_id: snapshot.source.project_id,
      document_location: snapshot.source.document_location, parent_id: item.parent_id ?? "", outline: item.outline_number,
      status: item.status, updated: item.updated, source_uri: item.source_uri, generated: true };
    const body = `---\n${Object.entries(frontMatter).map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join("\n")}\n---\n\n# ${item.id} ${item.summary.replace(/[\r\n]/g, " ")}\n\n${htmlToMarkdown(item.description_html)}\n`;
    const old = previousMap.get(item.id);
    const node = await writeNode(item.id, body, old); entries.push(node);
    changes.push({ id: item.id, action: !old ? "added" : old.state === "removed_from_source" ? "restored" : old.sha256 === node.sha256 ? "unchanged" : "updated" });
  }
  const currentIds = new Set(entries.map(entry => entry.id));
  for (const old of previous?.entries ?? []) if (!currentIds.has(old.id)) {
    entries.push({ ...old, state: "removed_from_source" });
    changes.push({ id: old.id, action: old.state === "removed_from_source" ? "retained_removed" : "removed_from_source" });
  }
  entries.sort((a, b) => a.id.localeCompare(b.id, "en"));
  const documentBody = `# LiveDoc context\n\nProject: ${JSON.stringify(snapshot.source.project_id)}\n\nDocument: ${JSON.stringify(snapshot.source.document_location)}\n\n${htmlToMarkdown(snapshot.document.home_page_content ?? "")}\n`;
  const documentEntry = await writeNode("_document", documentBody, previous?.document_entry);
  const manifest: KnowledgeManifest = { schema_version: "1.0", kind: "polarion_knowledge_sync", source: snapshot.source,
    snapshot_sha256: snapshotDigest(snapshot), entries, document_entry: documentEntry,
    completeness: { unresolved_images: normalized.audit.unresolved_inline_assets.length, source_empty_items: normalized.audit.truly_empty.length,
      attachment_bytes_checked: false, document_context_preserved: true, retired_nodes_deleted: false,
      note: "仅生成隔离目录的版本化节点与清单；人工结论应单独维护。本操作不修改现有 vault 或正式 slreqx。" } };
  const manifestBytes = stableJson(manifest);
  const artifact = await writeExportArtifact({ exportRoot, outputDirectory: directory,
    fileName: `manifest-${sha256Text(manifestBytes)}.json`, data: Buffer.from(manifestBytes) });
  return { artifact, manifest, changes, document_changed: previous?.document_entry.sha256 !== documentEntry.sha256 };
}
