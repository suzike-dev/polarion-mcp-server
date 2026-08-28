import type {
  ConnectionStatus,
  PaginatedWorkItems,
  PolarionDocument,
  PolarionWorkItem,
  ResponseFormat
} from "./types.js";

export const CHARACTER_LIMIT = 25_000;

export function textResult(data: unknown, markdown: string, format: ResponseFormat): string {
  const text = format === "json" ? JSON.stringify(data, null, 2) : markdown;
  if (text.length <= CHARACTER_LIMIT) return text;
  if (format === "json") {
    return JSON.stringify(
      {
        truncated: true,
        character_limit: CHARACTER_LIMIT,
        message: "The JSON text representation exceeded the limit. Use structuredContent or narrower pagination."
      },
      null,
      2
    );
  }
  return `${text.slice(0, CHARACTER_LIMIT)}\n\n[Response truncated at ${CHARACTER_LIMIT} characters. Narrow the query or use pagination.]`;
}

export function operationErrorText(operation: string, error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return `Polarion ${operation} failed: ${message}`;
}

export function statusMarkdown(status: ConnectionStatus): string {
  return [
    "# Polarion connection status",
    "",
    `- Server: ${status.server}`,
    `- Project: ${status.project_id}`,
    `- WSDL reachable: ${status.wsdl_reachable}`,
    `- WSDL HTTP status: ${status.wsdl_status}`,
    `- Authentication mode: ${status.authentication_mode}`,
    `- Credentials configured: ${status.credentials_configured}`,
    `- Authenticated: ${status.authenticated}`,
    `- Writes enabled: ${status.writes_enabled}`,
    `- Write project allowlist: ${status.write_project_allowlist.join(", ") || "none"}`,
    `- Write document allowlist: ${status.write_document_allowlist.join(", ") || "none"}`,
    `- Detail: ${status.message}`
  ].join("\n");
}

export function documentMarkdown(document: PolarionDocument): string {
  return [
    `# ${document.title ?? document.id ?? "Polarion document"}`,
    "",
    `- ID: ${document.id ?? "unknown"}`,
    `- Type: ${document.type ?? "unknown"}`,
    `- Status: ${document.status ?? "unknown"}`,
    `- Location: ${document.module_location ?? document.location ?? "unknown"}`,
    `- URI: ${document.uri ?? "unknown"}`,
    `- Updated: ${document.updated ?? "unknown"}`
  ].join("\n");
}

export function workItemMarkdown(item: PolarionWorkItem): string {
  const lines = [
    `# ${item.id ?? "Unknown ID"}: ${item.title ?? "Untitled"}`,
    "",
    `- Type: ${item.type ?? "unknown"}`,
    `- Status: ${item.status ?? "unknown"}`,
    `- Outline: ${item.outline_number ?? "unknown"}`,
    `- URI: ${item.uri ?? "unknown"}`,
    ""
  ];
  if (item.description) lines.push("## Description", "", item.description, "");
  if (item.linked_work_items.length > 0) {
    lines.push("## Linked work items", "");
    for (const link of item.linked_work_items) {
      lines.push(`- ${link.role ?? "link"}: ${link.work_item_uri ?? "unknown"}${link.suspect ? " (suspect)" : ""}`);
    }
  }
  return lines.join("\n");
}

export function workItemsMarkdown(data: PaginatedWorkItems): string {
  const lines = [
    "# Polarion work items",
    "",
    `Project: ${data.project_id}`,
    `Showing ${data.count} of ${data.total} items from offset ${data.offset}.`,
    ""
  ];
  for (const item of data.items) {
    lines.push(`## ${item.id ?? "Unknown ID"}: ${item.title ?? "Untitled"}`);
    lines.push(`- Type: ${item.type ?? "unknown"}`);
    lines.push(`- Status: ${item.status ?? "unknown"}`);
    if (item.outline_number) lines.push(`- Outline: ${item.outline_number}`);
    if (item.description) lines.push(`- Description: ${item.description}`);
    lines.push("");
  }
  if (data.has_more) lines.push(`Next offset: ${data.next_offset}`);
  return lines.join("\n");
}
