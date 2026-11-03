import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeDocumentSnapshot, sha256Text, stableJson } from "../export.js";
import { normalizeWorkItem } from "../soap.js";
import { analyzeImpact, handleImpactAnalysis, impactAnalysisInputSchema, requirementEvidenceFingerprint } from "../impact-analysis.js";
import type { ImpactAnalysisInput } from "../impact-analysis.js";

function snapshot(project: string, document: string, ids: string[], body = "Requirement") {
  return makeDocumentSnapshot({ projectId: project, documentLocation: document, document: { home_page_content: "Context" },
    baselineRevision: "100", workItems: ids.map(id => normalizeWorkItem({ id, description: { content: body } })) });
}
const ref = (project: string, id: string) => ({ project_id: project, work_item_id: id });
const a = ref("P", "R-1"), b = ref("P", "R-2"), c = ref("Q", "R-1");
const relation = (from = a, to = b) => ({ from, to, role: "depends_on", evidence: "Explicit relation export" });

test("impact traverses cross-document relations, deduplicates cycles and keeps qualified IDs and path evidence", () => {
  const first = snapshot("P", "D/One", ["R-1"]), second = snapshot("P", "D/Two", ["R-2"]), third = snapshot("Q", "D/Three", ["R-1"]);
  const input: ImpactAnalysisInput = { snapshot_pairs: [{ after_path: "one" }, { after_path: "two" }, { after_path: "three" }], seeds: [a],
    edges: [relation(), relation(b, a), relation(b, c)], project_applicability: [{ from: b, to: c, status: "confirmed", evidence: "Reviewed applicability decision A-1" }] };
  const report = analyzeImpact([{ after: first }, { after: second }, { after: third }], input);
  assert.equal(report.reached.length, 3); assert.deepEqual(report.reached[2]!.requirement, c);
  assert.equal(report.reached[2]!.depth, 2); assert.equal(report.reached[2]!.path[1]!.applicability_evidence, "Reviewed applicability decision A-1");
  assert.equal(report.reached[1]!.path[0]!.role, "depends_on"); assert.equal(report.bounds.truncated, false);
  assert.equal(report.limitations.actual_behavior_inferred, false);
});

test("impact blocks unconfirmed cross-project applicability and never treats equal IDs as equal projects", () => {
  const p = snapshot("P", "D/One", ["R-1"]), q = snapshot("Q", "D/Two", ["R-1"]);
  const input: ImpactAnalysisInput = { snapshot_pairs: [{ after_path: "one" }, { after_path: "two" }], seeds: [a], edges: [relation(a, c)] };
  const blocked = analyzeImpact([{ after: p }, { after: q }], input);
  assert.equal(blocked.reached.length, 1); assert.equal(blocked.blocked_cross_project_relations.length, 1);
  const excluded = analyzeImpact([{ after: p }, { after: q }], { ...input, project_applicability: [{ from: a, to: c, status: "not_applicable", evidence: "Architecture mismatch" }] });
  assert.equal(excluded.blocked_cross_project_relations[0]!.status, "not_applicable");
  assert.throws(() => impactAnalysisInputSchema.parse({ ...input, edges: [{ from: { work_item_id: "R-1" }, to: c, role: "same", evidence: "bad" }] }));
});

test("impact honors incoming/outgoing direction, role selection and traversal budgets", () => {
  const after = snapshot("P", "D/One", ["R-1", "R-2", "R-3"]), d = ref("P", "R-3");
  const base: ImpactAnalysisInput = { snapshot_pairs: [{ after_path: "one" }], seeds: [b], edges: [relation(), relation(b, d)] };
  assert.deepEqual(analyzeImpact([{ after }], base).reached.map(node => node.requirement), [b, d]);
  const incoming = analyzeImpact([{ after }], { ...base, traversal: "incoming" });
  assert.deepEqual(incoming.reached.map(node => node.requirement), [b, a]); assert.equal(incoming.reached[1]!.path[0]!.traversal, "reverse");
  assert.equal(analyzeImpact([{ after }], { ...base, roles: ["verifies"] }).reached.length, 1);
  const limited = analyzeImpact([{ after }], { ...base, seeds: [a], max_depth: 1 }); assert.equal(limited.reached.length, 2); assert.ok(limited.bounds.reasons.includes("max_depth"));
  assert.ok(analyzeImpact([{ after }], { ...base, max_nodes: 1 }).bounds.reasons.includes("max_nodes"));
  const edgeLimited = analyzeImpact([{ after }], { ...base, seeds: [a], max_edges: 1 }); assert.equal(edgeLimited.bounds.examined_edges, 1); assert.equal(edgeLimited.bounds.truncated, true);
});

test("impact derives changed/deleted seeds from snapshot pairs and rejects partial or ambiguous snapshots", () => {
  const before = snapshot("P", "D/One", ["R-1", "R-2"]), after = snapshot("P", "D/One", ["R-1"], "Changed");
  const options: ImpactAnalysisInput = { snapshot_pairs: [{ before_path: "before", after_path: "after" }] };
  const report = analyzeImpact([{ before, after }], options);
  assert.equal(report.seeds.length, 2); assert.ok(report.changes.some(change => change.status === "removed"));
  assert.ok(report.reached.find(node => node.requirement.work_item_id === "R-2")!.sources[0]!.removed);
  assert.throws(() => analyzeImpact([{ before, after: { ...after, counts: { ...after.counts, work_items: 9 } } }], options), /complete document snapshot/);
  assert.throws(() => analyzeImpact([{ after }, { after }], { snapshot_pairs: [{ after_path: "one" }, { after_path: "two" }] }), /Duplicate current document/);
});

test("test evidence requires a passing result and exact requirement/artifact hashes and both versions", () => {
  const after = snapshot("P", "D/One", ["R-1"]), fingerprint = requirementEvidenceFingerprint(after, "R-1"), artifactHash = sha256Text("model bytes");
  const trace = { requirement: a, artifact_type: "test" as const, artifact_uri: "https://example.test/test/T1", role: "verifies" as const,
    test_id: "T1", artifact_sha256: artifactHash, artifact_version: "commit-1" };
  const evidence = { requirement: a, test_id: "T1", artifact_uri: trace.artifact_uri, requirement_sha256: fingerprint.source_sha256,
    source_version: fingerprint.source_version, artifact_sha256: artifactHash, artifact_version: "commit-1", result: "passed" as const, evidence: "Signed test report R1" };
  const input: ImpactAnalysisInput = { snapshot_pairs: [{ after_path: "one" }], seeds: [a], trace_entries: [trace], test_evidence: [evidence] };
  function status(overrides: Partial<ImpactAnalysisInput>) { return analyzeImpact([{ after }], { ...input, ...overrides }).affected_trace[0]!.test_evidence!; }
  assert.equal(status({}).status, "verified");
  assert.equal(status({ test_evidence: [] }).status, "missing");
  for (const field of ["requirement_sha256", "artifact_sha256", "source_version", "artifact_version"] as const) {
    const changed = { ...evidence, [field]: field.endsWith("sha256") ? "a".repeat(64) : "another-version" };
    assert.equal(status({ test_evidence: [changed] }).status, "stale", field);
  }
  assert.equal(status({ test_evidence: [{ ...evidence, result: "failed" }] }).status, "requires_review");
  assert.equal(status({ test_evidence: [{ ...evidence, source_version: undefined }] }).status, "requires_review");
  assert.equal(status({ test_evidence: [evidence, { ...evidence, result: "failed", evidence: "Contradicting report" }] }).status, "requires_review");
  assert.equal(status({ trace_entries: [{ ...trace, artifact_path: "model" }] }).status, "stale");
  const checked = analyzeImpact([{ after }], { ...input, trace_entries: [{ ...trace, artifact_path: "model" }] }, new Map([["model", artifactHash]])).affected_trace[0]!.test_evidence!;
  assert.equal(checked.status, "verified"); assert.equal("artifact_bytes_checked" in checked && checked.artifact_bytes_checked, true);
});

test("test evidence remains review-required when the same qualified requirement has differing document context", () => {
  const first = snapshot("P", "D/One", ["R-1"]), second = snapshot("P", "D/Two", ["R-1"]), fp = requirementEvidenceFingerprint(first, "R-1"), h = sha256Text("bytes");
  const report = analyzeImpact([{ after: first }, { after: second }], { snapshot_pairs: [{ after_path: "one" }, { after_path: "two" }], seeds: [a],
    trace_entries: [{ requirement: a, artifact_type: "test", artifact_uri: "test:T1", role: "verifies", test_id: "T1", artifact_sha256: h, artifact_version: "1" }],
    test_evidence: [{ requirement: a, test_id: "T1", artifact_uri: "test:T1", requirement_sha256: fp.source_sha256, source_version: fp.source_version,
      artifact_sha256: h, artifact_version: "1", result: "passed", evidence: "Report" }] });
  assert.equal(report.affected_trace[0]!.test_evidence!.status, "requires_review");
});

test("impact handler reads isolated artifact bytes, saves full report and rejects export-root escapes", async () => {
  const root = await mkdtemp(join(tmpdir(), "polarion-impact-test-"));
  try {
    const after = snapshot("P", "D/One", ["R-1"]), path = join(root, "snapshot.json"), binaryPath = join(root, "test.bin");
    await writeFile(path, stableJson(after)); await writeFile(binaryPath, "test bytes");
    const fp = requirementEvidenceFingerprint(after, "R-1"), h = sha256Text("test bytes");
    const input: ImpactAnalysisInput = { snapshot_pairs: [{ after_path: path }], seeds: [a], trace_entries: [{ requirement: a,
      artifact_type: "test", artifact_uri: "test:T1", role: "verifies", test_id: "T1", artifact_sha256: h, artifact_version: "v1", artifact_path: binaryPath }],
      test_evidence: [{ requirement: a, test_id: "T1", artifact_uri: "test:T1", requirement_sha256: fp.source_sha256, source_version: fp.source_version,
        artifact_sha256: h, artifact_version: "v1", result: "passed", evidence: "Report 1" }] };
    const result = (await handleImpactAnalysis({ exportRoot: root }, input)).structuredContent;
    assert.equal(result.counts.verified_tests, 1); assert.equal(JSON.parse(await readFile(result.artifact.path, "utf8")).digest, result.digest);
    await writeFile(binaryPath, "changed bytes"); assert.equal((await handleImpactAnalysis({ exportRoot: root }, input)).structuredContent.counts.verified_tests, 0);
    await assert.rejects(handleImpactAnalysis({ exportRoot: root }, { ...input, snapshot_pairs: [{ after_path: join(root, "..", "outside.json") }] }), /隔离导出根目录/);
  } finally { await rm(root, { recursive: true, force: true }); }
});
