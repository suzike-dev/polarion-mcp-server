import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { readdir } from "node:fs/promises";
import { readExportArtifact, writeExportArtifact, resolveExportDirectory } from "./artifacts.js";
import { getBatchRuntime, requestBatchCancellation } from "./batch-runtime.js";
import { sha256Text, stableJson } from "./export.js";

export async function startExportJob(exportRoot: string, runId: string, digest: string, args: Record<string, unknown>) {
  const jobs = (await resolveExportDirectory(exportRoot, "jobs")).directory;
  const current = await getBatchRuntime(jobs, runId);
  if (current.active) {
    if (!("request_digest" in current) || current.request_digest !== digest) throw new Error("Active background run_id belongs to a different plan or Polarion instance.");
    return { background: true, started: false, run_id: runId, runtime: current };
  }
  const request = await writeExportArtifact({ exportRoot, outputDirectory: `jobs/${runId}`, fileName: `request-${sha256Text(stableJson(args))}.json`,
    data: Buffer.from(JSON.stringify({ run_id: runId, request_digest: digest, arguments: { ...args, background: false } })) });
  const child = spawn(process.execPath, [fileURLToPath(new URL("./export-job-worker.js", import.meta.url)), request.path], {
    detached: true, windowsHide: true, stdio: ["ignore", "ignore", "ignore", "ipc"], env: { ...process.env, POLARION_WRITES_ENABLED: "false" }
  });
  const started = await new Promise<{ started: boolean; error?: string }>((resolveStarted, reject) => {
    const timer = setTimeout(() => { child.disconnect(); reject(new Error("Background worker did not acknowledge startup; query job state before retrying.")); }, 15000);
    child.once("error", error => { clearTimeout(timer); reject(error); });
    child.once("exit", code => { clearTimeout(timer); resolveStarted({ started: false, error: `Background worker exited before startup (${code}).` }); });
    child.once("message", message => { clearTimeout(timer); resolveStarted(message as { started: boolean; error?: string }); });
  });
  child.unref();
  if (!started.started) throw new Error(started.error ?? "Background worker could not acquire the job.");
  return { background: true, started: true, run_id: runId, worker_pid: child.pid, request_artifact: request,
    next_action: "Use polarion_get_export_run for progress and polarion_cancel_export to pause. A stopped worker can be restarted with the same plan and run_id." };
}

export async function getExportJobRuntime(root: string, runId: string) {
  const runtime = await getBatchRuntime(join(root, "jobs"), runId);
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/.test(runId)) throw new Error("Invalid run_id.");
  let names: string[];
  try { names = await readdir(join(root, "jobs", runId)); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return runtime; throw error; }
  const latest = names.filter(name => /^(?:slice|stopped)-\d+\.json$/.test(name))
    .sort((a, b) => Number(b.match(/\d+/)![0]) - Number(a.match(/\d+/)![0]))[0];
  if (!latest) return runtime;
  const record = JSON.parse((await readExportArtifact(root, `jobs/${runId}/${latest}`, 20_000_000)).data.toString("utf8"));
  return { ...runtime, last_event: { artifact_path: `jobs/${runId}/${latest}`,
    recorded_at: new Date(Number(latest.match(/\d+/)![0])).toISOString(),
    status: record.status ?? record.manifest?.status ?? "unknown",
    ...(typeof record.message === "string" ? { message: record.message.slice(0, 4000) } : {}),
    note: "Persisted last event; active reflects the current process. An inactive worker alone does not prove completion." } };
}
export async function cancelExportJob(root: string, runId: string) { return requestBatchCancellation(join(root, "jobs"), runId); }
