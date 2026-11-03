import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { XMLParser } from "fast-xml-parser";
import { escapeXml, normalizeWorkItem } from "../soap.js";
import { makeDocumentSnapshot, stableJson } from "../export.js";
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";

test("new tools complete XLSX/rich-text writeback, journal inspection, vault sync, impact and REST movement through MCP", { timeout: 30000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), "polarion-completion-")), vault = join(root, "vault"); await mkdir(vault);
  let description = '<table><tr><th>Signal</th><th>Type</th><th>Unit</th><th>Min</th><th>Max</th><th>Default</th><th>Direction</th></tr><tr><td>Signal</td><td>uint8</td><td>1</td><td>0</td><td>10</td><td>1</td><td>input</td></tr></table>', version = 1, moved = false, writes = 0;
  function itemXml(id: string) { return `<id>${id}</id><title>${id}</title><type><id>heading</id></type><moduleURI>doc</moduleURI><outlineNumber>${id === "R-1" ? moved ? "2" : "1" : moved ? "1" : "2"}</outlineNumber><updated>t${version}</updated><description><type>text/html</type><content>${escapeXml(id === "R-1" ? description : "Second")}</content></description>`; }
  const http = createServer(async (request, response) => { let body = ""; for await (const chunk of request) body += chunk;
    if (request.url?.endsWith("/actions/move")) { moved = true; writes++; response.statusCode = 204; response.end(); return; }
    if (request.method === "GET") { response.statusCode = 403; response.end(); return; }
    const operation = /<soapenv:Body><svc:(\w+)/.exec(body)?.[1]; let xml = "";
    if (operation === "logIn") xml = '<Envelope><Header><sessionID>fixture-session</sessionID></Header><Body><logInResponse/></Body></Envelope>';
    else if (operation === "getModuleByLocation") xml = '<getModuleByLocationResponse><getModuleByLocationReturn uri="doc"><id>D</id><homePageContent><type>text/html</type><content>Free document text</content></homePageContent></getModuleByLocationReturn></getModuleByLocationResponse>';
    else if (operation === "getModuleWorkItems") xml = `<getModuleWorkItemsResponse>${(moved ? ["R-2", "R-1"] : ["R-1", "R-2"]).map(id => `<getModuleWorkItemsReturn uri="${id}">${itemXml(id)}</getModuleWorkItemsReturn>`).join("")}</getModuleWorkItemsResponse>`;
    else if (operation === "getWorkItemById" || operation === "getWorkItemByUri") xml = `<${operation}Response><${operation}Return uri="R-1">${itemXml("R-1")}</${operation}Return></${operation}Response>`;
    else if (operation === "updateWorkItem") { const parsed = new XMLParser({ removeNSPrefix: true }).parse(body); description = parsed.Envelope.Body.updateWorkItem.content.description.content; version++; writes++; xml = '<updateWorkItemResponse/>'; }
    else if (operation === "moveWorkItemToDocument") { assert.match(body, /<svc:position>0<\/svc:position>/); assert.match(body, /<svc:retainDocumentFlow>false<\/svc:retainDocumentFlow>/); moved = false; writes++; xml = '<moveWorkItemToDocumentResponse/>'; }
    else { response.statusCode = 500; xml = `<Fault><faultstring>Unexpected ${operation}</faultstring></Fault>`; }
    response.end(xml);
  });
  await new Promise<void>(resolve => http.listen(0, "127.0.0.1", resolve));
  const client = new Client({ name: "completion-test", version: "1" });
  const env = { ...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string,string] => typeof entry[1] === "string")), POLARION_BASE_URL: `http://127.0.0.1:${(http.address() as {port:number}).port}/polarion`, POLARION_AUTH_MODE: "password", POLARION_USERNAME: "fixture", POLARION_PASSWORD: "dummy", POLARION_EXPORT_ROOT: root, POLARION_WRITES_ENABLED: "true", POLARION_WRITE_PROJECT_IDS: "P", POLARION_WRITE_DOCUMENT_LOCATIONS: "D/SWR" };
  async function call(name: string, args: Record<string,unknown>) { const result = await client.callTool({ name, arguments: args }); assert.equal(result.isError, undefined, JSON.stringify(result.content)); return result.structuredContent as any; }
  try {
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [fileURLToPath(new URL("../index.js", import.meta.url))], env }));
    const target = { project_id: "P", work_item_id: "R-1", document_location: "D/SWR" };
    const exported = await call("polarion_export_table_xlsx", target);
    const again = await call("polarion_export_table_xlsx", target); assert.equal(again.artifact.reused, true);
    const other = await call("polarion_export_table_xlsx", { ...target, project_id: "Q" }); assert.notEqual(other.artifact.path, exported.artifact.path);
    const files = unzipSync(await readFile(exported.artifact.path)); files["xl/worksheets/sheet1.xml"] = strToU8(strFromU8(files["xl/worksheets/sheet1.xml"]!).replace(/(<c r="F2"[^>]*><is><t[^>]*>)1(<\/t>)/, "$1" + "2" + "$2"));
    const workbook = join(root, "edited.xlsx"); await writeFile(workbook, zipSync(files));
    const preview = await call("polarion_edit_complex_table", { ...target, workbook_path: workbook }); assert.equal(preview.change_count, 1);
    const result = await call("polarion_edit_complex_table", { ...target, workbook_path: workbook, execute: true, expected_digest: preview.expected_digest, confirmation: preview.confirmation, write_operation_id: "excel-write" });
    assert.equal(result.verified, true); assert.equal(writes, 1);
    const journal = await call("polarion_inspect_write_operation", { write_operation_id: "excel-write" }); assert.equal(journal.steps[0].state, "response_received"); assert.equal(journal.read_back_performed, true);
    const rich = { ...target, operations: [{ operation: "rich_text", table: 0, row: 1, column: 0, html: "<b>Signal</b>" }] };
    const richPreview = await call("polarion_edit_complex_table", rich);
    assert.equal((await call("polarion_edit_complex_table", { ...rich, execute: true, expected_digest: richPreview.expected_digest, confirmation: richPreview.confirmation })).verified, true);
    const manifest = { schema_version: "1.0", kind: "polarion_model_interface", model_file: "fixture.slx", model_sha256: "a".repeat(64), ports: [{ name: "Signal", direction: "input", data_type: "uint8", unit: "1", minimum: "0", maximum: "10", default_value: "2" }], parameters: [] };
    await writeFile(join(root, "interface.json"), JSON.stringify(manifest));
    const io = await call("polarion_validate_model_interface", { ...target, interface_manifest_path: "interface.json", io_validation: { table: 0, header_rows: 1, numeric_domain: "raw", columns: { signal: 0, data_type: 1, unit: 2, minimum: 3, maximum: 4, default_value: 5, direction: 6 } } }); assert.equal(io.status, "passed");
    const source = makeDocumentSnapshot({ projectId: "P", documentLocation: "D/SWR", document: { id: "D", home_page_content: "intro" }, workItems: [normalizeWorkItem({ id: "R-1", description: { content: description } })] });
    await writeFile(join(root, "snapshot.json"), stableJson(source));
    const vaultArgs = { snapshot_path: "snapshot.json", target_root: vault }, vaultPreview = await call("polarion_sync_vault", vaultArgs);
    assert.equal((await call("polarion_sync_vault", { ...vaultArgs, execute: true, expected_digest: vaultPreview.expected_digest })).verified, true);
    const impact = await call("polarion_analyze_requirement_impact", { snapshot_pairs: [{ after_path: "snapshot.json" }], seeds: [{ project_id: "P", work_item_id: "R-1" }] }); assert.equal(impact.counts.reached, 1);
    const movement = { ...target, after: "R-2", transport: "rest" }, movePreview = await call("polarion_move_document_part", movement);
    assert.equal((await call("polarion_move_document_part", { ...movement, execute: true, expected_digest: movePreview.expected_digest, confirmation: movePreview.confirmation })).verified, true);
    const soapMovement = { ...target, before: "R-2" }, soapPreview = await call("polarion_move_document_part", soapMovement);
    assert.equal(soapPreview.transport, "soap");
    assert.equal((await call("polarion_move_document_part", { ...soapMovement, execute: true, expected_digest: soapPreview.expected_digest, confirmation: soapPreview.confirmation })).verified, true);
    const capabilities = await call("polarion_probe_extended_capabilities", { project_id: "P", document_location: "D/SWR" }); assert.equal(capabilities.checks.parts.status, "authentication_or_permission_required");
  } finally { await client.close(); await new Promise<void>(resolve => http.close(() => resolve())); await rm(root, { recursive: true, force: true }); }
});
