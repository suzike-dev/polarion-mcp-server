import assert from "node:assert/strict";
import { mkdtemp, readFile, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { writeExportArtifact } from "../artifacts.js";
import { PolarionSoapClient } from "../soap.js";
import type { PolarionConfig } from "../types.js";

const login = '<Envelope><Header><sessionID xmlns="http://ws.polarion.com/session">s</sessionID></Header><Body><logInResponse/></Body></Envelope>';
const config: PolarionConfig = {
  baseUrl: "https://polarion.example/polarion",
  projectId: "PROJECT",
  defaultDocumentLocation: "Design/SWR",
  authMode: "password",
  username: "reader",
  password: "secret",
  timeoutMs: 5000
};

function fake(responses: string[], requests: string[] = []): PolarionSoapClient {
  const queue = [login, ...responses];
  return new PolarionSoapClient(config, async (_url, init) => {
    requests.push(String(init?.body ?? ""));
    const body = queue.shift();
    if (!body) throw new Error("No fake response available.");
    return new Response(body, { status: 200 });
  });
}

test("project discovery reads the root group and recursively contained projects", async () => {
  const requests: string[] = [];
  const client = fake([
    '<getRootProjectGroupResponse><getRootProjectGroupReturn uri="subterra:group:root"><name>Root</name><projectIDs><string>P1</string></projectIDs></getRootProjectGroupReturn></getRootProjectGroupResponse>',
    '<getDeepContainedProjectsResponse><getDeepContainedProjectsReturn uri="subterra:project:p1"><id>P1</id><name>Project One</name><active>true</active><location>/default/P1</location><projectGroupURI>subterra:group:root</projectGroupURI></getDeepContainedProjectsReturn></getDeepContainedProjectsResponse>'
  ], requests);
  const result = await client.listAccessibleProjects();
  assert.equal(result.root_group.name, "Root");
  assert.equal(result.projects[0]?.id, "P1");
  assert.equal(result.projects[0]?.active, true);
  assert.match(requests[2] ?? "", /<svc:projectGroupURI>subterra:group:root<\/svc:projectGroupURI>/);
});

test("project group traversal, project summary source and document URI count use live WSDL contracts", async () => {
  const requests: string[] = [];
  const client = fake([
    '<getRootProjectGroupResponse><getRootProjectGroupReturn uri="subterra:group:root"><name>Root</name></getRootProjectGroupReturn></getRootProjectGroupResponse>',
    '<getContainedGroupsResponse><getContainedGroupsReturn uri="subterra:group:product"><name>Product</name><parentURI>subterra:group:root</parentURI><projectIDs><string>P1</string></projectIDs></getContainedGroupsReturn></getContainedGroupsResponse>',
    '<getProjectResponse><getProjectReturn uri="subterra:project:p1"><id>P1</id><name>Project One</name><active>true</active></getProjectReturn></getProjectResponse>',
    '<getModuleWorkItemUrisResponse><getModuleWorkItemUrisReturn>subterra:wi:1</getModuleWorkItemUrisReturn><getModuleWorkItemUrisReturn>subterra:wi:2</getModuleWorkItemUrisReturn></getModuleWorkItemUrisResponse>'
  ], requests);
  const groups = await client.listProjectGroups(undefined, 1, 10);
  assert.equal(groups.groups.length, 2);
  assert.equal(groups.groups[1]?.depth, 1);
  assert.deepEqual(groups.groups[1]?.project_ids, ["P1"]);
  const project = await client.getProject("P1");
  assert.equal(project.name, "Project One");
  const count = await client.countDocumentWorkItems("subterra:module:swr");
  assert.equal(count, 2);
  assert.match(requests[3] ?? "", /<svc:projectID>P1<\/svc:projectID>/);
  assert.match(requests[4] ?? "", /<svc:moduleURI>subterra:module:swr<\/svc:moduleURI>/);
  assert.match(requests[4] ?? "", /<svc:deep>true<\/svc:deep>/);
});

test("document query is project-scoped and returns module metadata", async () => {
  const requests: string[] = [];
  const client = fake([
    '<queryModulesResponse><queryModulesReturn uri="subterra:module:swr"><id>SWR</id><title>Software Requirements</title><status><id>released</id></status><project><id>P1</id></project><moduleLocation>Design/SWR</moduleLocation><updated>2026-08-30T01:02:03Z</updated></queryModulesReturn></queryModulesResponse>'
  ], requests);
  const documents = await client.queryDocuments("P1", "title:SWR", "updated", ["id", "title"], 50);
  assert.equal(documents[0]?.module_location, "Design/SWR");
  assert.equal(documents[0]?.project_id, "P1");
  assert.match(requests[1] ?? "", /project\.id:P1 AND \(title:SWR\)/);
  assert.match(requests[1] ?? "", /<svc:resultsLimit>50<\/svc:resultsLimit>/);
});

test("baseline document export uses baseline module and work-item query contracts", async () => {
  const requests: string[] = [];
  const client = fake([
    '<queryModulesInBaselineResponse><queryModulesInBaselineReturn uri="subterra:module:swr%88"><id>SWR</id><title>Baseline SWR</title><moduleLocation>Design/SWR</moduleLocation></queryModulesInBaselineReturn></queryModulesInBaselineResponse>',
    '<queryWorkItemsInBaselineLimitedResponse><queryWorkItemsInBaselineLimitedReturn uri="subterra:wi:1%88"><id>REQ-1</id><outlineNumber>1.2</outlineNumber><moduleURI>subterra:module:swr%88</moduleURI></queryWorkItemsInBaselineLimitedReturn><queryWorkItemsInBaselineLimitedReturn uri="subterra:wi:2%88"><id>OTHER-1</id><moduleURI>subterra:module:other%88</moduleURI></queryWorkItemsInBaselineLimitedReturn></queryWorkItemsInBaselineLimitedResponse>'
  ], requests);
  const result = await client.getDocumentWorkItemsInBaseline("P1", "Design/SWR", "88", ["id", "moduleLocation"], ["id", "outlineNumber"], 100);
  assert.equal(result.baseline_revision, "88");
  assert.equal(result.scanned_project_work_items, 2);
  assert.deepEqual(result.items.map((item) => item.id), ["REQ-1"]);
  assert.match(requests[1] ?? "", /<svc:queryModulesInBaseline>/);
  assert.match(requests[1] ?? "", /<svc:baselineRevision>88<\/svc:baselineRevision>/);
  assert.match(requests[2] ?? "", /<svc:queryWorkItemsInBaselineLimited>/);
  assert.match(requests[2] ?? "", /<svc:fields>module<\/svc:fields>/);
});

test("PDF export and attachment download decode SOAP base64", async () => {
  const requests: string[] = [];
  const client = fake([
    `<exportDocumentToPDFResponse><exportDocumentToPDFReturn>${Buffer.from("%PDF-test").toString("base64")}</exportDocumentToPDFReturn></exportDocumentToPDFResponse>`,
    `<getAttachmentResponse><getAttachmentReturn>${Buffer.from("attachment-data").toString("base64")}</getAttachmentReturn></getAttachmentResponse>`
  ], requests);
  const pdf = await client.exportDocumentToPdf("subterra:module:swr", {
    paperSize: "A4", orientation: "portrait", fitToPageWidth: true, generateBookmarks: true, includeHeaderFooter: true
  });
  const attachment = await client.getAttachmentContent("subterra:wi:req-1", "att-1");
  assert.equal(pdf.toString(), "%PDF-test");
  assert.equal(attachment.toString(), "attachment-data");
  assert.match(requests[1] ?? "", /<svc:exportPdfProperties><trk:paperSize>A4<\/trk:paperSize>/);
  assert.match(requests[2] ?? "", /<svc:attachmentId>att-1<\/svc:attachmentId>/);
});

test("binary reads reject malformed SOAP Base64", async () => {
  const client = fake(['<exportDocumentToPDFResponse><exportDocumentToPDFReturn>%%%=</exportDocumentToPDFReturn></exportDocumentToPDFResponse>']);
  await assert.rejects(
    client.exportDocumentToPdf("subterra:module:swr", {
      paperSize: "A4", orientation: "portrait", fitToPageWidth: true, generateBookmarks: true, includeHeaderFooter: true
    }),
    /invalid Base64/
  );
});

test("SOAP errors redact credentials, authorization values and cookies", async () => {
  let calls = 0;
  const client = new PolarionSoapClient(config, async () => {
    calls += 1;
    if (calls === 1) return new Response(login, { status: 200, headers: { "set-cookie": "JSESSIONID=session-secret; Path=/" } });
    throw new Error("Authorization: Bearer bearer-secret Cookie: JSESSIONID=session-secret password=secret");
  });
  await assert.rejects(client.getCurrentUser(), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.doesNotMatch(error.message, /bearer-secret|session-secret|password=secret/);
    assert.match(error.message, /REDACTED/);
    return true;
  });
});

test("artifact writer stays inside its isolated root and refuses conflicting overwrite", async () => {
  const root = await mkdtemp(join(tmpdir(), "polarion-export-test-"));
  const first = await writeExportArtifact({ exportRoot: root, outputDirectory: "run-1", fileName: "SWR.pdf", data: Buffer.from("one") });
  assert.equal((await readFile(first.path)).toString(), "one");
  const repeated = await writeExportArtifact({ exportRoot: root, outputDirectory: "run-1", fileName: "SWR.pdf", data: Buffer.from("one") });
  assert.equal(repeated.reused, true);
  await assert.rejects(
    writeExportArtifact({ exportRoot: root, outputDirectory: "run-1", fileName: "SWR.pdf", data: Buffer.from("two") }),
    /拒绝覆盖/
  );
  await assert.rejects(
    writeExportArtifact({ exportRoot: root, outputDirectory: "..\\escape", fileName: "x.bin", data: Buffer.from("x") }),
    /不能离开/
  );
});

test("artifact writer rejects a junction or symlink that escapes the export root", async () => {
  const root = await mkdtemp(join(tmpdir(), "polarion-export-root-"));
  const outside = await mkdtemp(join(tmpdir(), "polarion-export-outside-"));
  const linkPath = join(root, "escape-link");
  await symlink(outside, linkPath, process.platform === "win32" ? "junction" : "dir");
  await assert.rejects(
    writeExportArtifact({ exportRoot: root, outputDirectory: "escape-link", fileName: "outside.bin", data: Buffer.from("x") }),
    /符号链接离开/
  );
});
