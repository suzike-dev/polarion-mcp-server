import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { readdir } from "node:fs/promises";
import { readExportArtifact, writeExportArtifact, resolveExportDirectory } from "./artifacts.js";
import { sha256Text, stableJson } from "./export.js";
import { acquireBatchExecution } from "./batch-runtime.js";

interface Scope { id: string; tool: string; input_hash: string; target: { project_id?: string; work_item_id?: string }; sequence: number; }
const scope = new AsyncLocalStorage<Scope>();
export const businessWriteTools = new Set(["polarion_create_work_item", "polarion_update_work_item", "polarion_delete_work_item", "polarion_add_work_item_comment", "polarion_set_comment_resolved", "polarion_add_work_item_link", "polarion_remove_work_item_link", "polarion_perform_work_item_action", "polarion_manage_work_item_assignee", "polarion_manage_work_item_approval", "polarion_manage_work_item_attachment", "polarion_set_work_item_custom_fields", "polarion_create_testcases_batch", "polarion_batch_workflow", "polarion_manage_simulink_trace", "polarion_batch_simulink_trace", "polarion_sync_simulink_trace", "polarion_manage_work_item_table", "polarion_move_document_part", "polarion_edit_complex_table"]);

export async function withWriteOperation<T>(exportRoot: string, tool: string, input: Record<string, unknown>, callback: (id: string) => Promise<T>, instance?: string): Promise<T> {
  const { write_operation_id: supplied, ...args } = input;
  const id = typeof supplied === "string" ? supplied : randomUUID();
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/.test(id)) throw new Error("Invalid write_operation_id.");
  const root = (await resolveExportDirectory(exportRoot, "write-journal")).directory;
  const lease = await acquireBatchExecution(root, id, sha256Text(stableJson(args)));
  const target = { ...(typeof args.project_id === "string" ? { project_id: args.project_id } : {}), ...(typeof args.work_item_id === "string" ? { work_item_id: args.work_item_id } : {}) };
  try {
    await writeExportArtifact({ exportRoot, outputDirectory: `write-journal/${id}`, fileName: "operation.json", data: Buffer.from(stableJson({ schema_version: "1.0", id, tool, ...(instance ? { instance } : {}), input_hash: sha256Text(stableJson(args)), target })) });
    return await scope.run({ id, tool, input_hash: sha256Text(stableJson(args)), target, sequence: 0 }, () => callback(id));
  } finally { lease.release(); }
}

export async function journalMutation(exportRoot: string | undefined, operation: string, body: string, perform: () => Promise<string>) {
  const current = scope.getStore();
  if (!current || !exportRoot) return perform();
  const step = ++current.sequence, directory = `write-journal/${current.id}/${String(step).padStart(5, "0")}`;
  const requestHash = sha256Text(stableJson({ operation, body }));
  let previous: { request_hash: string; response: string; response_hash: string } | undefined;
  try { previous = JSON.parse((await readExportArtifact(exportRoot, `${directory}/response.json`, 30_000_000)).data.toString("utf8")); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  if (previous) {
    if (sha256Text(previous.response) !== previous.response_hash) throw new Error("Write journal response checksum mismatch.");
    if (previous.request_hash !== requestHash) throw new Error(`Write operation sequence changed. Inspect write-journal/${current.id} and use a new operation ID after review.`);
    return previous.response;
  }
  try { await readExportArtifact(exportRoot, `${directory}/prepared.json`, 30_000_000);
    throw new Error(`Previous mutation outcome is uncertain; it will not be retried automatically. Inspect write-journal/${current.id} and read back the target before a new operation.`);
  } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  const prepared = await writeExportArtifact({ exportRoot, outputDirectory: directory, fileName: "prepared.json",
    data: Buffer.from(stableJson({ schema_version: "1.0", operation_id: current.id, step, tool: current.tool, operation, request_hash: requestHash, request_body: body, target: current.target, state: "prepared" })) });
  try {
    // SOAP Header may contain session credentials. Never persist or replay it.
    const response = (await perform()).replace(/<(?:[\w.-]+:)?Header\b[^>]*>[\s\S]*?<\/(?:[\w.-]+:)?Header\s*>/gi, "")
      .replace(/<(?:[\w.-]+:)?Header\b[^>]*\/\s*>/gi, "");
    await writeExportArtifact({ exportRoot, outputDirectory: directory, fileName: "response.json", data: Buffer.from(stableJson({ request_hash: requestHash, response, response_hash: sha256Text(response), state: "response_received" })) });
    return response;
  } catch (error) {
    await writeExportArtifact({ exportRoot, outputDirectory: directory, fileName: "uncertain.json", data: Buffer.from(stableJson({ request_hash: requestHash, state: "requires_readback", error: error instanceof Error ? error.message : String(error) })) }).catch(() => undefined);
    throw new Error(`${error instanceof Error ? error.message : String(error)} Recovery record: ${prepared.path}`);
  }
}

export async function inspectWriteOperation(exportRoot: string, id: string, instance?: string) {
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/.test(id)) throw new Error("Invalid write_operation_id.");
  const metadata = await readExportArtifact(exportRoot, `write-journal/${id}/operation.json`, 20000), operation = JSON.parse(metadata.data.toString("utf8"));
  if (instance && operation.instance !== instance) throw new Error("Write journal belongs to another or an unidentified Polarion instance; do not read back against this connection.");
  const steps = [];
  // Resolve through an existing validated metadata path; inspection creates no directories.
  const directory = metadata.path.slice(0, -"operation.json".length);
  for (const name of (await readdir(directory)).filter(name => /^\d{5}$/.test(name)).sort()) {
    const prepared = JSON.parse((await readExportArtifact(exportRoot, `write-journal/${id}/${name}/prepared.json`, 30_000_000)).data.toString("utf8"));
    let state = "requires_readback";
    try { const response = JSON.parse((await readExportArtifact(exportRoot, `write-journal/${id}/${name}/response.json`, 30_000_000)).data.toString("utf8"));
      if (response.request_hash !== prepared.request_hash || response.response_hash !== sha256Text(response.response)) throw new Error("Write journal integrity mismatch."); state = "response_received";
    } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
    steps.push({ step: prepared.step, operation: prepared.operation, request_hash: prepared.request_hash, state, prepared_path: `write-journal/${id}/${name}/prepared.json` });
  }
  return { ...operation, steps, automatically_retried: false, note: "response_received 仅表示收到 SOAP/REST 响应；业务结果仍以独立回读为准。未知结果禁止盲目重试。" };
}
