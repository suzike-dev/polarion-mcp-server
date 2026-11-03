import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { downloadHttpResumable } from "../http-resume.js";
test("HTTP Range recovery persists verified chunks and rejects changing versions", async () => {
  const root = await mkdtemp(join(tmpdir(), "polarion-ranges-")); const payload = Buffer.from("0123456789"); let fail = true, version = '"v1"'; const starts: number[] = [];
  const client = { readAttachmentResource: async (_path: string, _max: number, range?: { start: number; end: number; etag?: string }) => {
    const start = range?.start ?? 0, end = Math.min(range?.end ?? payload.length-1, payload.length-1); starts.push(start);
    if (fail && start === 4) throw new Error("connection lost");
    return { status: range ? 206 : 200, data: payload.subarray(start, end+1), contentType: "application/octet-stream", etag: version, contentRange: `bytes ${start}-${end}/${payload.length}` };
  } };
  const input = { exportRoot: root, identity: "source", path: "/module-attachment/P/D/a.bin", maxBytes: 20, chunkBytes: 4, client };
  try {
    await assert.rejects(downloadHttpResumable(input), /connection lost/); fail = false;
    const resumed = await downloadHttpResumable(input); assert.deepEqual(resumed.data, payload); assert.equal(resumed.transfer.chunks_reused, 1); assert.deepEqual(starts, [0,4,4,8]);
    assert.equal((await downloadHttpResumable(input)).transfer.requests, 0);
    fail = true; await assert.rejects(downloadHttpResumable({ ...input, identity: "drift" }), /connection lost/); fail = false; version = '"v2"';
    await assert.rejects(downloadHttpResumable({ ...input, identity: "drift" }), /version changed/);
  } finally { await rm(root, { recursive: true, force: true }); }
});
