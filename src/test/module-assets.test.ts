import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeExportArtifact } from "../artifacts.js";
import { makeDocumentSnapshot, stableJson } from "../export.js";
import { moduleAssetsSchema, recoverModuleAssets, validateImageBytes } from "../module-assets.js";

test("module images use exact document references, reject login pages and preserve failure evidence", async () => {
  const root = await mkdtemp(join(tmpdir(), "polarion-module-"));
  const snapshot = makeDocumentSnapshot({ projectId: "P", documentLocation: "Space/My Document", document: { id: "Doc", home_page_content: '<img src="attachment:diagram.png"/>' }, workItems: [] });
  const png = Buffer.from([137,80,78,71,13,10,26,10,0]); const paths: string[] = [];
  try {
    const source = await writeExportArtifact({ exportRoot: root, fileName: "source.json", data: Buffer.from(stableJson(snapshot)) });
    const ctx = { exportRoot: root, instance: "https://example.com/polarion", client: { readAttachmentResource: async (path: string) => {
      paths.push(path); return { status: path.startsWith("/rest") ? 404 : 200, data: png, contentType: "image/png", etag: null, contentRange: null };
    } } };
    const input = moduleAssetsSchema.parse({ snapshot_path: source.path });
    const result = await recoverModuleAssets(ctx, input);
    assert.equal(result.status, "complete"); assert.equal(result.recovered_count, 1);
    assert.equal(paths[0], "/rest/v1/projects/P/spaces/Space/documents/My%20Document/attachments/diagram.png/content");
    assert.match(paths[1]!, /module-attachment\/P\/Space\/My%20Document\/diagram.png/);
    assert.deepEqual(await readFile(result.assets[0]!.path as string), png);
    assert.throws(() => validateImageBytes(Buffer.from("<html>Login</html>"), "text/html", "diagram.png"), /login/);
    assert.throws(() => validateImageBytes(Buffer.from("wrong"), "image/png", "diagram.png"), /format/);
    const denied = await recoverModuleAssets({ ...ctx, client: { readAttachmentResource: async () => ({ status: 403, data: Buffer.alloc(0), contentType: "", etag: null, contentRange: null }) } }, input);
    assert.equal(denied.status, "partial"); assert.equal(denied.recovered_count, 0); assert.ok(denied.failures.length);
  } finally { await rm(root, { recursive: true, force: true }); }
});
