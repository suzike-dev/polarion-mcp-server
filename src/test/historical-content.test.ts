import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { PolarionSoapClient } from "../soap.js";
import { attachmentRevisionPath, requireRevisionUri, validateRevision } from "../revisions.js";
import { recoverModuleAssets, moduleAssetsSchema } from "../module-assets.js";
import { makeDocumentSnapshot, stableJson } from "../export.js";
import { writeExportArtifact } from "../artifacts.js";

test("revision guard rejects HEAD, mismatches, duplicate query and HTTP 200 image placeholders", async () => {
  assert.equal(requireRevisionUri("subterra:doc%88", "88"), "subterra:doc%88");
  for (const revision of ["HEAD", "latest", "88&revision=99", "088", "-1"]) assert.throws(() => validateRevision(revision));
  for (const uri of [undefined, "subterra:doc", "subterra:doc%89", "https://example.com/%88"]) assert.throws(() => requireRevisionUri(uri, "88"));
  assert.equal(attachmentRevisionPath("/file", "88"), "/file?revision=88");
  const config = { baseUrl: "https://example.com/polarion", projectId: "P", defaultDocumentLocation: "", authMode: "password" as const, username: "fixture", password: "fixture", timeoutMs: 1000 };
  let fileName = "sorry_bear_attachment_permissions.png";
  const client = new PolarionSoapClient(config, async (url) => String(url).endsWith("SessionWebService") ?
    new Response('<Envelope><Header><sessionID>session</sessionID></Header><Body><logInResponse/></Body></Envelope>') :
    new Response(Buffer.from([137,80,78,71,13,10,26,10]), { headers: { "content-type": "image/png", "content-disposition": `attachment; filename*=UTF-8''${fileName}` } }));
  for (const name of ["sorry_bear_attachment_permissions.png", "removed_attachment.jpg"]) { fileName = name; await assert.rejects(client.readAttachmentResource("/module-attachment/P/D/real.png?revision=88", 100), /placeholder/); }
  fileName = "real.png";
  assert.equal((await client.readAttachmentResource("/module-attachment/P/D/real.png?revision=88", 100)).status, 200);
  await assert.rejects(client.readAttachmentResource("/module-attachment/P/D/real.png?revision=88&revision=89", 100), /Unsupported/);
});

test("module history pins both transports and records revision without HEAD fallback", async () => {
  const root = await mkdtemp(join(tmpdir(), "polarion-history-assets-")), paths: string[] = [];
  try {
    const snapshot = makeDocumentSnapshot({ projectId: "P", documentLocation: "Design/SWR", baselineRevision: "88", document: { uri: "subterra:doc%88", home_page_content: '<img src="attachment:diagram.png"/>' }, workItems: [] });
    const artifact = await writeExportArtifact({ exportRoot: root, fileName: "source.json", data: Buffer.from(stableJson(snapshot)) });
    const result = await recoverModuleAssets({ exportRoot: root, instance: "https://example.com/polarion", client: { readAttachmentResource: async path => {
      paths.push(path); return { status: path.startsWith("/rest/") ? 403 : 200, data: Buffer.from([137,80,78,71,13,10,26,10]), contentType: "image/png", etag: null, contentRange: null };
    } } }, moduleAssetsSchema.parse({ snapshot_path: artifact.path }));
    assert.equal(result.status, "complete"); assert.equal(result.freshness, "fixed_repository_revision");
    assert.equal(result.assets[0]!.baseline_revision, "88"); assert.ok(paths.every(path => path.endsWith("?revision=88")));
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("historical attachments and PDF run through MCP using pinned URIs, including deleted-at-HEAD items", { timeout: 30000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), "polarion-history-mcp-"));
  let binaryCalls = 0, headCalls = 0;
  const http = createServer(async (request, response) => {
    let body = ""; for await (const chunk of request) body += chunk;
    const op = /<soapenv:Body><svc:(\w+)/.exec(body)?.[1];
    const revision = /<svc:baselineRevision>(\d+)<\//.exec(body)?.[1], suffix = revision === "999" ? "" : `%${revision}`;
    let xml: string;
    if (op === "logIn") xml = '<Envelope><Header><sessionID>fixture</sessionID></Header><Body><logInResponse/></Body></Envelope>';
    else if (op === "queryModulesInBaseline") xml = `<${op}Response><${op}Return uri="subterra:doc${suffix}"><id>SWR</id><moduleLocation>Design/SWR</moduleLocation><homePageContent><content>old document</content></homePageContent></${op}Return></${op}Response>`;
    else if (op === "queryWorkItemsInBaselineLimited") xml = `<${op}Response><${op}Return uri="subterra:wi${suffix}"><id>R-1</id><title>Old requirement</title><moduleURI>subterra:doc${suffix}</moduleURI><outlineNumber>1</outlineNumber><attachments><id>a</id><fileName>old.txt</fileName><length>3</length></attachments></${op}Return></${op}Response>`;
    else if (op === "getAttachment" || op === "exportDocumentToPDF") { assert.match(body, /%88<\//); binaryCalls++; xml = `<${op}Response><${op}Return>${Buffer.from(op === "getAttachment" ? "old" : "%PDF-1.7\nold baseline PDF").toString("base64")}</${op}Return></${op}Response>`; }
    else { headCalls++; response.statusCode = 500; xml = '<Fault><faultstring>HEAD lookup is forbidden</faultstring></Fault>'; }
    response.end(xml);
  });
  await new Promise<void>(resolve => http.listen(0, "127.0.0.1", resolve));
  const client = new Client({ name: "historical-content-test", version: "1" });
  const env = { ...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string,string] => typeof entry[1] === "string")), POLARION_BASE_URL: `http://127.0.0.1:${(http.address() as {port:number}).port}/polarion`, POLARION_AUTH_MODE: "password", POLARION_USERNAME: "fixture", POLARION_PASSWORD: "fixture", POLARION_EXPORT_ROOT: root, POLARION_WRITES_ENABLED: "false" };
  const args = { project_id: "P", baseline_revision: "88", response_format: "json" };
  async function call(name: string, input: object) { const r = await client.callTool({ name, arguments: { ...args, ...input } }); assert.equal(r.isError, undefined, JSON.stringify(r.content)); return r.structuredContent as any; }
  try {
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [fileURLToPath(new URL("../index.js", import.meta.url))], env }));
    const attachment = await call("polarion_get_attachment", { work_item_id: "R-1", attachment_id: "a" });
    assert.equal((await readFile(attachment.artifact.path)).toString(), "old"); assert.equal(attachment.baseline_revision, "88");
    const pdf = await call("polarion_export_document_pdf", { location: "Design/SWR" });
    assert.match(pdf.document.uri, /%88$/); assert.match((await readFile(pdf.artifact.path)).toString(), /old baseline/);
    const baseline = await call("polarion_export_document_baseline", { location: "Design/SWR", formats: ["json", "pdf"], include_attachments: true, output_directory: "baseline" });
    assert.equal(baseline.attachment_artifacts.length, 1); assert.equal(baseline.source_revision, "baseline");
    const before = binaryCalls;
    for (const name of ["polarion_get_attachment", "polarion_export_document_pdf", "polarion_export_document_baseline"]) {
      const extra = name === "polarion_get_attachment" ? { work_item_id: "R-1", attachment_id: "a" } : { location: "Design/SWR" };
      const failed = await client.callTool({ name, arguments: { ...args, ...extra, baseline_revision: "999" } }); assert.equal(failed.isError, true);
    }
    assert.equal(binaryCalls, before); assert.equal(headCalls, 0);
  } finally { await client.close(); await new Promise<void>(resolve => http.close(() => resolve())); await rm(root, { recursive: true, force: true }); }
});
