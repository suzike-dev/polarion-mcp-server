import assert from "node:assert/strict";
import test from "node:test";
import { PolarionSoapClient } from "../soap.js";
import type { PolarionConfig } from "../types.js";

const login = '<Envelope><Header><sessionID xmlns="http://ws.polarion.com/session">s</sessionID></Header><Body><logInResponse/></Body></Envelope>';
const wi = (inner = "") => `<getWorkItemByIdResponse><getWorkItemByIdReturn uri="subterra:wi"><id>REQ-1</id>${inner}</getWorkItemByIdReturn></getWorkItemByIdResponse>`;
function fake(responses: string[], requests: string[] = []) {
  const config: PolarionConfig = { baseUrl: "https://polarion.example/polarion", projectId: "P", defaultDocumentLocation: "", authMode: "password", username: "tester", password: "secret", timeoutMs: 5000 };
  const queue = [login, ...responses];
  const fetchImpl: typeof fetch = async (_url, init) => { requests.push(String(init?.body ?? "")); const body = queue.shift(); if (!body) throw new Error("No fake response"); return new Response(body, { status: 200 }); };
  return new PolarionSoapClient(config, fetchImpl);
}

test("project people and allowed assignees use Project/Tracker SOAP contracts", async () => {
  const requests: string[] = [];
  const client = fake([
    "<getProjectUsersResponse><getProjectUsersReturn><id>u1</id><name>用户一</name></getProjectUsersReturn></getProjectUsersResponse>",
    wi(),
    "<getAllowedAssigneesResponse><getAllowedAssigneesReturn><id>u1</id><name>用户一</name></getAllowedAssigneesReturn></getAllowedAssigneesResponse>"
  ], requests);
  assert.equal((await client.listProjectUsers("P"))[0]?.id, "u1");
  assert.equal((await client.listAllowedAssignees("P", "REQ-1"))[0]?.name, "用户一");
  assert.match(requests.join("\n"), /getProjectUsers/);
  assert.match(requests.join("\n"), /getAllowedAssignees/);
});

test("current user resolves configured username without exposing credentials", async () => {
  const requests: string[] = [];
  const client = fake(["<getUserResponse><getUserReturn><id>tester</id><name>测试用户</name></getUserReturn></getUserResponse>"], requests);
  assert.equal((await client.getCurrentUser()).id, "tester");
  assert.match(requests[1] ?? "", /<svc:userID>tester<\/svc:userID>/);
  assert.doesNotMatch(requests[1] ?? "", /secret/);
});

test("SOAP client rejects oversized responses before XML parsing", async () => {
  const config: PolarionConfig = { baseUrl: "https://polarion.example/polarion", projectId: "P", defaultDocumentLocation: "", authMode: "password", username: "tester", password: "secret", timeoutMs: 5000 };
  const client = new PolarionSoapClient(config, async () => new Response("", {
    status: 200,
    headers: { "content-length": "20000001" }
  }));
  await assert.rejects(client.getCurrentUser(), /response exceeds the 20000000-byte safety limit/);
});

test("SOAP client aborts an oversized chunked response without Content-Length", async () => {
  const config: PolarionConfig = { baseUrl: "https://polarion.example/polarion", projectId: "P", defaultDocumentLocation: "", authMode: "password", username: "tester", password: "secret", timeoutMs: 5000 };
  const chunk = new Uint8Array(1_000_000);
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let index = 0; index < 21; index += 1) controller.enqueue(chunk);
      controller.close();
    }
  });
  const client = new PolarionSoapClient(config, async () => new Response(body, { status: 200 }));
  await assert.rejects(client.getCurrentUser(), /response exceeds the 20000000-byte safety limit/);
});

test("assignee and approval mutations independently read back state", async () => {
  const assigneeRequests: string[] = [];
  const assignee = fake([wi(), "<addAssigneeResponse><addAssigneeReturn>true</addAssigneeReturn></addAssigneeResponse>", wi("<assignee><id>u1</id></assignee>")], assigneeRequests);
  assert.equal((await assignee.manageAssignee({ projectId: "P", workItemId: "REQ-1", userId: "u1", operation: "add" })).verified, true);
  assert.match(assigneeRequests.join("\n"), /addAssignee/);

  const approvalRequests: string[] = [];
  const approval = fake([wi(), "<addApproveeResponse/>", wi("<approvals><status><id>waiting</id></status><user><id>u1</id></user></approvals>")], approvalRequests);
  assert.equal((await approval.manageApproval({ projectId: "P", workItemId: "REQ-1", userId: "u1", operation: "add" })).verified, true);
  assert.match(approvalRequests.join("\n"), /addApprovee/);
});

test("attachment mutation sends base64 and verifies metadata", async () => {
  const requests: string[] = [];
  const client = fake([wi(), "<createAttachmentResponse/>", wi("<attachments><id>a1</id><fileName>evidence.txt</fileName><title>证据</title></attachments>")], requests);
  const result = await client.manageAttachment({ projectId: "P", workItemId: "REQ-1", operation: "create", fileName: "evidence.txt", title: "证据", dataBase64: "b2s=" });
  assert.equal(result.verified, true);
  assert.match(requests.join("\n"), /<svc:data>b2s=<\/svc:data>/);
});

test("history and baseline reads normalize audit fields", async () => {
  const history = fake([wi(), "<generateHistoryResponse><generateHistoryReturn><revision>42</revision><creation>false</creation><diffs><fieldName>title</fieldName><before>旧</before><after>新</after></diffs></generateHistoryReturn></generateHistoryResponse>"]);
  const changes = await history.getWorkItemHistory("P", "REQ-1");
  assert.equal(changes[0]?.revision, "42");
  assert.equal(changes[0]?.diffs[0]?.field_name, "title");

  const baselines = fake(["<queryBaselinesResponse><queryBaselinesReturn uri=\"subterra:b\"><id>b1</id><name>基线一</name><baseRevision>88</baseRevision><project><id>P</id></project></queryBaselinesReturn></queryBaselinesResponse>"]);
  const result = await baselines.queryBaselines("project.id:P", "name");
  assert.equal(result[0]?.base_revision, "88");
  assert.equal(result[0]?.project_id, "P");
});

test("Simulink hyperlink mutation uses addHyperlink and verifies readback", async () => {
  const requests: string[] = [];
  const url = "http://localhost:31415/matlab/feval/rmiobjnavigate?arguments=x";
  const client = fake([wi(), "<addHyperlinkResponse/>", wi(`<hyperlinks><role><id>implements</id></role><uri>${url.replaceAll("&", "&amp;")}</uri></hyperlinks>`)], requests);
  const result = await client.manageHyperlink({ projectId: "P", workItemId: "REQ-1", operation: "add", url, role: "implements" });
  assert.equal(result.verified, true);
  assert.match(requests.join("\n"), /addHyperlink/);
  assert.match(requests.join("\n"), /implements/);
});

test("Simulink hyperlink mutation rejects a stale work-item timestamp before write", async () => {
  const requests: string[] = [];
  const client = fake([wi("<updated>new</updated>")], requests);
  await assert.rejects(
    client.manageHyperlink({
      projectId: "P",
      workItemId: "REQ-1",
      operation: "remove",
      url: "https://example/model/one",
      expectedUpdated: "old"
    }),
    /changed since it was read/
  );
  assert.doesNotMatch(requests.join("\n"), /removeHyperlink/);
});

test("Simulink hyperlink mutation refuses URL-only role conflicts", async () => {
  const requests: string[] = [];
  const url = "https://example/model/one";
  const client = fake([wi(`<hyperlinks><role><id>external</id></role><uri>${url}</uri></hyperlinks>`)], requests);
  await assert.rejects(
    client.manageHyperlink({ projectId: "P", workItemId: "REQ-1", operation: "remove", url, role: "implements" }),
    /URL-only removal was refused/
  );
  assert.doesNotMatch(requests.join("\n"), /removeHyperlink/);
});
