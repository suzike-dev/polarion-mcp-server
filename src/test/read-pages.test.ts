import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readPageSchema, readWorkItemsPage } from "../read-pages.js";

test("durable paging uses one source read, binds scope, survives reopening and reports truncation", async () => {
  const root = await mkdtemp(join(tmpdir(), "polarion-pages-")); let calls = 0;
  const client = { getDocumentWorkItems: async (_project: string, _location: string, fields: string[]) => {
    assert.ok(fields.includes("module")); assert.ok(!fields.includes("moduleURI"));
    calls++; return { document: { uri: "doc" }, items: [{ id: "A" }, { id: "B" }, { id: "C" }] }; },
    queryWorkItemsPage: async () => { calls++; return { total: 8, items: [{ id: "A" }, { id: "B" }] }; } };
  const ctx = { exportRoot: root, instance: "test", client: client as never };
  try {
    const first = await readWorkItemsPage(ctx, readPageSchema.parse({ project_id: "P", document_location: "D/SWR", page_size: 1 }));
    assert.equal(first.source_complete, true); assert.equal(first.items.length, 1);
    const second = await readWorkItemsPage({ ...ctx }, readPageSchema.parse({ cursor: first.next_cursor, page_size: 2 }));
    assert.equal(calls, 1); assert.equal(second.items.length, 2); assert.equal(second.next_cursor, null);
    await assert.rejects(readWorkItemsPage(ctx, readPageSchema.parse({ cursor: first.next_cursor, project_id: "Q" })), /scope/);
    await assert.rejects(readWorkItemsPage({ ...ctx, instance: "another" }, readPageSchema.parse({ cursor: first.next_cursor })), /instance/);
    const truncated = await readWorkItemsPage(ctx, readPageSchema.parse({ project_id: "P", query: "type:requirement" }));
    assert.equal(truncated.source_complete, false); assert.equal(truncated.completeness, "truncated");
    await writeFile(join(root, first.snapshot_path), "{}");
    await assert.rejects(readWorkItemsPage(ctx, readPageSchema.parse({ cursor: first.next_cursor })), /checksum/);
  } finally { await rm(root, { recursive: true, force: true }); }
});
