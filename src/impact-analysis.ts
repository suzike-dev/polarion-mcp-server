import * as z from "zod/v4";
import { createHash } from "node:crypto";
import { readExportArtifact, writeExportArtifact } from "./artifacts.js";
import { sha256Text, stableJson } from "./export.js";
import type { DocumentSnapshot } from "./export.js";
import { buildSimulinkRequirementsPackage } from "./simulink-package.js";
import { compareSnapshots, parseSnapshotArtifact, snapshotDigest } from "./snapshot-diff.js";

const hash = z.string().regex(/^[a-f0-9]{64}$/);
const ref = z.object({ project_id: z.string().min(1).max(200), work_item_id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/) }).strict();
export type QualifiedRequirement = z.infer<typeof ref>;
const edgeSchema = z.object({ from: ref, to: ref, role: z.string().min(1).max(100),
  direction: z.enum(["forward", "bidirectional"]).default("forward"), evidence: z.string().min(1).max(4000) }).strict();
const traceSchema = z.object({ requirement: ref, artifact_type: z.enum(["model", "test", "requirement_set"]),
  artifact_uri: z.string().min(1).max(4000), role: z.enum(["implements", "verifies", "references"]),
  test_id: z.string().min(1).max(200).optional(), artifact_sha256: hash.optional(), artifact_version: z.string().min(1).max(500).optional(),
  artifact_path: z.string().min(1).optional() }).strict();
const testEvidenceSchema = z.object({ requirement: ref, test_id: z.string().min(1).max(200), artifact_uri: z.string().min(1).max(4000),
  requirement_sha256: hash.optional(), source_version: z.string().min(1).max(500).optional(),
  artifact_sha256: hash.optional(), artifact_version: z.string().min(1).max(500).optional(),
  result: z.enum(["passed", "failed", "inconclusive", "not_run"]), evidence: z.string().min(1).max(4000) }).strict();
export const impactAnalysisInputSchema = z.object({
  snapshot_pairs: z.array(z.object({ before_path: z.string().min(1).optional(), after_path: z.string().min(1) }).strict()).min(1).max(100),
  seeds: z.array(ref).max(20000).default([]),
  edges: z.array(edgeSchema).max(100000).default([]),
  trace_entries: z.array(traceSchema).max(50000).default([]),
  test_evidence: z.array(testEvidenceSchema).max(50000).default([]),
  project_applicability: z.array(z.object({ from: ref, to: ref, status: z.enum(["confirmed", "requires_review", "not_applicable"]),
    evidence: z.string().min(1).max(4000) }).strict()).max(20000).default([]),
  traversal: z.enum(["outgoing", "incoming", "both"]).default("outgoing"),
  roles: z.array(z.string().min(1).max(100)).max(100).default([]),
  max_depth: z.number().int().min(0).max(32).default(8),
  max_nodes: z.number().int().min(1).max(20000).default(5000),
  max_edges: z.number().int().min(1).max(200000).default(50000),
  max_total_snapshot_items: z.number().int().min(1).max(200000).default(100000)
}).strict();
export type ImpactAnalysisInput = z.input<typeof impactAnalysisInputSchema>;
type Options = z.output<typeof impactAnalysisInputSchema>;
type Pair = { before?: DocumentSnapshot; after: DocumentSnapshot };
type EvidenceStatus = "verified" | "requires_review" | "stale" | "missing";
type SourceRecord = { requirement: QualifiedRequirement; document_location: string; source_sha256: string; source_version: string; removed: boolean };
type Step = { from: QualifiedRequirement; to: QualifiedRequirement; role: string; relation_from: QualifiedRequirement; relation_to: QualifiedRequirement; traversal: "forward" | "reverse"; evidence: string; applicability_evidence?: string };
function key(value: QualifiedRequirement) { return stableJson([value.project_id, value.work_item_id]); }
function edgeKey(from: QualifiedRequirement, to: QualifiedRequirement) { return stableJson([from, to]); }

/** Binds raw fields, effective LiveDoc text, document context and its exact revision. */
export function requirementEvidenceFingerprint(snapshot: DocumentSnapshot, workItemId: string) {
  const raw = snapshot.work_items.find(item => item.id === workItemId);
  if (!raw) throw new Error(`Requirement not present in snapshot: ${workItemId}`);
  const effective = buildSimulinkRequirementsPackage(snapshot, []).requirements.find(item => item.id === workItemId)!;
  const sourceVersion = snapshot.source.source_revision === "baseline" ? `baseline:${snapshot.source.baseline_revision}` : `head:${snapshotDigest(snapshot)}`;
  return { source_sha256: sha256Text(stableJson({ source: snapshot.source, raw, effective, document_context_sha256: sha256Text(snapshot.document.home_page_content ?? "") })), source_version: sourceVersion };
}

function assessTest(trace: Options["trace_entries"][number], sources: SourceRecord[], records: Options["test_evidence"], actualHashes: Map<string, string>) {
  const relevant = records.filter(record => key(record.requirement) === key(trace.requirement) && record.test_id === trace.test_id && record.artifact_uri === trace.artifact_uri);
  if (!relevant.length) return { status: "missing" as EvidenceStatus, reasons: ["no_supplied_test_result"], matching_evidence: [] as string[] };
  if (!trace.test_id || !trace.artifact_sha256 || !trace.artifact_version) return { status: "requires_review" as EvidenceStatus, reasons: ["current_test_identity_hash_or_version_missing"], matching_evidence: [] as string[] };
  if (!sources.length || sources.some(source => source.removed)) return { status: "stale" as EvidenceStatus, reasons: ["current_requirement_missing_or_removed"], matching_evidence: [] as string[] };
  if (new Set(sources.map(source => `${source.source_sha256}:${source.source_version}`)).size !== 1) return { status: "requires_review" as EvidenceStatus, reasons: ["requirement_has_multiple_document_contexts"], matching_evidence: [] as string[] };
  if (trace.artifact_path && actualHashes.get(trace.artifact_path) !== trace.artifact_sha256) return { status: "stale" as EvidenceStatus, reasons: ["artifact_bytes_do_not_match_declared_hash"], matching_evidence: [] as string[] };
  const source = sources[0]!;
  const complete = relevant.filter(record => record.requirement_sha256 && record.source_version && record.artifact_sha256 && record.artifact_version);
  const matching = complete.filter(record => record.requirement_sha256 === source.source_sha256 && record.source_version === source.source_version && record.artifact_sha256 === trace.artifact_sha256 && record.artifact_version === trace.artifact_version);
  if (!matching.length) return { status: (complete.length === relevant.length ? "stale" : "requires_review") as EvidenceStatus,
    reasons: [complete.length === relevant.length ? "source_or_artifact_fingerprint_version_mismatch" : "evidence_fingerprint_or_version_missing"], matching_evidence: [] as string[] };
  const results = new Set(matching.map(record => record.result));
  if (results.size !== 1 || !results.has("passed")) return { status: "requires_review" as EvidenceStatus,
    reasons: [results.size !== 1 ? "conflicting_current_test_results" : `current_test_${matching[0]!.result}`], matching_evidence: matching.map(record => record.evidence) };
  return { status: "verified" as EvidenceStatus, reasons: ["passed_result_matches_current_requirement_and_test_fingerprints_and_versions"],
    matching_evidence: matching.map(record => record.evidence), artifact_bytes_checked: Boolean(trace.artifact_path), verification_scope: "consistency_of_supplied_evidence_not_independent_test_execution" };
}

export function analyzeImpact(pairs: Pair[], rawInput: ImpactAnalysisInput, actualArtifactHashes = new Map<string, string>()) {
  const options = impactAnalysisInputSchema.parse(rawInput);
  if (pairs.length !== options.snapshot_pairs.length) throw new Error("Loaded snapshot count does not match requested pairs.");
  const totalItems = pairs.reduce((count, pair) => count + pair.after.work_items.length + (pair.before?.work_items.length ?? 0), 0);
  if (totalItems > options.max_total_snapshot_items) throw new Error("Supplied snapshots exceed max_total_snapshot_items.");
  const sources = new Map<string, SourceRecord[]>(), allRefs = new Map<string, QualifiedRequirement>();
  const seeds = new Map(options.seeds.map(seed => [key(seed), seed]));
  const changes: Array<Record<string, unknown>> = [], documentKeys = new Set<string>();
  for (const pair of pairs) {
    const after = parseSnapshotArtifact(pair.after), documentKey = stableJson([after.source.project_id, after.source.document_location]);
    if (documentKeys.has(documentKey)) throw new Error("Duplicate current document snapshot; select exactly one version per document.");
    documentKeys.add(documentKey);
    const normalized = buildSimulinkRequirementsPackage(after, []);
    const sourceVersion = after.source.source_revision === "baseline" ? `baseline:${after.source.baseline_revision}` : `head:${snapshotDigest(after)}`;
    for (let i = 0; i < after.work_items.length; i++) {
      const item = after.work_items[i]!, requirement = { project_id: after.source.project_id, work_item_id: item.id! };
      // Normalize only once per snapshot rather than once per work item.
      const sourceHash = sha256Text(stableJson({ source: after.source, raw: item, effective: normalized.requirements[i], document_context_sha256: sha256Text(after.document.home_page_content ?? "") }));
      const record: SourceRecord = { requirement, document_location: after.source.document_location, source_sha256: sourceHash, source_version: sourceVersion, removed: false };
      sources.set(key(requirement), [...(sources.get(key(requirement)) ?? []), record]); allRefs.set(key(requirement), requirement);
    }
    if (pair.before) {
      const before = parseSnapshotArtifact(pair.before), difference = compareSnapshots(before, after);
      const documentChanged = difference.document_changes.length > 0;
      for (const change of difference.entries) {
        if (!["added", "removed", "changed"].includes(change.status) && !documentChanged) continue;
        const requirement = { project_id: after.source.project_id, work_item_id: change.id };
        seeds.set(key(requirement), requirement); allRefs.set(key(requirement), requirement);
        changes.push({ requirement, document_location: after.source.document_location, status: change.status, document_context_changed: documentChanged });
        if (change.status === "removed") sources.set(key(requirement), [...(sources.get(key(requirement)) ?? []), { requirement,
          document_location: after.source.document_location, source_sha256: requirementEvidenceFingerprint(before, change.id).source_sha256,
          source_version: sourceVersion, removed: true }]);
      }
    }
  }
  for (const entry of options.trace_entries) {
    if (entry.artifact_type === "model" && entry.role !== "implements" || entry.artifact_type === "test" && entry.role !== "verifies") throw new Error("Trace artifact type and role are inconsistent.");
  }
  const applicability = new Map<string, Options["project_applicability"][number]>();
  for (const decision of options.project_applicability) {
    const identity = edgeKey(decision.from, decision.to);
    if (applicability.has(identity)) throw new Error("Duplicate/conflicting project applicability decision.");
    applicability.set(identity, decision);
  }
  const edges = [...new Map(options.edges.map(edge => [stableJson(edge), edge])).values()].sort((a, b) => stableJson(a).localeCompare(stableJson(b), "en"));
  const adjacency = new Map<string, Array<{ next: QualifiedRequirement; edge: Options["edges"][number]; reverse: boolean }>>();
  function add(from: QualifiedRequirement, to: QualifiedRequirement, edge: Options["edges"][number], reverse: boolean) {
    adjacency.set(key(from), [...(adjacency.get(key(from)) ?? []), { next: to, edge, reverse }]);
  }
  for (const edge of edges) {
    allRefs.set(key(edge.from), edge.from); allRefs.set(key(edge.to), edge.to);
    if (options.roles.length && !options.roles.includes(edge.role)) continue;
    if (options.traversal !== "incoming" || edge.direction === "bidirectional") add(edge.from, edge.to, edge, false);
    if (options.traversal !== "outgoing" || edge.direction === "bidirectional") add(edge.to, edge.from, edge, true);
  }
  for (const seed of seeds.values()) if (!allRefs.has(key(seed))) throw new Error(`Seed absent from supplied snapshots and explicit relations: ${seed.project_id}/${seed.work_item_id}`);
  if (seeds.size > options.max_nodes) throw new Error("Seed count exceeds max_nodes.");
  const visited = new Map<string, { requirement: QualifiedRequirement; origin: QualifiedRequirement; depth: number; path: Step[] }>();
  const queue = [...seeds.values()].sort((a, b) => key(a).localeCompare(key(b), "en")).map(requirement => ({ requirement, origin: requirement, depth: 0, path: [] as Step[] }));
  for (const seed of queue) visited.set(key(seed.requirement), seed);
  let cursor = 0, examined = 0; const truncated = new Set<string>();
  const blocked = new Map<string, Record<string, unknown>>();
  while (cursor < queue.length) {
    const current = queue[cursor++]!, neighbors = adjacency.get(key(current.requirement)) ?? [];
    if (current.depth >= options.max_depth) { if (neighbors.some(next => !visited.has(key(next.next)))) truncated.add("max_depth"); continue; }
    for (const neighbor of neighbors) {
      if (examined >= options.max_edges) { truncated.add("max_edges"); break; }
      examined++;
      const crossProject = current.requirement.project_id !== neighbor.next.project_id;
      // Applicability qualifies the declared relation, regardless of traversal direction.
      const decision = crossProject ? applicability.get(edgeKey(neighbor.edge.from, neighbor.edge.to)) : undefined;
      if (crossProject && decision?.status !== "confirmed") {
        blocked.set(stableJson(neighbor.edge), { edge: neighbor.edge, status: decision?.status ?? "requires_review", reason: decision ? "explicit_project_applicability_decision" : "project_applicability_not_supplied", applicability_evidence: decision?.evidence ?? null });
        continue;
      }
      if (visited.has(key(neighbor.next))) continue;
      if (visited.size >= options.max_nodes) { truncated.add("max_nodes"); continue; }
      const step: Step = { from: current.requirement, to: neighbor.next, role: neighbor.edge.role, relation_from: neighbor.edge.from, relation_to: neighbor.edge.to,
        traversal: neighbor.reverse ? "reverse" : "forward", evidence: neighbor.edge.evidence, ...(decision ? { applicability_evidence: decision.evidence } : {}) };
      const next = { requirement: neighbor.next, origin: current.origin, depth: current.depth + 1, path: [...current.path, step] };
      visited.set(key(neighbor.next), next); queue.push(next);
    }
    if (truncated.has("max_edges")) break;
  }
  const reached = [...visited.values()].map(node => ({ ...node, impact_status: "requires_review", sources: sources.get(key(node.requirement)) ?? [],
    source_status: sources.has(key(node.requirement)) ? "supplied" : "missing_from_supplied_snapshots" }));
  const affectedTrace = options.trace_entries.filter(entry => visited.has(key(entry.requirement))).map(entry => ({ ...entry, impact_status: "requires_review",
    test_evidence: entry.artifact_type === "test" ? assessTest(entry, sources.get(key(entry.requirement)) ?? [], options.test_evidence, actualArtifactHashes) : null }));
  const payload = { schema_version: "1.0", kind: "polarion_cross_document_impact", seeds: [...seeds.values()], changes, reached,
    affected_trace: affectedTrace, blocked_cross_project_relations: [...blocked.values()],
    unmatched_trace_entries: options.trace_entries.filter(entry => !allRefs.has(key(entry.requirement))),
    bounds: { max_depth: options.max_depth, max_nodes: options.max_nodes, max_edges: options.max_edges, max_total_snapshot_items: options.max_total_snapshot_items,
      supplied_snapshot_items: totalItems, visited_nodes: visited.size, examined_edges: examined,
      truncated: truncated.size > 0, reasons: [...truncated], path_policy: "one_first_shortest_path_per_qualified_requirement" },
    coverage: { supplied_documents: pairs.length, supplied_relations: edges.length, reached_without_supplied_trace: reached.filter(node => !affectedTrace.some(trace => key(trace.requirement) === key(node.requirement))).map(node => node.requirement) },
    limitations: { scope: "supplied_complete_snapshots_explicit_relations_trace_and_evidence_only", relation_completeness: "not_proven",
      actual_behavior_inferred: false, test_execution_performed: false, evidence_authenticity_independently_proven: false,
      verified_means: "Supplied passed result exactly matches requirement source digest, test artifact hash and both versions; bytes checked only for supplied artifact_path.",
      head_atomicity: "not_proven", project_applicability: "only_explicit_confirmed_qualified_requirement_mappings_are_traversed" } };
  return { ...payload, digest: sha256Text(stableJson(payload)) };
}

export async function handleImpactAnalysis(ctx: { exportRoot: string }, rawInput: ImpactAnalysisInput) {
  const input = impactAnalysisInputSchema.parse(rawInput), pairs: Pair[] = [];
  for (const request of input.snapshot_pairs) {
    const after = parseSnapshotArtifact(JSON.parse((await readExportArtifact(ctx.exportRoot, request.after_path)).data.toString("utf8")));
    const before = request.before_path ? parseSnapshotArtifact(JSON.parse((await readExportArtifact(ctx.exportRoot, request.before_path)).data.toString("utf8"))) : undefined;
    pairs.push({ after, ...(before ? { before } : {}) });
  }
  const actual = new Map<string, string>();
  for (const entry of input.trace_entries) if (entry.artifact_path && !actual.has(entry.artifact_path)) {
    const data = (await readExportArtifact(ctx.exportRoot, entry.artifact_path)).data;
    // Hash the bytes, including binary artifacts, rather than UTF-8-decoding them.
    actual.set(entry.artifact_path, createHash("sha256").update(data).digest("hex"));
  }
  const report = analyzeImpact(pairs, input, actual);
  const artifact = await writeExportArtifact({ exportRoot: ctx.exportRoot, outputDirectory: "impact-analysis", fileName: `${report.digest}.json`, data: Buffer.from(stableJson(report)) });
  return { structuredContent: { ...report, seeds: report.seeds.slice(0, 100), reached: report.reached.slice(0, 100).map(node => ({ ...node,
    path: node.path.map(step => ({ ...step, evidence: step.evidence.slice(0, 300), ...(step.applicability_evidence ? { applicability_evidence: step.applicability_evidence.slice(0, 300) } : {}) })) })),
    changes: report.changes.slice(0, 100), affected_trace: report.affected_trace.slice(0, 100),
    blocked_cross_project_relations: report.blocked_cross_project_relations.slice(0, 100), unmatched_trace_entries: report.unmatched_trace_entries.slice(0, 100),
    coverage: { ...report.coverage, reached_without_supplied_trace: report.coverage.reached_without_supplied_trace.slice(0, 100) }, artifact,
    counts: { reached: report.reached.length, affected_trace: report.affected_trace.length, blocked_cross_project_relations: report.blocked_cross_project_relations.length,
      verified_tests: report.affected_trace.filter(entry => entry.test_evidence?.status === "verified").length } } };
}
