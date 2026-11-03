import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

test("sliced failures do not starve later documents or create infinite background retries", { timeout: 30000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), "polarion-batch-failure-"));
  let failFirst = true;
  const reads = { first: 0, second: 0 };
  const server = createServer(async (request, response) => {
    let body = ""; for await (const chunk of request) body += String(chunk);
    const operation = /<soapenv:Body><svc:(\w+)/.exec(body)?.[1];
    let xml: string;
    if (operation === "logIn") xml = '<Envelope><Header><sessionID>fixture</sessionID></Header><Body><logInResponse/></Body></Envelope>';
    else if (operation === "getModuleByLocation") {
      const first = body.includes("D/A"); reads[first ? "first" : "second"]++;
      if (first && failFirst) {
        response.statusCode = 500;
        xml = '<Envelope><Body><Fault><faultstring>Permission denied</faultstring></Fault></Body></Envelope>';
      } else xml = `<getModuleByLocationResponse><getModuleByLocationReturn uri="doc-${first ? "A" : "B"}"><id>${first ? "A" : "B"}</id><title>Fixture</title></getModuleByLocationReturn></getModuleByLocationResponse>`;
    } else if (operation === "getModuleWorkItems") xml = '<getModuleWorkItemsResponse><getModuleWorkItemsReturn uri="item"><id>R-1</id><title>Fixture</title></getModuleWorkItemsReturn></getModuleWorkItemsResponse>';
    else { response.statusCode = 500; xml = '<Envelope><Body><Fault><faultstring>Unexpected operation</faultstring></Fault></Body></Envelope>'; }
    response.end(xml);
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const env = { ...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === "string")),
    POLARION_BASE_URL: `http://127.0.0.1:${(server.address() as { port: number }).port}/polarion`, POLARION_AUTH_MODE: "password", POLARION_USERNAME: "fixture", POLARION_PASSWORD: "dummy", POLARION_EXPORT_ROOT: root, POLARION_WRITES_ENABLED: "false" };
  const client = new Client({ name: "batch-failure-fixture", version: "1" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [fileURLToPath(new URL("../index.js", import.meta.url))], env }));
  async function call(name: string, args: Record<string, unknown>) {
    const result = await client.callTool({ name, arguments: args });
    assert.equal(result.isError, undefined, JSON.stringify(result.content));
    return result.structuredContent as any;
  }
  try {
    const args = { documents: [{ project_id: "P", document_location: "D/A" }, { project_id: "P", document_location: "D/B" }], formats: ["json"],
      documents_per_call: 1, max_retries: 0, throttle_ms: 0, continue_on_error: true };
    const preview = await call("polarion_export_documents_batch", args);
    const execute = { ...args, execute: true, run_id: "foreground", expected_digest: preview.request_digest };
    const first = await call("polarion_export_documents_batch", execute);
    assert.equal(first.manifest.status, "paused");
    assert.deepEqual(first.manifest.entries.map((entry: any) => entry.status), ["failed", "pending"]);
    const second = await call("polarion_export_documents_batch", execute);
    assert.equal(second.manifest.status, "partial");
    assert.deepEqual(second.manifest.entries.map((entry: any) => entry.status), ["failed", "completed"]);
    assert.equal(second.manifest.entries[0].attempts, 1);
    assert.equal(second.manifest.entries[0].error_code, "permission_denied");
    assert.deepEqual(reads, { first: 1, second: 1 });
    // A new manual traversal retries the failed item, while completed output is reused.
    failFirst = false;
    const retry = await call("polarion_export_documents_batch", execute);
    assert.equal(retry.manifest.status, "completed");
    assert.deepEqual(reads, { first: 2, second: 1 });

    failFirst = true;
    const started = await call("polarion_export_documents_batch", { ...execute, run_id: "background", background: true });
    assert.equal(started.started, true);
    let state: any;
    for (let attempt = 0; attempt < 100; attempt++) {
      state = await call("polarion_get_export_run", { run_id: "background" });
      // Manifest, runtime lease and last event are observed separately; a
      // worker may finish between those reads. Wait for all terminal evidence.
      if (!state.background_job.active && state.status === "partial" && state.background_job.last_event?.status === "partial") break;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.equal(state.background_job.active, false, JSON.stringify(state));
    assert.equal(state.status, "partial");
    assert.equal(state.background_job.last_event.status, "partial");
    assert.deepEqual(reads, { first: 3, second: 2 });
  } finally {
    await call("polarion_cancel_export", { run_id: "background" }).catch(() => undefined);
    await client.close();
    await new Promise<void>(resolve => server.close(() => resolve()));
    await rm(root, { recursive: true, force: true });
  }
});

test("completed batches cannot reuse another instance's artifacts from a shared export root", { timeout: 15000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), "polarion-batch-instance-"));
  const reads = [0, 0];
  const servers = [0, 1].map(index => createServer(async (request, response) => {
    reads[index] = reads[index]! + 1;
    let body = ""; for await (const chunk of request) body += String(chunk);
    const operation = /<soapenv:Body><svc:(\w+)/.exec(body)?.[1];
    response.end(operation === "logIn" ? '<Envelope><Header><sessionID>fixture</sessionID></Header><Body><logInResponse/></Body></Envelope>' :
      operation === "getModuleByLocation" ? `<getModuleByLocationResponse><getModuleByLocationReturn uri="doc"><id>SWR</id><title>Instance ${index}</title></getModuleByLocationReturn></getModuleByLocationResponse>` :
        '<getModuleWorkItemsResponse><getModuleWorkItemsReturn uri="item"><id>R-1</id><title>Fixture</title></getModuleWorkItemsReturn></getModuleWorkItemsResponse>');
  }));
  await Promise.all(servers.map(server => new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))));
  async function connect(index: number) {
    const client = new Client({ name: "instance-fixture", version: "1" });
    const env = { ...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === "string")),
      POLARION_BASE_URL: `http://127.0.0.1:${(servers[index]!.address() as { port: number }).port}/polarion`, POLARION_AUTH_MODE: "password", POLARION_USERNAME: "fixture", POLARION_PASSWORD: "dummy", POLARION_EXPORT_ROOT: root, POLARION_WRITES_ENABLED: "false" };
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [fileURLToPath(new URL("../index.js", import.meta.url))], env }));
    return client;
  }
  let client = await connect(0);
  try {
    const args = { documents: [{ project_id: "P", document_location: "D/SWR" }], formats: ["json"], max_retries: 0, throttle_ms: 0 };
    const preview = await client.callTool({ name: "polarion_export_documents_batch", arguments: args });
    const digest = (preview.structuredContent as any).request_digest;
    const execute = { ...args, execute: true, run_id: "shared", expected_digest: digest };
    const completed = await client.callTool({ name: "polarion_export_documents_batch", arguments: execute });
    assert.equal(completed.isError, undefined, JSON.stringify(completed.content));
    assert.equal((completed.structuredContent as any).manifest.status, "completed");
    await client.close(); client = await connect(1);
    const stale = await client.callTool({ name: "polarion_export_documents_batch", arguments: execute });
    assert.equal(stale.isError, true);
    const secondPreview = await client.callTool({ name: "polarion_export_documents_batch", arguments: args });
    const secondDigest = (secondPreview.structuredContent as any).request_digest;
    assert.notEqual(secondDigest, digest);
    const reusedRun = await client.callTool({ name: "polarion_export_documents_batch", arguments: { ...execute, expected_digest: secondDigest } });
    assert.equal(reusedRun.isError, true);
    assert.equal(reads[1], 0);
    const fresh = await client.callTool({ name: "polarion_export_documents_batch", arguments: { ...execute, run_id: "fresh", expected_digest: secondDigest } });
    assert.equal(fresh.isError, undefined, JSON.stringify(fresh.content));
    assert.equal((fresh.structuredContent as any).manifest.status, "completed");
    assert.ok(reads[1]! > 0);
  } finally {
    await client.close();
    await Promise.all(servers.map(server => new Promise<void>(resolve => server.close(() => resolve()))));
    await rm(root, { recursive: true, force: true });
  }
});
