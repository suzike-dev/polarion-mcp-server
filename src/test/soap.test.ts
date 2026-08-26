import assert from "node:assert/strict";
import test from "node:test";
import { escapeXml, normalizeDocument, normalizeWorkItem, PolarionSoapClient, unwrapSoapReturn } from "../soap.js";
import type { PolarionConfig } from "../types.js";

test("escapeXml escapes XML metacharacters", () => {
  assert.equal(escapeXml(`<a x="1">Tom & 'Jerry'</a>`), "&lt;a x=&quot;1&quot;&gt;Tom &amp; &apos;Jerry&apos;&lt;/a&gt;");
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
    description: { type: "text/html", content: "<p>Compute target.</p>" },
    linkedWorkItems: { role: { id: "verifies" }, workItemURI: "subterra:data-service:objects:/default/SWE-3" },
    "@_unresolvable": "false"
  });
  assert.equal(item.status, "approved");
  assert.equal(item.description, "<p>Compute target.</p>");
  assert.equal(item.linked_work_items[0]?.role, "verifies");
  assert.equal(item.unresolvable, false);

  const document = normalizeDocument({
    id: "Software Requirements",
    title: "Software Requirement Specification&#xFF08;&#x8F6F;&#x4EF6;&#x9700;&#x6C42;&#xFF09;",
    moduleLocation: "Requirements/Software Requirements",
    "@_uri": "subterra:data-service:objects:/default/doc"
  });
  assert.equal(document.module_location, "Requirements/Software Requirements");
  assert.equal(document.uri, "subterra:data-service:objects:/default/doc");
  assert.equal(document.title, "Software Requirement Specification（软件需求）");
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
