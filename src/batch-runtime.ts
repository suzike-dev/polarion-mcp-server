import { realpath } from "node:fs/promises";
import { existsSync, unlinkSync } from "node:fs";
import { resolve, join, relative, isAbsolute } from "node:path";
import { createServer, createConnection } from "node:net";
import { createHash, randomUUID } from "node:crypto";
import { resolveExportDirectory, readExportArtifact, writeExportArtifact } from "./artifacts.js";

interface Runtime { started_at: string; request_digest: string; phase: string; document_key?: string; progress?: unknown; pid: number; token: string; }
const active = new Map<string, Runtime>();
const keyFor = (path: string) => process.platform === "win32" ? path.toLowerCase() : path;
function endpoint(directory: string) {
  const hash = createHash("sha256").update(keyFor(directory)).digest("hex");
  return process.platform === "win32" ? { path: `\\\\.\\pipe\\polarion-export-${hash}` } : { host: "127.0.0.1", port: 20000 + Number.parseInt(hash.slice(0, 8), 16) % 40000 };
}
export class ExportCancelled extends Error { constructor() { super("Export cancellation requested; completed files remain resumable."); } }

export async function acquireBatchExecution(exportRoot: string, runId: string, digest: string) {
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/.test(runId)) throw new Error("Invalid run_id.");
  const { directory } = await resolveExportDirectory(exportRoot, runId), key = keyFor(directory);
  if (active.has(key)) throw new Error("This run_id is already executing in the current MCP process.");
  const state: Runtime = { started_at: new Date().toISOString(), request_digest: digest, phase: "starting", pid: process.pid, token: randomUUID() };
  // OS-owned lease is released even when a process crashes.
  const lease = createServer(socket => { socket.end(JSON.stringify(state)); });
  await new Promise<void>((resolveListen, reject) => { lease.once("error", () => reject(new Error("This run_id is already executing in another process, or its host lock endpoint is busy."))); lease.listen(endpoint(directory), resolveListen); });
  lease.unref(); active.set(key, state);
  const runtimeName = `runtime-${state.token}.json`, runtimePath = join(directory, runtimeName), cancelPath = join(directory, `cancel-${state.token}.json`);
  // Immutable identity receipt: Windows readers must never race progress renames.
  // The OS-owned pipe returns live progress; document manifests persist checkpoints.
  try { await writeExportArtifact({ exportRoot, outputDirectory: runId, fileName: runtimeName, data: Buffer.from(JSON.stringify(state)) }); }
  catch (error) { lease.close(); active.delete(key); throw error; }
  let released = false;
  return {
    update(patch: Partial<Pick<Runtime, "phase" | "document_key" | "progress">>) { Object.assign(state, patch); },
    checkCancelled() { if (existsSync(cancelPath)) throw new ExportCancelled(); },
    release() { if (!released) { released = true; active.delete(key); lease.close(); try { unlinkSync(runtimePath); } catch {} } }
  };
}

export async function getBatchRuntime(exportRoot: string, runId: string) {
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/.test(runId)) throw new Error("Invalid run_id.");
  let directory: string;
  try { directory = await realpath(resolve(exportRoot, runId));
    const relation = relative(await realpath(exportRoot), directory);
    if (relation.startsWith("..") || isAbsolute(relation)) throw new Error("Runtime directory leaves the export root.");
  }
  catch (error: unknown) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return { active: false, scope: "host_processes" as const }; throw error; }
  const local = active.get(keyFor(directory));
  const state = local ?? await new Promise<Runtime | undefined>(done => {
    const socket = createConnection(endpoint(directory)); let content = "", settled = false;
    const finish = (value?: Runtime) => { if (!settled) { settled = true; socket.destroy(); done(value); } };
    socket.setTimeout(1000, () => finish()); socket.on("error", () => finish());
    socket.on("data", chunk => { content += chunk.toString(); if (content.length > 20000) finish(); });
    socket.on("end", () => { try { const parsed = JSON.parse(content) as Runtime;
      finish(typeof parsed.token === "string" && /^[a-f0-9-]{36}$/.test(parsed.token) && Number.isInteger(parsed.pid) ? parsed : undefined); } catch { finish(); } });
  });
  if (state) {
    try {
      const recorded = JSON.parse((await readExportArtifact(exportRoot, `${runId}/runtime-${state.token}.json`, 20000)).data.toString("utf8")) as Runtime;
      if (recorded.token !== state.token || recorded.pid !== state.pid || recorded.request_digest !== state.request_digest) throw new Error("Runtime identity receipt mismatch.");
    } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return { active: false, scope: "host_processes" as const }; throw error; }
  }
  return { active: Boolean(state), scope: "host_processes" as const, ...(state ? structuredClone(state) : {}) };
}

export async function requestBatchCancellation(exportRoot: string, runId: string) {
  const runtime = await getBatchRuntime(exportRoot, runId);
  if (!runtime.active || !("token" in runtime)) return { requested: false, run_id: runId, reason: "No active execution on this host." };
  const artifact = await writeExportArtifact({ exportRoot, outputDirectory: runId, fileName: `cancel-${runtime.token}.json`, data: Buffer.from(JSON.stringify({ token: runtime.token, cancel: true })) });
  return { requested: true, run_id: runId, cancellation: "cooperative_at_document_or_attachment_boundary", artifact };
}
