import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { loadLatestBatchManifest, writeBatchManifestCheckpoint } from "../artifacts.js";
import { classifyExportError, createBatchManifest, createBatchPlan, makeDocumentSnapshot, renderSnapshotHtml, stableJson } from "../export.js";
import type { PolarionDocument, PolarionWorkItem } from "../types.js";

function workItem(): PolarionWorkItem {
  return {
    id: "REQ-1", title: "温度 < 设定值", description: "<p>如果 A &lt; B，则保持输出。</p><script>alert('x')</script>", description_type: "text/html",
    status: "released", outline_number: "1.1", uri: "subterra:wi:req-1",
    assignees: [], comments: [], approvals: [], hyperlinks: [], linked_work_items: [], custom_fields: [],
    attachments: [{ id: "att-1", file_name: "evidence.png", length: 123 }]
  };
}

const document: PolarionDocument = {
  id: "SWR", title: "软件需求 <SWR>", module_location: "Design/SWR", uri: "subterra:module:swr",
  home_page_content: "<p>首页 <strong>内容</strong></p>", home_page_content_type: "text/html"
};

test("document snapshot is deterministic and inventories work items and attachments", () => {
  const first = makeDocumentSnapshot({ projectId: "P1", documentLocation: "Design/SWR", document, workItems: [workItem()] });
  const second = makeDocumentSnapshot({ projectId: "P1", documentLocation: "Design/SWR", document, workItems: [workItem()] });
  assert.equal(stableJson(first), stableJson(second));
  assert.deepEqual(first.counts, { work_items: 1, attachments: 1 });
  assert.equal(first.source.document_uri, "subterra:module:swr");
});

test("offline HTML preserves sanitized rich text and carries a restrictive CSP", () => {
  const snapshot = makeDocumentSnapshot({ projectId: "P1", documentLocation: "Design/SWR", document, workItems: [workItem()] });
  const html = renderSnapshotHtml(snapshot);
  assert.match(html, /Content-Security-Policy/);
  assert.match(html, /软件需求 &lt;SWR&gt;/);
  assert.match(html, /<p>首页 <strong>内容<\/strong><\/p>/);
  assert.match(html, /<p>如果 A &lt; B，则保持输出。<\/p>/);
  assert.doesNotMatch(html, /<script|alert\(/);
});

test("batch plan is stable across input order and rejects duplicate documents", () => {
  const limits = { max_documents: 5, max_work_items_per_document: 100, max_total_work_items: 200, max_attachments: 10, max_attachment_bytes: 1000 };
  const execution = { max_retries: 1, throttle_ms: 100, continue_on_error: true };
  const left = createBatchPlan({ formats: ["html", "json"], includeAttachments: false, limits, execution, documents: [
    { project_id: "P2", document_location: "B" }, { project_id: "P1", document_location: "A" }
  ] });
  const right = createBatchPlan({ formats: ["json", "html"], includeAttachments: false, limits, execution, documents: [
    { project_id: "P1", document_location: "A" }, { project_id: "P2", document_location: "B" }
  ] });
  assert.equal(left.digest, right.digest);
  assert.notEqual(createBatchPlan({ ...left.plan, instance: "https://one.example/polarion", includeAttachments: false }).digest,
    createBatchPlan({ ...left.plan, instance: "https://two.example/polarion", includeAttachments: false }).digest);
  assert.deepEqual(left.plan.documents.map((item) => item.project_id), ["P1", "P2"]);
  assert.notEqual(left.digest, createBatchPlan({ formats: ["html", "json"], includeAttachments: false, limits, execution: { ...execution, continue_on_error: false }, documents: [
    { project_id: "P1", document_location: "A" }, { project_id: "P2", document_location: "B" }
  ] }).digest);
  const genericMarkdown = createBatchPlan({ formats: ["markdown"], markdownProfile: "generic", includeAttachments: false, limits, execution, documents: [
    { project_id: "P1", document_location: "A" }
  ] });
  const obsidianMarkdown = createBatchPlan({ formats: ["markdown"], markdownProfile: "obsidian_swrs_wiki", includeAttachments: false, limits, execution, documents: [
    { project_id: "P1", document_location: "A" }
  ] });
  assert.notEqual(genericMarkdown.digest, obsidianMarkdown.digest);
  assert.equal(genericMarkdown.plan.markdown_profile, "generic");
  assert.throws(() => createBatchPlan({ formats: ["json"], includeAttachments: false, limits, execution, documents: [
    { project_id: "P1", document_location: "A" }, { project_id: "P1", document_location: "A" }
  ] }), /重复文档/);
});

test("manifest checkpoints are immutable and latest state can be resumed", async () => {
  const root = await mkdtemp(join(tmpdir(), "polarion-batch-test-"));
  const { plan, digest } = createBatchPlan({
    documents: [{ project_id: "P1", document_location: "Design/SWR" }], formats: ["json"], includeAttachments: false,
    execution: { max_retries: 1, throttle_ms: 0, continue_on_error: true },
    limits: { max_documents: 2, max_work_items_per_document: 100, max_total_work_items: 100, max_attachments: 0, max_attachment_bytes: 0 }
  });
  const manifest = createBatchManifest("run-1", digest, plan, "2026-08-30T00:00:00.000Z");
  const first = await writeBatchManifestCheckpoint({ exportRoot: root, runId: "run-1", manifest });
  manifest.entries[0]!.status = "completed";
  manifest.entries[0]!.attempts = 1;
  manifest.status = "completed";
  manifest.completed_at = "2026-08-30T00:01:00.000Z";
  const second = await writeBatchManifestCheckpoint({ exportRoot: root, runId: "run-1", manifest });
  const final = await writeBatchManifestCheckpoint({ exportRoot: root, runId: "run-1", manifest, final: true });
  assert.notEqual(first.path, second.path);
  assert.match(final.path, /manifest\.json$/);
  assert.equal(JSON.parse(await readFile(first.path, "utf8")).entries[0].status, "pending");
  const loaded = await loadLatestBatchManifest(root, "run-1");
  assert.equal(loaded?.status, "completed");
  assert.equal(loaded?.entries[0]?.attempts, 1);
});

test("export errors are classified for actionable batch manifests", () => {
  assert.equal(classifyExportError(new Error("403 Forbidden")), "permission_denied");
  assert.equal(classifyExportError(new Error("document not found")), "not_found");
  assert.equal(classifyExportError(new Error("timeout waiting for SOAP")), "transient_transport");
  assert.equal(classifyExportError(new Error("unknown")), "export_failed");
});
