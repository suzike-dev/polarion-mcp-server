import assert from "node:assert/strict";
import test from "node:test";
import { PolarionSoapClient } from "../soap.js";
import type { PolarionConfig } from "../types.js";

const config: PolarionConfig = {
  baseUrl: "https://polarion.example/polarion",
  projectId: "PROJECT",
  defaultDocumentLocation: "Design/SWR",
  authMode: "password",
  username: "reader",
  password: "secret",
  timeoutMs: 5000
};

function response(body: string, session = false): Response {
  const header = session
    ? '<soapenv:Header><sessionID xmlns="http://ws.polarion.com/session">12345</sessionID></soapenv:Header>'
    : "<soapenv:Header/>";
  return new Response(
    `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/">${header}<soapenv:Body>${body}</soapenv:Body></soapenv:Envelope>`,
    { status: 200 }
  );
}

function fakeClient(responses: Response[], requests: string[]): PolarionSoapClient {
  const fakeFetch: typeof fetch = async (_input, init) => {
    requests.push(String(init?.body ?? ""));
    const next = responses.shift();
    if (!next) throw new Error("No fake response available.");
    return next;
  };
  return new PolarionSoapClient(config, fakeFetch);
}

test("createWorkItem sends only intended create fields and verifies readback", async () => {
  const requests: string[] = [];
  const client = fakeClient(
    [
      response("<logInResponse/>", true),
      response('<getProjectResponse><getProjectReturn uri="subterra:project"><id>PROJECT</id></getProjectReturn></getProjectResponse>'),
      response("<createWorkItemResponse><createWorkItemReturn>subterra:wi</createWorkItemReturn></createWorkItemResponse>"),
      response('<getWorkItemByUriResponse><getWorkItemByUriReturn uri="subterra:wi"><id>WI-1</id><title>Draft</title><description><type>text/html</type><content>&lt;p&gt;Body&lt;/p&gt;</content></description><type><id>softwarerequirement</id></type></getWorkItemByUriReturn></getWorkItemByUriResponse>')
    ],
    requests
  );
  const result = await client.createWorkItem({
    projectId: "PROJECT",
    title: "Draft",
    description: "<p>Body</p>",
    type: "softwarerequirement"
  });
  assert.equal(result.verified, true);
  assert.equal(result.work_item_id, "WI-1");
  assert.match(requests[2] ?? "", /<svc:createWorkItem>/);
  assert.match(requests[2] ?? "", /<trk:project uri="subterra:project"><prj:id>PROJECT<\/prj:id><\/trk:project>/);
  assert.match(requests[2] ?? "", /<trk:title>Draft<\/trk:title>/);
  assert.doesNotMatch(requests[2] ?? "", /deleteWorkItem|updateWorkItem/);
});

test("createWorkItem reports field-level readback mismatches", async () => {
  const requests: string[] = [];
  const client = fakeClient(
    [
      response("<logInResponse/>", true),
      response('<getProjectResponse><getProjectReturn uri="subterra:project"><id>PROJECT</id></getProjectReturn></getProjectResponse>'),
      response("<createWorkItemResponse><createWorkItemReturn>subterra:wi</createWorkItemReturn></createWorkItemResponse>"),
      response('<getWorkItemByUriResponse><getWorkItemByUriReturn uri="subterra:wi"><id>WI-1</id><title>Different</title><type><id>task</id></type></getWorkItemByUriReturn></getWorkItemByUriResponse>')
    ],
    requests
  );
  const result = await client.createWorkItem({
    projectId: "PROJECT",
    title: "Expected",
    type: "softwarerequirement"
  });
  assert.equal(result.executed, true);
  assert.equal(result.verified, false);
  assert.deepEqual(result.verification_errors, ["title readback mismatch", "type readback mismatch"]);
});

test("custom fields are definition-checked, typed, escaped and read back", async () => {
  const requests: string[] = [];
  const client = fakeClient([
    response("<logInResponse/>", true),
    response('<getWorkItemByIdResponse><getWorkItemByIdReturn uri="subterra:wi"><id>TC-1</id><updated>2026-08-30T01:00:00Z</updated><type><id>testcase</id></type></getWorkItemByIdReturn></getWorkItemByIdResponse>'),
    response('<getDefinedCustomFieldTypesResponse><getDefinedCustomFieldTypesReturn><id>steps</id><name>Steps</name><type>com.polarion.core.util.types.Text</type><multi>false</multi><required>false</required></getDefinedCustomFieldTypesReturn></getDefinedCustomFieldTypesResponse>'),
    response("<setCustomFieldResponse/>"),
    response('<getCustomFieldResponse><getCustomFieldReturn><key>steps</key><value><type>text/html</type><content>&lt;p&gt;A &amp;amp; B&lt;/p&gt;</content></value></getCustomFieldReturn></getCustomFieldResponse>')
  ], requests);
  const result = await client.setWorkItemCustomFields({
    projectId: "PROJECT", workItemId: "TC-1", expectedUpdated: "2026-08-30T01:00:00Z",
    fields: [{ key: "steps", value_type: "text", value: "<p>A &amp; B</p>" }]
  });
  assert.equal(result.verified, true);
  assert.match(requests[3] ?? "", /<svc:setCustomField>/);
  assert.match(requests[3] ?? "", /xsi:type="typ:Text"/);
  assert.match(requests[3] ?? "", /&lt;p&gt;A &amp;amp; B&lt;\/p&gt;/);
});

test("custom field type mismatch is rejected before mutation", async () => {
  const requests: string[] = [];
  const client = fakeClient([
    response("<logInResponse/>", true),
    response('<getWorkItemByIdResponse><getWorkItemByIdReturn uri="subterra:wi"><id>TC-1</id><type><id>testcase</id></type></getWorkItemByIdReturn></getWorkItemByIdResponse>'),
    response('<getDefinedCustomFieldTypesResponse><getDefinedCustomFieldTypesReturn><id>steps</id><type>xsd:boolean</type><multi>false</multi><required>false</required></getDefinedCustomFieldTypesReturn></getDefinedCustomFieldTypesResponse>')
  ], requests);
  await assert.rejects(() => client.setWorkItemCustomFields({ projectId: "PROJECT", workItemId: "TC-1", fields: [{ key: "steps", value_type: "text", value: "<p>A</p>" }] }), /incompatible/);
  assert.equal(requests.length, 3);
  assert.doesNotMatch(requests.join("\n"), /<svc:setCustomField>/);
});

test("updateWorkItem uses the existing URI and only requested fields", async () => {
  const requests: string[] = [];
  const current = '<getWorkItemByIdResponse><getWorkItemByIdReturn uri="subterra:wi"><id>WI-1</id><title>Old</title></getWorkItemByIdReturn></getWorkItemByIdResponse>';
  const updated = '<getWorkItemByIdResponse><getWorkItemByIdReturn uri="subterra:wi"><id>WI-1</id><title>New</title></getWorkItemByIdReturn></getWorkItemByIdResponse>';
  const client = fakeClient(
    [response("<logInResponse/>", true), response(current), response("<updateWorkItemResponse/>"), response(updated)],
    requests
  );
  const result = await client.updateWorkItem({ projectId: "PROJECT", workItemId: "WI-1", title: "New" });
  assert.equal(result.item?.title, "New");
  assert.match(requests[2] ?? "", /<svc:updateWorkItem>/);
  assert.match(requests[2] ?? "", /<svc:content uri="subterra:wi"><trk:title>New<\/trk:title><\/svc:content>/);
  assert.doesNotMatch(requests[2] ?? "", /<trk:description>|<trk:status>|<trk:type>/);
});

test("updateWorkItem rejects stale expected_updated before sending a write", async () => {
  const requests: string[] = [];
  const current = '<getWorkItemByIdResponse><getWorkItemByIdReturn uri="subterra:wi"><id>WI-1</id><title>Old</title><updated>2026-08-28T01:00:00Z</updated></getWorkItemByIdReturn></getWorkItemByIdResponse>';
  const client = fakeClient([response("<logInResponse/>", true), response(current)], requests);

  await assert.rejects(
    () =>
      client.updateWorkItem({
        projectId: "PROJECT",
        workItemId: "WI-1",
        title: "New",
        expectedUpdated: "2026-08-27T01:00:00Z"
      }),
    /changed since it was read/
  );
  assert.equal(requests.length, 2);
  assert.doesNotMatch(requests.join("\n"), /<svc:updateWorkItem>/);
});

test("updateWorkItem reports a failed field-level readback", async () => {
  const requests: string[] = [];
  const current = '<getWorkItemByIdResponse><getWorkItemByIdReturn uri="subterra:wi"><id>WI-1</id><title>Old</title><updated>2026-08-28T01:00:00Z</updated></getWorkItemByIdReturn></getWorkItemByIdResponse>';
  const unchanged = '<getWorkItemByIdResponse><getWorkItemByIdReturn uri="subterra:wi"><id>WI-1</id><title>Old</title><updated>2026-08-28T01:00:01Z</updated></getWorkItemByIdReturn></getWorkItemByIdResponse>';
  const client = fakeClient(
    [response("<logInResponse/>", true), response(current), response("<updateWorkItemResponse/>"), response(unchanged)],
    requests
  );

  const result = await client.updateWorkItem({
    projectId: "PROJECT",
    workItemId: "WI-1",
    title: "New",
    expectedUpdated: "2026-08-28T01:00:00Z"
  });
  assert.equal(result.executed, true);
  assert.equal(result.verified, false);
  assert.deepEqual(result.verification_errors, ["title readback mismatch"]);
});

test("createWorkItem can target a LiveDoc without relying on local paths", async () => {
  const requests: string[] = [];
  const client = fakeClient(
    [
      response("<logInResponse/>", true),
      response('<getProjectResponse><getProjectReturn uri="subterra:project"><id>PROJECT</id></getProjectReturn></getProjectResponse>'),
      response('<getModuleByLocationResponse><getModuleByLocationReturn uri="subterra:module"><id>SWR</id></getModuleByLocationReturn></getModuleByLocationResponse>'),
      response('<createWorkItemInModuleResponse><createWorkItemInModuleReturn>subterra:wi</createWorkItemInModuleReturn></createWorkItemInModuleResponse>'),
      response('<getWorkItemByUriResponse><getWorkItemByUriReturn uri="subterra:wi"><id>WI-2</id><title>Doc item</title><type><id>requirement</id></type></getWorkItemByUriReturn></getWorkItemByUriResponse>')
    ],
    requests
  );
  const result = await client.createWorkItem({
    projectId: "PROJECT",
    title: "Doc item",
    type: "requirement",
    documentLocation: "Requirements/SWR"
  });
  assert.equal(result.work_item_id, "WI-2");
  assert.match(requests[3] ?? "", /<svc:createWorkItemInModule>/);
  assert.match(requests[3] ?? "", /<svc:moduleURI>subterra:module<\/svc:moduleURI>/);
  assert.match(requests[3] ?? "", /<svc:parentWorkItemURI xsi:nil="true"\/>/);
});

test("deleteWorkItem resolves the URI before sending delete", async () => {
  const requests: string[] = [];
  const current = '<getWorkItemByIdResponse><getWorkItemByIdReturn uri="subterra:wi"><id>WI-1</id></getWorkItemByIdReturn></getWorkItemByIdResponse>';
  const client = fakeClient(
    [
      response("<logInResponse/>", true),
      response(current),
      response("<deleteWorkItemResponse/>"),
      response('<getWorkItemByIdResponse><getWorkItemByIdReturn unresolvable="true" uri="subterra:wi"/></getWorkItemByIdResponse>')
    ],
    requests
  );
  const result = await client.deleteWorkItem("PROJECT", "WI-1");
  assert.equal(result.executed, true);
  assert.equal(result.verified, true);
  assert.match(requests[2] ?? "", /<svc:deleteWorkItem>/);
  assert.match(requests[2] ?? "", /<svc:workitemURI>subterra:wi<\/svc:workitemURI>/);
});

test("deleteWorkItem rejects stale expected_updated before sending a delete", async () => {
  const requests: string[] = [];
  const current = '<getWorkItemByIdResponse><getWorkItemByIdReturn uri="subterra:wi"><id>WI-1</id><updated>2026-08-28T01:00:00Z</updated></getWorkItemByIdReturn></getWorkItemByIdResponse>';
  const client = fakeClient([response("<logInResponse/>", true), response(current)], requests);
  await assert.rejects(
    () => client.deleteWorkItem("PROJECT", "WI-1", "2026-08-27T01:00:00Z"),
    /changed since it was read/
  );
  assert.equal(requests.length, 2);
  assert.doesNotMatch(requests.join("\n"), /<svc:deleteWorkItem>/);
});

test("addWorkItemLink sends the WSDL contract and verifies the new trace link", async () => {
  const requests: string[] = [];
  const source = '<getWorkItemByIdResponse><getWorkItemByIdReturn uri="subterra:source"><id>REQ-1</id><updated>2026-08-28T01:00:00Z</updated></getWorkItemByIdReturn></getWorkItemByIdResponse>';
  const target = '<getWorkItemByIdResponse><getWorkItemByIdReturn uri="subterra:target"><id>TEST-1</id></getWorkItemByIdReturn></getWorkItemByIdResponse>';
  const linked = '<getBackLinkedWorkitemsResponse><getBackLinkedWorkitemsReturn><role><id>verifies</id></role><workItemURI>subterra:source</workItemURI><suspect>false</suspect></getBackLinkedWorkitemsReturn></getBackLinkedWorkitemsResponse>';
  const client = fakeClient(
    [
      response("<logInResponse/>", true),
      response(source),
      response(target),
      response("<addLinkedItemResponse><addLinkedItemReturn>true</addLinkedItemReturn></addLinkedItemResponse>"),
      response(linked)
    ],
    requests
  );

  const result = await client.addWorkItemLink({
    projectId: "PROJECT",
    sourceWorkItemId: "REQ-1",
    targetWorkItemId: "TEST-1",
    role: "verifies",
    expectedUpdated: "2026-08-28T01:00:00Z"
  });
  assert.equal(result.verified, true);
  assert.equal(result.server_returned, true);
  assert.match(requests[3] ?? "", /<svc:addLinkedItem>/);
  assert.match(requests[3] ?? "", /<svc:workitemURI>subterra:source<\/svc:workitemURI>/);
  assert.match(requests[3] ?? "", /<svc:linkedWorkitemURI>subterra:target<\/svc:linkedWorkitemURI>/);
  assert.match(requests[3] ?? "", /<svc:role><trk:id>verifies<\/trk:id><\/svc:role>/);
  assert.match(requests[4] ?? "", /<svc:getBackLinkedWorkitems>/);
  assert.match(requests[4] ?? "", /<svc:workitemURI>subterra:target<\/svc:workitemURI>/);
});

test("removeWorkItemLink verifies that the trace link disappeared", async () => {
  const requests: string[] = [];
  const source = '<getWorkItemByIdResponse><getWorkItemByIdReturn uri="subterra:source"><id>REQ-1</id><updated>2026-08-28T01:00:00Z</updated><linkedWorkItems><role><id>verifies</id></role><workItemURI>subterra:target</workItemURI></linkedWorkItems></getWorkItemByIdReturn></getWorkItemByIdResponse>';
  const target = '<getWorkItemByIdResponse><getWorkItemByIdReturn uri="subterra:target"><id>TEST-1</id></getWorkItemByIdReturn></getWorkItemByIdResponse>';
  const unlinked = '<getBackLinkedWorkitemsResponse/>';
  const client = fakeClient(
    [
      response("<logInResponse/>", true),
      response(source),
      response(target),
      response("<removeLinkedItemResponse><removeLinkedItemReturn>true</removeLinkedItemReturn></removeLinkedItemResponse>"),
      response(unlinked)
    ],
    requests
  );

  const result = await client.removeWorkItemLink({
    projectId: "PROJECT",
    sourceWorkItemId: "REQ-1",
    targetWorkItemId: "TEST-1",
    role: "verifies"
  });
  assert.equal(result.verified, true);
  assert.match(requests[3] ?? "", /<svc:removeLinkedItem>/);
  assert.match(requests[3] ?? "", /<svc:linkedItemURI>subterra:target<\/svc:linkedItemURI>/);
  assert.match(requests[4] ?? "", /<svc:getBackLinkedWorkitems>/);
});

test("work-item link mutation rejects a stale source timestamp before network mutation", async () => {
  const requests: string[] = [];
  const source = '<getWorkItemByIdResponse><getWorkItemByIdReturn uri="subterra:source"><id>REQ-1</id><updated>2026-08-28T01:00:00Z</updated></getWorkItemByIdReturn></getWorkItemByIdResponse>';
  const target = '<getWorkItemByIdResponse><getWorkItemByIdReturn uri="subterra:target"><id>TEST-1</id></getWorkItemByIdReturn></getWorkItemByIdResponse>';
  const client = fakeClient([response("<logInResponse/>", true), response(source), response(target)], requests);

  await assert.rejects(
    () =>
      client.addWorkItemLink({
        projectId: "PROJECT",
        sourceWorkItemId: "REQ-1",
        targetWorkItemId: "TEST-1",
        role: "verifies",
        expectedUpdated: "2026-08-27T01:00:00Z"
      }),
    /changed since it was read/
  );
  assert.doesNotMatch(requests.join("\n"), /<svc:addLinkedItem>/);
});

test("listLinkRoles reads the project's configured work-item link role enumeration", async () => {
  const requests: string[] = [];
  const client = fakeClient(
    [
      response("<logInResponse/>", true),
      response(
        "<getAllEnumOptionsForIdResponse>" +
          "<getAllEnumOptionsForIdReturn><id>verifies</id><name>验证</name><hidden>false</hidden><default>true</default><sequenceNumber>1</sequenceNumber></getAllEnumOptionsForIdReturn>" +
          "<getAllEnumOptionsForIdReturn><id>relates_to</id><name>关联</name><hidden>true</hidden><default>false</default><sequenceNumber>2</sequenceNumber></getAllEnumOptionsForIdReturn>" +
        "</getAllEnumOptionsForIdResponse>"
      )
    ],
    requests
  );

  const roles = await client.listLinkRoles("PROJECT");
  assert.deepEqual(roles, [
    { id: "verifies", name: "验证", hidden: false, default: true, sequence_number: 1 },
    { id: "relates_to", name: "关联", hidden: true, default: false, sequence_number: 2 }
  ]);
  assert.match(requests[1] ?? "", /<svc:getAllEnumOptionsForId>/);
  assert.match(requests[1] ?? "", /<svc:projectID>PROJECT<\/svc:projectID>/);
  assert.match(requests[1] ?? "", /<svc:enumID>workitem-link-role<\/svc:enumID>/);
});

test("addWorkItemComment sends rich text and verifies the returned comment URI", async () => {
  const requests: string[] = [];
  const current = '<getWorkItemByIdResponse><getWorkItemByIdReturn uri="subterra:wi"><id>REQ-1</id><updated>2026-08-28T01:00:00Z</updated></getWorkItemByIdReturn></getWorkItemByIdResponse>';
  const readback = '<getWorkItemByIdResponse><getWorkItemByIdReturn uri="subterra:wi"><id>REQ-1</id><comments><id>comment-1</id><title>评审意见</title><text><type>text/html</type><content>请补充边界条件</content></text><resolved>false</resolved><uri>subterra:comment-1</uri></comments></getWorkItemByIdReturn></getWorkItemByIdResponse>';
  const client = fakeClient(
    [
      response("<logInResponse/>", true),
      response(current),
      response("<addCommentResponse><addCommentReturn>subterra:comment-1</addCommentReturn></addCommentResponse>"),
      response(readback)
    ],
    requests
  );

  const result = await client.addWorkItemComment({
    projectId: "PROJECT",
    workItemId: "REQ-1",
    title: "评审意见",
    content: "请补充边界条件",
    contentType: "text/html",
    expectedUpdated: "2026-08-28T01:00:00Z"
  });
  assert.equal(result.verified, true);
  assert.equal(result.comment_id, "comment-1");
  assert.match(requests[2] ?? "", /<svc:addComment>/);
  assert.match(requests[2] ?? "", /<svc:parentObjectUri>subterra:wi<\/svc:parentObjectUri>/);
  assert.match(requests[2] ?? "", /<typ:type>text\/html<\/typ:type>/);
  assert.match(requests[2] ?? "", /<typ:content>请补充边界条件<\/typ:content>/);
});

test("setWorkItemCommentResolved verifies the resolved state with the dedicated read API", async () => {
  const requests: string[] = [];
  const current = '<getWorkItemByIdResponse><getWorkItemByIdReturn uri="subterra:wi"><id>REQ-1</id><comments><id>comment-1</id><uri>subterra:comment-1</uri><resolved>false</resolved></comments></getWorkItemByIdReturn></getWorkItemByIdResponse>';
  const client = fakeClient(
    [
      response("<logInResponse/>", true),
      response(current),
      response("<setResolvedCommentResponse/>"),
      response("<isResolvedCommentResponse><isResolvedCommentReturn>true</isResolvedCommentReturn></isResolvedCommentResponse>")
    ],
    requests
  );

  const result = await client.setWorkItemCommentResolved({
    projectId: "PROJECT",
    workItemId: "REQ-1",
    commentId: "comment-1",
    resolved: true
  });
  assert.equal(result.verified, true);
  assert.equal(result.resolved, true);
  assert.match(requests[2] ?? "", /<svc:setResolvedComment>/);
  assert.match(requests[2] ?? "", /<svc:commentURI>subterra:comment-1<\/svc:commentURI>/);
  assert.match(requests[3] ?? "", /<svc:isResolvedComment>/);
});

test("comment mutation rejects a stale work-item timestamp before network mutation", async () => {
  const requests: string[] = [];
  const current = '<getWorkItemByIdResponse><getWorkItemByIdReturn uri="subterra:wi"><id>REQ-1</id><updated>2026-08-28T01:00:00Z</updated></getWorkItemByIdReturn></getWorkItemByIdResponse>';
  const client = fakeClient([response("<logInResponse/>", true), response(current)], requests);
  await assert.rejects(
    () => client.addWorkItemComment({
      projectId: "PROJECT",
      workItemId: "REQ-1",
      title: "评审意见",
      content: "正文",
      contentType: "text/plain",
      expectedUpdated: "2026-08-27T01:00:00Z"
    }),
    /changed since it was read/
  );
  assert.doesNotMatch(requests.join("\n"), /<svc:addComment>/);
});

test("performWorkItemWorkflowAction executes an available action and verifies target status", async () => {
  const requests: string[] = [];
  const current = '<getWorkItemByIdResponse><getWorkItemByIdReturn uri="subterra:wi"><id>REQ-1</id><status><id>draft</id></status><updated>2026-08-28T01:00:00Z</updated></getWorkItemByIdReturn></getWorkItemByIdResponse>';
  const actions = '<getAvailableActionsResponse><getAvailableActionsReturn><actionId>7</actionId><actionName>发布</actionName><nativeActionId>release</nativeActionId><targetStatus>released</targetStatus></getAvailableActionsReturn></getAvailableActionsResponse>';
  const readback = '<getWorkItemByIdResponse><getWorkItemByIdReturn uri="subterra:wi"><id>REQ-1</id><status><id>released</id></status><updated>2026-08-28T01:00:01Z</updated></getWorkItemByIdReturn></getWorkItemByIdResponse>';
  const client = fakeClient(
    [response("<logInResponse/>", true), response(current), response(actions), response("<performWorkflowActionResponse/>"), response(readback)],
    requests
  );

  const result = await client.performWorkItemWorkflowAction({
    projectId: "PROJECT",
    workItemId: "REQ-1",
    actionId: 7,
    expectedUpdated: "2026-08-28T01:00:00Z"
  });
  assert.equal(result.verified, true);
  assert.equal(result.previous_status, "draft");
  assert.equal(result.target_status, "released");
  assert.equal(result.actual_status, "released");
  assert.match(requests[3] ?? "", /<svc:performWorkflowAction>/);
  assert.match(requests[3] ?? "", /<svc:workitemURI>subterra:wi<\/svc:workitemURI>/);
  assert.match(requests[3] ?? "", /<svc:actionId>7<\/svc:actionId>/);
});

test("performWorkItemWorkflowAction rejects an action that is not currently available", async () => {
  const requests: string[] = [];
  const current = '<getWorkItemByIdResponse><getWorkItemByIdReturn uri="subterra:wi"><id>REQ-1</id><status><id>draft</id></status></getWorkItemByIdReturn></getWorkItemByIdResponse>';
  const actions = '<getAvailableActionsResponse><getAvailableActionsReturn><actionId>3</actionId><actionName>提交</actionName><targetStatus>review</targetStatus></getAvailableActionsReturn></getAvailableActionsResponse>';
  const client = fakeClient([response("<logInResponse/>", true), response(current), response(actions)], requests);

  await assert.rejects(
    () => client.performWorkItemWorkflowAction({ projectId: "PROJECT", workItemId: "REQ-1", actionId: 7 }),
    /not currently available/
  );
  assert.doesNotMatch(requests.join("\n"), /<svc:performWorkflowAction>/);
});

test("performWorkItemWorkflowAction rejects stale expected_updated before action lookup or mutation", async () => {
  const requests: string[] = [];
  const current = '<getWorkItemByIdResponse><getWorkItemByIdReturn uri="subterra:wi"><id>REQ-1</id><updated>2026-08-28T01:00:00Z</updated></getWorkItemByIdReturn></getWorkItemByIdResponse>';
  const client = fakeClient([response("<logInResponse/>", true), response(current)], requests);

  await assert.rejects(
    () => client.performWorkItemWorkflowAction({
      projectId: "PROJECT",
      workItemId: "REQ-1",
      actionId: 7,
      expectedUpdated: "2026-08-27T01:00:00Z"
    }),
    /changed since it was read/
  );
  assert.equal(requests.length, 2);
  assert.doesNotMatch(requests.join("\n"), /getAvailableActions|performWorkflowAction/);
});
