import assert from "node:assert/strict";
import test from "node:test";
import { diagnoseFailure, inspectWsdl } from "../diagnostics.js";
import { PolarionSoapClient } from "../soap.js";
import { probeReadCapabilities } from "../capabilities.js";

const wsdl = '<wsdl:definitions xmlns:wsdl="http://schemas.xmlsoap.org/wsdl/"><wsdl:portType name="Tracker"><wsdl:operation name="getModuleByLocation"/><wsdl:operation name="queryModules"/></wsdl:portType></wsdl:definitions>';

test("diagnostic classifies actionable failures without confusing empty results with absent projects", () => {
  for (const [message, code] of [
    ["AuthenticationFailed", "authentication"], ["Not authorized", "permission"],
    ["Unknown field moduleURI", "invalid_field"], ["No such operation", "unsupported"],
    ["Client passed undefined keys: [moduleURI]", "invalid_field"],
    ["HTTP 404", "not_found"], ["request timed out", "transient_transport"],
    ["credentials are not configured", "configuration"], ["unrecognized response", "unknown"]
  ]) assert.equal(diagnoseFailure(new Error(message)).code, code);
  assert.equal(diagnoseFailure("Not authorized").retryable_read, false);
});

test("WSDL inventory rejects login pages and entity declarations and does not invent product version or authorization", () => {
  const result = inspectWsdl(wsdl);
  assert.deepEqual(result.operations, ["getModuleByLocation", "queryModules"]);
  assert.equal(result.authorization_verified, false);
  assert.equal(result.product_version, null);
  assert.throws(() => inspectWsdl("<html><body>Login</body></html>"), /not a WSDL/);
  assert.throws(() => inspectWsdl('<!DOCTYPE a [<!ENTITY a "x">]><a/>'), /Invalid WSDL/);
});

test("contract inspection is bounded, reports each service independently, and never sends credentials", async () => {
  let calls = 0;
  const client = new PolarionSoapClient({ baseUrl: "https://polarion.example/polarion", projectId: "", defaultDocumentLocation: "", authMode: "password", password: "dummy-password", timeoutMs: 1000 }, async (url, init) => {
    calls++;
    assert.match(String(url), /\?wsdl$/);
    assert.equal(init?.body, undefined);
    assert.equal(init?.headers, undefined);
    if (calls === 1) return new Response(wsdl);
    if (calls === 2) return new Response("<html>Login</html>");
    return new Response("oversized", { headers: { "content-length": "4000001" } });
  });
  const result = await client.inspectServiceContracts();
  assert.deepEqual(result.checks.map(check => check.status), ["passed", "failed", "failed"]);
  assert.equal(calls, 3);
});

test("direct document read can succeed while enumeration is inconclusive; empty and unresolvable objects are not success", async () => {
  const client = {
    status: async () => ({ authenticated: true, wsdl_reachable: true }),
    getProject: async () => ({}), getDocument: async () => ({ id: "SWR" }),
    getWorkItem: async () => ({ id: "REQ-1", uri: "subterra:wi", unresolvable: true, attachments: [] }),
    getAttachmentContent: async () => Buffer.from("x"), queryDocuments: async () => []
  };
  const report = await probeReadCapabilities(client, { projectId: "P", documentLocation: "Design/SWR", workItemId: "REQ-1", probeDocumentEnumeration: true });
  assert.equal(report.checks.document_read.status, "passed");
  assert.equal(report.checks.document_enumeration.status, "inconclusive");
  assert.equal(report.checks.project_read.status, "inconclusive");
  assert.equal(report.checks.work_item_read.status, "failed");
});

test("attachment probe checks received bytes as well as declared size", async () => {
  const client = {
    status: async () => ({ authenticated: true, wsdl_reachable: true }),
    getProject: async () => ({ id: "P" }), getDocument: async () => ({ id: "SWR" }),
    getWorkItem: async () => ({ id: "REQ-1", uri: "subterra:wi", attachments: [{ id: "a", length: 1 }] }),
    getAttachmentContent: async () => Buffer.alloc(11)
  };
  const report = await probeReadCapabilities(client, { projectId: "P", workItemId: "REQ-1", attachmentId: "a", probeAttachmentContent: true, maxAttachmentBytes: 10 });
  assert.equal(report.checks.work_item_attachment_download.status, "failed");
});
