import assert from "node:assert/strict";
import test from "node:test";
import { normalizeTraceEntries, traceBatchDigest } from "../trace.js";

test("trace batch digest is stable across input ordering and changes with role", () => {
  const a = { work_item_id: "REQ-2", url: "https://example/model/2", role: "implements" };
  const b = { work_item_id: "REQ-1", url: "https://example/model/1", role: "verifies" };
  assert.deepEqual(normalizeTraceEntries([a, b]).map((entry) => entry.work_item_id), ["REQ-1", "REQ-2"]);
  assert.equal(traceBatchDigest("P", "add", [a, b]), traceBatchDigest("P", "add", [b, a]));
  assert.notEqual(traceBatchDigest("P", "add", [a]), traceBatchDigest("P", "add", [{ ...a, role: "verifies" }]));
});
