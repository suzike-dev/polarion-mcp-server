import assert from "node:assert/strict";
import test from "node:test";
import { makeDocumentSnapshot } from "../export.js";
import { normalizeWorkItem } from "../soap.js";
import { compareSnapshots, parseSnapshotArtifact } from "../snapshot-diff.js";
import { buildDocumentContext } from "../document-context.js";

function snapshot() {
  return makeDocumentSnapshot({ projectId: "P", documentLocation: "D/SWR", document: { id: "SWR" },
    workItems: [normalizeWorkItem({ id: "R-1", outlineNumber: "1", updated: "t1", description: { content: "old" } }),
      normalizeWorkItem({ id: "R-2", outlineNumber: "2", updated: "t1" })] });
}

test("snapshot diff separates content, moves, metadata, additions and removals; trace evidence requires review", () => {
  const before = snapshot(), after = snapshot();
  after.work_items[0]!.description = "new"; after.work_items[0]!.outline_number = "3";
  after.work_items[1]!.updated = "t2";
  const trace = [{ work_item_id: "R-1", artifact_type: "test" as const, artifact_uri: "https://example.com/test/1", role: "verifies" as const }];
  const diff = compareSnapshots(before, after, trace);
  assert.deepEqual(diff.counts, { added: 0, removed: 0, changed: 1, moved: 1, metadata_only: 1, unchanged: 0 });
  assert.equal(diff.impact.trace_review_candidates[0]?.evidence_status, "requires_review");
  assert.equal(compareSnapshots(before, before).counts.unchanged, 2);
  after.work_items.splice(1, 1, normalizeWorkItem({ id: "R-3" }));
  assert.equal(compareSnapshots(before, after).counts.removed, 1);
  assert.equal(compareSnapshots(before, after).counts.added, 1);
});

test("snapshot diff detects content carried only by LiveDoc fragments", () => {
  const before = snapshot(), after = snapshot();
  before.document.home_page_content = '<h2 id="polarion_wiki macro name=module-workitem params=id=R-2">R2</h2><p>old fragment</p>';
  after.document.home_page_content = before.document.home_page_content.replace("old fragment", "new fragment");
  const diff = compareSnapshots(before, after);
  assert.equal(diff.entries.find(entry => entry.id === "R-2")?.status, "changed");
  assert.equal(diff.entries.find(entry => entry.id === "R-2")?.field_changes.length, 0);
});

test("artifact reader refuses focused/truncated snapshots, duplicate IDs, inaccessible objects and cross-project comparisons", () => {
  const source = snapshot();
  assert.equal(parseSnapshotArtifact(buildDocumentContext(source)).work_items.length, 2);
  assert.throws(() => parseSnapshotArtifact(buildDocumentContext(source, "R-1")), /complete document/);
  const invalid = structuredClone(source); invalid.counts.work_items++;
  assert.throws(() => parseSnapshotArtifact(invalid), /complete document/);
  invalid.counts.work_items--; invalid.work_items[1]!.id = "R-1";
  assert.throws(() => parseSnapshotArtifact(invalid), /duplicate/);
  const foreign = snapshot(); foreign.source.project_id = "Q";
  assert.throws(() => compareSnapshots(source, foreign), /same project/);
});
