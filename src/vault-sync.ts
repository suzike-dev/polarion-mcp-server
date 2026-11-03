import * as z from "zod/v4";
import { lstat, mkdir, open, readFile, realpath, rename, unlink } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { randomUUID } from "node:crypto";
import { readExportArtifact, writeExportArtifact } from "./artifacts.js";
import { sha256Text, stableJson } from "./export.js";
import type { DocumentSnapshot } from "./export.js";
import { htmlToMarkdown } from "./markdown.js";
import { buildSimulinkRequirementsPackage } from "./simulink-package.js";
import { parseSnapshotArtifact, snapshotDigest } from "./snapshot-diff.js";

const hashSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const vaultSyncInputSchema = z.object({
  snapshot_path: z.string().min(1),
  target_root: z.string().min(1).describe("Explicit absolute path to an existing user-selected vault directory."),
  folder: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/).default("Polarion"),
  execute: z.boolean().default(false),
  expected_digest: hashSchema.optional()
}).strict();
export type VaultSyncInput = z.input<typeof vaultSyncInputSchema>;
export interface VaultSyncContext { exportRoot: string; /** Local fault injection for isolated tests only. */ afterOperation?: (index: number) => Promise<void> }

const entrySchema = z.object({ id: z.string(), state: z.enum(["active", "removed_from_source"]), path: z.string(),
  base_path: z.string(), base_sha256: hashSchema, last_written_sha256: hashSchema }).strict();
const manifestSchema = z.object({ schema_version: z.literal("1.0"), kind: z.literal("polarion_vault_sync"),
  source: z.object({ project_id: z.string(), document_location: z.string() }).strict(), snapshot_sha256: hashSchema,
  entries: z.array(entrySchema).max(20001) }).strict();
type Manifest = z.infer<typeof manifestSchema>;
const operationSchema = z.object({ path: z.string(), before: z.string().nullable(), after: z.string(),
  kind: z.enum(["base", "node", "manifest"]) }).strict();
const planSchema = z.object({ schema_version: z.literal("1.0"), root: z.string(), directory: z.string(),
  source_path: z.string(), source_sha256: hashSchema, snapshot_sha256: hashSchema,
  previous_manifest_sha256: hashSchema.nullable(), existing_files: z.array(z.object({ path: z.string(), sha256: hashSchema.nullable() }).strict()),
  operations: z.array(operationSchema), changes: z.array(z.object({ id: z.string(), path: z.string(), action: z.string(),
    human_changes_preserved: z.boolean() }).strict()) }).strict();
type Plan = z.infer<typeof planSchema>;
const SOURCE_START = "<!-- polarion-source:start -->\n";
const SOURCE_END = "\n<!-- polarion-source:end -->";
const HUMAN_SECTION = "\n\n<!-- polarion-human:start -->\n## 人工分析\n\n<!-- polarion-human:end -->\n";
const MAX_FILE_BYTES = 32_000_000;
function nodePath(directory: string, id: string) {
  // The prefix avoids DOS device names; the case-sensitive ID hash avoids
  // collisions such as R-1/r-1 on Windows' usual case-insensitive filesystem.
  return id === "_document" ? `${directory}/document.md` : `${directory}/nodes/req-${id}-${sha256Text(id).slice(0, 12)}.md`;
}

function inside(root: string, candidate: string): boolean {
  const rel = relative(root, candidate);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/** Root aliases are allowed, but every child component must be an ordinary directory/file. */
async function safePath(root: string, name: string, createParent = false): Promise<string> {
  if (isAbsolute(name) || name.includes("\\") || name.split("/").some(part => !part || part === "." || part === ".." || /[:\u0000]/.test(part))) {
    throw new Error("Unsafe vault relative path.");
  }
  const candidate = resolve(root, name);
  if (!inside(root, candidate)) throw new Error("Vault path escapes target root.");
  const parts = name.split("/");
  let cursor = root;
  for (let index = 0; index < parts.length; index += 1) {
    cursor = join(cursor, parts[index]!);
    let metadata;
    try { metadata = await lstat(cursor); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      if (createParent && index < parts.length - 1) {
        try { await mkdir(cursor); } catch (cause) { if ((cause as NodeJS.ErrnoException).code !== "EEXIST") throw cause; }
        metadata = await lstat(cursor);
      } else continue;
    }
    if (metadata.isSymbolicLink() || !inside(root, await realpath(cursor))) throw new Error("Vault symbolic link/junction is forbidden.");
    if (index < parts.length - 1 && !metadata.isDirectory()) throw new Error("Vault parent is not a directory.");
    if (index === parts.length - 1 && (!metadata.isFile() || metadata.nlink > 1)) throw new Error("Vault target must be an ordinary, unlinked file.");
  }
  return candidate;
}

async function readText(root: string, name: string): Promise<string | null> {
  const path = await safePath(root, name);
  try {
    const metadata = await lstat(path);
    if (metadata.size > MAX_FILE_BYTES) throw new Error("Vault file exceeds size limit.");
    return new TextDecoder("utf-8", { fatal: true }).decode(await readFile(path));
  } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; }
}

async function atomicWrite(root: string, name: string, value: string): Promise<void> {
  const path = await safePath(root, name, true);
  const temp = join(dirname(path), `.${basename(path)}.${randomUUID()}.tmp`);
  const file = await open(temp, "wx");
  try {
    await file.writeFile(value, "utf8"); await file.sync(); await file.close();
    await safePath(root, name);
    await rename(temp, path);
  } finally { await file.close().catch(() => undefined); await unlink(temp).catch(error => { if (error.code !== "ENOENT") throw error; }); }
}

async function immutableWrite(root: string, name: string, value: string): Promise<void> {
  const current = await readText(root, name);
  if (current !== null) { if (current !== value) throw new Error(`Recovery artifact integrity failed: ${name}`); return; }
  // The document lock serializes publishers; a temp+rename also keeps a crashed
  // writer from leaving a truncated journal or backup that cannot be resumed.
  await atomicWrite(root, name, value);
}

interface Hunk { start: number; end: number; replacement: string[] }
function paragraphHunks(base: string[], changed: string[]): Hunk[] {
  if ((base.length + 1) * (changed.length + 1) > 4_000_000) throw new Error("Paragraph merge exceeds bounded comparison size.");
  const width = changed.length + 1;
  const table = new Uint32Array((base.length + 1) * width);
  for (let i = base.length - 1; i >= 0; i--) for (let j = changed.length - 1; j >= 0; j--) {
    table[i * width + j] = base[i] === changed[j] ? table[(i + 1) * width + j + 1]! + 1 : Math.max(table[(i + 1) * width + j]!, table[i * width + j + 1]!);
  }
  const hunks: Hunk[] = [];
  let i = 0, j = 0, active: Hunk | undefined;
  function flush() { if (active) { hunks.push(active); active = undefined; } }
  while (i < base.length || j < changed.length) {
    if (i < base.length && j < changed.length && base[i] === changed[j]) { flush(); i++; j++; }
    else if (j < changed.length && (i === base.length || table[i * width + j + 1]! >= table[(i + 1) * width + j]!)) {
      active ??= { start: i, end: i, replacement: [] }; active.replacement.push(changed[j++]!);
    } else { active ??= { start: i, end: i, replacement: [] }; active.end = ++i; }
  }
  flush(); return hunks;
}
function overlap(a: Hunk, b: Hunk): boolean {
  if (a.start === a.end && b.start === b.end) return a.start === b.start;
  if (a.start === a.end) return a.start > b.start && a.start < b.end;
  if (b.start === b.end) return b.start > a.start && b.start < a.end;
  return a.start < b.end && b.start < a.end;
}

/** Paragraph-granular three-way merge; an overlapping unequal edit is never guessed. */
export function mergeSourceParagraphs(base: string, local: string, incoming: string) {
  if (local === base || local === incoming) return { merged: incoming, conflicts: [] as Array<{ base_start: number; base_end: number; local: string; incoming: string }> };
  if (incoming === base) return { merged: local, conflicts: [] as Array<{ base_start: number; base_end: number; local: string; incoming: string }> };
  const original = base.split("\n\n"), left = paragraphHunks(original, local.split("\n\n")), right = paragraphHunks(original, incoming.split("\n\n"));
  const conflicts: Array<{ base_start: number; base_end: number; local: string; incoming: string }> = [];
  for (const a of left) for (const b of right) if (overlap(a, b) && stableJson(a) !== stableJson(b)) {
    conflicts.push({ base_start: Math.min(a.start, b.start) + 1, base_end: Math.max(a.end, b.end), local: a.replacement.join("\n\n"), incoming: b.replacement.join("\n\n") });
  }
  if (conflicts.length) return { merged: local, conflicts };
  const hunks = [...new Map([...left, ...right].map(hunk => [stableJson(hunk), hunk])).values()].sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: string[] = []; let position = 0;
  for (const hunk of hunks) { merged.push(...original.slice(position, hunk.start), ...hunk.replacement); position = hunk.end; }
  merged.push(...original.slice(position));
  return { merged: merged.join("\n\n"), conflicts };
}

function sourcePart(note: string) {
  const start = note.indexOf(SOURCE_START), end = note.indexOf(SOURCE_END);
  if (start < 0 || end < start || note.indexOf(SOURCE_START, start + 1) >= 0 || note.indexOf(SOURCE_END, end + 1) >= 0) throw new Error("Source markers missing, duplicated or reordered; preserve file and reconcile manually.");
  return { prefix: note.slice(0, start + SOURCE_START.length), source: note.slice(start + SOURCE_START.length, end), suffix: note.slice(end) };
}
function renderSource(id: string, snapshot: DocumentSnapshot, title: string, body: string, metadata: Record<string, unknown> = {}) {
  const provenance = { project_id: snapshot.source.project_id, document_location: snapshot.source.document_location, polarion_id: id,
    source_revision: snapshot.source.source_revision, baseline_revision: snapshot.source.baseline_revision ?? null, ...metadata };
  return `<!-- source-state: active -->\n\n${Object.entries(provenance).map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join("\n")}\n\n# ${title.replace(/[\r\n]/g, " ")}\n\n${body.trim()}\n`;
}
function validateManifest(value: string, snapshot: DocumentSnapshot, directory: string): Manifest {
  const manifest = manifestSchema.parse(JSON.parse(value));
  if (stableJson(manifest.source) !== stableJson({ project_id: snapshot.source.project_id, document_location: snapshot.source.document_location })) throw new Error("Vault manifest belongs to another source.");
  if (new Set(manifest.entries.map(e => e.id)).size !== manifest.entries.length || !manifest.entries.some(e => e.id === "_document")) throw new Error("Invalid or duplicate vault manifest IDs.");
  for (const entry of manifest.entries) {
    if (entry.id !== "_document" && !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/.test(entry.id)) throw new Error("Invalid vault node ID.");
    const expected = nodePath(directory, entry.id);
    if (entry.path !== expected || entry.base_path !== `${directory}/.polarion-sync/base/${entry.base_sha256}.txt`) throw new Error("Manifest path escapes its managed node scope.");
  }
  return manifest;
}

async function createPlan(root: string, directory: string, sourcePath: string, sourceHash: string, snapshot: DocumentSnapshot) {
  const manifestPath = `${directory}/.polarion-sync/manifest.json`;
  const oldText = await readText(root, manifestPath);
  const previous = oldText === null ? undefined : validateManifest(oldText, snapshot, directory);
  const normalized = buildSimulinkRequirementsPackage(snapshot, []);
  const sources = new Map(normalized.requirements.map(item => [item.id, renderSource(item.id, snapshot, `${item.id} ${item.summary}`, htmlToMarkdown(item.description_html),
    { source_uri: item.source_uri, status: item.status, type: item.polarion_type, parent_id: item.parent_id ?? null, outline: item.outline_number, updated: item.updated })]));
  sources.set("_document", renderSource("_document", snapshot, "LiveDoc context", htmlToMarkdown(snapshot.document.home_page_content ?? "")));
  const oldEntries = new Map(previous?.entries.map(entry => [entry.id, entry]));
  const ids = [...new Set([...sources.keys(), ...oldEntries.keys()])].sort();
  const existingFiles: Plan["existing_files"] = [{ path: manifestPath, sha256: oldText === null ? null : sha256Text(oldText) }], operations: Plan["operations"] = [], changes: Plan["changes"] = [];
  const entries: Manifest["entries"] = [], conflicts: Array<Record<string, unknown>> = [];
  const baseOperations = new Map<string, Plan["operations"][number]>();
  for (const id of ids) {
    const old = oldEntries.get(id), path = old?.path ?? nodePath(directory, id);
    const local = await readText(root, path);
    existingFiles.push({ path, sha256: local === null ? null : sha256Text(local) });
    let base = "", current = sources.get(id), merged = "", human = false;
    const state = current === undefined ? "removed_from_source" as const : "active" as const;
    if (old) {
      const storedBase = await readText(root, old.base_path);
      if (storedBase === null || sha256Text(storedBase) !== old.base_sha256) throw new Error(`Persisted merge base missing or changed: ${id}`);
      base = storedBase;
      existingFiles.push({ path: old.base_path, sha256: old.base_sha256 });
      current ??= base.replace("<!-- source-state: active -->", "<!-- source-state: removed_from_source -->");
      if (local === null) { conflicts.push({ id, path, reason: "managed_file_deleted_locally" }); continue; }
      try {
        const parts = sourcePart(local), result = mergeSourceParagraphs(base, parts.source, current);
        if (result.conflicts.length) { conflicts.push({ id, path, reason: "same_paragraph_changed_on_both_sides", paragraphs: result.conflicts }); continue; }
        merged = `${parts.prefix}${result.merged}${parts.suffix}`;
        human = local !== `${SOURCE_START}${base}${SOURCE_END}${HUMAN_SECTION}`;
      } catch (error) { conflicts.push({ id, path, reason: error instanceof Error ? error.message : String(error) }); continue; }
    } else {
      if (local !== null) { conflicts.push({ id, path, reason: "unmanaged_file_already_exists" }); continue; }
      merged = `${SOURCE_START}${current!}${SOURCE_END}${HUMAN_SECTION}`;
    }
    const baseHash = sha256Text(current!), basePath = `${directory}/.polarion-sync/base/${baseHash}.txt`;
    const stored = await readText(root, basePath);
    if (stored !== null && stored !== current) throw new Error("Merge base content-address integrity failed.");
    if (stored !== null && !existingFiles.some(file => file.path === basePath)) existingFiles.push({ path: basePath, sha256: baseHash });
    if (stored === null) baseOperations.set(basePath, { path: basePath, before: null, after: current!, kind: "base" });
    entries.push({ id, state, path, base_path: basePath, base_sha256: baseHash, last_written_sha256: sha256Text(merged) });
    if (local !== merged) operations.push({ path, before: local, after: merged, kind: "node" });
    changes.push({ id, path, action: !old ? "added" : state === "removed_from_source" ? old.state === state ? "retained_removed" : state : old.state !== state ? "restored" : current !== base ? "source_updated" : local !== null && sha256Text(local) !== old.last_written_sha256 ? "human_updated" : "unchanged", human_changes_preserved: human });
  }
  const manifest: Manifest = { schema_version: "1.0", kind: "polarion_vault_sync", source: { project_id: snapshot.source.project_id, document_location: snapshot.source.document_location }, snapshot_sha256: snapshotDigest(snapshot), entries };
  const nextText = stableJson(manifest);
  operations.unshift(...baseOperations.values());
  if (oldText !== nextText) operations.push({ path: manifestPath, before: oldText, after: nextText, kind: "manifest" });
  const plan: Plan = { schema_version: "1.0", root, directory, source_path: sourcePath, source_sha256: sourceHash, snapshot_sha256: snapshotDigest(snapshot), previous_manifest_sha256: oldText === null ? null : sha256Text(oldText), existing_files: existingFiles, operations, changes };
  return { plan, conflicts, manifestPath };
}

async function acquireLock(root: string, name: string) {
  const path = await safePath(root, name, true);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const handle = await open(path, "wx");
      await handle.writeFile(stableJson({ pid: process.pid })); await handle.sync(); await handle.close();
      return async () => { await safePath(root, name); await unlink(path); };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const raw = await readText(root, name);
      const lock = z.object({ pid: z.number().int().positive() }).strict().parse(JSON.parse(raw!));
      try { process.kill(lock.pid, 0); throw new Error("Another vault sync process owns this document lock."); }
      catch (cause) { if ((cause as NodeJS.ErrnoException).code !== "ESRCH") throw cause; }
      await safePath(root, name); await unlink(path);
    }
  }
  throw new Error("Could not acquire vault sync lock.");
}

function validateRecovery(plan: Plan, root: string, directory: string, sourcePath: string, sourceHash: string, expected: string) {
  if (sha256Text(stableJson(plan)) !== expected || plan.root !== root || plan.directory !== directory || plan.source_path !== sourcePath || plan.source_sha256 !== sourceHash) throw new Error("Recovery plan/source digest mismatch.");
  if (new Set(plan.operations.map(op => op.path)).size !== plan.operations.length) throw new Error("Duplicate recovery operations.");
  for (const op of plan.operations) {
    const suffix = op.path.slice(directory.length + 1);
    const valid = op.kind === "manifest" ? suffix === ".polarion-sync/manifest.json" : op.kind === "base" ? /^\.polarion-sync\/base\/[a-f0-9]{64}\.txt$/.test(suffix) : suffix === "document.md" || /^nodes\/req-[A-Za-z0-9][A-Za-z0-9_.-]{0,99}-[a-f0-9]{12}\.md$/.test(suffix);
    if (!op.path.startsWith(`${directory}/`) || !valid) throw new Error("Recovery operation outside managed scope.");
  }
}

export async function handleVaultSync(ctx: VaultSyncContext, rawInput: VaultSyncInput) {
  const input = vaultSyncInputSchema.parse(rawInput);
  if (!isAbsolute(input.target_root)) throw new Error("target_root must be an explicit absolute directory.");
  const root = await realpath(resolve(input.target_root));
  if (!(await lstat(root)).isDirectory()) throw new Error("target_root must be an existing directory.");
  const artifact = await readExportArtifact(ctx.exportRoot, input.snapshot_path);
  const snapshot = parseSnapshotArtifact(JSON.parse(artifact.data.toString("utf8")));
  const sourceHash = sha256Text(artifact.data.toString("utf8"));
  const identity = sha256Text(stableJson({ project_id: snapshot.source.project_id, document_location: snapshot.source.document_location })).slice(0, 24);
  const directory = `${input.folder}/${identity}`, control = `${directory}/.polarion-sync`, pendingPath = `${control}/pending.json`;
  const pendingText = await readText(root, pendingPath);
  const pending = pendingText === null ? null : z.object({ digest: hashSchema }).strict().parse(JSON.parse(pendingText));
  if (!input.execute && pending) return { structuredContent: { status: "recovery_required", executed: false, expected_digest: pending.digest, target_root: root, recovery_path: resolve(root, `${control}/runs/${pending.digest}/prepared.json`) } };
  if (input.execute && !input.expected_digest) throw new Error("execute requires the preview expected_digest.");
  if (pending && input.expected_digest !== pending.digest) throw new Error("An interrupted vault sync must be resumed with its original digest.");
  const preparedPath = input.expected_digest ? `${control}/runs/${input.expected_digest}/prepared.json` : null;
  const saved = input.execute && preparedPath ? await readText(root, preparedPath) : null;
  let plan: Plan, conflicts: Array<Record<string, unknown>> = [];
  if (saved !== null) {
    plan = planSchema.parse(JSON.parse(saved)); validateRecovery(plan, root, directory, artifact.path, sourceHash, input.expected_digest!);
  } else {
    const prepared = await createPlan(root, directory, artifact.path, sourceHash, snapshot);
    plan = prepared.plan; conflicts = prepared.conflicts;
  }
  const digest = sha256Text(stableJson(plan));
  if (!input.execute || conflicts.length) {
    const preview = { expected_digest: digest, target_root: root, source_sha256: sourceHash, snapshot_sha256: plan.snapshot_sha256,
      previous_manifest_sha256: plan.previous_manifest_sha256, changes: plan.changes, conflicts, operation_count: plan.operations.length };
    const previewArtifact = await writeExportArtifact({ exportRoot: ctx.exportRoot, outputDirectory: "vault-previews", fileName: `${digest}.json`, data: Buffer.from(stableJson({ ...preview, plan })) });
    return { structuredContent: { ...preview, changes: preview.changes.slice(0, 100), conflicts: conflicts.slice(0, 50), preview_artifact: previewArtifact, executed: false, status: conflicts.length ? "conflict" : "ready" } };
  }
  if (input.expected_digest !== digest) throw new Error("Stale preview digest: source, existing files or previous manifest changed.");
  const release = await acquireLock(root, `${control}/lock.json`);
  try {
    // Recheck under the document lock. All files in a recovery may be only before or after.
    for (const op of plan.operations) {
      const current = await readText(root, op.path);
      if (current !== op.before && current !== op.after) throw new Error(`Vault file diverged since preview/recovery: ${op.path}`);
    }
    const operationPaths = new Set(plan.operations.map(op => op.path));
    for (const file of plan.existing_files.filter(file => !operationPaths.has(file.path))) {
      const value = await readText(root, file.path);
      if ((value === null ? null : sha256Text(value)) !== file.sha256) throw new Error(`Vault file changed since preview: ${file.path}`);
    }
    const run = `${control}/runs/${digest}`;
    await immutableWrite(root, `${run}/prepared.json`, stableJson(plan));
    await atomicWrite(root, pendingPath, stableJson({ digest }));
    let applied = 0, reused = 0;
    for (let index = 0; index < plan.operations.length; index++) {
      const op = plan.operations[index]!;
      if (op.before !== null) await immutableWrite(root, `${run}/backup/${String(index).padStart(6, "0")}.txt`, op.before);
      const current = await readText(root, op.path);
      if (current === op.after) { reused++; continue; }
      if (current !== op.before) throw new Error(`Concurrent edit prevented replacement: ${op.path}`);
      await atomicWrite(root, op.path, op.after);
      if (await readText(root, op.path) !== op.after) throw new Error("Vault write readback mismatch.");
      applied++; await ctx.afterOperation?.(index);
    }
    await atomicWrite(root, `${run}/completed.json`, stableJson({ digest, status: "completed" }));
    await safePath(root, pendingPath); await unlink(resolve(root, pendingPath));
    return { structuredContent: { status: "completed", executed: true, verified: true, expected_digest: digest, target_root: root,
      manifest_path: resolve(root, `${control}/manifest.json`), recovery_path: resolve(root, `${run}/prepared.json`), backup_directory: resolve(root, `${run}/backup`), applied_operations: applied, reused_operations: reused,
      changes: plan.changes.slice(0, 100), total_changes: plan.changes.length,
      scope: "Explicit local vault target only; source deletions retained; conflicts never auto-resolved; no network writes." } };
  } finally { await release(); }
}
