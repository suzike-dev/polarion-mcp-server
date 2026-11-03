import assert from "node:assert/strict";
import test from "node:test";
import { escapeXml, normalizeDocument, normalizeWorkItem, PolarionSoapClient, unwrapSoapReturn } from "../soap.js";
import type { PolarionConfig } from "../types.js";

test("escapeXml escapes XML metacharacters", () => {
  assert.equal(escapeXml(`<a x="1">Tom & 'Jerry'</a>`), "&lt;a x=&quot;1&quot;&gt;Tom &amp; &apos;Jerry&apos;&lt;/a&gt;");
});

test("document normalization preserves inaccessible-object flags for ownership checks", () => {
  assert.equal(normalizeDocument({ "@_uri": "subterra:doc", "@_unresolvable": "true" }).unresolvable, true);
  assert.equal(normalizeDocument({ uri: "subterra:doc", unresolvable: false }).unresolvable, false);
  assert.equal(normalizeDocument({ uri: "subterra:doc" }).unresolvable, undefined);
});

test("unwrapSoapReturn resolves Axis multiRef responses", () => {
  const xml = `<?xml version="1.0"?>
  <soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/">
    <soapenv:Body>
      <ns:getWorkItemByIdResponse xmlns:ns="urn:test">
        <ns:getWorkItemByIdReturn href="#id0"/>
      </ns:getWorkItemByIdResponse>
      <multiRef id="id0"><id>SWE-1</id><title>Requirement</title><type><id>softwarerequirement</id></type></multiRef>
    </soapenv:Body>
  </soapenv:Envelope>`;
  const value = unwrapSoapReturn(xml, "getWorkItemByIdReturn");
  const item = normalizeWorkItem(value);
  assert.equal(item.id, "SWE-1");
  assert.equal(item.title, "Requirement");
  assert.equal(item.type, "softwarerequirement");
});

test("unwrapSoapReturn exposes SOAP faults as errors", () => {
  const xml = `<Envelope><Body><Fault><faultstring>Authentication failed.</faultstring></Fault></Body></Envelope>`;
  assert.throws(() => unwrapSoapReturn(xml, "result"), /Authentication failed/);
});

test("normalizers retain read-relevant fields", () => {
  const item = normalizeWorkItem({
    id: "SWE-2",
    title: "Compute target",
    status: { id: "approved" },
    previousStatus: { id: "in_review" },
    priority: { id: "80.0" },
    severity: { id: "major" },
    resolution: { id: "done" },
    description: { type: "text/html", content: "<p>Compute target.</p>" },
    author: { id: "author1", name: "需求作者", "@_uri": "subterra:user:author1" },
    assignee: { User: [{ id: "reviewer1", name: "评审员" }] },
    comments: {
      Comment: [{
        id: "comment-1",
        title: "评审意见",
        text: { type: "text/html", content: "<p>请补充边界条件。</p>" },
        created: "2026-08-28T08:00:00Z",
        resolved: "false",
        author: { id: "reviewer1", name: "评审员" },
        tags: { EnumOptionId: [{ id: "review" }] }
      }]
    },
    approvals: { Approval: [{ status: { id: "waiting" }, user: { id: "approver1", name: "批准人" } }] },
    attachments: { Attachment: [{ id: "att-1", fileName: "evidence.pdf", length: "1024" }] },
    linkedWorkItems: { role: { id: "verifies" }, workItemURI: "subterra:data-service:objects:/default/SWE-3" },
    "@_unresolvable": "false"
  });
  assert.equal(item.status, "approved");
  assert.equal(item.description, "<p>Compute target.</p>");
  assert.equal(item.previous_status, "in_review");
  assert.equal(item.priority, "80.0");
  assert.equal(item.author?.name, "需求作者");
  assert.equal(item.assignees[0]?.name, "评审员");
  assert.equal(item.comments[0]?.text, "<p>请补充边界条件。</p>");
  assert.equal(item.comments[0]?.tags[0], "review");
  assert.equal(item.approvals[0]?.status, "waiting");
  assert.equal(item.attachments[0]?.file_name, "evidence.pdf");
  assert.equal(item.attachments[0]?.length, 1024);
  assert.equal(item.linked_work_items[0]?.role, "verifies");
  assert.equal(item.unresolvable, false);

  const document = normalizeDocument({
    id: "Software Requirements",
    title: "Software Requirement Specification&#xFF08;&#x8F6F;&#x4EF6;&#x9700;&#x6C42;&#xFF09;",
    moduleLocation: "Requirements/Software Requirements",
    homePageContent: { type: "text/html", content: "<p>首页</p>" },
    "@_uri": "subterra:data-service:objects:/default/doc"
  });
  assert.equal(document.module_location, "Requirements/Software Requirements");
  assert.equal(document.uri, "subterra:data-service:objects:/default/doc");
  assert.equal(document.title, "Software Requirement Specification（软件需求）");
  assert.equal(document.home_page_content, "<p>首页</p>");
  assert.equal(document.home_page_content_type, "text/html");
});

test("listWorkItemWorkflowActions returns available and unavailable transitions", async () => {
  const requests: string[] = [];
  const responses = [
    new Response('<Envelope><Header><sessionID xmlns="http://ws.polarion.com/session">12345</sessionID></Header><Body><logInResponse/></Body></Envelope>', { status: 200 }),
    new Response('<getWorkItemByIdResponse><getWorkItemByIdReturn uri="subterra:wi"><id>SWE-9</id><status><id>draft</id></status></getWorkItemByIdReturn></getWorkItemByIdResponse>', { status: 200 }),
    new Response('<getAvailableActionsResponse><getAvailableActionsReturn><actionId>1</actionId><actionName>提交评审</actionName><nativeActionId>submit</nativeActionId><targetStatus><id>in_review</id></targetStatus><requiredFeatures><string>description</string></requiredFeatures></getAvailableActionsReturn></getAvailableActionsResponse>', { status: 200 }),
    new Response('<getUnavailableActionsResponse><getUnavailableActionsReturn><actionId>2</actionId><actionName>发布</actionName><targetStatus><id>released</id></targetStatus><unavailabilityMessage>缺少审批</unavailabilityMessage></getUnavailableActionsReturn></getUnavailableActionsResponse>', { status: 200 })
  ];
  const fakeFetch: typeof fetch = async (_input, init) => {
    requests.push(String(init?.body ?? ""));
    const next = responses.shift();
    if (!next) throw new Error("No fake response available.");
    return next;
  };
  const client = new PolarionSoapClient(
    {
      baseUrl: "https://polarion.example/polarion",
      projectId: "PROJECT",
      defaultDocumentLocation: "Design/SWR",
      authMode: "password",
      username: "reader",
      password: "secret",
      timeoutMs: 5000
    },
    fakeFetch
  );

  const result = await client.listWorkItemWorkflowActions("PROJECT", "SWE-9");
  assert.equal(result.current_status, "draft");
  assert.equal(result.available[0]?.native_action_id, "submit");
  assert.equal(result.available[0]?.target_status, "in_review");
  assert.equal(result.available[0]?.required_features[0], "description");
  assert.equal(result.unavailable[0]?.unavailability_message, "缺少审批");
  assert.match(requests[2] ?? "", /<svc:getAvailableActions>/);
  assert.match(requests[3] ?? "", /<svc:getUnavailableActions>/);
});

test("client carries the Polarion SOAP session into read calls", async () => {
  const requests: Array<{ url: string; headers: Headers; body: string }> = [];
  const responses = [
    new Response(
      `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/">
        <soapenv:Header><sessionID xmlns="http://ws.polarion.com/session">12345</sessionID></soapenv:Header>
        <soapenv:Body><logInResponse/></soapenv:Body>
      </soapenv:Envelope>`,
      { status: 200, headers: { "set-cookie": "JSESSIONID=test-session; Path=/; HttpOnly" } }
    ),
    new Response(
      `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/">
        <soapenv:Body><getWorkItemByIdResponse><getWorkItemByIdReturn><id>SWE-9</id><title>Read only</title></getWorkItemByIdReturn></getWorkItemByIdResponse></soapenv:Body>
      </soapenv:Envelope>`,
      { status: 200 }
    )
  ];
  const fakeFetch: typeof fetch = async (input, init) => {
    requests.push({
      url: String(input),
      headers: new Headers(init?.headers),
      body: String(init?.body ?? "")
    });
    const response = responses.shift();
    if (!response) throw new Error("No fake response available.");
    return response;
  };
  const config: PolarionConfig = {
    baseUrl: "https://polarion.example/polarion",
    projectId: "PROJECT",
    defaultDocumentLocation: "Design/SWR",
    authMode: "password",
    username: "reader",
    password: "secret",
    timeoutMs: 5000
  };
  const client = new PolarionSoapClient(config, fakeFetch);
  const item = await client.getWorkItem("PROJECT", "SWE-9");

  assert.equal(item.id, "SWE-9");
  assert.equal(requests.length, 2);
  assert.match(requests[0]?.url ?? "", /SessionWebService$/);
  assert.match(requests[1]?.url ?? "", /TrackerWebService$/);
  assert.match(requests[1]?.body ?? "", /sessionID[^>]*>12345</);
  assert.match(requests[1]?.body ?? "", /<svc:projectId>PROJECT<\/svc:projectId>/);
  assert.match(requests[1]?.headers.get("cookie") ?? "", /JSESSIONID=test-session/);
});

test("queryWorkItemsPage returns the server count and the requested result window", async () => {
  const requests: string[] = [];
  const responses = [
    new Response(
      '<Envelope><Header><sessionID xmlns="http://ws.polarion.com/session">12345</sessionID></Header><Body><logInResponse/></Body></Envelope>',
      { status: 200 }
    ),
    new Response('<Envelope><Body><getWorkItemsCountResponse><getWorkItemsCountReturn>5</getWorkItemsCountReturn></getWorkItemsCountResponse></Body></Envelope>', { status: 200 }),
    new Response('<Envelope><Body><queryWorkItemsLimitedResponse><queryWorkItemsLimitedReturn><id>WI-1</id></queryWorkItemsLimitedReturn><queryWorkItemsLimitedReturn><id>WI-2</id></queryWorkItemsLimitedReturn><queryWorkItemsLimitedReturn><id>WI-3</id></queryWorkItemsLimitedReturn><queryWorkItemsLimitedReturn><id>WI-4</id></queryWorkItemsLimitedReturn></queryWorkItemsLimitedResponse></Body></Envelope>', { status: 200 })
  ];
  const fakeFetch: typeof fetch = async (_input, init) => {
    requests.push(String(init?.body ?? ""));
    const next = responses.shift();
    if (!next) throw new Error("No fake response available.");
    return next;
  };
  const client = new PolarionSoapClient(
    {
      baseUrl: "https://polarion.example/polarion",
      projectId: "PROJECT",
      defaultDocumentLocation: "Design/SWR",
      authMode: "password",
      username: "reader",
      password: "secret",
      timeoutMs: 5000
    },
    fakeFetch
  );

  const page = await client.queryWorkItemsPage("PROJECT", "type:requirement", "id", ["id"], 2, 2);
  assert.equal(page.total, 5);
  assert.deepEqual(page.items.map((item) => item.id), ["WI-3", "WI-4"]);
  assert.match(requests[1] ?? "", /<svc:getWorkItemsCount>/);
  assert.match(requests[2] ?? "", /<svc:resultsLimit>4<\/svc:resultsLimit>/);
});

function soapFault(message: string): Response {
  return new Response(
    `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"><soapenv:Body><soapenv:Fault><faultcode>soapenv:Server.userException</faultcode><faultstring>${message}</faultstring></soapenv:Fault></soapenv:Body></soapenv:Envelope>`,
    { status: 500 }
  );
}

function loginResponse(sessionId: string): Response {
  return new Response(
    `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"><soapenv:Header><sessionID xmlns="http://ws.polarion.com/session">${sessionId}</sessionID></soapenv:Header><soapenv:Body><logInResponse/></soapenv:Body></soapenv:Envelope>`,
    { status: 200, headers: { "set-cookie": `JSESSIONID=cookie-${sessionId}; Path=/; HttpOnly` } }
  );
}

function workItemResponse(id: string): Response {
  return new Response(
    `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"><soapenv:Body><getWorkItemByIdResponse><getWorkItemByIdReturn><id>${id}</id></getWorkItemByIdReturn></getWorkItemByIdResponse></soapenv:Body></soapenv:Envelope>`,
    { status: 200 }
  );
}

function scriptedClient(responses: Response[]): {
  client: PolarionSoapClient;
  requests: Array<{ url: string; headers: Headers; body: string }>;
} {
  const requests: Array<{ url: string; headers: Headers; body: string }> = [];
  const fakeFetch: typeof fetch = async (input, init) => {
    requests.push({ url: String(input), headers: new Headers(init?.headers), body: String(init?.body ?? "") });
    const next = responses.shift();
    if (!next) throw new Error("No fake response available.");
    return next;
  };
  const client = new PolarionSoapClient(
    {
      baseUrl: "https://polarion.example/polarion",
      projectId: "PROJECT",
      defaultDocumentLocation: "Design/SWR",
      authMode: "password",
      username: "reader",
      password: "secret",
      timeoutMs: 5000
    },
    fakeFetch
  );
  return { client, requests };
}

test("client logs in again once when the server has expired the SOAP session", async () => {
  const { client, requests } = scriptedClient([
    loginResponse("first"),
    workItemResponse("SWE-1"),
    soapFault("Not authorized."),
    loginResponse("second"),
    workItemResponse("SWE-2")
  ]);

  assert.equal((await client.getWorkItem("PROJECT", "SWE-1")).id, "SWE-1");
  assert.equal((await client.getWorkItem("PROJECT", "SWE-2")).id, "SWE-2");

  assert.equal(requests.length, 5);
  assert.match(requests[2]?.body ?? "", /sessionID[^>]*>first</);
  assert.match(requests[3]?.url ?? "", /SessionWebService$/);
  assert.match(requests[4]?.body ?? "", /sessionID[^>]*>second</);
  assert.match(requests[4]?.headers.get("cookie") ?? "", /JSESSIONID=cookie-second/);
});

test("client replays an expired-session request only once", async () => {
  const { client, requests } = scriptedClient([
    loginResponse("first"),
    soapFault("Not authorized."),
    loginResponse("second"),
    soapFault("Not authorized.")
  ]);

  await assert.rejects(client.getWorkItem("PROJECT", "SWE-1"), /Not authorized/);
  assert.equal(requests.length, 4);
});

test("client stops logging in after Polarion rejects the credentials", async () => {
  const { client, requests } = scriptedClient([
    loginResponse("first"),
    soapFault("Not authorized."),
    soapFault("com.polarion.core.util.exceptions.AuthenticationFailedException: Invalid user name or password.")
  ]);

  await assert.rejects(client.getWorkItem("PROJECT", "SWE-1"), /AuthenticationFailedException/);
  await assert.rejects(client.getWorkItem("PROJECT", "SWE-1"), /Automatic login is paused/);
  assert.equal(requests.length, 3);
});
