import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { acquireBatchExecution } from "../batch-runtime.js";
import { startExportJob } from "../export-jobs.js";

test("an active background run rejects a different plan or source instance", async () => {
  const root = await mkdtemp(join(tmpdir(), "polarion-background-identity-"));
  const lease = await acquireBatchExecution(join(root, "jobs"), "active", "a".repeat(64));
  try {
    assert.equal((await startExportJob(root, "active", "a".repeat(64), {})).started, false);
    await assert.rejects(startExportJob(root, "active", "b".repeat(64), {}), /different plan or Polarion instance/);
  } finally { lease.release(); await rm(root, { recursive: true, force: true }); }
});

test("background exports survive their launcher, expose host progress, cancel at boundaries and resume", { timeout: 30000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), "polarion-background-")); let hold = true, unblock: (() => void) | undefined, downloading = false;
  const http = createServer(async (request, response) => { let body = ""; for await (const chunk of request) body += chunk;
    const operation = /<soapenv:Body><svc:(\w+)/.exec(body)?.[1]; let xml = "";
    if (operation === "logIn") xml = "<Envelope><Header><sessionID>test</sessionID></Header><Body><logInResponse/></Body></Envelope>";
    else if (operation === "getModuleByLocation") xml = '<getModuleByLocationResponse><getModuleByLocationReturn uri="doc"><id>D</id></getModuleByLocationReturn></getModuleByLocationResponse>';
    else if (operation === "getModuleWorkItems") xml = '<getModuleWorkItemsResponse><getModuleWorkItemsReturn uri="item"><id>R-1</id><attachments><id>A</id><fileName>A.bin</fileName><length>1</length></attachments><attachments><id>B</id><fileName>B.bin</fileName><length>1</length></attachments></getModuleWorkItemsReturn></getModuleWorkItemsResponse>';
    else if (operation === "getAttachment") { downloading = true; if (hold) await new Promise<void>(resolve => { unblock = resolve; }); xml = '<getAttachmentResponse><getAttachmentReturn>YQ==</getAttachmentReturn></getAttachmentResponse>'; }
    else { response.statusCode = 500; xml = "unknown"; } response.end(xml);
  });
  await new Promise<void>(resolve => http.listen(0, "127.0.0.1", resolve));
  const env = { ...Object.fromEntries(Object.entries(process.env).filter((e): e is [string,string] => typeof e[1] === "string")), POLARION_BASE_URL: `http://127.0.0.1:${(http.address() as { port:number }).port}/polarion`, POLARION_AUTH_MODE: "password", POLARION_USERNAME: "fixture", POLARION_PASSWORD: "dummy", POLARION_EXPORT_ROOT: root, POLARION_WRITES_ENABLED: "false" };
  async function connect() { const c = new Client({ name: "job-test", version: "1" }); await c.connect(new StdioClientTransport({ command: process.execPath, args: [fileURLToPath(new URL("../index.js", import.meta.url))], env })); return c; }
  let lastState: unknown;
  async function until(check: () => Promise<boolean>) { for (let i=0;i<150;i++) { if (await check()) return; await new Promise(resolve => setTimeout(resolve, 50)); } throw new Error(`Timed out waiting for background state: ${JSON.stringify(lastState)}`); }
  let client = await connect();
  async function call(name: string, args: Record<string,unknown>) { const r = await client.callTool({ name, arguments: args }); assert.equal(r.isError, undefined, JSON.stringify(r.content)); if (name === "polarion_get_export_run") lastState = r.structuredContent; return r.structuredContent as any; }
  try {
    const args = { documents: [{ project_id: "P", document_location: "D/SWR" }], formats: ["json"], include_attachments: true, max_retries: 0, throttle_ms: 0 };
    const plan = await call("polarion_export_documents_batch", args);
    const execute = { ...args, execute: true, run_id: "job", expected_digest: plan.request_digest, background: true, attachments_per_call: 1 };
    const started = await call("polarion_export_documents_batch", execute); assert.equal(started.started, true);
    await client.close(); client = await connect(); await until(async () => downloading);
    assert.equal((await call("polarion_get_export_run", { run_id: "job" })).background_job.active, true);
    const duplicate = await client.callTool({ name: "polarion_export_documents_batch", arguments: { ...execute, background: false } }); assert.equal(duplicate.isError, true);
    assert.equal((await call("polarion_cancel_export", { run_id: "job" })).background_job.requested, true);
    hold = false; unblock?.();
    await until(async () => !(await call("polarion_get_export_run", { run_id: "job" })).background_job.active);
    assert.equal((await call("polarion_get_export_run", { run_id: "job" })).status, "paused");
    assert.equal((await call("polarion_export_documents_batch", execute)).started, true);
    await until(async () => { const state = await call("polarion_get_export_run", { run_id: "job" }); return state.status === "completed" && !state.background_job.active; });
    assert.equal((await call("polarion_get_export_run", { run_id: "job" })).background_job.last_event.status, "completed");
  } finally { hold = false; unblock?.(); await client.close(); await new Promise<void>(resolve => http.close(() => resolve())); await rm(root, { recursive: true, force: true }); }
});
