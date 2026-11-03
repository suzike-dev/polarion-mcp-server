import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, readdir, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createExportCache, ExportSlicePaused, verifyCompletedArtifacts } from "../export-cache.js";
import { makeDocumentSnapshot } from "../export.js";
import { acquireBatchExecution, getBatchRuntime } from "../batch-runtime.js";

const snapshot = () => makeDocumentSnapshot({ projectId: "P", documentLocation: "D/SWR", document: { id: "SWR", updated: "t1" }, workItems: [] });

test("export cache reopens durable receipts, verifies bytes and refuses source drift or local edits", async () => {
  const root = await mkdtemp(join(tmpdir(), "polarion-cache-"));
  try {
    let calls = 0;
    const input = { exportRoot: root, outputDirectory: "run", instance: "https://example.com/polarion", snapshot: snapshot() };
    const step = { key: { attachment: "A" }, fileName: "A.bin", maxBytes: 100, generate: async () => { calls++; return Buffer.from("bytes"); } };
    const original = await (await createExportCache(input)).step(step);
    const reused = await (await createExportCache(input)).step(step);
    assert.equal(calls, 1); assert.equal(reused.cache_hit, true); assert.equal(reused.artifact.reused, true);
    assert.equal(await verifyCompletedArtifacts(root, [{ artifacts: [original.artifact] }]), 1);
    await assert.rejects(createExportCache({ ...input, snapshot: { ...input.snapshot, document: { id: "SWR", updated: "t2" } } }), /source changed/);
    await writeFile(original.artifact.path, "other");
    await assert.rejects((await createExportCache(input)).step(step), /integrity/);
    await assert.rejects(verifyCompletedArtifacts(root, [original.artifact]), /checksum/);
    assert.equal(calls, 1); assert.equal(await readFile(original.artifact.path, "utf8"), "other");
    await writeFile(original.artifact.path, "longer changed contents");
    await assert.rejects((await createExportCache(input)).step(step), { code: "cache_integrity_failed" });
    await assert.rejects(verifyCompletedArtifacts(root, [original.artifact]), { code: "cache_integrity_failed" });
    await unlink(original.artifact.path);
    await assert.rejects((await createExportCache(input)).step(step), /artifact is missing/);
    await assert.rejects(verifyCompletedArtifacts(root, [original.artifact]), { code: "cache_artifact_missing" });
    const stateRoot = join(root, "run", ".export-state");
    const stateDirectory = join(stateRoot, (await readdir(stateRoot))[0]!);
    const receiptPath = join(stateDirectory, (await readdir(stateDirectory)).find(name => name !== "source.json")!);
    await writeFile(receiptPath, "{}");
    await assert.rejects((await createExportCache(input)).step(step), { code: "cache_integrity_failed" });
    await writeFile(receiptPath, "x".repeat(10001));
    await assert.rejects((await createExportCache(input)).step(step), { code: "cache_integrity_failed" });
    assert.equal(calls, 1);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("a failed or paused step publishes no success receipt; retries preserve the byte limit and cache hits consume no download budget", async () => {
  const root = await mkdtemp(join(tmpdir(), "polarion-cache-"));
  try {
    const cache = await createExportCache({ exportRoot: root, instance: "instance", snapshot: snapshot() });
    let calls = 0;
    const step = { key: "blob", fileName: "blob.bin", maxBytes: 3, generate: async () => { calls++; return Buffer.from("1234"); } };
    await assert.rejects(cache.step({ ...step, beforeGenerate: () => { throw new ExportSlicePaused(); } }), ExportSlicePaused);
    assert.equal(calls, 0);
    await assert.rejects(cache.step(step), /byte limit/);
    const success = await cache.step({ ...step, maxBytes: 4 });
    assert.equal(calls, 2); assert.equal(success.cache_hit, false);
    const replay = await cache.step({ ...step, maxBytes: 4, beforeGenerate: () => { throw new Error("budget must not be consumed"); } });
    assert.equal(replay.cache_hit, true); assert.equal(calls, 2);
    await assert.rejects(cache.step({ ...step, maxBytes: 3 }), /上限/);
    await assert.rejects(cache.step({ ...step, fileName: "../outside.bin" }), /不安全/);
    assert.equal(calls, 2);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("run execution guard rejects concurrent requests, exposes progress and releases without stale lock files", async () => {
  const root = await mkdtemp(join(tmpdir(), "polarion-run-"));
  try {
    assert.equal((await getBatchRuntime(root, "new")).active, false);
    const first = await acquireBatchExecution(root, "run", "digest");
    try {
      const receipt = (await readdir(join(root, "run"))).find(name => /^runtime-.+\.json$/.test(name))!;
      const identity = await readFile(join(root, "run", receipt));
      // A status reader can hold the identity file while progress changes.
      // No shared-file replacement is needed, avoiding Windows EPERM races.
      for (let progress = 0; progress < 100; progress++) {
        first.update({ phase: "processing_attachments", progress: { processed: progress } });
        assert.equal((await getBatchRuntime(root, "run")).active, true);
      }
      first.update({ phase: "processing_attachments", progress: { processed: 3 } });
      assert.equal((await getBatchRuntime(root, "run")).phase, "processing_attachments");
      assert.deepEqual(await readFile(join(root, "run", receipt)), identity);
      await assert.rejects(acquireBatchExecution(root, "run", "digest"), /already executing/);
    } finally { first.release(); }
    assert.equal((await getBatchRuntime(root, "run")).active, false);
    (await acquireBatchExecution(root, "run", "digest")).release();
  } finally { await rm(root, { recursive: true, force: true }); }
});
