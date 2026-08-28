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
