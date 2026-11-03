import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeDocumentSnapshot } from "../export.js";
import { normalizeWorkItem } from "../soap.js";
import { parseKnowledgeManifest, syncKnowledgeSnapshot } from "../knowledge-sync.js";

test("knowledge sync reuses unchanged nodes, keeps removed sources, rejects manual edits and recovers interrupted publication", async () => {
  const root = await mkdtemp(join(tmpdir(), "polarion-knowledge-"));
  try {
    const source = makeDocumentSnapshot({ projectId: "P", documentLocation: "D/SWR", document: { home_page_content: "Introduction" },
      workItems: [normalizeWorkItem({ id: "R-1", description: { content: "old" } }), normalizeWorkItem({ id: "R-2" })] });
    const first = await syncKnowledgeSnapshot(root, source);
    const previous = parseKnowledgeManifest(JSON.parse(await readFile(first.artifact.path, "utf8")));
    const same = await syncKnowledgeSnapshot(root, source, previous);
    assert.equal(same.artifact.reused, true); assert.equal(same.changes.filter(c => c.action === "unchanged").length, 2);
    source.work_items[0]!.description = "new"; source.work_items.pop(); source.counts.work_items = 1;
    const update = await syncKnowledgeSnapshot(root, source, previous);
    assert.equal(update.manifest.entries[1]?.state, "removed_from_source");
    assert.equal(update.manifest.entries[1]?.path, first.manifest.entries[1]?.path);
    assert.match(await readFile(first.manifest.entries[0]!.path, "utf8"), /old/);
    // Repeating with the old checkpoint reuses already-published immutable nodes and manifest.
    assert.equal((await syncKnowledgeSnapshot(root, source, previous)).artifact.reused, true);
    await writeFile(update.manifest.entries[0]!.path, "human annotation");
    await assert.rejects(syncKnowledgeSnapshot(root, source, update.manifest), /modified/);
    assert.equal(await readFile(update.manifest.entries[0]!.path, "utf8"), "human annotation");
  } finally { await rm(root, { recursive: true, force: true }); }
});
