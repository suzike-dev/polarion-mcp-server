import assert from "node:assert/strict";
import test from "node:test";
import { probeReadCapabilities } from "../capabilities.js";

test("capability probe separates SOAP login from project, document and work-item permissions", async () => {
  const client = {
    status: async () => ({ authenticated: true, wsdl_reachable: true }),
    getProject: async () => ({ id: "P1" }),
    getDocument: async () => { throw new Error("Not authorized for document"); },
    getWorkItem: async () => ({ id: "REQ-1", uri: "subterra:wi:REQ-1", attachments: [] }),
    getAttachmentContent: async () => Buffer.from("x")
  };
  const result = await probeReadCapabilities(client, { projectId: "P1", documentLocation: "Design/SWR", workItemId: "REQ-1" });
  assert.equal(result.overall, "partial");
  assert.equal(result.checks.soap_authentication.status, "passed");
  assert.equal(result.checks.project_read.status, "passed");
  assert.equal(result.checks.document_read.status, "failed");
  assert.equal(result.checks.work_item_read.status, "passed");
  assert.equal(result.checks.module_attachment_download.status, "unsupported");
});

test("attachment content probe is explicit, bounded and reports independent authorization", async () => {
  let downloads = 0;
  const client = {
    status: async () => ({ authenticated: true, wsdl_reachable: true }),
    getProject: async () => ({ id: "P1" }),
    getDocument: async () => ({ id: "SWR" }),
    getWorkItem: async () => ({
      id: "REQ-1", uri: "subterra:wi:REQ-1",
      attachments: [{ id: "att-1", file_name: "a.png", length: 10 }]
    }),
    getAttachmentContent: async () => { downloads += 1; throw new Error("Not authorized for attachment"); }
  };
  const skipped = await probeReadCapabilities(client, { projectId: "P1", workItemId: "REQ-1", attachmentId: "att-1" });
  assert.equal(skipped.checks.work_item_attachment_download.status, "skipped");
  assert.equal(downloads, 0);
  const probed = await probeReadCapabilities(client, {
    projectId: "P1", workItemId: "REQ-1", attachmentId: "att-1", probeAttachmentContent: true, maxAttachmentBytes: 100
  });
  assert.equal(probed.checks.work_item_attachment_download.status, "failed");
  assert.equal(downloads, 1);
});
