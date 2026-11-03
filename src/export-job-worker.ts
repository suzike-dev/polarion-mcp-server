import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { fileURLToPath } from "node:url";
import { loadConfig } from "./config.js";
import { readExportArtifact, resolveExportDirectory, writeExportArtifact } from "./artifacts.js";
import { acquireBatchExecution, getBatchRuntime, ExportCancelled } from "./batch-runtime.js";

const config = loadConfig();
let lease: Awaited<ReturnType<typeof acquireBatchExecution>> | undefined;
const client = new Client({ name: "polarion-export-job", version: "1.0" });
let runId: string | undefined;
try {
  const request = JSON.parse((await readExportArtifact(config.exportRoot!, process.argv[2]!, 100000)).data.toString("utf8"));
  runId = request.run_id;
  lease = await acquireBatchExecution((await resolveExportDirectory(config.exportRoot!, "jobs")).directory, runId!, request.request_digest);
  const runtime = await getBatchRuntime((await resolveExportDirectory(config.exportRoot!, "jobs")).directory, runId!);
  if (process.connected) { process.send?.({ started: true }); process.disconnect(); }
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [fileURLToPath(new URL("./index.js", import.meta.url))],
    stderr: "ignore", env: { ...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === "string")), POLARION_BACKGROUND_OWNER: "token" in runtime ? runtime.token : "" } }));
  while (true) {
    lease.checkCancelled(); lease.update({ phase: "executing_slice" });
    const result = await client.callTool({ name: "polarion_export_documents_batch", arguments: request.arguments }, { timeout: 86_400_000 });
    if (result.isError) throw new Error(JSON.stringify(result.content));
    const data = result.structuredContent as { manifest: { status: string; entries: Array<{ pause_reason?: string }> } };
    await writeExportArtifact({ exportRoot: config.exportRoot!, outputDirectory: `jobs/${runId}`, fileName: `slice-${Date.now()}.json`, data: Buffer.from(JSON.stringify(data)) });
    if (data.manifest.status !== "paused" || data.manifest.entries.some(entry => entry.pause_reason === "cancelled")) break;
  }
} catch (error) {
  if (process.connected) process.send?.({ started: false, error: error instanceof Error ? error.message : String(error) });
  if (process.connected) process.disconnect();
  if (runId) await writeExportArtifact({ exportRoot: config.exportRoot!, outputDirectory: `jobs/${runId}`,
    fileName: `stopped-${Date.now()}.json`, data: Buffer.from(JSON.stringify({ status: error instanceof ExportCancelled ? "cancelled" : "failed", message: error instanceof Error ? error.message : String(error) })) }).catch(() => undefined);
} finally { await client.close().catch(() => undefined); lease?.release(); }
