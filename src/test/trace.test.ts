import assert from "node:assert/strict";
import test from "node:test";
import { isSafeManagedTracePrefix, isSafeTraceUrl, normalizeTraceEntries, reconcileTraceEntries, traceBatchDigest, traceSyncDigest, urlMatchesManagedTracePrefix } from "../trace.js";

test("trace batch digest is stable across input ordering and changes with role", () => {
  const a = { work_item_id: "REQ-2", url: "https://example/model/2", role: "implements" };
  const b = { work_item_id: "REQ-1", url: "https://example/model/1", role: "verifies" };
  assert.deepEqual(normalizeTraceEntries([a, b]).map((entry) => entry.work_item_id), ["REQ-1", "REQ-2"]);
  assert.equal(traceBatchDigest("P", "add", [a, b]), traceBatchDigest("P", "add", [b, a]));
  assert.notEqual(traceBatchDigest("P", "add", [a]), traceBatchDigest("P", "add", [{ ...a, role: "verifies" }]));
});

test("trace reconciliation limits removals to managed prefixes and roles", () => {
  const desired = [
    { work_item_id: "REQ-1", url: "https://example/model/one", role: "implements" },
    { work_item_id: "REQ-2", url: "https://example/model/two", role: "verifies" }
  ];
  const current = [
    { work_item_id: "REQ-1", url: "https://example/model/one", role: "verifies" },
    { work_item_id: "REQ-2", url: "https://unmanaged.example/two", role: "verifies" },
    { work_item_id: "REQ-3", url: "https://example/model/three", role: "implements" }
  ];
  const result = reconcileTraceEntries(desired, current, ["https://example/model/"], ["implements", "verifies"]);
  assert.equal(result.additions.length, 2);
  assert.equal(result.removals.length, 2);
  assert.equal(result.role_changes.length, 1);
  assert.equal(result.conflicts.length, 0);
  assert.ok(!result.removals.some((entry) => entry.url.startsWith("https://unmanaged.example")));
});

test("trace reconciliation blocks an unmanaged role conflict", () => {
  const result = reconcileTraceEntries(
    [{ work_item_id: "REQ-1", url: "https://example/model/one", role: "implements" }],
    [{ work_item_id: "REQ-1", url: "https://example/model/one", role: "external" }],
    ["https://example/model/"],
    ["implements", "verifies"]
  );
  assert.equal(result.conflicts.length, 1);
  assert.equal(result.additions.length, 0);
  assert.equal(result.removals.length, 0);
});

test("trace reconciliation blocks duplicate roles because remove is URL-only", () => {
  const result = reconcileTraceEntries(
    [{ work_item_id: "REQ-1", url: "https://example/model/one", role: "implements" }],
    [
      { work_item_id: "REQ-1", url: "https://example/model/one", role: "implements" },
      { work_item_id: "REQ-1", url: "https://example/model/one", role: "verifies" }
    ],
    ["https://example/model/"],
    ["implements", "verifies"]
  );
  assert.equal(result.conflicts.length, 1);
  assert.equal(result.removals.length, 0);
});

test("trace reconciliation blocks duplicate identical current links", () => {
  const entry = { work_item_id: "REQ-1", url: "https://example/model/one", role: "implements" };
  const result = reconcileTraceEntries([entry], [entry, entry], ["https://example/model/"], ["implements"]);
  assert.equal(result.conflicts.length, 1);
  assert.equal(result.unchanged.length, 0);
  assert.equal(result.removals.length, 0);
});

test("trace URL policy rejects executable matlab schemes and broad prefixes", () => {
  assert.equal(isSafeTraceUrl("matlab:system('calc.exe')"), false);
  assert.equal(isSafeTraceUrl("http://127.0.0.1:31415/matlab/feval/system?arguments=calc"), false);
  assert.equal(isSafeTraceUrl("http://127.0.0.2:31415/matlab/feval/system?arguments=calc"), false);
  assert.equal(isSafeTraceUrl("http://[::1]:31415/matlab/feval/system?arguments=calc"), false);
  assert.equal(isSafeTraceUrl("http://[::ffff:127.0.0.1]:31415/matlab/feval/system?arguments=calc"), false);
  assert.equal(isSafeTraceUrl("http://[::ffff:7f00:1]:31415/matlab/feval/system?arguments=calc"), false);
  assert.equal(isSafeTraceUrl("http://localhost.:31415/matlab/feval/system?arguments=calc"), false);
  assert.equal(isSafeTraceUrl("http://192.168.1.5:31415/other"), false);
  assert.equal(isSafeTraceUrl("https://public.example/matlab/feval/system?arguments=calc"), false);
  assert.equal(isSafeTraceUrl("http://127.0.0.1:31415/matlab/feval/rmiobjnavigate?arguments=x"), true);
  assert.equal(isSafeTraceUrl("https://example/model/block"), true);
  assert.equal(isSafeManagedTracePrefix("https://example/"), false);
  assert.equal(isSafeManagedTracePrefix("https://example/model"), false);
  assert.equal(isSafeManagedTracePrefix("https://example/model/%2e%2e/admin/"), false);
  assert.equal(isSafeManagedTracePrefix("https://example/model/"), true);
  assert.equal(isSafeManagedTracePrefix("http://127.0.0.1:31415/matlab/"), true);
  assert.equal(isSafeTraceUrl("https://example/model/%2e%2e/admin"), false);
  assert.equal(urlMatchesManagedTracePrefix("https://example/model/%2e%2e/admin", "https://example/model/"), false);
});

test("trace sync digest binds current state and is stable across ordering", () => {
  const desired = [{ work_item_id: "REQ-1", url: "matlab:open/one", role: "implements" }];
  const current = [{ work_item_id: "REQ-2", url: "matlab:open/two", role: "verifies" }];
  const a = traceSyncDigest("P", ["REQ-2", "REQ-1"], desired, current, ["matlab:"], ["verifies", "implements"]);
  const b = traceSyncDigest("P", ["REQ-1", "REQ-2"], desired, current, ["matlab:"], ["implements", "verifies"]);
  assert.equal(a, b);
  assert.notEqual(a, traceSyncDigest("P", ["REQ-1", "REQ-2"], desired, [], ["matlab:"], ["implements", "verifies"]));
});

test("trace reconciliation rejects conflicting desired roles for one URL", () => {
  assert.throws(
    () => reconcileTraceEntries(
      [
        { work_item_id: "REQ-1", url: "matlab:open/one", role: "implements" },
        { work_item_id: "REQ-1", url: "matlab:open/one", role: "verifies" }
      ],
      [],
      ["matlab:"],
      ["implements", "verifies"]
    ),
    /Conflicting desired roles/
  );
});
