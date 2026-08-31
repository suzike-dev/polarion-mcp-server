export type CapabilityStatus = "passed" | "failed" | "skipped" | "unsupported";

export interface CapabilityCheck {
  status: CapabilityStatus;
  message: string;
  evidence?: Record<string, unknown> | undefined;
}

interface ProbeClient {
  status(): Promise<{ authenticated?: boolean | undefined; wsdl_reachable?: boolean | undefined }>;
  getProject(projectId: string): Promise<{ id?: string | undefined; uri?: string | undefined }>;
  getDocument(projectId: string, location: string): Promise<{ id?: string | undefined; uri?: string | undefined }>;
  getWorkItem(projectId: string, workItemId: string): Promise<{
    id?: string | undefined; uri?: string | undefined; attachments: Array<{ id?: string | undefined; file_name?: string | undefined; length?: number | undefined }>;
  }>;
  getAttachmentContent(workItemUri: string, attachmentId: string): Promise<Buffer>;
}

export interface ReadCapabilityProbeInput {
  projectId?: string | undefined;
  documentLocation?: string | undefined;
  workItemId?: string | undefined;
  attachmentId?: string | undefined;
  probeAttachmentContent?: boolean | undefined;
  maxAttachmentBytes?: number | undefined;
}

export interface ReadCapabilityChecks {
  wsdl_reachability: CapabilityCheck;
  soap_authentication: CapabilityCheck;
  project_read: CapabilityCheck;
  document_read: CapabilityCheck;
  work_item_read: CapabilityCheck;
  work_item_attachment_download: CapabilityCheck;
  module_attachment_download: CapabilityCheck;
}

function passed(message: string, evidence?: Record<string, unknown>): CapabilityCheck {
  return { status: "passed", message, ...(evidence ? { evidence } : {}) };
}

function failed(error: unknown): CapabilityCheck {
  return { status: "failed", message: error instanceof Error ? error.message : String(error) };
}

const skipped = (message: string): CapabilityCheck => ({ status: "skipped", message });

export async function probeReadCapabilities(client: ProbeClient, input: ReadCapabilityProbeInput) {
  const checks: ReadCapabilityChecks = {
    wsdl_reachability: skipped("尚未执行。"), soap_authentication: skipped("尚未执行。"),
    project_read: skipped("尚未执行。"), document_read: skipped("尚未执行。"),
    work_item_read: skipped("尚未执行。"), work_item_attachment_download: skipped("尚未执行。"),
    module_attachment_download: skipped("尚未执行。")
  };
  try {
    const status = await client.status();
    checks.wsdl_reachability = status.wsdl_reachable === true
      ? passed("Tracker WSDL 可访问。")
      : { status: "failed", message: "Tracker WSDL 不可访问。" };
    checks.soap_authentication = status.authenticated === true
      ? passed("SOAP 会话登录成功。")
      : { status: "failed", message: "SOAP 会话未通过认证。" };
  } catch (error: unknown) {
    checks.wsdl_reachability = failed(error);
    checks.soap_authentication = skipped("连接状态读取失败，未能确认 SOAP 登录。 ");
  }

  if (input.projectId) {
    try {
      const project = await client.getProject(input.projectId);
      checks.project_read = passed("项目读取成功。", { project_id: project.id ?? input.projectId, uri_present: Boolean(project.uri) });
    } catch (error: unknown) { checks.project_read = failed(error); }
  } else checks.project_read = skipped("未提供 project_id。 ");

  if (input.projectId && input.documentLocation) {
    try {
      const document = await client.getDocument(input.projectId, input.documentLocation);
      checks.document_read = passed("LiveDoc 元数据读取成功。", { document_id: document.id ?? "", uri_present: Boolean(document.uri) });
    } catch (error: unknown) { checks.document_read = failed(error); }
  } else checks.document_read = skipped("未同时提供 project_id 与 document_location。 ");

  let workItem: Awaited<ReturnType<ProbeClient["getWorkItem"]>> | undefined;
  if (input.projectId && input.workItemId) {
    try {
      workItem = await client.getWorkItem(input.projectId, input.workItemId);
      checks.work_item_read = passed("工作项读取成功。", { work_item_id: workItem.id ?? input.workItemId, uri_present: Boolean(workItem.uri), attachment_count: workItem.attachments.length });
    } catch (error: unknown) { checks.work_item_read = failed(error); }
  } else checks.work_item_read = skipped("未同时提供 project_id 与 work_item_id。 ");

  if (!input.attachmentId) {
    checks.work_item_attachment_download = skipped("未提供 attachment_id。 ");
  } else if (!input.probeAttachmentContent) {
    checks.work_item_attachment_download = skipped("附件字节探测未显式启用。 ");
  } else if (!workItem?.uri) {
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
        checks.work_item_attachment_download = passed("工作项附件字节读取成功。", { bytes: content.byteLength, declared_bytes: attachment.length ?? null });
      } catch (error: unknown) { checks.work_item_attachment_download = failed(error); }
    }
  }

  checks.module_attachment_download = {
    status: "unsupported",
    message: "当前 Polarion SOAP Tracker 合约不枚举 LiveDoc 模块级 attachment: 图片；需求包会显式报告，并可消费隔离恢复清单。"
  };
  const values = Object.values(checks);
  const overall = values.some((check) => check.status === "failed")
    ? "partial"
    : values.some((check) => check.status === "unsupported") ? "partial" : "passed";
  return { schema_version: "1.0" as const, overall, checks };
}
