import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { makeDocumentSnapshot, stableJson } from "../export.js";
import { normalizeWorkItem } from "../soap.js";
import { handleVaultSync, mergeSourceParagraphs } from "../vault-sync.js";
import type { VaultSyncContext, VaultSyncInput } from "../vault-sync.js";

async function fixture() {
  const parent = await mkdtemp(join(tmpdir(), "polarion-vault-test-")), vault = join(parent, "vault"), exports = join(parent, "exports");
  await mkdir(vault); await mkdir(exports);
  const snapshot = makeDocumentSnapshot({ projectId: "P", documentLocation: "D/SWR", document: { home_page_content: "Introduction" },
    workItems: [normalizeWorkItem({ id: "R-1", title: "Control", description: { content: "<p>First paragraph</p><p>Second paragraph</p>" } }), normalizeWorkItem({ id: "R-2", description: { content: "Spare" } })] });
  const snapshotPath = join(exports, "snapshot.json");
  const save = () => writeFile(snapshotPath, stableJson(snapshot)); await save();
  const context = { exportRoot: exports };
  const input = { snapshot_path: snapshotPath, target_root: vault };
  async function run(extra: Partial<VaultSyncInput> = {}, ctx: VaultSyncContext = context): Promise<Record<string, unknown>> {
    return (await handleVaultSync(ctx, { ...input, ...extra })).structuredContent;
  }
  async function sync() {
    const preview = await run(); assert.equal(preview.status, "ready");
    return run({ execute: true, expected_digest: String(preview.expected_digest) });
  }
  async function entries(result: Record<string, unknown>) {
    const manifest = JSON.parse(await readFile(String(result.manifest_path), "utf8")) as { entries: Array<{ id: string; path: string; state: string; base_path: string }> };
    return manifest.entries;
  }
  async function node(result: Record<string, unknown>, id = "R-1") { return resolve(vault, (await entries(result)).find(entry => entry.id === id)!.path); }
  return { parent, vault, exports, snapshot, save, context, input, run, sync, entries, node, cleanup: () => rm(parent, { recursive: true, force: true }) };
}

test("vault first import is preview-only, gives stable files and a no-change subsequent plan", async () => {
  const f = await fixture(); try {
    const preview = await f.run(); assert.equal(preview.status, "ready"); assert.deepEqual(await readdir(f.vault), []);
    assert.match(String((preview.preview_artifact as { path: string }).path), /vault-previews/);
    const result = await f.run({ execute: true, expected_digest: String(preview.expected_digest) });
    assert.equal(result.status, "completed"); assert.equal(result.verified, true);
    const path = await f.node(result); assert.match(await readFile(path, "utf8"), /polarion-human:start/);
    const same = await f.run(); assert.equal(same.operation_count, 0);
    const again = await f.run({ execute: true, expected_digest: String(same.expected_digest) });
    assert.equal(await f.node(again), path); assert.equal(again.applied_operations, 0);
  } finally { await f.cleanup(); }
});

test("vault source edits merge with separate local paragraphs and preserve all human/outside text", async () => {
  const f = await fixture(); try {
    const first = await f.sync(), path = await f.node(first), original = await readFile(path, "utf8");
    const edited = `Personal preamble\n${original.replace("First paragraph", "Human clarified paragraph").replace("## 人工分析", "## 人工分析\n\nKeep my exact **conclusion**.")}\nPersonal ending`;
    await writeFile(path, edited);
    f.snapshot.work_items[0]!.description = "<p>First paragraph</p><p>New source second paragraph</p>"; await f.save();
    const preview = await f.run(); assert.equal(preview.status, "ready");
    const updated = await f.run({ execute: true, expected_digest: String(preview.expected_digest) });
    const body = await readFile(path, "utf8");
    assert.match(body, /Human clarified paragraph/); assert.match(body, /New source second paragraph/);
    assert.ok(body.startsWith("Personal preamble\n")); assert.ok(body.endsWith("\nPersonal ending")); assert.match(body, /Keep my exact \*\*conclusion\*\*/);
    const backups = await readdir(String(updated.backup_directory));
    const contents = await Promise.all(backups.map(name => readFile(join(String(updated.backup_directory), name), "utf8")));
    assert.ok(contents.includes(edited));
    const repeated = await f.sync(); assert.match(await readFile(await f.node(repeated), "utf8"), /Human clarified paragraph/);
  } finally { await f.cleanup(); }
});

test("vault human-only edits survive and conflicting same-paragraph changes write nothing", async () => {
  const f = await fixture(); try {
    const first = await f.sync(), path = await f.node(first);
    const edited = (await readFile(path, "utf8")).replace("First paragraph", "Human edit"); await writeFile(path, edited);
    await f.sync(); assert.equal(await readFile(path, "utf8"), edited);
    f.snapshot.work_items[0]!.description = "<p>Conflicting source edit</p><p>Second paragraph</p>"; await f.save();
    const preview = await f.run(); assert.equal(preview.status, "conflict");
    assert.match(JSON.stringify(preview.conflicts), /same_paragraph_changed_on_both_sides/);
    const attempt = await f.run({ execute: true, expected_digest: String(preview.expected_digest) });
    assert.equal(attempt.executed, false); assert.equal(await readFile(path, "utf8"), edited);
  } finally { await f.cleanup(); }
});

test("vault source deletion is retained and marked, restoration reuses the stable file", async () => {
  const f = await fixture(); try {
    const first = await f.sync(), path = await f.node(first, "R-2"), removed = f.snapshot.work_items.pop()!;
    f.snapshot.counts.work_items = 1; await f.save(); const second = await f.sync();
    assert.equal((await f.entries(second)).find(entry => entry.id === "R-2")!.state, "removed_from_source");
    assert.match(await readFile(path, "utf8"), /source-state: removed_from_source/); assert.match(await readFile(path, "utf8"), /Spare/);
    f.snapshot.work_items.push(removed); f.snapshot.counts.work_items = 2; await f.save(); const restored = await f.sync();
    assert.equal(await f.node(restored, "R-2"), path); assert.match(await readFile(path, "utf8"), /source-state: active/);
  } finally { await f.cleanup(); }
});

test("vault rejects stale previews after changes to source, local files or old manifest", async () => {
  const f = await fixture(); try {
    const first = await f.sync(); let preview = await f.run();
    f.snapshot.work_items[0]!.title = "Changed title"; await f.save();
    await assert.rejects(f.run({ execute: true, expected_digest: String(preview.expected_digest) }), /Stale preview/);
    preview = await f.run(); const path = await f.node(first); await writeFile(path, `${await readFile(path, "utf8")}\nHuman tail`);
    await assert.rejects(f.run({ execute: true, expected_digest: String(preview.expected_digest) }), /Stale preview/);
    preview = await f.run(); const manifestPath = String(first.manifest_path), manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    manifest.snapshot_sha256 = "a".repeat(64); await writeFile(manifestPath, stableJson(manifest));
    await assert.rejects(f.run({ execute: true, expected_digest: String(preview.expected_digest) }), /Stale preview/);
  } finally { await f.cleanup(); }
});

test("vault resumes a persisted partial run and refuses changed files or sources during recovery", async () => {
  const f = await fixture(); try {
    const preview = await f.run(), digest = String(preview.expected_digest);
    let injected = false;
    await assert.rejects(f.run({ execute: true, expected_digest: digest }, { ...f.context, afterOperation: async () => { injected = true; throw new Error("injected interruption"); } }), /injected interruption/);
    assert.equal(injected, true); const pending = await f.run(); assert.equal(pending.status, "recovery_required"); assert.equal(pending.expected_digest, digest);
    const original = f.snapshot.work_items[0]!.title; f.snapshot.work_items[0]!.title = "drift"; await f.save();
    await assert.rejects(f.run({ execute: true, expected_digest: digest }), /Recovery plan\/source digest mismatch/);
    f.snapshot.work_items[0]!.title = original; await f.save();
    const result = await f.run({ execute: true, expected_digest: digest });
    assert.equal(result.status, "completed"); assert.ok(Number(result.reused_operations) >= 1);
    const completed = await f.run({ execute: true, expected_digest: digest }); assert.equal(completed.applied_operations, 0);
    const path = await f.node(result); await writeFile(path, "new human content");
    await assert.rejects(f.run({ execute: true, expected_digest: digest }), /diverged/);
  } finally { await f.cleanup(); }
});

test("vault rejects relative roots, traversal, preexisting unmanaged nodes, modified bases and nested junctions", async () => {
  const f = await fixture(); try {
    await assert.rejects(f.run({ target_root: "relative" }), /explicit absolute/);
    await assert.rejects(f.run({ folder: "../outside" }));
    const preview = await f.run(), changes = preview.changes as Array<{ id: string; path: string }>, target = resolve(f.vault, changes.find(change => change.id === "R-1")!.path);
    await mkdir(dirname(target), { recursive: true }); await writeFile(target, "unmanaged human note");
    assert.equal((await f.run()).status, "conflict"); await rm(target);
    const first = await f.sync(), base = (await f.entries(first)).find(entry => entry.id === "R-1")!.base_path;
    await writeFile(resolve(f.vault, base), "tampered base"); await assert.rejects(f.run(), /merge base missing or changed/);
    const otherVault = join(f.parent, "other-vault"), outside = join(f.parent, "outside"); await mkdir(otherVault); await mkdir(outside);
    await symlink(outside, join(otherVault, "Polarion"), "junction");
    await assert.rejects(f.run({ target_root: otherVault }), /symbolic link\/junction/);
    assert.deepEqual(await readdir(outside), []);
  } finally { await f.cleanup(); }
});

test("paragraph merge detects delete/edit conflicts and preserves disjoint insertions", () => {
  assert.equal(mergeSourceParagraphs("one\n\ntwo\n\nthree", "one\n\nlocal\n\nthree", "one\n\ntwo\n\nremote").merged, "one\n\nlocal\n\nremote");
  assert.equal(mergeSourceParagraphs("one\n\ntwo", "one", "one\n\nchanged").conflicts.length, 1);
  assert.equal(mergeSourceParagraphs("one\n\ntwo", "one\n\ninsert\n\ntwo", "one\n\ntwo\n\nappend").merged, "one\n\ninsert\n\ntwo\n\nappend");
});

test("vault stable names distinguish case-only IDs and Windows device names", async () => {
  const f = await fixture(); try {
    f.snapshot.work_items.push(normalizeWorkItem({ id: "r-1", description: { content: "Lower case identity" } }), normalizeWorkItem({ id: "CON", description: { content: "Device-like identity" } }));
    f.snapshot.counts.work_items = f.snapshot.work_items.length; await f.save();
    const result = await f.sync(), upper = await f.node(result, "R-1"), lower = await f.node(result, "r-1"), device = await f.node(result, "CON");
    assert.notEqual(upper.toLowerCase(), lower.toLowerCase()); assert.match(await readFile(lower, "utf8"), /Lower case identity/);
    assert.match(await readFile(device, "utf8"), /Device-like identity/);
  } finally { await f.cleanup(); }
});

test("vault recovers after a separate process exits with its lock and prepared journal on disk", async () => {
  const f = await fixture(); try {
    const preview = await f.run(), digest = String(preview.expected_digest);
    const script = `import { handleVaultSync } from ${JSON.stringify(new URL("../vault-sync.js", import.meta.url).href)}; await handleVaultSync({exportRoot:${JSON.stringify(f.exports)},afterOperation:async()=>process.exit(83)},${JSON.stringify({ ...f.input, execute: true, expected_digest: digest })});`;
    const child = spawn(process.execPath, ["--input-type=module", "-e", script], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let errors = ""; child.stderr.on("data", data => { errors += String(data); });
    const code = await new Promise<number | null>((accept, reject) => { child.once("error", reject); child.once("exit", accept); });
    assert.equal(code, 83, errors);
    assert.equal((await f.run()).status, "recovery_required");
    const result = await f.run({ execute: true, expected_digest: digest });
    assert.equal(result.status, "completed"); assert.ok(Number(result.reused_operations) > 0);
    assert.match(await readFile(await f.node(result), "utf8"), /First paragraph/);
  } finally { await f.cleanup(); }
});
