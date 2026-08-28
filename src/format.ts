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
  return `Polarion ${operation}失败：${message}`;
}

export function statusMarkdown(status: ConnectionStatus): string {
  return [
    "# Polarion 连接状态",
    "",
    `- 服务器：${status.server}`,
    `- 项目：${status.project_id}`,
    `- WSDL 可访问：${status.wsdl_reachable}`,
    `- WSDL HTTP 状态：${status.wsdl_status}`,
    `- 认证方式：${status.authentication_mode}`,
    `- 已配置凭据：${status.credentials_configured}`,
    `- 认证成功：${status.authenticated}`,
    `- 写入能力可用：${status.writes_enabled}`,
    `- 项目写入白名单：${status.write_project_allowlist.join(", ") || "未配置"}`,
    `- 文档写入白名单：${status.write_document_allowlist.join(", ") || "未配置"}`,
    `- 详情：${status.message}`
  ].join("\n");
}

export function documentMarkdown(document: PolarionDocument): string {
  return [
    `# ${document.title ?? document.id ?? "Polarion 文档"}`,
    "",
    `- ID: ${document.id ?? "unknown"}`,
    `- 类型：${document.type ?? "未知"}`,
    `- 状态：${document.status ?? "未知"}`,
    `- 位置：${document.module_location ?? document.location ?? "未知"}`,
    `- URI：${document.uri ?? "未知"}`,
    `- 更新时间：${document.updated ?? "未知"}`
  ].join("\n");
}

export function workItemMarkdown(item: PolarionWorkItem): string {
  const lines = [
    `# ${item.id ?? "未知 ID"}：${item.title ?? "无标题"}`,
    "",
    `- 类型：${item.type ?? "未知"}`,
    `- 状态：${item.status ?? "未知"}`,
    `- 大纲编号：${item.outline_number ?? "未知"}`,
    `- URI：${item.uri ?? "未知"}`,
    ""
  ];
  if (item.description) lines.push("## 描述", "", item.description, "");
  if (item.linked_work_items.length > 0) {
    lines.push("## 追踪关系", "");
    for (const link of item.linked_work_items) {
      lines.push(`- ${link.role ?? "链接"}：${link.work_item_uri ?? "未知"}${link.suspect ? "（可疑）" : ""}`);
    }
  }
  return lines.join("\n");
}

export function workItemsMarkdown(data: PaginatedWorkItems): string {
  const lines = [
    "# Polarion 工作项",
    "",
    `项目：${data.project_id}`,
    `从偏移量 ${data.offset} 开始显示 ${data.count}/${data.total} 项。`,
    ""
  ];
  for (const item of data.items) {
    lines.push(`## ${item.id ?? "未知 ID"}：${item.title ?? "无标题"}`);
    lines.push(`- 类型：${item.type ?? "未知"}`);
    lines.push(`- 状态：${item.status ?? "未知"}`);
    if (item.outline_number) lines.push(`- 大纲编号：${item.outline_number}`);
    if (item.description) lines.push(`- 描述：${item.description}`);
    lines.push("");
  }
  if (data.has_more) lines.push(`下一页偏移量：${data.next_offset}`);
  return lines.join("\n");
}
