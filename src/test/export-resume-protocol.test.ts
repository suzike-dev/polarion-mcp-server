import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

test("MCP attachment checkpoints survive restart, reject concurrent execution, and enforce integrity and partial-run limits", { timeout: 30000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), "polarion-resume-protocol-"));
  const bytes: Record<string, string> = { A: "first", B: "second", C: "third" };
  const downloads: Record<string, number> = { A: 0, B: 0, C: 0 };
  let pdfs = 0, version = 1, failB = false, requests = 0;
  let holdB = false, onBStarted: (() => void) | undefined, releaseB: (() => void) | undefined;
  const server = createServer(async (request, response) => {
    requests++;
    let body = ""; for await (const chunk of request) body += String(chunk);
    const operation = /<soapenv:Body><svc:(\w+)/.exec(body)?.[1];
    let xml: string;
    switch (operation) {
      case "logIn": xml = '<Envelope><Header><sessionID>fixture-session</sessionID></Header><Body><logInResponse/></Body></Envelope>'; break;
      case "getModuleByLocation": xml = `<getModuleByLocationResponse><getModuleByLocationReturn uri="subterra:doc"><id>SWR</id><title>SWR</title><updated>t${version}</updated></getModuleByLocationReturn></getModuleByLocationResponse>`; break;
      case "getModuleWorkItems": xml = `<getModuleWorkItemsResponse><getModuleWorkItemsReturn uri="subterra:item"><id>R-1</id><title>Requirement</title><updated>t${version}</updated><description><type>text/html</type><content>Requirement body</content></description>${Object.entries(bytes).map(([id, value]) => `<attachments><id>${id}</id><fileName>${id}.bin</fileName><length>${value.length}</length><updated>t${version}</updated></attachments>`).join("")}</getModuleWorkItemsReturn></getModuleWorkItemsResponse>`; break;
      case "exportDocumentToPDF": pdfs++; xml = `<exportDocumentToPDFResponse><exportDocumentToPDFReturn>${Buffer.from(`%PDF-fixture-${pdfs}`).toString("base64")}</exportDocumentToPDFReturn></exportDocumentToPDFResponse>`; break;
      case "getAttachment": {
        const id = /<svc:attachmentId>(.*?)<\/svc:attachmentId>/.exec(body)?.[1] ?? "unknown";
        downloads[id] = (downloads[id] ?? 0) + 1;
        if (id === "B" && holdB) {
          await new Promise<void>(resolve => { releaseB = resolve; onBStarted?.(); }); holdB = false;
        }
        if (id === "B" && failB) { failB = false; response.statusCode = 500; xml = '<Envelope><Body><Fault><faultstring>timeout downloading fixture attachment</faultstring></Fault></Body></Envelope>'; }
        else xml = `<getAttachmentResponse><getAttachmentReturn>${Buffer.from(bytes[id]!).toString("base64")}</getAttachmentReturn></getAttachmentResponse>`;
        break;
      }
      default: response.statusCode = 500; xml = '<Envelope><Body><Fault><faultstring>Unexpected operation</faultstring></Fault></Body></Envelope>';
    }
    response.setHeader("Content-Type", "text/xml"); response.end(xml);
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as { port: number };
  const env = { ...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === "string")),
    POLARION_BASE_URL: `http://127.0.0.1:${address.port}/polarion`, POLARION_AUTH_MODE: "password", POLARION_USERNAME: "fixture", POLARION_PASSWORD: "dummy",
    POLARION_EXPORT_ROOT: root, POLARION_WRITES_ENABLED: "false" };
  let client: Client;
  async function connect() {
    client = new Client({ name: "resume-fixture", version: "1.0.0" });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [fileURLToPath(new URL("../index.js", import.meta.url))], env }));
  }
  async function call(name: string, args: Record<string, unknown>) {
    const result = await client.callTool({ name, arguments: { ...args, response_format: "json" } });
    assert.equal(result.isError, undefined, JSON.stringify(result.content));
    return result.structuredContent as Record<string, any>;
  }
  const batchArgs = { documents: [{ project_id: "P", document_location: "D/SWR" }], formats: ["json", "pdf", "docx", "html", "markdown"], include_attachments: true, max_retries: 0, throttle_ms: 0 };
  try {
    await connect();
    const plan = await call("polarion_export_documents_batch", batchArgs);
    const execute = { ...batchArgs, execute: true, run_id: "sliced", expected_digest: plan.request_digest, attachments_per_call: 1 };
    const first = await call("polarion_export_documents_batch", execute);
    assert.equal(first.manifest.status, "paused"); assert.equal(first.manifest.entries[0].pause_reason, "attachment_budget");
    assert.equal(first.totals.checkpointed_attachments, 1); assert.equal(first.totals.checkpointed_attachment_bytes, 5);
    assert.deepEqual(downloads, { A: 1, B: 0, C: 0 }); assert.equal(pdfs, 1);
    holdB = true;
    const started = new Promise<void>(resolve => { onBStarted = resolve; });
    const secondPromise = call("polarion_export_documents_batch", execute);
    try {
      await started;
      const progress = await call("polarion_get_export_run", { run_id: "sliced" });
      assert.equal(progress.runtime.active, true); assert.equal(progress.runtime.phase, "processing_attachments");
      const beforeConcurrent = requests;
      const concurrent = await client!.callTool({ name: "polarion_export_documents_batch", arguments: execute });
      assert.equal(concurrent.isError, true); assert.equal(requests, beforeConcurrent);
    } finally { releaseB?.(); }
    const second = await secondPromise;
    assert.equal(second.manifest.status, "paused"); assert.equal(second.attachment_transfer_this_call.reused, 1);
    await client!.close(); await connect();
    const third = await call("polarion_export_documents_batch", execute);
    assert.equal(third.manifest.status, "completed"); assert.equal(third.totals.downloaded_attachments, 3);
    assert.equal(third.attachment_transfer_this_call.downloaded, 1); assert.equal(third.attachment_transfer_this_call.reused, 2);
    assert.deepEqual(downloads, { A: 1, B: 1, C: 1 }); assert.equal(pdfs, 1);
    const beforeCompleted = requests;
    const completed = await call("polarion_export_documents_batch", execute);
    assert.equal(requests, beforeCompleted); assert.ok(completed.completed_artifacts_verified > 0);
    const directory = `sliced/${plan.plan.documents[0].output_directory}`;
    const docx = await call("polarion_export_document_docx", { project_id: "P", location: "D/SWR", output_directory: directory });
    assert.equal(docx.attachment_transfer.downloaded, 0); assert.equal(docx.attachment_transfer.reused, 3);
    assert.equal(docx.artifacts.find((artifact: { file_name: string }) => artifact.file_name.endsWith(".docx"))?.reused, true);
    assert.deepEqual(downloads, { A: 1, B: 1, C: 1 });

    failB = true;
    const failed = await call("polarion_export_documents_batch", { ...execute, run_id: "failure", attachments_per_call: 10 });
    assert.equal(failed.manifest.status, "partial"); assert.equal(failed.totals.checkpointed_attachments, 1);
    const afterFailureA = downloads.A;
    const recovered = await call("polarion_export_documents_batch", { ...execute, run_id: "failure", attachments_per_call: 10 });
    assert.equal(recovered.manifest.status, "completed"); assert.equal(downloads.A, afterFailureA);

    await call("polarion_export_documents_batch", { ...execute, run_id: "drift" });
    const beforeDrift = { ...downloads }; version++;
    const drift = await call("polarion_export_documents_batch", { ...execute, run_id: "drift", attachments_per_call: 10 });
    assert.equal(drift.manifest.entries[0].error_code, "source_changed"); assert.deepEqual(downloads, beforeDrift);
    version--;
    await call("polarion_export_documents_batch", { ...execute, run_id: "tamper" });
    const damaged = join(root, "tamper", plan.plan.documents[0].output_directory, "assets", "R-1", "A-A.bin");
    await writeFile(damaged, "OTHER");
    const tampered = await call("polarion_export_documents_batch", { ...execute, run_id: "tamper", attachments_per_call: 10 });
    assert.equal(tampered.manifest.entries[0].error_code, "cache_integrity_failed"); assert.equal(await readFile(damaged, "utf8"), "OTHER");

    const limitedArgs = { ...batchArgs, formats: ["json"], documents: [{ project_id: "P", document_location: "D/A" }, { project_id: "P", document_location: "D/B" }], max_attachment_bytes: 20 };
    const limitedPlan = await call("polarion_export_documents_batch", limitedArgs);
    failB = true; const beforeLimited = { ...downloads };
    const limited = await call("polarion_export_documents_batch", { ...limitedArgs, execute: true, run_id: "limited", expected_digest: limitedPlan.request_digest });
    assert.equal(limited.manifest.status, "partial"); assert.equal(limited.totals.checkpointed_attachment_bytes, 5);
    assert.equal(downloads.A! - beforeLimited.A!, 1); assert.equal(downloads.B! - beforeLimited.B!, 1); assert.equal(downloads.C, beforeLimited.C);
    assert.equal(limited.manifest.entries[1].error_code, "limit_exceeded");
  } finally {
    releaseB?.(); await client!?.close();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await rm(root, { recursive: true, force: true });
  }
});
