import * as z from "zod/v4";
import { Parser } from "htmlparser2";
import { makeDocumentSnapshot, sha256Text, stableJson } from "./export.js";
import { buildSimulinkRequirementsPackage } from "./simulink-package.js";
import { writeExportArtifact } from "./artifacts.js";
import type { PolarionSoapClient } from "./soap.js";
import type { PolarionDocument, PolarionWorkItem } from "./types.js";
const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/);
export const documentMoveSchema = z.object({ project_id: id, document_location: z.string().min(1).max(500), work_item_id: id,
  transport: z.enum(["soap", "rest"]).default("soap"),
  parent: id.optional(), before: id.optional(), after: id.optional(), execute: z.boolean().default(false),
  expected_digest: z.string().regex(/^[a-f0-9]{64}$/).optional(), confirmation: z.string().max(300).optional() }).strict();
type MoveInput = z.infer<typeof documentMoveSchema>;
function freeContent(html: string) {
  const marker = /<h[1-6]\b[^>]*\bid=(?:"[^"]*params=id=[A-Za-z0-9][A-Za-z0-9_.-]{0,99}[^"]*"|'[^']*params=id=[A-Za-z0-9][A-Za-z0-9_.-]{0,99}[^']*')[^>]*>[\s\S]*?<\/h[1-6]>/gi;
  return html.split(marker).filter(Boolean).sort();
}

function documentStructure(project: string, location: string, document: PolarionDocument, items: PolarionWorkItem[]) {
  const records = buildSimulinkRequirementsPackage(makeDocumentSnapshot({ projectId: project, documentLocation: location, document, workItems: items }), []).requirements;
  if (records.some(record => record.outline_number)) return { records, source: "outline_numbers" };
  // LiveDocs with outline numbering disabled still have authoritative h1..h6
  // module-workitem markers. Only use them when every object occurs exactly once.
  const positions: Array<{ id: string; level: number }> = [];
  const parser = new Parser({ onopentag(tag, attrs) {
    if (!/^h[1-6]$/.test(tag) || !attrs.id?.includes("name=module-workitem;")) return;
    const match = /(?:^|;)params=id=([A-Za-z0-9][A-Za-z0-9_.-]{0,99})(?:[;|]|$)/.exec(attrs.id);
    if (match) positions.push({ id: match[1]!, level: Number(tag.slice(1)) });
  } }, { decodeEntities: true }); parser.end(document.home_page_content ?? "");
  if (positions.length !== records.length || new Set(positions.map(p => p.id)).size !== records.length || positions.some(p => !records.some(r => r.id === p.id))) throw new Error("Document structure lacks outline positions and complete unique LiveDoc heading markers.");
  const stack: typeof positions = [];
  return { source: "livedoc_heading_markers", records: positions.map(position => {
    while (stack.length && stack.at(-1)!.level >= position.level) stack.pop();
    const parent = stack.at(-1)?.id; stack.push(position);
    return { ...records.find(record => record.id === position.id)!, parent_id: parent };
  }) };
}

export function planDocumentMove(input: MoveInput, document: PolarionDocument, items: PolarionWorkItem[]) {
  if (!document.uri || document.unresolvable || items.some(item => !item.id || item.unresolvable)) throw new Error("Document contains inaccessible objects.");
  if (new Set(items.map(item => item.id)).size !== items.length) throw new Error("Document contains duplicate work-item identities.");
  const target = items.find(item => item.id === input.work_item_id);
  if (!target || target.module_uri !== document.uri) throw new Error("Moving a referenced or foreign work item is not supported; verify actual ownership.");
  if (input.before && input.after) throw new Error("Specify only before or after.");
  const snapshot = makeDocumentSnapshot({ projectId: input.project_id, documentLocation: input.document_location, document, workItems: items });
  const structure = documentStructure(input.project_id, input.document_location, document, items), records = structure.records;
  const unnumbered = structure.source === "outline_numbers" ? records.filter(record => !record.outline_number) : [];
  // A LiveDoc may have one unnumbered title heading above all numbered content.
  if (unnumbered.length && (unnumbered.length !== 1 || unnumbered[0]!.polarion_type.toLowerCase() !== "heading" || unnumbered[0]!.parent_id)) throw new Error("Document structure lacks outline positions; cannot safely preview movement.");
  if (unnumbered.length && (input.work_item_id === unnumbered[0]!.id || !input.parent)) throw new Error("An unnumbered document title must remain the root; specify an explicit destination parent for numbered content.");
  const parents = new Map(records.map(record => [record.id, record.parent_id ?? null]));
  const children = (root: string): string[] => records.filter(record => record.parent_id === root).flatMap(record => [record.id, ...children(record.id)]);
  const moved = [input.work_item_id, ...children(input.work_item_id)];
  for (const reference of [input.parent, input.before, input.after]) {
    if (reference && (!parents.has(reference) || moved.includes(reference))) throw new Error("Destination is missing or inside the moved subtree.");
  }
  for (const itemId of [...moved, input.parent, input.before, input.after].filter(Boolean)) {
    if (items.find(item => item.id === itemId)?.module_uri !== document.uri) throw new Error("Subtree and destination must be owned by this document; referenced work items cannot be moved.");
  }
  const anchor = input.before ?? input.after;
  if (anchor && parents.get(anchor) !== (input.parent ?? null)) throw new Error("Sibling position and target parent disagree.");
  const desiredParents = Object.fromEntries(parents); desiredParents[input.work_item_id] = input.parent ?? null;
  const siblings = records.filter(record => parents.get(record.id) === (input.parent ?? null) && !moved.includes(record.id)).map(record => record.id);
  const position = anchor ? siblings.indexOf(anchor) + (input.after ? 1 : 0) : siblings.length;
  siblings.splice(position, 0, input.work_item_id);
  const sourceHash = sha256Text(stableJson(snapshot));
  const digest = sha256Text(stableJson({ sourceHash, transport: input.transport, project: input.project_id, location: input.document_location, id: input.work_item_id, parent: input.parent ?? null, before: input.before ?? null, after: input.after ?? null }));
  return { digest, confirmation: `MOVE:${input.project_id}:${input.work_item_id}:${digest}`, source_sha256: sourceHash,
    source: snapshot, structure_source: structure.source, transport: input.transport, moved_ids: moved, desired_parents: desiredParents, desired_siblings: siblings,
    target_position: position, previous_parent: parents.get(input.work_item_id) ?? null, target_parent: input.parent ?? null };
}

export async function moveDocumentPart(ctx: { exportRoot: string; client: Pick<PolarionSoapClient, "getDocumentWorkItems" | "moveDocumentPart" | "moveWorkItemToDocument"> }, input: MoveInput) {
  const fields = ["id", "title", "description", "type", "module", "outlineNumber", "updated", "linkedWorkItems"];
  const source = structuredClone(await ctx.client.getDocumentWorkItems(input.project_id, input.document_location, fields)), plan = planDocumentMove(input, source.document, source.items);
  const preview = await writeExportArtifact({ exportRoot: ctx.exportRoot, outputDirectory: "document-previews", fileName: `${plan.digest}.json`, data: Buffer.from(stableJson(plan)) });
  if (!input.execute) return { executed: false, transport: input.transport, target_position: plan.target_position, expected_digest: plan.digest, confirmation: plan.confirmation, moved_ids: plan.moved_ids, preview_artifact: preview };
  if (input.expected_digest !== plan.digest || input.confirmation !== plan.confirmation) throw new Error("Document movement preview changed; obtain a fresh preview.");
  const journal = await writeExportArtifact({ exportRoot: ctx.exportRoot, outputDirectory: `document-writes/${plan.digest}`, fileName: "prepared.json", data: Buffer.from(stableJson(plan)) });
  if (input.transport === "soap") {
    const targetUri = source.items.find(item => item.id === input.work_item_id)?.uri;
    const parentUri = source.items.find(item => item.id === input.parent)?.uri;
    if (!targetUri || !source.document.uri || (input.parent && !parentUri)) throw new Error("SOAP move requires server-returned work-item and parent URIs.");
    await ctx.client.moveWorkItemToDocument(targetUri, source.document.uri, parentUri, plan.target_position);
  } else {
    await ctx.client.moveDocumentPart(input.project_id, input.document_location, input.work_item_id,
      { ...(input.parent ? { parent: input.parent } : {}), ...(input.before ? { before: input.before } : {}), ...(input.after ? { after: input.after } : {}) });
  }
  const actual = await ctx.client.getDocumentWorkItems(input.project_id, input.document_location, fields);
  const records = documentStructure(input.project_id, input.document_location, actual.document, actual.items).records;
  const actualParents = Object.fromEntries(records.map(record => [record.id, record.parent_id ?? null]));
  const actualSiblings = records.filter(record => (record.parent_id ?? null) === plan.target_parent).map(record => record.id);
  const fieldsPreserved = actual.items.length === source.items.length && actual.items.every(item => {
    const before = source.items.find(candidate => candidate.id === item.id); return before && ["title", "description", "type"].every(field => (before as any)[field] === (item as any)[field]);
  });
  const objectsPreserved = !actual.document.unresolvable && actual.document.uri === source.document.uri && new Set(actual.items.map(item => item.id)).size === source.items.length && actual.items.every(item => {
    const before = source.items.find(candidate => candidate.id === item.id); return before && !item.unresolvable && before.uri === item.uri && before.module_uri === item.module_uri;
  });
  const expectedLinks = new Map(source.items.map(item => [item.id, structuredClone(item.linked_work_items ?? [])]));
  const role = source.document.structure_link_role, forward = source.document.links_from_parent_to_child;
  let previousStructuralLinkPresent = false;
  if (plan.previous_parent !== plan.target_parent && role && forward !== undefined) {
    const uriOf = (itemId: string) => source.items.find(item => item.id === itemId)?.uri;
    for (const [parent, remove] of [[plan.previous_parent, true], [plan.target_parent, false]] as const) {
      if (!parent) continue;
      const from = forward ? parent : input.work_item_id, to = uriOf(forward ? input.work_item_id : parent);
      if (!to) continue;
      const links = expectedLinks.get(from)!;
      if (remove) {
        previousStructuralLinkPresent = links.some(link => link.role === role && link.work_item_uri === to && !link.revision);
        expectedLinks.set(from, links.filter(link => !(link.role === role && link.work_item_uri === to && !link.revision)));
      }
      else if (!links.some(link => link.role === role && link.work_item_uri === to && !link.revision)) links.push({ role, work_item_uri: to, suspect: false });
    }
  }
  const normalizedLinks = (links: NonNullable<PolarionWorkItem["linked_work_items"]>) => links.map(link => stableJson({ ...link, revision: link.revision || undefined, suspect: link.suspect ?? false })).sort();
  const structuralLinksMatch = actual.items.every(item => expectedLinks.has(item.id) && stableJson(normalizedLinks(expectedLinks.get(item.id)!)) === stableJson(normalizedLinks(item.linked_work_items ?? [])));
  // Some document/heading configurations keep hierarchy only in the LiveDoc,
  // without emitting linkedWorkItems. An absent old edge may remain absent;
  // an existing old edge must still be replaced and unrelated edges must match.
  const explicitLinksUnchanged = !previousStructuralLinkPresent && actual.items.every(item => {
    const before = source.items.find(candidate => candidate.id === item.id);
    return before && stableJson(normalizedLinks(before.linked_work_items ?? [])) === stableJson(normalizedLinks(item.linked_work_items ?? []));
  });
  const relationshipsPreserved = structuralLinksMatch || explicitLinksUnchanged;
  const freeContentPreserved = source.document.home_page_content !== undefined && actual.document.home_page_content !== undefined ?
    stableJson(freeContent(source.document.home_page_content)) === stableJson(freeContent(actual.document.home_page_content)) : null;
  const verified = fieldsPreserved && objectsPreserved && relationshipsPreserved && freeContentPreserved === true && stableJson(actualParents) === stableJson(plan.desired_parents) && stableJson(actualSiblings) === stableJson(plan.desired_siblings);
  const readback = await writeExportArtifact({ exportRoot: ctx.exportRoot, outputDirectory: `document-writes/${plan.digest}`, fileName: `readback-${sha256Text(stableJson(actual))}.json`, data: Buffer.from(stableJson(actual)) });
  const outcome = { executed: true, transport: input.transport, verified, fields_preserved: fieldsPreserved, objects_preserved: objectsPreserved, relationships_preserved: relationshipsPreserved, free_content_preserved: freeContentPreserved,
    hierarchy_verified: stableJson(actualParents) === stableJson(plan.desired_parents), sibling_order_verified: stableJson(actualSiblings) === stableJson(plan.desired_siblings), recovery_artifact: journal, readback_artifact: readback,
    verification_note: "仅允许文档配置指定的父子结构链接随本次父级变化更新；其他关系、自由正文和完整子树均须独立回读一致。" };
  await writeExportArtifact({ exportRoot: ctx.exportRoot, outputDirectory: `document-writes/${plan.digest}`, fileName: `outcome-${sha256Text(stableJson(outcome))}.json`, data: Buffer.from(stableJson(outcome)) });
  return outcome;
}
