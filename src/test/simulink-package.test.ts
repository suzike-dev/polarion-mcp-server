import assert from "node:assert/strict";
import test from "node:test";
import { buildSimulinkRequirementsPackage, createModuleAssetRecoveryPlan, createSimulinkTraceManifest } from "../simulink-package.js";
import type { SimulinkTraceArtifactEntry } from "../simulink-package.js";
import type { DocumentSnapshot } from "../export.js";

function snapshot(): DocumentSnapshot {
  const empty = { assignees: [], comments: [], approvals: [], hyperlinks: [], linked_work_items: [], custom_fields: [], attachments: [] };
  return {
    schema_version: "1.0",
    source: { project_id: "P1", document_location: "Design/SWR", source_revision: "head" },
    document: {
      id: "SWR", title: "软件需求", module_location: "Design/SWR",
      home_page_content: [
        '<h1 id="polarion_wiki macro name=module-workitem params=id=REQ-ROOT">根</h1>',
        '<h2 id="polarion_wiki macro name=module-workitem params=id=REQ-31">目的</h2>',
        '<p>LiveDoc 中的补充逻辑</p><img src="attachment:diagram.png"/>',
        '<h2 id="polarion_wiki macro name=module-workitem params=id=REQ-4">功能</h2>'
      ].join("")
    },
    counts: { work_items: 4, attachments: 0 },
    work_items: [
      { ...empty, id: "REQ-ROOT", title: "根", type: "heading", outline_number: "" },
      { ...empty, id: "REQ-4", title: "功能", type: "heading", outline_number: "4" },
      { ...empty, id: "REQ-31", title: "目的", type: "heading", outline_number: "3.1", description: "" },
      { ...empty, id: "REQ-3", title: "项目介绍", type: "heading", outline_number: "3", description: '<table><tr><th>条件</th></tr><tr><td>A</td></tr></table><ul><li>保持格式</li></ul>' }
    ]
  };
}

test("Simulink package derives hierarchy from outline instead of source order", () => {
  const result = buildSimulinkRequirementsPackage(snapshot(), []);
  const byId = new Map(result.requirements.map((item) => [item.id, item]));
  assert.equal(byId.get("REQ-31")?.parent_id, "REQ-3");
  assert.equal(byId.get("REQ-3")?.parent_id, "REQ-ROOT");
  assert.equal(byId.get("REQ-4")?.parent_id, "REQ-ROOT");
});

test("Simulink package recovers LiveDoc fragments and inventories unresolved module images", () => {
  const result = buildSimulinkRequirementsPackage(snapshot(), [{
    work_item_id: "REQ-4", attachment_id: "att-1", original_file_name: "diagram.png",
    mime_type: "image/png", relative_path: "assets/REQ-4/diagram.png", bytes: 1, sha256: "0".repeat(64)
  }]);
  const item = result.requirements.find((candidate) => candidate.id === "REQ-31")!;
  assert.match(item.description_html, /LiveDoc 中的补充逻辑/);
  assert.equal(item.content_origin.livedoc_fragment, true);
  assert.deepEqual(result.audit.unresolved_inline_assets.map((asset) => [asset.work_item_id, asset.kind, asset.file_name]), [
    ["REQ-31", "module_attachment", "diagram.png"]
  ]);
  assert.equal(result.audit.source_empty_but_livedoc_present, 1);
});

test("unreferenced work-item image attachments are retained as a gallery", () => {
  const result = buildSimulinkRequirementsPackage(snapshot(), [{
    work_item_id: "REQ-4", attachment_id: "att-2", original_file_name: "evidence.png",
    mime_type: "image/png", relative_path: "assets/REQ-4/evidence.png", bytes: 1, sha256: "1".repeat(64)
  }]);
  const item = result.requirements.find((candidate) => candidate.id === "REQ-4")!;
  assert.match(item.description_html, /附件图片/);
  assert.match(item.description_html, /assets\/REQ-4\/evidence\.png/);
  assert.equal(item.content_origin.resolved_asset_count, 1);
});

test("explicit module assets resolve attachment images without borrowing work-item files", () => {
  const result = buildSimulinkRequirementsPackage(snapshot(), [{
    work_item_id: "", attachment_id: "diagram.png", original_file_name: "diagram.png",
    mime_type: "image/png", relative_path: "module-assets/diagram.png", data_uri: "data:image/png;base64,AA==",
    bytes: 1, sha256: "2".repeat(64), asset_kind: "module_attachment"
  }]);
  const item = result.requirements.find((candidate) => candidate.id === "REQ-31")!;
  assert.match(item.description_html, /data:image\/png;base64,AA==/);
  assert.equal(result.audit.unresolved_inline_assets.length, 0);
});

test("Simulink package preserves table and list HTML and classifies true empty content", () => {
  const result = buildSimulinkRequirementsPackage(snapshot(), []);
  const rich = result.requirements.find((candidate) => candidate.id === "REQ-3")!;
  assert.match(rich.description_html, /<table>/);
  assert.match(rich.description_html, /<ul><li>保持格式<\/li><\/ul>/);
  assert.deepEqual(result.audit.truly_empty.map((item) => item.id), ["REQ-ROOT", "REQ-4"]);
});

test("trace manifest distinguishes model and test artifacts and is deterministic", () => {
  const entries = [
    { work_item_id: "REQ-1", artifact_type: "test" as const, artifact_uri: "https://example.test/matlab/test/TC-1", role: "verifies", test_id: "TC-1" },
    { work_item_id: "REQ-1", artifact_type: "model" as const, artifact_uri: "https://example.test/matlab/model/M/Block", role: "implements" }
  ] satisfies SimulinkTraceArtifactEntry[];
  const a = createSimulinkTraceManifest("P1", entries);
  const b = createSimulinkTraceManifest("P1", [...entries].reverse());
  assert.equal(a.digest, b.digest);
  assert.deepEqual(a.entries.map((entry) => entry.artifact_type), ["model", "test"]);
  assert.equal(a.coverage.requirements_with_model, 1);
  assert.equal(a.coverage.requirements_with_test, 1);
});

test("trace manifest rejects executable navigation URLs and invalid artifact roles", () => {
  assert.throws(() => createSimulinkTraceManifest("P1", [{
    work_item_id: "REQ-1", artifact_type: "model", artifact_uri: "matlab:system('calc')", role: "implements"
  }]), /安全的 HTTP/);
  assert.throws(() => createSimulinkTraceManifest("P1", [{
    work_item_id: "REQ-1", artifact_type: "test", artifact_uri: "https://example.test/test/TC-1", role: "implements"
  }]), /测试工件必须使用 verifies/);
});

test("module asset recovery plan groups duplicate references and points to the native PDF", () => {
  const requirementsPackage = buildSimulinkRequirementsPackage(snapshot(), []);
  requirementsPackage.audit.unresolved_inline_assets.push({
    work_item_id: "REQ-4", kind: "module_attachment", source: "attachment:diagram.png",
    file_name: "diagram.png", resolved: false
  });
  const plan = createModuleAssetRecoveryPlan(requirementsPackage, {
    path: "C:/isolated/document.pdf", file_name: "document.pdf", bytes: 100,
    sha256: "3".repeat(64), reused: false
  });
  assert.equal(plan.status, "mapping_required");
  assert.equal(plan.expected_assets.length, 1);
  assert.equal(plan.expected_assets[0]?.reference_count, 2);
  assert.deepEqual(plan.expected_assets[0]?.work_item_ids, ["REQ-31", "REQ-4"]);
  assert.match(plan.expected_assets[0]?.module_attachment_path ?? "", /module-attachment\/P1\/Design\/SWR\/diagram\.png/);
  assert.equal(plan.native_pdf?.sha256, "3".repeat(64));
});
