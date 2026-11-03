import { diagnoseFailure } from "./diagnostics.js";

export type CapabilityStatus = "passed" | "failed" | "skipped" | "unsupported" | "inconclusive";

export interface CapabilityCheck {
  status: CapabilityStatus;
  message: string;
  evidence?: Record<string, unknown> | undefined;
  diagnostic?: ReturnType<typeof diagnoseFailure> | undefined;
}

interface ProbeClient {
  status(): Promise<{ authenticated?: boolean | undefined; wsdl_reachable?: boolean | undefined; message?: string | undefined }>;
  getProject(projectId: string): Promise<{ id?: string | undefined; uri?: string | undefined }>;
  getDocument(projectId: string, location: string): Promise<{ id?: string | undefined; uri?: string | undefined }>;
  getWorkItem(projectId: string, workItemId: string): Promise<{
    id?: string | undefined; uri?: string | undefined; attachments: Array<{ id?: string | undefined; file_name?: string | undefined; length?: number | undefined }>;
  }>;
  getAttachmentContent(workItemUri: string, attachmentId: string): Promise<Buffer>;
  queryDocuments?(projectId: string, query: string, sort: string, fields: string[], resultsLimit: number): Promise<Array<{ id?: string | undefined; uri?: string | undefined }>>;
}

export interface ReadCapabilityProbeInput {
  projectId?: string | undefined;
  documentLocation?: string | undefined;
  workItemId?: string | undefined;
  attachmentId?: string | undefined;
  probeAttachmentContent?: boolean | undefined;
  maxAttachmentBytes?: number | undefined;
  probeDocumentEnumeration?: boolean | undefined;
}

export interface ReadCapabilityChecks {
  wsdl_reachability: CapabilityCheck;
  soap_authentication: CapabilityCheck;
  project_read: CapabilityCheck;
  document_read: CapabilityCheck;
  work_item_read: CapabilityCheck;
  work_item_attachment_download: CapabilityCheck;
  module_attachment_download: CapabilityCheck;
  document_enumeration: CapabilityCheck;
}

function passed(message: string, evidence?: Record<string, unknown>): CapabilityCheck {
  return { status: "passed", message, ...(evidence ? { evidence } : {}) };
}

function failed(error: unknown): CapabilityCheck {
  return { status: "failed", message: error instanceof Error ? error.message : String(error), diagnostic: diagnoseFailure(error) };
}

function objectCheck(value: { id?: string | undefined; uri?: string | undefined; unresolvable?: boolean | undefined }, label: string, expectedId?: string): CapabilityCheck {
  if (value.unresolvable === true) return failed(new Error(`${label}: unresolvable; object missing or inaccessible.`));
  if (!value.id && !value.uri) return { status: "inconclusive", message: `${label}返回了缺少 ID/URI 的空对象，无法确认读取成功。` };
  if (expectedId && value.id && value.id !== expectedId) return { status: "inconclusive", message: `${label}返回 ID 与请求不一致。` };
  return passed(`${label}读取成功。`, { id: value.id ?? null, uri_present: Boolean(value.uri) });
}

const skipped = (message: string): CapabilityCheck => ({ status: "skipped", message });

export async function probeReadCapabilities(client: ProbeClient, input: ReadCapabilityProbeInput) {
  const checks: ReadCapabilityChecks = {
    wsdl_reachability: skipped("尚未执行。"), soap_authentication: skipped("尚未执行。"),
    project_read: skipped("尚未执行。"), document_read: skipped("尚未执行。"),
    work_item_read: skipped("尚未执行。"), work_item_attachment_download: skipped("尚未执行。"),
    module_attachment_download: skipped("尚未执行。"), document_enumeration: skipped("未启用文档枚举探测。")
  };
  try {
    const status = await client.status();
    checks.wsdl_reachability = status.wsdl_reachable === true
      ? passed("Tracker WSDL 可访问。")
      : failed(new Error(status.message ?? "Tracker WSDL 不可访问。"));
    checks.soap_authentication = status.authenticated === true
      ? passed("SOAP 会话登录成功。")
      : failed(new Error(status.message ?? "SOAP 会话未通过认证。"));
  } catch (error: unknown) {
    checks.wsdl_reachability = failed(error);
    checks.soap_authentication = skipped("连接状态读取失败，未能确认 SOAP 登录。 ");
  }

  if (input.projectId) {
    try {
      const project = await client.getProject(input.projectId);
      checks.project_read = objectCheck(project, "项目", input.projectId);
    } catch (error: unknown) { checks.project_read = failed(error); }
  } else checks.project_read = skipped("未提供 project_id。 ");

  if (input.projectId && input.documentLocation) {
    try {
      const document = await client.getDocument(input.projectId, input.documentLocation);
      checks.document_read = objectCheck(document, "LiveDoc");
    } catch (error: unknown) { checks.document_read = failed(error); }
  } else checks.document_read = skipped("未同时提供 project_id 与 document_location。 ");

  let workItem: Awaited<ReturnType<ProbeClient["getWorkItem"]>> | undefined;
  if (input.projectId && input.workItemId) {
    try {
      workItem = await client.getWorkItem(input.projectId, input.workItemId);
      checks.work_item_read = objectCheck(workItem, "工作项", input.workItemId);
    } catch (error: unknown) { checks.work_item_read = failed(error); }
  } else checks.work_item_read = skipped("未同时提供 project_id 与 work_item_id。 ");

  if (!input.attachmentId) {
    checks.work_item_attachment_download = skipped("未提供 attachment_id。 ");
  } else if (!input.probeAttachmentContent) {
    checks.work_item_attachment_download = skipped("附件字节探测未显式启用。 ");
  } else if (!workItem?.uri || checks.work_item_read.status !== "passed") {
    checks.work_item_attachment_download = skipped("工作项读取失败或未返回 URI，无法探测附件字节。 ");
  } else {
    const attachment = workItem.attachments.find((candidate) => candidate.id === input.attachmentId);
    if (!attachment) {
      checks.work_item_attachment_download = { status: "failed", message: `工作项未列出附件 ${input.attachmentId}。` };
    } else if ((attachment.length ?? 0) > (input.maxAttachmentBytes ?? 10_000_000)) {
      checks.work_item_attachment_download = skipped(`附件声明大小 ${attachment.length} 字节超过探测上限。`);
    } else {
      try {
        const content = await client.getAttachmentContent(workItem.uri, input.attachmentId);
        if (content.byteLength > (input.maxAttachmentBytes ?? 10_000_000)) throw new Error("Attachment actual bytes exceed the probe size limit.");
        if (content.byteLength === 0) throw new Error("Attachment returned empty content.");
        checks.work_item_attachment_download = passed("工作项附件字节读取成功。", { bytes: content.byteLength, declared_bytes: attachment.length ?? null });
      } catch (error: unknown) { checks.work_item_attachment_download = failed(error); }
    }
  }

  if (input.probeDocumentEnumeration && input.projectId && client.queryDocuments) {
    try {
      const documents = await client.queryDocuments(input.projectId, "", "id", ["id", "title"], 20);
      checks.document_enumeration = documents.length === 0
        ? { status: "inconclusive", message: "枚举返回 0 项，不能据此认定项目为空；请交叉检查已知 LiveDoc。", evidence: { returned_count: 0, known_document_read: checks.document_read.status } }
        : { ...passed("最小字段文档枚举成功。"), evidence: { returned_count: documents.length, limit: 20, complete: false, fields: ["id", "title"] } };
    } catch (error: unknown) { checks.document_enumeration = failed(error); }
  }

  checks.module_attachment_download = {
    status: "unsupported",
    message: "SOAP Tracker 合约不枚举 LiveDoc 模块级 attachment: 图片；可用 polarion_recover_module_assets 通过 REST/网页模块下载入口恢复，需求包支持自动恢复及隔离清单。此状态仅表示 SOAP 枚举不支持。"
  };
  const values = Object.values(checks);
  const overall = values.some((check) => check.status === "failed" || check.status === "inconclusive")
    ? "partial"
    : values.some((check) => check.status === "unsupported") ? "partial" : "passed";
  return { schema_version: "1.1" as const, overall, checks };
}
