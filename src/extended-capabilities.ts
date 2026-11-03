import * as z from "zod/v4";
import type { PolarionSoapClient } from "./soap.js";
export const extendedCapabilitiesSchema = z.object({ project_id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/), document_location: z.string().min(1).max(500) }).strict();
export async function probeExtendedCapabilities(client: Pick<PolarionSoapClient, "readAttachmentResource">, input: z.infer<typeof extendedCapabilitiesSchema>) {
  const slash = input.document_location.lastIndexOf("/"); if (slash < 1) throw new Error("Expected space/documentName.");
  const prefix = `/rest/v1/projects/${encodeURIComponent(input.project_id)}/spaces/${encodeURIComponent(input.document_location.slice(0, slash))}/documents/${encodeURIComponent(input.document_location.slice(slash + 1))}`;
  const checks: Record<string, unknown> = {};
  for (const resource of ["attachments", "parts"]) {
    try {
      const result = await client.readAttachmentResource(`${prefix}/${resource}`, 2_000_000);
      let status = result.status === 401 || result.status === 403 ? "authentication_or_permission_required" : result.status === 404 || result.status === 405 || result.status === 501 ? "unavailable_or_not_visible" : "failed";
      let count: number | null = null;
      if (result.status === 200 && /json/i.test(result.contentType)) { const body = JSON.parse(result.data.toString("utf8")); if (Array.isArray(body.data)) { status = "readable"; count = body.data.length; } }
      checks[resource] = { status, http_status: result.status, returned_page_count: count, read_only: true };
    } catch (error) { checks[resource] = { status: "failed", message: error instanceof Error ? error.message : String(error), read_only: true }; }
  }
  return { project_id: input.project_id, document_location: input.document_location, checks,
    module_images: "REST attachment content or authenticated module endpoint; use recovery tool to verify actual bytes",
    document_move: "SOAP moveWorkItemToDocument (default) or explicit REST; requires document edit permission; read probe is not write verification",
    historical_document: "JSON/HTML/Markdown/DOCX via fixed baseline revision",
    historical_attachment_bytes_and_native_pdf: "implemented via server-returned revision-pinned SOAP URIs; module images use revision query with placeholder detection; missing/inaccessible revisions fail without HEAD fallback",
    product_version: "unverified", mutated: false };
}
