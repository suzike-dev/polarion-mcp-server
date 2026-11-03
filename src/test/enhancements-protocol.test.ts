import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { escapeXml } from "../soap.js";

test("MCP context, table edits and paused export resume work across the actual stdio/SOAP boundary", { timeout: 30000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), "polarion-enhancements-"));
  let description = '<table><tr><td>Signal</td><td>old</td></tr></table>';
  let version = 1, updates = 0, documentReads = 0;
  let failAfterUpdate = false;
  let ownerUri = "subterra:doc", listedUri = "subterra:wi", inaccessibleDocument = false, requests = 0;
  const fixture = createServer(async (request, response) => {
    requests++;
    let body = "";
    for await (const part of request) body += String(part);
    const operation = /<soapenv:Body><svc:(\w+)/.exec(body)?.[1];
    let xml: string;
    const item = () => `<id>REQ-1</id><title>IO</title><moduleURI>${ownerUri}</moduleURI><updated>t${version}</updated><outlineNumber>1</outlineNumber><description><type>text/html</type><content>${escapeXml(description)}</content></description>`;
    switch (operation) {
      case "logIn": xml = '<Envelope><Header><sessionID>fixture-session</sessionID></Header><Body><logInResponse/></Body></Envelope>'; break;
      case "getModuleByLocation": documentReads++; xml = `<getModuleByLocationResponse><getModuleByLocationReturn uri="subterra:doc" unresolvable="${inaccessibleDocument}"><id>SWR</id><title>SWR</title><updated>t1</updated></getModuleByLocationReturn></getModuleByLocationResponse>`; break;
      case "getModuleWorkItems": xml = `<getModuleWorkItemsResponse><getModuleWorkItemsReturn uri="${listedUri}">${item()}</getModuleWorkItemsReturn></getModuleWorkItemsResponse>`; break;
      case "getWorkItemById": xml = `<getWorkItemByIdResponse><getWorkItemByIdReturn uri="subterra:wi">${item()}</getWorkItemByIdReturn></getWorkItemByIdResponse>`; break;
      case "updateWorkItem": {
        const content = /<typ:content>([\s\S]*?)<\/typ:content>/.exec(body)?.[1] ?? "";
        description = content.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&apos;", "'").replaceAll("&amp;", "&");
        updates++; version++; xml = '<updateWorkItemResponse/>';
        if (failAfterUpdate) {
          failAfterUpdate = false; response.statusCode = 500;
          xml = '<Envelope><Body><Fault><faultstring>Response lost after applying update</faultstring></Fault></Body></Envelope>';
        }
        break;
      }
      default: response.statusCode = 500; xml = `<Envelope><Body><Fault><faultstring>Unexpected fixture operation ${operation}</faultstring></Fault></Body></Envelope>`;
    }
    response.setHeader("Content-Type", "text/xml"); response.end(xml);
  });
  await new Promise<void>(resolve => fixture.listen(0, "127.0.0.1", resolve));
  const address = fixture.address() as { port: number };
  const fixtureEnv = { ...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === "string")),
      POLARION_BASE_URL: `http://127.0.0.1:${address.port}/polarion`, POLARION_AUTH_MODE: "password",
      POLARION_USERNAME: "fixture", POLARION_PASSWORD: "dummy", POLARION_EXPORT_ROOT: root,
      POLARION_WRITES_ENABLED: "true", POLARION_WRITE_PROJECT_IDS: "P", POLARION_WRITE_DOCUMENT_LOCATIONS: "" };
  const transport = new StdioClientTransport({ command: process.execPath,
    args: [fileURLToPath(new URL("../index.js", import.meta.url))], env: fixtureEnv
  });
  const client = new Client({ name: "enhancement-fixture", version: "1.0.0" });
  async function call(name: string, args: Record<string, unknown>) {
    const result = await client.callTool({ name, arguments: { ...args, response_format: "json" } });
    assert.equal(result.isError, undefined, JSON.stringify(result.content));
    return result.structuredContent as Record<string, any>;
  }
  try {
    await client.connect(transport);
    const missing = await call("polarion_get_export_run", { run_id: "missing" });
    assert.equal(missing.found, false);
    await assert.rejects(stat(join(root, "missing")), { code: "ENOENT" });
    const context = await call("polarion_get_document_context", { project_id: "P", location: "Design/SWR" });
    assert.equal(context.scoped_items, 1); assert.equal(context.consistency.atomic_snapshot, false);
    const editArgs = { project_id: "P", work_item_id: "REQ-1", edits: [{ table: 0, row: 0, column: 1, text: "new" }] };
    const preview = await call("polarion_manage_work_item_table", editArgs);
    assert.equal(updates, 0);
    const updated = await call("polarion_manage_work_item_table", { ...editArgs, execute: true, expected_digest: preview.digest, confirmation: preview.confirmation });
    assert.equal(updated.verified, true); assert.equal(updates, 1);
    assert.equal((await call("polarion_inspect_table_write", { prepared_path: updated.recovery_artifact.path })).content_state, "desired_content_present");
    const after = await call("polarion_get_document_context", { project_id: "P", location: "Design/SWR" });
    const comparison = await call("polarion_compare_document_snapshots", { before_path: context.artifact.path, after_path: after.artifact.path });
    assert.equal(comparison.counts.changed, 1);
    const initialSync = await call("polarion_sync_knowledge_snapshot", { snapshot_path: context.artifact.path });
    const nextSync = await call("polarion_sync_knowledge_snapshot", { snapshot_path: after.artifact.path, previous_manifest_path: initialSync.artifact.path });
    assert.equal(nextSync.counts.updated, 1);
    const replay = await client.callTool({ name: "polarion_manage_work_item_table", arguments: { ...editArgs, execute: true, expected_digest: preview.digest, confirmation: preview.confirmation } });
    assert.equal(replay.isError, true); assert.equal(updates, 1);
    const batchArgs = { documents: [{ project_id: "P", document_location: "Design/A" }, { project_id: "P", document_location: "Design/B" }], formats: ["json"], include_attachments: false, throttle_ms: 0, documents_per_call: 1 };
    const batch = await call("polarion_export_documents_batch", batchArgs);
    const execution = { ...batchArgs, execute: true, expected_digest: batch.request_digest, run_id: "sliced" };
    const first = await call("polarion_export_documents_batch", execution);
    assert.equal(first.manifest.status, "paused"); assert.equal(first.totals.completed, 1);
    const progress = await call("polarion_get_export_run", { run_id: "sliced" });
    assert.equal(progress.status, "paused");
    const before = documentReads;
    const resumed = await call("polarion_export_documents_batch", execution);
    assert.equal(resumed.manifest.status, "completed"); assert.equal(resumed.totals.completed, 2);
    assert.equal(documentReads - before, 1, "Completed documents must not be downloaded again.");
    const repeated = await call("polarion_export_documents_batch", execution);
    assert.equal(repeated.attempted_this_call, 0);
    const failedArgs = { project_id: "P", work_item_id: "REQ-1", edits: [{ table: 0, row: 0, column: 1, text: "after-response-loss" }] };
    const failedPlan = await call("polarion_manage_work_item_table", failedArgs);
    failAfterUpdate = true;
    const failed = await client.callTool({ name: "polarion_manage_work_item_table", arguments: { ...failedArgs, execute: true, expected_digest: failedPlan.digest, confirmation: failedPlan.confirmation } });
    assert.equal(failed.isError, true); assert.equal(updates, 2, "Ambiguous writes must not be automatically retried.");
    const unknown = failed.structuredContent as Record<string, any>;
    assert.equal(unknown.outcome, "unknown_or_unrecorded");
    const inspected = await call("polarion_inspect_table_write", { prepared_path: unknown.recovery_artifact.path });
    assert.equal(inspected.content_state, "desired_content_present"); assert.equal(updates, 2);

    // A new I/O fixture contains a real range error; rejected execution must not reach SOAP update.
    description = '<p>Outside</p><table class="io"><thead><tr><th>Signal</th><th>Type</th><th>Min</th><th>Max</th><th>Default</th></tr></thead><tbody><tr><td>A</td><td>uint8</td><td>2</td><td>1</td><td>2</td></tr></tbody></table><p>After</p>';
    version++;
    const io = { table: 0, columns: { signal: 0, data_type: 1, minimum: 2, maximum: 3, default_value: 4 }, numeric_domain: "raw" };
    const invalidArgs = { project_id: "P", work_item_id: "REQ-1", io_validation: io, edits: [{ table: 0, row: 1, column: 0, text: "Renamed" }] };
    const invalid = await call("polarion_manage_work_item_table", invalidArgs);
    assert.equal(invalid.ready, false); assert.equal(invalid.validation_after.status, "failed");
    const blocked = await client.callTool({ name: "polarion_manage_work_item_table", arguments: { ...invalidArgs, execute: true, expected_digest: invalid.digest, confirmation: invalid.confirmation } });
    assert.equal(blocked.isError, true); assert.equal(updates, 2);
    const repairArgs = { ...invalidArgs, edits: [{ table: 0, row: 1, column: 3, text: "10" }] };
    const repair = await call("polarion_manage_work_item_table", repairArgs);
    assert.equal(repair.validation_before.status, "failed"); assert.equal(repair.validation_after.status, "passed");
    const repaired = await call("polarion_manage_work_item_table", { ...repairArgs, execute: true, expected_digest: repair.digest, confirmation: repair.confirmation });
    assert.equal(repaired.verified, true); assert.equal(updates, 3);
    const addRowArgs = { project_id: "P", work_item_id: "REQ-1", io_validation: io, structure: [{ operation: "insert_row", table: 0, index: 2, values: ["B", "uint8", "0", "20", "0"] }] };
    const addRow = await call("polarion_manage_work_item_table", addRowArgs);
    assert.equal(addRow.result_tables[0].rows, 3); assert.equal(addRow.validation_after.status, "passed");
    assert.equal((JSON.parse(await readFile(addRow.preview_artifact.path, "utf8"))).structural_changes[0].operation, "insert_row");
    const inserted = await call("polarion_manage_work_item_table", { ...addRowArgs, execute: true, expected_digest: addRow.digest, confirmation: addRow.confirmation });
    assert.equal(inserted.verified, true); assert.equal(updates, 4);
    assert.match(description, /<p>Outside<\/p><table class="io">/);
    const dropColumnArgs = { project_id: "P", work_item_id: "REQ-1", structure: [{ operation: "delete_column", table: 0, index: 4 }] };
    const dropColumn = await call("polarion_manage_work_item_table", dropColumnArgs);
    const removed = await call("polarion_manage_work_item_table", { ...dropColumnArgs, execute: true, expected_digest: dropColumn.digest, confirmation: dropColumn.confirmation });
    assert.equal(removed.verified, true); assert.equal(removed.result_tables[0].columns, 4); assert.equal(updates, 5);
    assert.equal((await call("polarion_inspect_table_write", { prepared_path: removed.recovery_artifact.path })).content_state, "desired_content_present");

    const scopedClient = new Client({ name: "document-scope-fixture", version: "1.0.0" });
    const scopedTransport = new StdioClientTransport({ command: process.execPath,
      args: [fileURLToPath(new URL("../index.js", import.meta.url))], env: { ...fixtureEnv, POLARION_WRITE_DOCUMENT_LOCATIONS: "Design/SWR" } });
    const scopedArgs = { project_id: "P", work_item_id: "REQ-1", document_location: "Design/SWR", edits: [{ table: 0, row: 1, column: 0, text: "Scoped" }], response_format: "json" };
    const scopedCall = (args: Record<string, unknown>) => scopedClient.callTool({ name: "polarion_manage_work_item_table", arguments: args });
    try {
      await scopedClient.connect(scopedTransport);
      const scopedPreview = await scopedCall(scopedArgs);
      assert.equal(scopedPreview.isError, undefined, JSON.stringify(scopedPreview.content));
      const scopedData = scopedPreview.structuredContent as Record<string, any>;
      assert.equal(scopedData.document_scope_verified, true);
      const scopedExecute = { ...scopedArgs, execute: true, expected_digest: scopedData.digest, confirmation: scopedData.confirmation };
      ownerUri = "subterra:foreign";
      assert.equal((await scopedCall(scopedExecute)).isError, true, "Referenced work items do not prove ownership.");
      ownerUri = "subterra:doc"; listedUri = "subterra:different-item";
      assert.equal((await scopedCall(scopedExecute)).isError, true, "An identical ID with a different URI is not the same item.");
      listedUri = "subterra:wi"; inaccessibleDocument = true;
      assert.equal((await scopedCall(scopedExecute)).isError, true);
      inaccessibleDocument = false;
      const beforeDenied = requests;
      assert.equal((await scopedCall({ ...scopedExecute, document_location: "Design/Other" })).isError, true);
      assert.equal(requests, beforeDenied, "Disallowed document must be rejected before network access.");
      assert.equal(updates, 5);
      const scopedResult = await scopedCall(scopedExecute);
      assert.equal(scopedResult.isError, undefined, JSON.stringify(scopedResult.content));
      assert.equal((scopedResult.structuredContent as Record<string, any>).verified, true); assert.equal(updates, 6);
    } finally { await scopedClient.close(); }
  } finally {
    await client.close();
    await new Promise<void>((resolve, reject) => fixture.close(error => error ? reject(error) : resolve()));
    await rm(root, { recursive: true, force: true });
  }
});
