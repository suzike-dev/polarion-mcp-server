import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createRequire } from "node:module";
import { createHash, randomUUID } from "node:crypto";
import * as z from "zod/v4";
import { loadLatestBatchManifest, readExportArtifact, writeBatchManifestCheckpoint, writeExportArtifact } from "./artifacts.js";
import { loadConfig } from "./config.js";
import { requireRevisionUri } from "./revisions.js";
import {
  requireWriteConfirmation,
  requireWriteAccess,
  resolveDocumentLocation,
  resolvePolarionContext
} from "./context.js";
import {
  documentMarkdown,
  operationErrorText,
  statusMarkdown,
  textResult,
  workItemMarkdown,
  workItemsMarkdown,
  workflowActionsMarkdown
} from "./format.js";
import { PolarionSoapClient } from "./soap.js";
import type { PaginatedWorkItems, PolarionCustomFieldInput, PolarionExportArtifact, PolarionWorkItem, ResponseFormat } from "./types.js";
import { classifyExportError, createBatchManifest, createBatchPlan, makeDocumentSnapshot, renderSnapshotHtml, stableJson } from "./export.js";
import type { BatchManifest, SnapshotFormat } from "./export.js";
import { buildEvidenceReport, renderEvidenceMarkdown } from "./evidence.js";
import { renderDocumentMarkdown, validateMarkdown } from "./markdown.js";
import type { MarkdownAsset, MarkdownProfile } from "./markdown.js";
import { renderDocumentDocx, validateDocx } from "./docx.js";
import type { DocxAsset } from "./docx.js";
import { createSrsCandidate, DEFAULT_SRS_KEYWORDS, DEFAULT_STAGE_ORDER, detectStage, extractVersion, selectLatestSrs } from "./selection.js";
import type { SrsCandidate } from "./selection.js";
import { isSafeManagedTracePrefix, isSafeTraceUrl, normalizeTraceEntries, reconcileTraceEntries, traceBatchDigest, traceSyncDigest, urlMatchesManagedTracePrefix } from "./trace.js";
import { createTestCaseBatchPlan, renderTestStepsHtml } from "./testcase.js";
import type { TestCaseDraft } from "./testcase.js";
import { buildSimulinkRequirementsPackage, createModuleAssetRecoveryPlan, createSimulinkTraceManifest } from "./simulink-package.js";
import { probeReadCapabilities } from "./capabilities.js";
import { deploymentInfo } from "./deployment.js";
import { buildDocumentContext } from "./document-context.js";
import { manageWorkItemTable } from "./tables.js";
import { ioValidationSchema } from "./io-validation.js";
import { compareSnapshots, parseSnapshotArtifact } from "./snapshot-diff.js";
import { parseKnowledgeManifest, syncKnowledgeSnapshot } from "./knowledge-sync.js";
import { createExportCache, ExportSlicePaused, verifyCompletedArtifacts } from "./export-cache.js";
import type { AttachmentBudget } from "./export-cache.js";
import { acquireBatchExecution, getBatchRuntime, requestBatchCancellation, ExportCancelled } from "./batch-runtime.js";
import { readPageSchema, readWorkItemsPage } from "./read-pages.js";
import { moduleAssetsSchema, recoverModuleAssets } from "./module-assets.js";
import { startExportJob, getExportJobRuntime, cancelExportJob } from "./export-jobs.js";
import { vaultSyncInputSchema, handleVaultSync } from "./vault-sync.js";
import { impactAnalysisInputSchema, handleImpactAnalysis } from "./impact-analysis.js";
import { businessWriteTools, withWriteOperation, inspectWriteOperation } from "./write-journal.js";
import { documentMoveSchema, moveDocumentPart } from "./document-structure.js";
import { tableWorkbookSchema, complexTableSchema, modelInterfaceCheckSchema, exportTableWorkbook, editComplexTable, checkModelInterface } from "./table-tools.js";
import { extendedCapabilitiesSchema, probeExtendedCapabilities } from "./extended-capabilities.js";

const config = loadConfig();
const client = new PolarionSoapClient(config);
const require = createRequire(import.meta.url);
const packageMetadata = require("../package.json") as { version?: unknown };
const serverVersion =
  typeof packageMetadata.version === "string" ? packageMetadata.version : "unknown";

const responseFormatSchema = z
  .enum(["markdown", "json"])
  .default("markdown")
  .describe("响应格式：markdown 供人员阅读，json 供机器处理。");

const readOnlyAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true
} as const;

const localArtifactAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true
} as const;

const createAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: true
} as const;

const updateAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: true
} as const;

const destructiveUpdateAnnotations = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: true
} as const;

const deleteAnnotations = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: true
} as const;

const projectIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/)
  .optional()
  .describe("明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。");

const polarionUrlSchema = z
  .url()
  .max(2000)
  .optional()
  .describe("用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。");

const workItemIdSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/);
const linkRoleSchema = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/)
  .describe("目标 Polarion 项目中已配置的链接角色 ID，例如 verifies。");

const customFieldInputSchema = z.object({
  key: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/),
  value_type: z.enum(["string", "text", "boolean", "integer", "enum", "date"]),
  value: z.union([z.string().max(100_000), z.boolean(), z.number().int()])
}).strict();

const testStepSchema = z.object({
  step: z.number().int().positive(),
  action: z.string().min(1).max(10_000),
  test_data: z.string().max(10_000).optional(),
  expected_result: z.string().min(1).max(10_000)
}).strict();

const artifactTraceSchema = z.object({
  work_item_id: workItemIdSchema, artifact_type: z.enum(["model", "test", "requirement_set"]),
  artifact_uri: z.string().min(1).max(2000), role: z.enum(["implements", "verifies", "references"]),
  model_element: z.string().max(2000).optional(), test_id: z.string().max(500).optional(),
  artifact_sha256: z.string().regex(/^[a-f0-9]{64}$/).optional()
}).strict();

function customFieldDefinitionAccepts(actualType: string | undefined, requestedType: PolarionCustomFieldInput["value_type"]): boolean {
  const actual = (actualType ?? "").toLowerCase();
  const tokens: Record<PolarionCustomFieldInput["value_type"], string[]> = {
    text: ["text"], string: ["string"], boolean: ["boolean"], integer: ["int", "integer"], enum: ["enumoption", "enum"], date: ["date"]
  };
  return Boolean(actual) && tokens[requestedType].some((token) => actual.includes(token));
}

const defaultFields = [
  "id",
  "title",
  "type",
  "status",
  "description",
  "outlineNumber",
  "location",
  "created",
  "updated"
];

const defaultDocumentFields = [
  "id",
  "title",
  "type",
  "status",
  "location",
  "moduleLocation",
  "moduleName",
  "moduleFolder",
  "project",
  "author",
  "created",
  "updated",
  "updatedBy",
  "homePageContent"
];

const documentSnapshotFields = [
  "id", "title", "type", "status", "description", "outlineNumber", "location",
  "created", "updated", "dueDate", "author", "assignee", "priority", "severity", "resolution",
  "approvals", "attachments", "hyperlinks", "linkedWorkItems", "customFields"
];

function defaultExportName(value: string | undefined, extension: string): string {
  const stem = (value?.trim() || "polarion-export")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .replace(/[^\p{L}\p{N}_.() -]+/gu, "_")
    .replace(/\s+/g, " ")
    .slice(0, 180)
    .replace(/[. ]+$/g, "") || "polarion-export";
  const normalizedExtension = extension.replace(/^\./, "");
  if (!normalizedExtension || stem.toLocaleLowerCase().endsWith(`.${normalizedExtension.toLocaleLowerCase()}`)) return stem;
  return `${stem}.${normalizedExtension}`;
}

function inferMimeType(fileName: string): string {
  const extension = fileName.split(".").at(-1)?.toLowerCase();
  return ({
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", svg: "image/svg+xml", webp: "image/webp", bmp: "image/bmp",
    pdf: "application/pdf", json: "application/json", txt: "text/plain", csv: "text/csv", html: "text/html", htm: "text/html",
    doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  } as Record<string, string>)[extension ?? ""] ?? "application/octet-stream";
}

function errorResult(operation: string, error: unknown): { content: [{ type: "text"; text: string }]; isError: true } {
  return {
    content: [{ type: "text", text: operationErrorText(operation, error) }],
    isError: true
  };
}

export function createServer(): McpServer {
  const server = new McpServer({ name: "polarion-mcp-server", version: serverVersion });
  const register = server.registerTool.bind(server);
  server.registerTool = ((name: string, definition: any, handler: any) => {
    if (!businessWriteTools.has(name)) return register(name, definition, handler);
    return register(name, { ...definition, inputSchema: definition.inputSchema.extend({ write_operation_id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/).optional().describe("可选持久化写操作 ID；同 ID 与参数用于防重复，结果未知时要求回读。新业务意图使用新 ID。") }) },
      async (args: any, extra: any) => { try {
        if (args.execute === false) return await handler(args, extra);
        return await withWriteOperation<any>(config.exportRoot!, name, args, async id => {
          const result = await handler(args, extra);
          return { ...result, structuredContent: { ...result.structuredContent, write_operation_id: id },
            content: [...result.content, { type: "text", text: `Write operation ID: ${id}; recovery: polarion_inspect_write_operation.` }] };
        }, config.baseUrl);
      } catch (error) { return errorResult("写操作记录", error); } });
  }) as typeof server.registerTool;
  server.registerTool("polarion_inspect_write_operation", { title: "核对写操作恢复记录",
    description: "当用户遇到字段、评论、附件、流程或表格写入超时、不确定是否生效或需要检查重复请求时使用；读取持久化步骤记录，并在已知项目与工作项 ID 时独立回读，绝不自动重放未知结果。",
    inputSchema: z.object({ write_operation_id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/), read_back: z.boolean().default(true) }).strict(), annotations: readOnlyAnnotations
  }, async ({ write_operation_id, read_back }) => { try { const data = await inspectWriteOperation(config.exportRoot!, write_operation_id, config.baseUrl);
    const actual = read_back && data.target.project_id && data.target.work_item_id ? await client.getWorkItem(data.target.project_id, data.target.work_item_id) : null;
    const result = { ...data, current_work_item: actual, read_back_performed: actual !== null };
    return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
  } catch (error) { return errorResult("写操作核对", error); } });
  server.registerTool("polarion_move_document_part", { title: "移动 LiveDoc 章节及子项",
    description: "当用户要调整 LiveDoc 章节父级或同级位置时使用；先预览完整子树及摘要，默认调用原生 SOAP moveWorkItemToDocument，也可显式选择 REST。执行后独立回读层级、正文、身份和关系；失败不自动换通道重放。",
    inputSchema: documentMoveSchema, annotations: destructiveUpdateAnnotations
  }, async input => { try {
    if (input.execute) requireWriteAccess(config, input.project_id, input.document_location);
    const data = await moveDocumentPart({ exportRoot: config.exportRoot!, client }, input);
    return { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data };
  } catch (error) { return errorResult("文档章节移动", error); } });
  server.registerTool("polarion_export_table_xlsx", { title: "导出可往返编辑的 Excel 表格",
    description: "当用户要在 Excel 中编辑 Polarion I/O 表或合并表并保留可核对的来源时使用；生成原生 XLSX、合并格和隐藏来源清单，之后可预览回导。",
    inputSchema: tableWorkbookSchema, annotations: localArtifactAnnotations
  }, async input => { try { const data = await exportTableWorkbook({ config, client }, input); return { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data }; } catch (error) { return errorResult("Excel 表格导出", error); } });
  server.registerTool("polarion_edit_complex_table", { title: "维护复杂表格或回导 Excel",
    description: "当用户要对含合并格的表格增删行列、合并拆分、编辑富文本或回导 Excel 修改时使用；先校验来源和预览摘要，明确确认后写入并独立回读，保留写前恢复记录。",
    inputSchema: complexTableSchema, annotations: destructiveUpdateAnnotations
  }, async input => { try { const data = await editComplexTable({ config, client }, input); return { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data }; } catch (error) { return errorResult("复杂表格编辑", error); } });
  server.registerTool("polarion_validate_model_interface", { title: "对照模型接口校验 I/O 表",
    description: "当用户要核对需求 I/O 表与显式模型或数据字典接口清单的名称、方向、类型、单位、范围和浮点精度时使用；只采用明确映射及缩放规则，输出差异与精度证据，不修改需求或模型。",
    inputSchema: modelInterfaceCheckSchema, annotations: localArtifactAnnotations
  }, async input => { try { const data = await checkModelInterface({ config, client }, input); return { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data }; } catch (error) { return errorResult("模型接口校验", error); } });
  server.registerTool("polarion_probe_extended_capabilities", { title: "核验 REST 文档能力与版本边界",
    description: "当用户要确认当前实例是否能读取 REST 文档附件和章节，或区分权限限制与未支持的历史版本附件能力时使用；只读探测，不把读取成功当作写权限或历史字节版本证明。",
    inputSchema: extendedCapabilitiesSchema, annotations: readOnlyAnnotations
  }, async input => { try { const data = await probeExtendedCapabilities(client, input); return { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data }; } catch (error) { return errorResult("扩展能力探测", error); } });
  server.registerTool("polarion_sync_vault", { title: "增量同步既有知识库",
    description: "当用户要把更新的需求快照合并到明确指定的 Obsidian vault 并保留人工分析时使用；先预览三方差异和冲突，摘要确认后备份并更新受管文件，支持中断恢复和删除保留。",
    inputSchema: vaultSyncInputSchema, annotations: destructiveUpdateAnnotations }, async input => {
    try { const result = await handleVaultSync({ exportRoot: config.exportRoot! }, input); return { ...result, content: [{ type: "text" as const, text: JSON.stringify(result.structuredContent) }] }; }
    catch (error) { return errorResult("知识库合并", error); }
  });
  server.registerTool("polarion_analyze_requirement_impact", { title: "分析跨文档需求影响与测试证据",
    description: "当用户要沿明确追踪关系分析需求变更的跨文档或跨项目影响，并核对测试结果是否匹配当前需求与工件版本时使用；有界遍历保留路径证据，未确认的项目适用性和过期测试单独标注。",
    inputSchema: impactAnalysisInputSchema, annotations: localArtifactAnnotations }, async input => {
    try { const result = await handleImpactAnalysis({ exportRoot: config.exportRoot! }, input); return { ...result, content: [{ type: "text" as const, text: JSON.stringify(result.structuredContent) }] }; }
    catch (error) { return errorResult("需求影响分析", error); }
  });
  server.registerTool("polarion_cancel_export", {
    title: "取消运行中的导出",
    description: "当用户要停止当前主机上运行的批量导出或后台导出时使用；在文档或附件边界安全暂停，保留已完成文件和恢复检查点，不删除产物。",
    inputSchema: z.object({ run_id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/) }).strict(), annotations: localArtifactAnnotations
  }, async ({ run_id }) => { try { const job = await cancelExportJob(config.exportRoot!, run_id); const data = { ...await requestBatchCancellation(config.exportRoot!, run_id), background_job: job };
    return { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data };
  } catch (error) { return errorResult("导出取消", error); } });
  server.registerTool("polarion_read_work_items_page", {
    title: "按持久化游标读取需求",
    description: "当用户要连续读取大文档或查询结果、避免翻页重复下载，或重启后继续读取时使用；首次保存限定范围快照，后续 cursor 只读本地同一结果，明确报告来源时点和截断。",
    inputSchema: readPageSchema, annotations: localArtifactAnnotations
  }, async input => {
    try { const data = await readWorkItemsPage({ exportRoot: config.exportRoot!, instance: config.baseUrl, client }, input);
      return { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data };
    } catch (error) { return errorResult("游标分页", error); }
  });
  server.registerTool("polarion_recover_module_assets", {
    title: "自动获取 LiveDoc 模块图片",
    description: "当用户需要补齐 LiveDoc 模块级图片、消除需求包缺图或取得准确来源的图片恢复清单时使用；按已保存快照中的引用尝试 REST 和模块下载入口，只读下载、校验文件并保存来源映射，无法读取时明确报告。",
    inputSchema: moduleAssetsSchema, annotations: localArtifactAnnotations
  }, async input => {
    try { const data = await recoverModuleAssets({ exportRoot: config.exportRoot!, instance: config.baseUrl, client }, input);
      return { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data };
    } catch (error) { return errorResult("模块图片恢复", error); }
  });

  server.registerTool(
    "polarion_sync_knowledge_snapshot",
    {
      title: "增量生成知识库节点与版本清单",
      description: "当用户要把完整快照增量整理为可追溯知识节点时使用；未变节点复用，变化生成新版本，源端删除标记保留，已有产物被人工修改时拒绝覆盖。只写隔离导出目录，不写既有 vault。",
      inputSchema: z.object({ snapshot_path: z.string().min(1).max(2000), previous_manifest_path: z.string().min(1).max(2000).optional(),
        response_format: responseFormatSchema }).strict(), annotations: localArtifactAnnotations
    },
    async ({ snapshot_path, previous_manifest_path, response_format }) => {
      try {
        const source = await readExportArtifact(config.exportRoot!, snapshot_path);
        const snapshot = parseSnapshotArtifact(JSON.parse(source.data.toString("utf8")));
        const previous = previous_manifest_path ? parseKnowledgeManifest(JSON.parse((await readExportArtifact(config.exportRoot!, previous_manifest_path)).data.toString("utf8"))) : undefined;
        const result = await syncKnowledgeSnapshot(config.exportRoot!, snapshot, previous);
        const counts = Object.fromEntries([...new Set(result.changes.map(change => change.action))].map(action => [action, result.changes.filter(change => change.action === action).length]));
        const data = { artifact: result.artifact, counts, document_changed: result.document_changed,
          snapshot_sha256: result.manifest.snapshot_sha256, completeness: result.manifest.completeness,
          changes_preview: result.changes.filter(change => !["unchanged", "retained_removed"].includes(change.action)).slice(0, 20),
          next_action: "以本次 artifact.path 作为下次 previous_manifest_path；依据清单的 active/removed_from_source 状态读取节点。" };
        return { content: [{ type: "text", text: textResult(data, JSON.stringify(data, null, 2), response_format as ResponseFormat) }], structuredContent: data };
      } catch (error: unknown) { return errorResult("知识库增量生成", error); }
    }
  );

  server.registerTool(
    "polarion_compare_document_snapshots",
    {
      title: "比较文档版本并提取追踪复核候选",
      description: "当用户要比较两个导出版本、检查增删改和移动、判断哪些已提供的模型或测试追踪需复核时使用；读取隔离目录的完整快照或完整上下文，生成字段及有效正文差异，不访问 Polarion。",
      inputSchema: z.object({
        before_path: z.string().min(1).max(2000), after_path: z.string().min(1).max(2000),
        trace_entries: z.array(artifactTraceSchema).max(2000).default([]),
        output_directory: z.string().min(1).max(500).optional(), response_format: responseFormatSchema
      }).strict(), annotations: localArtifactAnnotations
    },
    async ({ before_path, after_path, trace_entries, output_directory, response_format }) => {
      try {
        const [beforeFile, afterFile] = await Promise.all([readExportArtifact(config.exportRoot!, before_path), readExportArtifact(config.exportRoot!, after_path)]);
        const before = parseSnapshotArtifact(JSON.parse(beforeFile.data.toString("utf8")));
        const after = parseSnapshotArtifact(JSON.parse(afterFile.data.toString("utf8")));
        const report = compareSnapshots(before, after, trace_entries);
        const artifact = await writeExportArtifact({ exportRoot: config.exportRoot!, outputDirectory: output_directory,
          fileName: `snapshot-diff-${report.digest}.json`, data: Buffer.from(stableJson(report)) });
        const data = { artifact, digest: report.digest, counts: report.counts,
          document_changed_fields: report.document_changes.map(change => change.field),
          changed_preview: report.entries.filter(entry => entry.status !== "unchanged").slice(0, 20).map(entry => ({ id: entry.id, status: entry.status, moved: entry.moved })),
          trace_review_candidates: report.impact.trace_review_candidates.length,
          linked_work_item_candidates: report.impact.linked_work_items.length, limitations: report.limitations };
        return { content: [{ type: "text", text: textResult(data, JSON.stringify(data, null, 2), response_format as ResponseFormat) }], structuredContent: data };
      } catch (error: unknown) { return errorResult("版本差异比较", error); }
    }
  );

  server.registerTool(
    "polarion_diagnose",
    {
      title: "诊断 Polarion 部署与实例兼容性",
      description: "当用户不确定运行的是哪个 MCP 版本、出现空项目或权限与接口混淆、需要检查目标实例合约时使用；默认只报告本地构建，include_remote=true 时读取 WSDL 并按显式目标探测业务能力。",
      inputSchema: z.object({
        include_remote: z.boolean().default(false), project_id: projectIdSchema, polarion_url: polarionUrlSchema,
        document_location: z.string().min(1).max(500).optional(), work_item_id: workItemIdSchema.optional(),
        response_format: responseFormatSchema
      }).strict(),
      annotations: readOnlyAnnotations
    },
    async ({ include_remote, project_id, polarion_url, document_location, work_item_id, response_format }) => {
      try {
        // Validate supplied context before any network access; a local-only diagnostic needs no project.
        const context = project_id || polarion_url
          ? resolvePolarionContext(config, { projectId: project_id, polarionUrl: polarion_url }) : undefined;
        const remote = include_remote ? {
          contracts: await client.inspectServiceContracts(),
          reads: await probeReadCapabilities(client, {
            projectId: context?.projectId,
            documentLocation: document_location ?? (polarion_url && context ? resolveDocumentLocation(config, context) : undefined),
            workItemId: work_item_id, probeDocumentEnumeration: Boolean(context)
          })
        } : null;
        const data = { deployment: deploymentInfo(), remote, remote_checked: include_remote };
        return { content: [{ type: "text", text: textResult(data, JSON.stringify(data, null, 2), response_format as ResponseFormat) }], structuredContent: data };
      } catch (error: unknown) { return errorResult("部署与实例诊断", error); }
    }
  );

  server.registerTool(
    "polarion_get_document_context",
    {
      title: "读取完整章节上下文与来源缺口",
      description: "当用户分析某条需求或章节，需要父章节、子需求、相邻章节、段间正文、表格图片和外部引用清单时使用；完整内容写入隔离 JSON 文件，响应只返回有界导航摘要，保留空正文和未解析资源。",
      inputSchema: z.object({
        project_id: projectIdSchema, polarion_url: polarionUrlSchema, location: z.string().min(1).max(500).optional(),
        work_item_id: workItemIdSchema.optional(), max_work_items: z.number().int().min(1).max(5000).default(2000),
        output_directory: z.string().min(1).max(500).optional(), response_format: responseFormatSchema
      }).strict(),
      annotations: localArtifactAnnotations
    },
    async ({ project_id, polarion_url, location, work_item_id, max_work_items, output_directory, response_format }) => {
      try {
        const context = resolvePolarionContext(config, { projectId: project_id, polarionUrl: polarion_url });
        const documentLocation = resolveDocumentLocation(config, context, location);
        const source = await client.getDocumentWorkItems(context.projectId, documentLocation, documentSnapshotFields);
        if (source.items.length > max_work_items) throw new Error("Document exceeds max_work_items; narrow the document scope or explicitly raise the limit.");
        const after = await client.getDocument(context.projectId, documentLocation);
        if (source.document.updated && after.updated && source.document.updated !== after.updated) throw new Error("Document changed while context was read. Retry from a fresh snapshot.");
        const snapshot = makeDocumentSnapshot({ projectId: context.projectId, documentLocation, document: source.document, workItems: source.items });
        const payload = { ...buildDocumentContext(snapshot, work_item_id), consistency: {
          source_revision: "head", atomic_snapshot: false,
          document_timestamp_check: source.document.updated && after.updated ? "unchanged" : "unavailable"
        } };
        const serialized = stableJson(payload);
        const digest = createHash("sha256").update(serialized).digest("hex");
        const artifact = await writeExportArtifact({ exportRoot: config.exportRoot!, outputDirectory: output_directory,
          fileName: `document-context-${digest}.json`, data: Buffer.from(serialized), sourceUri: source.document.uri });
        const data = { artifact, focus_id: payload.focus_id, source: payload.source, consistency: payload.consistency,
          ancestors: payload.ancestors.map(item => ({ id: item.id, title: item.summary })),
          items_preview: payload.items.slice(0, 20).map(item => ({ id: item.id, title: item.summary.slice(0, 200), outline_number: item.outline_number, parent_id: item.parent_id })),
          preview_truncated: payload.items.length > 20, scoped_items: payload.items.length,
          unresolved_images: payload.completeness.unresolved_images.length,
          external_references_not_checked: payload.external_references.length,
          source_empty_items: payload.completeness.source_empty_items.length };
        return { content: [{ type: "text", text: textResult(data, JSON.stringify(data, null, 2), response_format as ResponseFormat) }], structuredContent: data };
      } catch (error: unknown) { return errorResult("章节上下文", error); }
    }
  );

  server.registerTool(
    "polarion_manage_work_item_table",
    {
      title: "读取、校验和维护工作项 I/O 表",
      description: "当用户维护 I/O 表的单元格、增删行列或校验信号/类型/量程/枚举时使用；先 execute=false 预览，再凭摘要确认写入。行列操作按顺序解释坐标，限无合并格的矩形表；io_validation 使用显式列映射和物理值/原始值规则。索引从 0 开始。",
      inputSchema: z.object({
        project_id: projectIdSchema, polarion_url: polarionUrlSchema, work_item_id: workItemIdSchema,
        document_location: z.string().min(1).max(500).optional().describe("可选的所属 LiveDoc 位置；配置文档写入白名单时必须能解析到文档，并独立核验真实归属。"),
        table_index: z.number().int().min(0).max(500).default(0), offset: z.number().int().min(0).max(100000).default(0),
        limit: z.number().int().min(1).max(100).default(50),
        edits: z.array(z.object({ table: z.number().int().min(0).max(500), row: z.number().int().min(0).max(499), column: z.number().int().min(0).max(199), text: z.string().max(10000) }).strict()).max(100).default([]),
        structure: z.array(z.discriminatedUnion("operation", [
          z.object({ operation: z.literal("insert_row"), table: z.number().int().min(0).max(500), index: z.number().int().min(0).max(500), values: z.array(z.string().max(10000)).min(1).max(200), cell_tag: z.enum(["td", "th"]).optional() }).strict(),
          z.object({ operation: z.literal("delete_row"), table: z.number().int().min(0).max(500), index: z.number().int().min(0).max(499) }).strict(),
          z.object({ operation: z.literal("insert_column"), table: z.number().int().min(0).max(500), index: z.number().int().min(0).max(200), values: z.array(z.string().max(10000)).min(1).max(500) }).strict(),
          z.object({ operation: z.literal("delete_column"), table: z.number().int().min(0).max(500), index: z.number().int().min(0).max(199) }).strict()
        ])).max(25).default([]).refine(edits => edits.reduce((sum, edit) => sum + ("values" in edit ? edit.values.join("").length : 0), 0) <= 500000, "Structural cell values exceed 500000 characters."),
        io_validation: ioValidationSchema.optional(),
        execute: z.boolean().default(false), expected_digest: z.string().regex(/^[a-f0-9]{64}$/).optional(),
        confirmation: z.string().max(400).optional(), response_format: responseFormatSchema
      }).strict(), annotations: destructiveUpdateAnnotations
    },
    async ({ project_id, polarion_url, work_item_id, document_location, table_index, offset, limit, edits, structure, io_validation, execute, expected_digest, confirmation, response_format }) => {
      let recovery: PolarionExportArtifact | undefined;
      let journalDirectory: string | undefined;
      try {
        const context = resolvePolarionContext(config, { projectId: project_id, polarionUrl: polarion_url, requireExplicit: execute });
        if (document_location && context.documentLocation && document_location.trim() !== context.documentLocation) throw new Error("document_location does not match the Polarion URL document.");
        // Check the global/project policy before resolving any narrower document scope.
        if (execute) requireWriteAccess({ ...config, writeDocumentLocations: [] }, context.projectId);
        const documentLocation = document_location || context.documentLocation || config.writeDocumentLocations?.length
          ? resolveDocumentLocation(config, context, document_location) : undefined;
        if (execute) requireWriteAccess(config, context.projectId, documentLocation);
        let documentScopeVerified = false;
        const { plan, executed, verified } = await manageWorkItemTable(client, {
          projectId: context.projectId, workItemId: work_item_id, edits, structure, validation: io_validation, tableIndex: table_index, documentLocation, execute, expectedDigest: expected_digest, confirmation,
          verifyScope: documentLocation ? async item => {
            const source = await client.getDocumentWorkItems(context.projectId, documentLocation, ["id"]);
            if (source.document.unresolvable || !source.document.uri || item.module_uri !== source.document.uri || !item.uri ||
                source.items.filter(member => member.id === work_item_id && member.uri === item.uri && !member.unresolvable).length !== 1) {
              throw new Error("Cannot prove work-item ownership in the requested document; references or matching IDs alone do not authorize a table write.");
            }
            documentScopeVerified = true;
          } : undefined,
          beforeWrite: async plan => {
            journalDirectory = `table-writes/${randomUUID()}`;
            recovery = await writeExportArtifact({ exportRoot: config.exportRoot!, outputDirectory: journalDirectory,
              fileName: "prepared.json", data: Buffer.from(stableJson({ schema_version: "1.0", kind: "table_write_recovery",
                project_id: context.projectId, work_item_id, document_location: documentLocation, document_scope_verified: documentScopeVerified, digest: plan.digest, expected_updated: plan.expected_updated,
                before_description: plan.source_description, desired_description: plan.description,
                status: "prepared_not_proof_of_execution" })) });
          }
        });
        const receipt = recovery && journalDirectory ? await writeExportArtifact({ exportRoot: config.exportRoot!, outputDirectory: journalDirectory,
          fileName: "outcome.json", data: Buffer.from(stableJson({ prepared_path: recovery.path, executed, verified, status: verified ? "verified" : "verification_mismatch" })) }) : undefined;
        const selected = plan.tables[table_index];
        const previewArtifact = edits.length || structure.length || io_validation ? await writeExportArtifact({ exportRoot: config.exportRoot!,
          outputDirectory: "table-previews", fileName: `preview-${plan.digest}.json`, data: Buffer.from(stableJson({ schema_version: "1.0", kind: "table_preview", project_id: context.projectId, work_item_id,
            document_location: documentLocation, document_scope_verified: documentScopeVerified,
            digest: plan.digest, confirmation: plan.confirmation, expected_updated: plan.expected_updated,
            changes: plan.changes, structural_changes: plan.structural_changes, validation_before: plan.validation_before, validation_after: plan.validation_after, validation_before_note: plan.validation_before_note,
            before_description: plan.source_description, desired_description: plan.description })) }) : undefined;
        const summarizeCells = (cells: typeof plan.tables[number]["cells"]) => cells.map(cell => ({ row: cell.row, column: cell.column, rowspan: cell.rowspan, colspan: cell.colspan,
          tag: cell.tag, text: cell.text.slice(0, 1000), html: cell.html.slice(0, 1000), truncated: cell.text.length > 1000 || cell.html.length > 1000 }));
        const summarizeValidation = (validation: typeof plan.validation_after) => validation ? { ...validation, issues: validation.issues.slice(0, 50), issues_truncated: validation.issues.length > 50 } : null;
        const data = { project_id: context.projectId, work_item_id, execute, executed, verified,
          digest: plan.digest, confirmation: plan.confirmation, expected_updated: plan.expected_updated, changed: plan.changed,
          document_location: documentLocation, document_scope_verified: documentScopeVerified,
          tables: plan.tables.map(table => ({ index: table.index, rows: table.rows, columns: table.columns, cells: table.cells.length })),
          cells: summarizeCells(selected?.cells.slice(offset, offset + limit) ?? []), cells_scope: "pre_write_snapshot",
          result_tables: plan.result_tables.map(table => ({ index: table.index, rows: table.rows, columns: table.columns, cells: table.cells.length })),
          result_cells_preview: plan.changed ? summarizeCells(plan.result_tables[table_index]?.cells.slice(0, 20) ?? []) : [],
          next_offset: selected && offset + limit < selected.cells.length ? offset + limit : null,
          changes: plan.changes.slice(0, 20).map(change => ({ table: change.table, row: change.row, column: change.column, text: change.text.slice(0, 1000),
            before_text: change.before_text.slice(0, 1000), before_html: change.before_html.slice(0, 1000), after_html: change.after_html.slice(0, 1000) })),
          changes_preview_truncated: plan.changes.length > 20 || plan.changes.some(change => Math.max(change.text.length, change.before_text.length, change.before_html.length, change.after_html.length) > 1000),
          structural_changes: plan.structural_changes.map(change => ({ operation: change.operation, table: change.table, index: change.index,
            before_dimensions: change.before_dimensions, after_dimensions: change.after_dimensions, patch_count: change.patches.length })),
          validation_before: summarizeValidation(plan.validation_before), validation_after: summarizeValidation(plan.validation_after),
          validation_before_note: plan.validation_before_note,
          ready: Boolean(plan.changed && plan.expected_updated && (!plan.validation_after || plan.validation_after.status === "passed")),
          ready_scope: "content_and_timestamp_only", write_policy_checked: execute,
          preview_artifact: previewArtifact,
          concurrency: "best_effort_updated_check_not_atomic_CAS", recovery_artifact: recovery, receipt_artifact: receipt };
        return { content: [{ type: "text", text: textResult(data, JSON.stringify(data, null, 2), response_format as ResponseFormat) }], structuredContent: data };
      } catch (error: unknown) {
        if (recovery) return { ...errorResult("工作项表格", error), structuredContent: {
          outcome: "unknown_or_unrecorded", recovery_artifact: recovery,
          next_action: "写前记录已保存，不能仅凭错误认定写入失败。用 polarion_inspect_table_write 只读核对当前正文，再决定是否重新预览；不要盲目重试。"
        } };
        return errorResult("工作项表格", error);
      }
    }
  );

  server.registerTool(
    "polarion_inspect_table_write",
    {
      title: "只读核对表格写入中断后的实际状态",
      description: "当表格写入超时、响应失败或验证不一致，需要区分当前正文与写前、期望正文的关系时使用；读取写前恢复记录并独立回读工作项，不自动重试或回滚。",
      inputSchema: z.object({ prepared_path: z.string().min(1).max(2000), response_format: responseFormatSchema }).strict(),
      annotations: readOnlyAnnotations
    },
    async ({ prepared_path, response_format }) => {
      try {
        const file = await readExportArtifact(config.exportRoot!, prepared_path, 20_000_000);
        const record = z.object({ schema_version: z.literal("1.0"), kind: z.literal("table_write_recovery"),
          project_id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/), work_item_id: workItemIdSchema,
          before_description: z.string().max(500000), desired_description: z.string().max(2_000_000)
        }).passthrough().parse(JSON.parse(file.data.toString("utf8")));
        const actual = await client.getWorkItem(record.project_id, record.work_item_id);
        if (actual.id !== record.work_item_id || actual.unresolvable) throw new Error("Work item is missing or inaccessible.");
        const content = actual.description ?? "";
        const data = { project_id: record.project_id, work_item_id: record.work_item_id, current_updated: actual.updated ?? null,
          content_state: content === record.desired_description ? "desired_content_present" : content === record.before_description ? "original_content_present" : "diverged",
          mutated: false, automatically_retried: false,
          note: "只证明当前内容与保存记录的关系，不证明由哪次操作写入；任何修正必须基于当前状态重新预览。恢复记录仅保存在隔离本地目录。" };
        return { content: [{ type: "text", text: textResult(data, JSON.stringify(data, null, 2), response_format as ResponseFormat) }], structuredContent: data };
      } catch (error: unknown) { return errorResult("表格写入状态核对", error); }
    }
  );

  server.registerTool(
    "polarion_get_export_run",
    {
      title: "读取批量导出进度与恢复参数",
      description: "当用户要检查导出进度、查看失败文档或在重启后恢复批量导出时使用；仅读取隔离目录的检查点，不访问 Polarion，也不创建目录。running 表示最后记录状态，不证明进程仍存活。",
      inputSchema: z.object({ run_id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/), response_format: responseFormatSchema }).strict(),
      annotations: readOnlyAnnotations
    },
    async ({ run_id, response_format }) => {
      try {
        const manifest = await loadLatestBatchManifest(config.exportRoot!, run_id);
        const runtime = await getBatchRuntime(config.exportRoot!, run_id);
        const backgroundJob = await getExportJobRuntime(config.exportRoot!, run_id);
        const data = manifest ? { found: true, run_id, status: manifest.status, request_digest: manifest.request_digest,
          execution_liveness: runtime.active || backgroundJob.active ? "running_on_host" : "not_running_on_host", runtime, background_job: backgroundJob, plan: manifest.plan,
          artifact_integrity: "not_checked_by_status_query",
          entries: manifest.entries.map(({ artifacts, ...entry }) => entry),
          resume_available: manifest.status !== "completed",
          next_action: "续跑使用原计划、同一 run_id 和 request_digest；可调整分段额度。主机跨进程锁防止重复执行；取消工具在附件边界暂停。" }
          : { found: false, run_id, background_job: backgroundJob, next_action: "尚未生成文档检查点；若后台作业活跃可稍后再查。" };
        return { content: [{ type: "text", text: textResult(data, JSON.stringify(data, null, 2), response_format as ResponseFormat) }], structuredContent: data };
      } catch (error: unknown) { return errorResult("导出运行状态", error); }
    }
  );

  server.registerTool(
    "polarion_status",
    {
      title: "检查 Polarion 连接",
      description:
        "当用户排查 Polarion MCP 连接、WSDL、凭据认证或写入策略，或在首次操作前确认环境可用性时使用；不读取或修改业务工作项。",
      inputSchema: z.object({ response_format: responseFormatSchema }).strict(),
      annotations: readOnlyAnnotations
    },
    async ({ response_format }) => {
      try {
        const status = await client.status();
        return {
          content: [
            {
              type: "text",
              text: textResult(status, statusMarkdown(status), response_format as ResponseFormat)
            }
          ],
          structuredContent: status
        };
      } catch (error: unknown) {
        return errorResult("连接检查", error);
      }
    }
  );

  server.registerTool(
    "polarion_probe_read_capabilities",
    {
      title: "探测 Polarion 业务读取能力",
      description:
        "当用户发现 polarion_status 显示认证成功但项目、LiveDoc、工作项或附件仍读不到，或在导出和 Simulink 导入前要确认真实权限边界时使用；逐项只读探测并区分登录成功与业务操作授权。",
      inputSchema: z.object({
        project_id: projectIdSchema,
        polarion_url: polarionUrlSchema,
        document_location: z.string().min(1).max(500).optional(),
        work_item_id: workItemIdSchema.optional(),
        attachment_id: z.string().min(1).max(500).optional(),
        probe_attachment_content: z.boolean().default(false).describe("显式启用工作项附件字节读取；默认仅检查工作项和附件元数据。"),
        max_attachment_bytes: z.number().int().min(1).max(100_000_000).default(10_000_000),
        response_format: responseFormatSchema
      }).strict(),
      annotations: readOnlyAnnotations
    },
    async ({ project_id, polarion_url, document_location, work_item_id, attachment_id, probe_attachment_content, max_attachment_bytes, response_format }) => {
      try {
        const context = resolvePolarionContext(config, { projectId: project_id, polarionUrl: polarion_url });
        const resolvedLocation = document_location ?? (polarion_url ? resolveDocumentLocation(config, context) : undefined);
        const data = await probeReadCapabilities(client, {
          projectId: context.projectId,
          documentLocation: resolvedLocation,
          workItemId: work_item_id,
          attachmentId: attachment_id,
          probeAttachmentContent: probe_attachment_content,
          maxAttachmentBytes: max_attachment_bytes
        });
        const lines = ["# Polarion 业务读取能力", "", `- 总体：${data.overall}`];
        for (const [name, check] of Object.entries(data.checks)) lines.push(`- ${name}：${check.status} — ${check.message}`);
        return { content: [{ type: "text", text: textResult(data, lines.join("\n"), response_format as ResponseFormat) }], structuredContent: data };
      } catch (error: unknown) {
        return errorResult("业务读取能力探测", error);
      }
    }
  );

  server.registerTool(
    "polarion_get_document",
    {
      title: "读取 Polarion 文档元数据",
      description:
        "当用户提供 LiveDoc、Module 或 Wiki 链接/位置，并要查看文档标题、状态、位置等元数据时使用；若要读取文档内的需求列表，应使用 polarion_list_document_requirements。",
      inputSchema: z
        .object({
          location: z
            .string()
            .min(1)
            .max(500)
            .optional()
            .describe("相对于项目文档根目录的文档位置。"),
          project_id: projectIdSchema,
          polarion_url: polarionUrlSchema,
          response_format: responseFormatSchema
        })
        .strict(),
      annotations: readOnlyAnnotations
    },
    async ({ location, project_id, polarion_url, response_format }) => {
      try {
        const context = resolvePolarionContext(config, {
          projectId: project_id,
          polarionUrl: polarion_url
        });
        const documentLocation = resolveDocumentLocation(config, context, location);
        const document = await client.getDocument(context.projectId, documentLocation);
        return {
          content: [
            {
              type: "text",
              text: textResult(document, documentMarkdown(document), response_format as ResponseFormat)
            }
          ],
          structuredContent: document
        };
      } catch (error: unknown) {
        return errorResult("文档读取", error);
      }
    }
  );

  server.registerTool(
    "polarion_list_accessible_projects",
    {
      title: "列出当前用户可访问的 Polarion 项目",
      description:
        "当用户要盘点当前账号可读取哪些 Polarion 项目、按名称或 ID 筛选候选项目，或在批量需求导出前建立项目范围清单时使用；只读取项目组和项目元数据，不修改 Polarion。",
      inputSchema: z
        .object({
          root_group_uri: z.string().min(1).max(2000).optional(),
          include_inactive: z.boolean().default(false),
          name_include: z.array(z.string().min(1).max(100)).max(50).default([]),
          name_exclude: z.array(z.string().min(1).max(100)).max(50).default([]),
          id_include: z.array(z.string().min(1).max(128)).max(100).default([]),
          id_exclude: z.array(z.string().min(1).max(128)).max(100).default([]),
          limit: z.number().int().min(1).max(2000).default(500),
          response_format: responseFormatSchema
        })
        .strict(),
      annotations: readOnlyAnnotations
    },
    async ({ root_group_uri, include_inactive, name_include, name_exclude, id_include, id_exclude, limit, response_format }) => {
      try {
        const discovered = await client.listAccessibleProjects(root_group_uri);
        const includesName = name_include.map((value) => value.toLocaleLowerCase());
        const excludesName = name_exclude.map((value) => value.toLocaleLowerCase());
        const includedIds = new Set(id_include);
        const excludedIds = new Set(id_exclude);
        const projects = [];
        const skipped: Array<{ project_id?: string | undefined; project_name?: string | undefined; reasons: string[] }> = [];
        for (const project of discovered.projects) {
          const reasons: string[] = [];
          const id = project.id ?? "";
          const name = (project.name ?? "").toLocaleLowerCase();
          if (!include_inactive && project.active === false) reasons.push("inactive");
          if (includedIds.size > 0 && !includedIds.has(id)) reasons.push("id_not_included");
          if (excludedIds.has(id)) reasons.push("id_excluded");
          if (includesName.length > 0 && !includesName.some((token) => name.includes(token))) reasons.push("name_not_included");
          if (excludesName.some((token) => name.includes(token))) reasons.push("name_excluded");
          if (reasons.length > 0) skipped.push({ project_id: project.id, project_name: project.name, reasons });
          else if (projects.length < limit) projects.push(project);
          else skipped.push({ project_id: project.id, project_name: project.name, reasons: ["limit_exceeded"] });
        }
        const data = {
          root_group: discovered.root_group,
          discovered_count: discovered.projects.length,
          returned_count: projects.length,
          projects,
          skipped_projects: skipped
        };
        const markdown = [
          "# Polarion 可访问项目",
          "",
          `发现 ${data.discovered_count} 个项目，返回 ${data.returned_count} 个，跳过 ${skipped.length} 个。`,
          "",
          ...projects.map((project) => `- ${project.id ?? "未知 ID"}：${project.name ?? "未命名"}（${project.active === false ? "停用" : "活动或状态未知"}）`)
        ].join("\n");
        return { content: [{ type: "text", text: textResult(data, markdown, response_format as ResponseFormat) }], structuredContent: data };
      } catch (error: unknown) {
        return errorResult("项目发现", error);
      }
    }
  );

  server.registerTool(
    "polarion_list_project_groups",
    {
      title: "列出 Polarion 项目组层级",
      description:
        "当用户要了解 Polarion 项目树、按项目组限定后续项目发现范围，或核对项目属于哪个产品线/组织层级时使用；递归读取项目组，不读取或修改工作项。",
      inputSchema: z.object({
        root_group_uri: z.string().min(1).max(2000).optional(),
        max_depth: z.number().int().min(0).max(20).default(10),
        limit: z.number().int().min(1).max(2000).default(500),
        response_format: responseFormatSchema
      }).strict(),
      annotations: readOnlyAnnotations
    },
    async ({ root_group_uri, max_depth, limit, response_format }) => {
      try {
        const result = await client.listProjectGroups(root_group_uri, max_depth, limit);
        const data = { ...result, count: result.groups.length };
        const markdown = [
          "# Polarion 项目组",
          "",
          `返回 ${result.groups.length} 个项目组${result.truncated ? "（达到上限，结果已截断）" : ""}。`,
          "",
          ...result.groups.map((group) => `${"  ".repeat(group.depth)}- ${group.name ?? group.location ?? group.uri ?? "未命名"}：${group.project_ids.length} 个直接项目`)
        ].join("\n");
        return { content: [{ type: "text", text: textResult(data, markdown, response_format as ResponseFormat) }], structuredContent: data };
      } catch (error: unknown) {
        return errorResult("项目组读取", error);
      }
    }
  );

  server.registerTool(
    "polarion_get_project_summary",
    {
      title: "读取 Polarion 项目内容摘要",
      description:
        "当用户要判断一个项目是否为空、包含多少 LiveDoc 和文档工作项、最近文档活动时间以及有多少 SRS/SWR 候选时使用；统计结果带范围上限和完整性标记。",
      inputSchema: z.object({
        project_id: projectIdSchema,
        polarion_url: polarionUrlSchema,
        document_limit: z.number().int().min(1).max(500).default(200),
        work_item_count_document_limit: z.number().int().min(0).max(100).default(20),
        srs_keywords: z.array(z.string().min(1).max(100)).min(1).max(30).default([...DEFAULT_SRS_KEYWORDS]),
        response_format: responseFormatSchema
      }).strict(),
      annotations: readOnlyAnnotations
    },
    async ({ project_id, polarion_url, document_limit, work_item_count_document_limit, srs_keywords, response_format }) => {
      try {
        const context = resolvePolarionContext(config, { projectId: project_id, polarionUrl: polarion_url });
        const project = await client.getProject(context.projectId);
        const documents = await client.queryDocuments(context.projectId, "", "updated", defaultDocumentFields, document_limit);
        const documentSummaries = [];
        let totalWorkItems = 0;
        let countedDocuments = 0;
        let srsCandidateCount = 0;
        for (const document of documents) {
          let workItemCount: number | undefined;
          if (countedDocuments < work_item_count_document_limit && document.uri) {
            workItemCount = await client.countDocumentWorkItems(document.uri);
            countedDocuments += 1;
            totalWorkItems += workItemCount;
          }
          const candidate = createSrsCandidate({
            projectId: context.projectId,
            projectName: project.name,
            document,
            workItemCount: workItemCount ?? 0,
            keywords: srs_keywords,
            stageOrder: DEFAULT_STAGE_ORDER,
            vehicleRules: []
          });
          if (candidate) srsCandidateCount += 1;
          documentSummaries.push({
            location: document.module_location ?? document.location,
            title: document.title,
            status: document.status,
            updated: document.updated,
            uri: document.uri,
            work_item_count: workItemCount,
            work_item_count_status: workItemCount === undefined ? "not_counted_due_to_limit" : "counted",
            srs_candidate: Boolean(candidate)
          });
        }
        const latestDocumentUpdated = documents.map((document) => document.updated).filter((value): value is string => Boolean(value)).sort().at(-1);
        const documentsWithUri = documents.filter((document) => Boolean(document.uri)).length;
        const contentCountComplete = countedDocuments === documentsWithUri && documents.length < document_limit;
        const substantiveContent = totalWorkItems > 0 ? true : contentCountComplete ? false : undefined;
        const data = {
          project,
          module_count: documents.length,
          module_count_may_be_truncated: documents.length === document_limit,
          counted_document_count: countedDocuments,
          work_item_count_for_counted_documents: totalWorkItems,
          work_item_count_complete: contentCountComplete,
          latest_document_updated: latestDocumentUpdated,
          recent_activity_source: "latest_document_updated",
          srs_candidate_count: srsCandidateCount,
          substantive_content: substantiveContent,
          substantive_content_status: totalWorkItems > 0
            ? "confirmed"
            : contentCountComplete
              ? "not_found_in_complete_scan"
              : "unknown_due_to_count_limit",
          documents: documentSummaries
        };
        const markdown = `# ${project.name ?? context.projectId} 项目摘要\n\n- LiveDoc：${documents.length}${data.module_count_may_be_truncated ? "+" : ""}\n- 已统计文档：${countedDocuments}\n- 已统计工作项：${totalWorkItems}\n- SRS/SWR 候选：${srsCandidateCount}\n- 最近文档更新时间：${latestDocumentUpdated ?? "未知"}\n- 内容统计完整：${data.work_item_count_complete}`;
        return { content: [{ type: "text", text: textResult(data, markdown, response_format as ResponseFormat) }], structuredContent: data };
      } catch (error: unknown) {
        return errorResult("项目内容摘要读取", error);
      }
    }
  );

  server.registerTool(
    "polarion_find_srs_documents",
    {
      title: "发现 Polarion SRS/SWR 候选文档",
      description:
        "当用户要在一个或多个明确项目中自动查找 SRS、SWR、软件需求或需求规格 LiveDoc，并取得阶段、车型、条目数量和淘汰证据时使用；返回全部合格候选，不会直接替用户选唯一文档。",
      inputSchema: z.object({
        project_ids: z.array(z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/)).min(1).max(50),
        keywords: z.array(z.string().min(1).max(100)).min(1).max(30).default([...DEFAULT_SRS_KEYWORDS]),
        stage_order: z.array(z.string().min(1).max(20)).min(1).max(30).default([...DEFAULT_STAGE_ORDER]),
        vehicle_rules: z.array(z.object({
          vehicle: z.string().min(1).max(100),
          patterns: z.array(z.string().min(1).max(100)).min(1).max(20)
        }).strict()).max(100).default([]),
        min_work_items: z.number().int().min(0).max(100_000).default(20),
        document_limit_per_project: z.number().int().min(1).max(500).default(200),
        candidate_limit_per_project: z.number().int().min(1).max(100).default(50),
        throttle_ms: z.number().int().min(0).max(2000).default(0),
        include_skipped_documents: z.boolean().default(true),
        response_format: responseFormatSchema
      }).strict(),
      annotations: readOnlyAnnotations
    },
    async ({ project_ids, keywords, stage_order, vehicle_rules, min_work_items, document_limit_per_project, candidate_limit_per_project, throttle_ms, include_skipped_documents, response_format }) => {
      try {
        const candidates: SrsCandidate[] = [];
        const skippedDocuments: Array<{ project_id: string; document_location?: string | undefined; title?: string | undefined; reason: string }> = [];
        const errors: Array<{ project_id: string; code: string; message: string }> = [];
        const projectSummaries = [];
        for (const projectId of [...new Set(project_ids)].sort()) {
          try {
            const project = await client.getProject(projectId);
            const documents = await client.queryDocuments(projectId, "", "updated", defaultDocumentFields, document_limit_per_project);
            let projectCandidateCount = 0;
            let evaluatedCandidateCount = 0;
            for (const document of documents) {
              const preliminary = createSrsCandidate({
                projectId,
                projectName: project.name,
                document,
                workItemCount: 0,
                keywords,
                stageOrder: stage_order,
                vehicleRules: vehicle_rules
              });
              const location = document.module_location ?? document.location;
              if (!preliminary) {
                if (include_skipped_documents) skippedDocuments.push({ project_id: projectId, document_location: location, title: document.title, reason: location ? "keyword_not_matched" : "missing_document_location" });
                continue;
              }
              if (!document.uri) {
                skippedDocuments.push({ project_id: projectId, document_location: location, title: document.title, reason: "missing_module_uri" });
                continue;
              }
              if (evaluatedCandidateCount >= candidate_limit_per_project) {
                skippedDocuments.push({ project_id: projectId, document_location: location, title: document.title, reason: "candidate_limit_exceeded" });
                continue;
              }
              evaluatedCandidateCount += 1;
              const workItemCount = await client.countDocumentWorkItems(document.uri);
              if (throttle_ms > 0) await new Promise((resolveDelay) => setTimeout(resolveDelay, throttle_ms));
              if (workItemCount < min_work_items) {
                skippedDocuments.push({ project_id: projectId, document_location: location, title: document.title, reason: `below_min_work_items:${workItemCount}<${min_work_items}` });
                continue;
              }
              const candidate = createSrsCandidate({
                projectId,
                projectName: project.name,
                document,
                workItemCount,
                keywords,
                stageOrder: stage_order,
                vehicleRules: vehicle_rules
              })!;
              candidates.push(candidate);
              projectCandidateCount += 1;
            }
            projectSummaries.push({ project_id: projectId, project_name: project.name, document_count: documents.length, document_count_may_be_truncated: documents.length === document_limit_per_project, evaluated_candidate_count: evaluatedCandidateCount, candidate_count: projectCandidateCount });
          } catch (error: unknown) {
            errors.push({ project_id: projectId, code: classifyExportError(error), message: (error instanceof Error ? error.message : String(error)).slice(0, 1000) });
          }
        }
        const data = {
          source_revision: "head",
          baseline_revision: null,
          baseline_note: "本工具当前明确读取 head；如需 baseline 文档，应先固定 baseline revision，不能把 head 结果标成基线结果。",
          policy: { keywords, stage_order, min_work_items, vehicle_rules },
          project_summaries: projectSummaries,
          candidate_count: candidates.length,
          candidates,
          skipped_documents: skippedDocuments,
          errors
        };
        const markdown = `# SRS/SWR 候选文档\n\n- 项目：${projectSummaries.length}\n- 合格候选：${candidates.length}\n- 跳过文档：${skippedDocuments.length}\n- 项目错误：${errors.length}\n- 版本来源：head\n\n${candidates.map((candidate) => `- ${candidate.project_id}/${candidate.document_location}：${candidate.title ?? "无标题"}；阶段 ${candidate.stage ?? "未识别"}；车型 ${candidate.vehicle}；${candidate.work_item_count} 条`).join("\n")}`;
        return { content: [{ type: "text", text: textResult(data, markdown, response_format as ResponseFormat) }], structuredContent: data };
      } catch (error: unknown) {
        return errorResult("SRS/SWR 候选发现", error);
      }
    }
  );

  const srsCandidateSchema = z.object({
    project_id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/),
    project_name: z.string().max(500).optional(),
    document_location: z.string().min(1).max(500),
    title: z.string().max(1000).optional(),
    type: z.string().max(100).optional(),
    status: z.string().max(100).optional(),
    updated: z.string().max(100).optional(),
    module_uri: z.string().max(2000).optional(),
    work_item_count: z.number().int().min(0).max(1_000_000),
    matched_keywords: z.array(z.string().max(100)).max(30).default([]),
    stage: z.string().max(20).optional(),
    stage_rank: z.number().int().min(0).max(100).optional(),
    vehicle: z.string().min(1).max(100),
    version: z.array(z.number().int().min(0)).max(4).optional(),
    source_revision: z.literal("head").default("head")
  }).strict();

  server.registerTool(
    "polarion_select_latest_srs",
    {
      title: "按车型选择最新阶段 SRS",
      description:
        "当用户已有 SRS/SWR 候选清单，并要按车型分别依据阶段、状态、版本、更新时间和条目数量选择最优文档，同时查看每个落选理由时使用；本工具只做确定性选择，不访问或修改 Polarion。",
      inputSchema: z.object({
        candidates: z.array(srsCandidateSchema).min(1).max(1000),
        stage_order: z.array(z.string().min(1).max(20)).min(1).max(30).default([...DEFAULT_STAGE_ORDER]),
        preferred_statuses: z.array(z.string().min(1).max(100)).min(1).max(20).default(["released", "approved", "final"]),
        response_format: responseFormatSchema
      }).strict(),
      annotations: readOnlyAnnotations
    },
    async ({ candidates, stage_order, preferred_statuses, response_format }) => {
      try {
        const normalizedCandidates: SrsCandidate[] = candidates.map((candidate) => {
          const detected = detectStage(`${candidate.title ?? ""} ${candidate.document_location} ${candidate.stage ?? ""}`, stage_order);
          const explicitStageIndex = candidate.stage
            ? stage_order.findIndex((stage) => stage.toLowerCase() === candidate.stage!.toLowerCase())
            : -1;
          return {
            ...candidate,
            stage: candidate.stage ?? detected.stage,
            stage_rank: candidate.stage ? (explicitStageIndex >= 0 ? explicitStageIndex : stage_order.length) : detected.rank,
            version: candidate.version ?? extractVersion(`${candidate.title ?? ""} ${candidate.document_location}`),
            source_revision: "head"
          };
        });
        const selection = selectLatestSrs({ candidates: normalizedCandidates, preferredStatuses: preferred_statuses });
        const data = {
          source_revision: "head",
          policy: { stage_order, preferred_statuses, tie_breakers: ["stage", "status", "version", "updated", "work_item_count", "stable_key"] },
          vehicle_count: selection.selected.length,
          ...selection
        };
        const markdown = `# 最新阶段 SRS 选择结果\n\n${selection.selected.map((entry) => `- ${entry.vehicle}：${entry.candidate.project_id}/${entry.candidate.document_location}\n  - ${entry.reason}`).join("\n")}\n\n落选候选：${selection.rejected.length} 个。`;
        return { content: [{ type: "text", text: textResult(data, markdown, response_format as ResponseFormat) }], structuredContent: data };
      } catch (error: unknown) {
        return errorResult("最新阶段 SRS 选择", error);
      }
    }
  );

  const documentQuerySchema = z
    .object({
      query: z.string().max(1000).default(""),
      sort: z.string().min(1).max(100).default("updated"),
      limit: z.number().int().min(1).max(500).default(100),
      project_id: projectIdSchema,
      polarion_url: polarionUrlSchema,
      response_format: responseFormatSchema
    })
    .strict();

  const queryDocuments = async (input: {
    query: string;
    sort: string;
    limit: number;
    project_id?: string | undefined;
    polarion_url?: string | undefined;
    response_format: "markdown" | "json";
  }, operation: string) => {
    try {
      const context = resolvePolarionContext(config, { projectId: input.project_id, polarionUrl: input.polarion_url });
      const documents = await client.queryDocuments(context.projectId, input.query, input.sort, defaultDocumentFields, input.limit);
      const data = { project_id: context.projectId, query: input.query, count: documents.length, limit: input.limit, documents };
      const markdown = [
        `# ${context.projectId} Polarion 文档`,
        "",
        `返回 ${documents.length} 个 LiveDoc/Module。`,
        "",
        ...documents.map((document) => `- ${document.module_location ?? document.location ?? document.id ?? "未知位置"}：${document.title ?? "无标题"}（${document.status ?? "状态未知"}）`)
      ].join("\n");
      return { content: [{ type: "text" as const, text: textResult(data, markdown, input.response_format) }], structuredContent: data };
    } catch (error: unknown) {
      return errorResult(operation, error);
    }
  };

  const exportDocumentSnapshot = async (input: {
    projectId: string;
    documentLocation: string;
    outputDirectory?: string | undefined;
    formats: SnapshotFormat[];
    includeAttachments: boolean;
    maxWorkItems: number;
    maxAttachments: number;
    maxAttachmentBytes: number;
    markdownProfile?: MarkdownProfile | undefined;
    baselineRevision?: string | undefined;
    maxBaselineProjectWorkItems?: number | undefined;
    attachmentBudget?: AttachmentBudget | undefined;
    onSnapshot?: ((snapshot: ReturnType<typeof makeDocumentSnapshot>) => Promise<void>) | undefined;
    checkCancelled?: (() => void) | undefined;
    onAttachmentProgress?: ((progress: NonNullable<BatchManifest["entries"][number]["attachment_progress"]>) => Promise<void>) | undefined;
  }) => {
    const result = input.baselineRevision
      ? await client.getDocumentWorkItemsInBaseline(
          input.projectId, input.documentLocation, input.baselineRevision,
          defaultDocumentFields, documentSnapshotFields, input.maxBaselineProjectWorkItems ?? 5000
        )
      : await client.getDocumentWorkItems(input.projectId, input.documentLocation, documentSnapshotFields);
    if (result.items.length > input.maxWorkItems) {
      throw new Error(`文档工作项数量 ${result.items.length} 超过上限 ${input.maxWorkItems}。`);
    }
    const snapshot = makeDocumentSnapshot({
      projectId: input.projectId,
      documentLocation: input.documentLocation,
      document: result.document,
      workItems: result.items,
      baselineRevision: input.baselineRevision
    });
    if (input.baselineRevision) {
      requireRevisionUri(result.document.uri, input.baselineRevision);
      for (const item of result.items) requireRevisionUri(item.uri, input.baselineRevision);
    }
    const cache = await createExportCache({ exportRoot: config.exportRoot!, outputDirectory: input.outputDirectory,
      instance: config.baseUrl, snapshot });
    await input.onSnapshot?.(snapshot);
    input.checkCancelled?.();
    const stem = defaultExportName(result.document.title ?? result.document.id ?? "polarion-document", "").replace(/\.$/, "");
    const artifacts = [];
    if (input.formats.includes("json")) {
      artifacts.push(await writeExportArtifact({
        exportRoot: config.exportRoot!,
        outputDirectory: input.outputDirectory,
        fileName: defaultExportName(stem, "json"),
        data: Buffer.from(stableJson(snapshot), "utf8"),
        sourceUri: result.document.uri
      }));
    }
    if (input.formats.includes("pdf")) {
      if (!result.document.uri) throw new Error(`文档 '${input.documentLocation}' 未返回 URI，无法导出 PDF。`);
      const pdf = await cache.step({ key: { format: "pdf", revision: 1 }, fileName: defaultExportName(stem, "pdf"),
        sourceUri: result.document.uri, maxBytes: 100_000_000, generate: async () => {
          const content = await client.exportDocumentToPdf(result.document.uri!, {
            paperSize: "A4", orientation: "portrait", fitToPageWidth: true, generateBookmarks: true, includeHeaderFooter: true
          });
          if (content.subarray(0, 5).toString("ascii") !== "%PDF-") throw new Error("Polarion 返回内容不是有效的 PDF 文件头。");
          return content;
        } });
      artifacts.push(pdf.artifact);
    }

    const attachmentArtifacts: Array<PolarionExportArtifact & MarkdownAsset> = [];
    const docxAssets: DocxAsset[] = [];
    const skippedAttachments: Array<{ work_item_id?: string | undefined; attachment_id?: string | undefined; reason: string }> = [];
    let attachmentBytes = 0;
    let attachmentsDownloaded = 0, attachmentsReused = 0;
    if (input.includeAttachments) {
      if (snapshot.counts.attachments > input.maxAttachments) {
        throw new Error(`附件数量 ${snapshot.counts.attachments} 超过上限 ${input.maxAttachments}。`);
      }
      const declaredBytes = result.items.reduce((sum, item) => sum + item.attachments.reduce((child, attachment) => child + (attachment.length ?? 0), 0), 0);
      if (declaredBytes > input.maxAttachmentBytes) {
        throw new Error(`附件元数据总容量 ${declaredBytes} 字节超过上限 ${input.maxAttachmentBytes} 字节。`);
      }
      for (const item of result.items) {
        for (const attachment of item.attachments) {
          input.checkCancelled?.();
          if (!item.uri || !item.id || !attachment.id) {
            skippedAttachments.push({ work_item_id: item.id, attachment_id: attachment.id, reason: "missing_source_identifier" });
            continue;
          }
          const attachmentStem = `${defaultExportName(attachment.id, "")}-${defaultExportName(attachment.file_name ?? attachment.title ?? "attachment", attachment.file_name ? "" : "bin")}`;
          const attachmentFileName = defaultExportName(attachmentStem, "");
          const relativePath = `assets/${defaultExportName(item.id, "")}/${attachmentFileName}`;
          const cached = await cache.step({ key: { kind: "attachment", work_item_uri: item.uri, attachment_id: attachment.id },
            subdirectory: `assets/${defaultExportName(item.id, "")}`, fileName: attachmentFileName,
            sourceUri: attachment.uri ?? item.uri, maxBytes: input.maxAttachmentBytes - attachmentBytes,
            beforeGenerate: () => {
              if (input.attachmentBudget) {
                if (input.attachmentBudget.attempted >= input.attachmentBudget.limit) throw new ExportSlicePaused();
                input.attachmentBudget.attempted++;
              }
            }, generate: () => client.getAttachmentContent(item.uri!, attachment.id!) });
          const { artifact, data: content } = cached;
          attachmentBytes += content.byteLength;
          if (cached.cache_hit) { attachmentsReused++; if (input.attachmentBudget) input.attachmentBudget.reused++; }
          else { attachmentsDownloaded++; if (input.attachmentBudget) input.attachmentBudget.downloaded++; }
          const mapped = Object.assign(artifact, {
            work_item_id: item.id,
            attachment_id: attachment.id,
            original_file_name: attachment.file_name ?? attachment.title ?? attachment.id,
            mime_type: inferMimeType(attachment.file_name ?? attachment.title ?? attachment.id),
            relative_path: relativePath
          });
          attachmentArtifacts.push(mapped);
          if (input.formats.includes("docx")) docxAssets.push({ ...mapped, data: content });
          await input.onAttachmentProgress?.({ processed: attachmentArtifacts.length, total: snapshot.counts.attachments,
            bytes: attachmentBytes, downloaded_this_attempt: attachmentsDownloaded, reused_this_attempt: attachmentsReused });
        }
      }
    }
    let assetManifestArtifact;
    if (input.includeAttachments) {
      assetManifestArtifact = await writeExportArtifact({
        exportRoot: config.exportRoot!,
        outputDirectory: input.outputDirectory,
        fileName: defaultExportName(`${stem}-assets-manifest`, "json"),
        data: Buffer.from(stableJson({ schema_version: "1.0", source: snapshot.source, count: attachmentArtifacts.length,
          assets: attachmentArtifacts.map(({ reused, ...asset }) => asset) }), "utf8"),
        sourceUri: result.document.uri
      });
      artifacts.push(assetManifestArtifact);
    }
    if (input.formats.includes("html")) {
      artifacts.push(await writeExportArtifact({
        exportRoot: config.exportRoot!,
        outputDirectory: input.outputDirectory,
        fileName: defaultExportName(stem, "html"),
        data: Buffer.from(renderSnapshotHtml(snapshot, attachmentArtifacts), "utf8"),
        sourceUri: result.document.uri
      }));
    }
    let docxValidation;
    if (input.formats.includes("docx")) {
      const docx = await cache.step({ key: { format: "docx", revision: 1, asset_hashes: docxAssets.map(asset => asset.sha256) },
        fileName: defaultExportName(stem, "docx"), sourceUri: result.document.uri, maxBytes: 100_000_000,
        generate: () => renderDocumentDocx(snapshot, docxAssets) });
      docxValidation = validateDocx(docx.data);
      if (!docxValidation.valid) throw new Error(`生成的 DOCX 未通过 Open XML 校验：${docxValidation.errors.join("、")}`);
      artifacts.push(docx.artifact);
    }
    let markdownQuality;
    if (input.formats.includes("markdown")) {
      const markdown = renderDocumentMarkdown(snapshot, {
        profile: input.markdownProfile ?? "obsidian_swrs_wiki",
        assets: attachmentArtifacts
      });
      markdownQuality = validateMarkdown(markdown, {
        expectedWorkItemIds: snapshot.work_items.map((item) => item.id).filter((id): id is string => Boolean(id)),
        availableAssetPaths: attachmentArtifacts.map((artifact) => artifact.relative_path),
        requireFrontmatter: true
      });
      artifacts.push(await writeExportArtifact({
        exportRoot: config.exportRoot!,
        outputDirectory: input.outputDirectory,
        fileName: defaultExportName(stem, "md"),
        data: Buffer.from(markdown, "utf8"),
        sourceUri: result.document.uri
      }));
    }
    return {
      project_id: input.projectId,
      document_location: input.documentLocation,
      document: result.document,
      snapshot,
      counts: snapshot.counts,
      artifacts,
      attachment_artifacts: attachmentArtifacts,
      asset_manifest_artifact: assetManifestArtifact,
      attachment_bytes: attachmentBytes,
      attachment_transfer: { downloaded: attachmentsDownloaded, reused: attachmentsReused, source_snapshot_sha256: cache.source_digest,
        freshness: input.baselineRevision ? "fixed_repository_revision_and_local_sha256" : "matching_source_metadata_and_local_sha256_not_atomic_HEAD" },
      skipped_attachments: skippedAttachments,
      markdown_quality: markdownQuality,
      docx_validation: docxValidation,
      source_revision: input.baselineRevision ? "baseline" : "head",
      baseline_revision: input.baselineRevision,
      ...(input.baselineRevision && "scanned_project_work_items" in result ? { scanned_project_work_items: result.scanned_project_work_items } : {})
    };
  };

  const generateEvidenceArtifacts = async (input: {
    artifactPaths: string[];
    outputDirectory?: string | undefined;
    fileStem?: string | undefined;
    projectId?: string | undefined;
    documentLocation?: string | undefined;
    quality?: ReturnType<typeof validateMarkdown> | undefined;
  }) => {
    const sourceArtifacts = [];
    for (const path of [...new Set(input.artifactPaths)].sort()) {
      const artifact = await readExportArtifact(config.exportRoot!, path, 1_000_000_000);
      sourceArtifacts.push({ path: artifact.path, bytes: artifact.data, updated_at: artifact.updated_at });
    }
    let quality = input.quality;
    if (!quality) {
      let markdownText: string | undefined;
      let expectedIds: string[] = [];
      let availableAssets: string[] = [];
      for (const artifact of sourceArtifacts) {
        if (/\.md$/i.test(artifact.path) && !/evidence-report\.md$/i.test(artifact.path)) markdownText ??= Buffer.from(artifact.bytes).toString("utf8");
        if (!/\.json$/i.test(artifact.path)) continue;
        try {
          const parsed: unknown = JSON.parse(Buffer.from(artifact.bytes).toString("utf8"));
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) continue;
          const record = parsed as { work_items?: unknown; assets?: unknown };
          if (Array.isArray(record.work_items)) expectedIds = record.work_items.map((item) => item && typeof item === "object" ? (item as { id?: unknown }).id : undefined).filter((id): id is string => typeof id === "string");
          if (Array.isArray(record.assets)) availableAssets = record.assets.map((asset) => asset && typeof asset === "object" ? (asset as { relative_path?: unknown }).relative_path : undefined).filter((path): path is string => typeof path === "string");
        } catch {}
      }
      if (markdownText) quality = validateMarkdown(markdownText, { expectedWorkItemIds: expectedIds, availableAssetPaths: availableAssets, requireFrontmatter: true });
    }
    const generatedAt = sourceArtifacts.map((artifact) => artifact.updated_at).sort().at(-1) ?? "1970-01-01T00:00:00.000Z";
    const report = buildEvidenceReport({
      artifacts: sourceArtifacts,
      generatedAt,
      projectId: input.projectId,
      documentLocation: input.documentLocation,
      quality
    });
    const stem = defaultExportName(input.fileStem ?? "polarion-evidence-report", "");
    const reportArtifacts = [
      await writeExportArtifact({
        exportRoot: config.exportRoot!, outputDirectory: input.outputDirectory,
        fileName: defaultExportName(stem, "json"), data: Buffer.from(stableJson(report), "utf8")
      }),
      await writeExportArtifact({
        exportRoot: config.exportRoot!, outputDirectory: input.outputDirectory,
        fileName: defaultExportName(stem, "md"), data: Buffer.from(renderEvidenceMarkdown(report), "utf8")
      })
    ];
    return { report, report_artifacts: reportArtifacts };
  };

  server.registerTool(
    "polarion_list_documents",
    {
      title: "列出项目中的 Polarion 文档",
      description:
        "当用户要枚举指定项目下有哪些 LiveDoc/Module、寻找需求文档候选或在导出前核对文档位置时使用；返回文档元数据，不读取全部工作项正文。",
      inputSchema: documentQuerySchema.omit({ query: true }).strict(),
      annotations: readOnlyAnnotations
    },
    async (input) => queryDocuments({ ...input, query: "" }, "文档列表读取")
  );

  server.registerTool(
    "polarion_query_documents",
    {
      title: "按条件查询 Polarion 文档",
      description:
        "当用户要在指定项目中按标题、状态、类型、位置或其他 Polarion Module 查询条件筛选 LiveDoc 候选时使用；查询会自动限定在目标项目内。",
      inputSchema: documentQuerySchema,
      annotations: readOnlyAnnotations
    },
    async (input) => queryDocuments(input, "文档查询")
  );

  server.registerTool(
    "polarion_export_document_snapshot",
    {
      title: "导出 Polarion 文档结构化快照",
      description:
        "当用户要把一个已知 LiveDoc 的文档元数据、首页内容、全部工作项及附件清单导出为可审计 JSON/离线 HTML，或选择性下载其既有附件时使用；只读取 Polarion，产物仅写入隔离导出根目录。",
      inputSchema: z.object({
        location: z.string().min(1).max(500).optional(),
        project_id: projectIdSchema,
        polarion_url: polarionUrlSchema,
        output_directory: z.string().min(1).max(500).optional().describe("POLARION_EXPORT_ROOT 下的相对目录。"),
        formats: z.array(z.enum(["json", "html"])).min(1).max(2).default(["json", "html"]),
        include_attachments: z.boolean().default(false),
        max_work_items: z.number().int().min(1).max(5000).default(2000),
        max_attachments: z.number().int().min(0).max(2000).default(200),
        max_attachment_bytes: z.number().int().min(0).max(1_000_000_000).default(100_000_000),
        response_format: responseFormatSchema
      }).strict(),
      annotations: localArtifactAnnotations
    },
    async ({ location, project_id, polarion_url, output_directory, formats, include_attachments, max_work_items, max_attachments, max_attachment_bytes, response_format }) => {
      try {
        const context = resolvePolarionContext(config, { projectId: project_id, polarionUrl: polarion_url });
        const documentLocation = resolveDocumentLocation(config, context, location);
        const data = await exportDocumentSnapshot({
          projectId: context.projectId,
          documentLocation,
          outputDirectory: output_directory,
          formats: formats as SnapshotFormat[],
          includeAttachments: include_attachments,
          maxWorkItems: max_work_items,
          maxAttachments: max_attachments,
          maxAttachmentBytes: max_attachment_bytes
        });
        const markdown = `已只读导出结构化文档快照：${data.artifacts.map((artifact) => artifact.path).join("、")}\n\n- 工作项：${data.counts.work_items}\n- 附件清单：${data.counts.attachments}\n- 已下载附件：${data.attachment_artifacts.length}\n- 附件字节数：${data.attachment_bytes}`;
        return { content: [{ type: "text", text: textResult(data, markdown, response_format as ResponseFormat) }], structuredContent: data };
      } catch (error: unknown) {
        return errorResult("结构化文档快照导出", error);
      }
    }
  );

  server.registerTool(
    "polarion_export_document",
    {
      title: "统一导出 Polarion 文档",
      description:
        "当用户要把一个已知 LiveDoc 一次性导出为 PDF、DOCX、JSON、保真离线 HTML、Markdown、附件资源及质量证据报告时使用；只读取 Polarion，所有文件进入隔离导出根目录。",
      inputSchema: z.object({
        location: z.string().min(1).max(500).optional(),
        project_id: projectIdSchema,
        polarion_url: polarionUrlSchema,
        output_directory: z.string().min(1).max(500).optional().describe("POLARION_EXPORT_ROOT 下的相对目录。"),
        formats: z.array(z.enum(["json", "html", "markdown", "pdf", "docx"])).min(1).max(5).default(["json", "html", "markdown", "pdf", "docx"]),
        output_profile: z.enum(["generic", "obsidian_swrs_wiki"]).default("obsidian_swrs_wiki"),
        include_attachments: z.boolean().default(true),
        generate_evidence_report: z.boolean().default(true),
        baseline_revision: z.string().regex(/^(?:0|[1-9][0-9]{0,15})$/).optional().describe("固定仓库 revision；PDF 和附件使用服务端返回的带版本 URI，不回退 HEAD。"),
        max_baseline_project_work_items: z.number().int().min(1).max(20000).default(5000),
        max_work_items: z.number().int().min(1).max(5000).default(2000),
        max_attachments: z.number().int().min(0).max(2000).default(500),
        max_attachment_bytes: z.number().int().min(0).max(1_000_000_000).default(250_000_000),
        response_format: responseFormatSchema
      }).strict(),
      annotations: localArtifactAnnotations
    },
    async ({ location, project_id, polarion_url, output_directory, formats, output_profile, include_attachments, generate_evidence_report, baseline_revision, max_baseline_project_work_items, max_work_items, max_attachments, max_attachment_bytes, response_format }) => {
      try {
        const context = resolvePolarionContext(config, { projectId: project_id, polarionUrl: polarion_url });
        const documentLocation = resolveDocumentLocation(config, context, location);
        const data = await exportDocumentSnapshot({
          projectId: context.projectId, documentLocation, outputDirectory: output_directory,
          formats: formats as SnapshotFormat[], includeAttachments: include_attachments,
          maxWorkItems: max_work_items, maxAttachments: max_attachments, maxAttachmentBytes: max_attachment_bytes,
          markdownProfile: output_profile,
          baselineRevision: baseline_revision,
          maxBaselineProjectWorkItems: max_baseline_project_work_items
        });
        let evidence;
        if (generate_evidence_report) {
          evidence = await generateEvidenceArtifacts({
            artifactPaths: [...data.artifacts, ...data.attachment_artifacts].map((artifact) => artifact.path),
            outputDirectory: output_directory,
            fileStem: `${data.document.title ?? "polarion-document"}-evidence-report`,
            projectId: context.projectId,
            documentLocation,
            quality: data.markdown_quality
          });
        }
        const result = { ...data, output_profile, evidence };
        const markdown = `统一导出完成。\n\n- 主产物：${data.artifacts.length}\n- 附件资源：${data.attachment_artifacts.length}\n- 工作项：${data.counts.work_items}\n- Markdown 质量：${data.markdown_quality?.passed ?? "未生成"}\n- 证据报告：${evidence?.report_artifacts.map((artifact) => artifact.path).join("、") ?? "未生成"}`;
        return { content: [{ type: "text", text: textResult(result, markdown, response_format as ResponseFormat) }], structuredContent: result };
      } catch (error: unknown) {
        return errorResult("统一文档导出", error);
      }
    }
  );

  server.registerTool(
    "polarion_export_document_docx",
    {
      title: "导出 Polarion 文档 DOCX",
      description:
        "当用户要把一个已知 LiveDoc 生成为可在 Word/LibreOffice 打开的 DOCX，并保留章节、需求元数据、表格、图片和附件证据时使用；由结构化快照生成并执行 Open XML 校验，只读取 Polarion。",
      inputSchema: z.object({
        location: z.string().min(1).max(500).optional(),
        project_id: projectIdSchema,
        polarion_url: polarionUrlSchema,
        output_directory: z.string().min(1).max(500).optional(),
        include_attachments: z.boolean().default(true),
        max_work_items: z.number().int().min(1).max(5000).default(2000),
        max_attachments: z.number().int().min(0).max(2000).default(500),
        max_attachment_bytes: z.number().int().min(0).max(1_000_000_000).default(250_000_000),
        response_format: responseFormatSchema
      }).strict(),
      annotations: localArtifactAnnotations
    },
    async ({ location, project_id, polarion_url, output_directory, include_attachments, max_work_items, max_attachments, max_attachment_bytes, response_format }) => {
      try {
        const context = resolvePolarionContext(config, { projectId: project_id, polarionUrl: polarion_url });
        const documentLocation = resolveDocumentLocation(config, context, location);
        const data = await exportDocumentSnapshot({
          projectId: context.projectId, documentLocation, outputDirectory: output_directory,
          formats: ["docx"], includeAttachments: include_attachments,
          maxWorkItems: max_work_items, maxAttachments: max_attachments, maxAttachmentBytes: max_attachment_bytes
        });
        const markdown = `DOCX 导出完成：${data.artifacts.map((artifact) => artifact.path).join("、")}\n\n- Open XML 校验：${data.docx_validation?.valid}\n- 嵌入图片：${data.docx_validation?.embedded_image_count}\n- 工作项：${data.counts.work_items}`;
        return { content: [{ type: "text", text: textResult(data, markdown, response_format as ResponseFormat) }], structuredContent: data };
      } catch (error: unknown) {
        return errorResult("DOCX 文档导出", error);
      }
    }
  );

  server.registerTool(
    "polarion_export_document_baseline",
    {
      title: "按 Polarion 基线导出文档",
      description:
        "当用户要按固定仓库 revision 导出 LiveDoc、工作项、历史附件及原生 PDF 时使用；校验服务端返回的版本 URI，缺失或不可访问时失败，不回退 HEAD。",
      inputSchema: z.object({
        location: z.string().min(1).max(500).optional(),
        project_id: projectIdSchema,
        polarion_url: polarionUrlSchema,
        baseline_revision: z.string().regex(/^(?:0|[1-9][0-9]{0,15})$/),
        output_directory: z.string().min(1).max(500).optional(),
        formats: z.array(z.enum(["json", "html", "markdown", "docx", "pdf"])).min(1).max(5).default(["json", "html", "markdown", "docx"]),
        include_attachments: z.boolean().default(false),
        max_attachments: z.number().int().min(0).max(2000).default(500),
        max_attachment_bytes: z.number().int().min(0).max(1_000_000_000).default(250_000_000),
        output_profile: z.enum(["generic", "obsidian_swrs_wiki"]).default("obsidian_swrs_wiki"),
        max_work_items: z.number().int().min(1).max(5000).default(2000),
        max_project_work_items: z.number().int().min(1).max(20000).default(5000),
        response_format: responseFormatSchema
      }).strict(),
      annotations: localArtifactAnnotations
    },
    async ({ location, project_id, polarion_url, baseline_revision, output_directory, formats, include_attachments, max_attachments, max_attachment_bytes, output_profile, max_work_items, max_project_work_items, response_format }) => {
      try {
        const context = resolvePolarionContext(config, { projectId: project_id, polarionUrl: polarion_url });
        const documentLocation = resolveDocumentLocation(config, context, location);
        const data = await exportDocumentSnapshot({
          projectId: context.projectId, documentLocation, outputDirectory: output_directory,
          formats: formats as SnapshotFormat[], includeAttachments: include_attachments,
          maxWorkItems: max_work_items, maxAttachments: max_attachments, maxAttachmentBytes: max_attachment_bytes,
          markdownProfile: output_profile, baselineRevision: baseline_revision,
          maxBaselineProjectWorkItems: max_project_work_items
        });
        const markdown = `Baseline 文档导出完成。\n\n- Revision：${baseline_revision}\n- 工作项：${data.counts.work_items}\n- 项目扫描项：${data.scanned_project_work_items}\n- 产物：${data.artifacts.map((artifact) => artifact.path).join("、")}`;
        return { content: [{ type: "text", text: textResult(data, markdown, response_format as ResponseFormat) }], structuredContent: data };
      } catch (error: unknown) {
        return errorResult("Baseline 文档导出", error);
      }
    }
  );

  server.registerTool(
    "polarion_query_documents_baseline",
    {
      title: "查询 Polarion 基线中的文档",
      description: "当用户要确认某个历史 baseline revision 当时包含哪些 LiveDoc，或为历史版本导出选择准确文档位置时使用；调用 Polarion 原生基线查询，只读且不回退到 HEAD。",
      inputSchema: z.object({
        project_id: projectIdSchema,
        polarion_url: polarionUrlSchema,
        baseline_revision: z.string().regex(/^[A-Za-z0-9_.:-]{1,100}$/),
        query: z.string().max(2000).default(""),
        limit: z.number().int().min(1).max(500).default(100),
        response_format: responseFormatSchema
      }).strict(),
      annotations: readOnlyAnnotations
    },
    async ({ project_id, polarion_url, baseline_revision, query, limit, response_format }) => {
      try {
        const context = resolvePolarionContext(config, { projectId: project_id, polarionUrl: polarion_url });
        const documents = await client.queryDocumentsInBaseline(context.projectId, query, "updated", baseline_revision, defaultDocumentFields, limit);
        const data = { project_id: context.projectId, baseline_revision, count: documents.length, documents };
        return { content: [{ type: "text", text: textResult(data, `基线 ${baseline_revision} 中找到 ${documents.length} 个文档。`, response_format as ResponseFormat) }], structuredContent: data };
      } catch (error: unknown) {
        return errorResult("Baseline 文档查询", error);
      }
    }
  );

  server.registerTool(
    "polarion_export_document_markdown",
    {
      title: "导出 Polarion 文档 Markdown",
      description:
        "当用户要把一个已知 LiveDoc 转成结构化 Markdown 或 Obsidian SWRS 页面，并保留需求 ID、章节层级、表格、图片、附件和来源证据时使用；只读取 Polarion。",
      inputSchema: z.object({
        location: z.string().min(1).max(500).optional(),
        project_id: projectIdSchema,
        polarion_url: polarionUrlSchema,
        output_directory: z.string().min(1).max(500).optional(),
        output_profile: z.enum(["generic", "obsidian_swrs_wiki"]).default("obsidian_swrs_wiki"),
        include_attachments: z.boolean().default(true),
        max_work_items: z.number().int().min(1).max(5000).default(2000),
        max_attachments: z.number().int().min(0).max(2000).default(500),
        max_attachment_bytes: z.number().int().min(0).max(1_000_000_000).default(250_000_000),
        response_format: responseFormatSchema
      }).strict(),
      annotations: localArtifactAnnotations
    },
    async ({ location, project_id, polarion_url, output_directory, output_profile, include_attachments, max_work_items, max_attachments, max_attachment_bytes, response_format }) => {
      try {
        const context = resolvePolarionContext(config, { projectId: project_id, polarionUrl: polarion_url });
        const documentLocation = resolveDocumentLocation(config, context, location);
        const data = await exportDocumentSnapshot({
          projectId: context.projectId, documentLocation, outputDirectory: output_directory,
          formats: ["markdown"], includeAttachments: include_attachments,
          maxWorkItems: max_work_items, maxAttachments: max_attachments, maxAttachmentBytes: max_attachment_bytes,
          markdownProfile: output_profile
        });
        const result = { ...data, output_profile };
        const markdown = `Markdown 导出完成：${data.artifacts.map((artifact) => artifact.path).join("、")}\n\n- 质量通过：${data.markdown_quality?.passed}\n- 工作项覆盖率：${data.markdown_quality?.work_item_coverage}\n- 缺失图片：${data.markdown_quality?.broken_image_references.length}`;
        return { content: [{ type: "text", text: textResult(result, markdown, response_format as ResponseFormat) }], structuredContent: result };
      } catch (error: unknown) {
        return errorResult("Markdown 文档导出", error);
      }
    }
  );

  server.registerTool(
    "polarion_export_document_assets",
    {
      title: "导出 Polarion 文档附件资源",
      description:
        "当用户要批量下载一个 LiveDoc 中的全部图片和附件，并保留工作项、附件 ID、原文件名、来源 URI、相对路径、字节数和 SHA-256 映射时使用；只读取 Polarion。",
      inputSchema: z.object({
        location: z.string().min(1).max(500).optional(),
        project_id: projectIdSchema,
        polarion_url: polarionUrlSchema,
        output_directory: z.string().min(1).max(500).optional(),
        max_work_items: z.number().int().min(1).max(5000).default(2000),
        max_attachments: z.number().int().min(0).max(2000).default(500),
        max_attachment_bytes: z.number().int().min(0).max(1_000_000_000).default(250_000_000),
        response_format: responseFormatSchema
      }).strict(),
      annotations: localArtifactAnnotations
    },
    async ({ location, project_id, polarion_url, output_directory, max_work_items, max_attachments, max_attachment_bytes, response_format }) => {
      try {
        const context = resolvePolarionContext(config, { projectId: project_id, polarionUrl: polarion_url });
        const documentLocation = resolveDocumentLocation(config, context, location);
        const data = await exportDocumentSnapshot({
          projectId: context.projectId, documentLocation, outputDirectory: output_directory,
          formats: [], includeAttachments: true, maxWorkItems: max_work_items,
          maxAttachments: max_attachments, maxAttachmentBytes: max_attachment_bytes
        });
        const markdown = `附件资源导出完成。\n\n- 附件清单：${data.counts.attachments}\n- 已下载：${data.attachment_artifacts.length}\n- 总字节数：${data.attachment_bytes}\n- 映射清单：${data.asset_manifest_artifact?.path}`;
        return { content: [{ type: "text", text: textResult(data, markdown, response_format as ResponseFormat) }], structuredContent: data };
      } catch (error: unknown) {
        return errorResult("文档附件资源导出", error);
      }
    }
  );

  server.registerTool(
    "polarion_export_simulink_requirements_package",
    {
      title: "导出 Simulink Requirements 需求包",
      description:
        "当用户要把 Polarion LiveDoc 的完整需求层级、富文本、图片引用和内容缺口导入 Simulink Requirements，并继续关联模型实现或 Simulink Test 用例时使用；只读取 Polarion，包和审计清单仅写入隔离导出目录。",
      inputSchema: z.object({
        location: z.string().min(1).max(500).optional(),
        project_id: projectIdSchema,
        polarion_url: polarionUrlSchema,
        output_directory: z.string().min(1).max(500).optional(),
        include_attachments: z.boolean().default(true),
        embed_images: z.boolean().default(true).describe("将已取得图片以内嵌 data URI 写入需求包，避免移动 .slreqx 后丢图。"),
        baseline_revision: z.string().regex(/^(?:0|[1-9][0-9]{0,15})$/).optional(),
        max_baseline_project_work_items: z.number().int().min(1).max(20000).default(5000),
        module_asset_manifest_path: z.string().min(1).max(2000).optional().describe("可选的模块级图片恢复清单；必须位于 POLARION_EXPORT_ROOT 内，且每个图片文件会重新计算 SHA-256。"),
        recover_module_assets: z.boolean().default(true).describe("存在模块图片引用且没有恢复清单时，自动尝试当前实例的 REST/模块下载入口，并生成绑定本次快照的清单。"),
        require_complete_images: z.boolean().default(true).describe("只要仍有内联图片未取得就拒绝生成包；显式设为 false 才允许部分包。"),
        include_native_pdf_for_module_assets: z.boolean().default(true).describe("发现模块级图片缺口时，把 Polarion 原生 PDF 作为隔离恢复来源。"),
        max_work_items: z.number().int().min(1).max(5000).default(2000),
        max_attachments: z.number().int().min(0).max(2000).default(500),
        max_attachment_bytes: z.number().int().min(0).max(1_000_000_000).default(250_000_000),
        trace_entries: z.array(z.object({
          work_item_id: workItemIdSchema,
          artifact_type: z.enum(["model", "test", "requirement_set"]),
          artifact_uri: z.url().max(4000),
          role: z.enum(["implements", "verifies", "references"]),
          model_element: z.string().max(2000).optional(),
          test_id: z.string().max(500).optional(),
          artifact_sha256: z.string().regex(/^[a-fA-F0-9]{64}$/).optional()
        }).strict()).max(20_000).default([]),
        response_format: responseFormatSchema
      }).strict(),
      annotations: localArtifactAnnotations
    },
    async ({ location, project_id, polarion_url, output_directory, include_attachments, embed_images, baseline_revision, max_baseline_project_work_items, module_asset_manifest_path, recover_module_assets, require_complete_images, include_native_pdf_for_module_assets, max_work_items, max_attachments, max_attachment_bytes, trace_entries, response_format }) => {
      try {
        const context = resolvePolarionContext(config, { projectId: project_id, polarionUrl: polarion_url });
        const documentLocation = resolveDocumentLocation(config, context, location);
        const data = await exportDocumentSnapshot({
          projectId: context.projectId, documentLocation, outputDirectory: output_directory,
          formats: include_native_pdf_for_module_assets && !module_asset_manifest_path ? ["pdf"] : [], includeAttachments: include_attachments, maxWorkItems: max_work_items,
          maxAttachments: max_attachments, maxAttachmentBytes: max_attachment_bytes,
          baselineRevision: baseline_revision, maxBaselineProjectWorkItems: max_baseline_project_work_items
        });
        const packageAssets: MarkdownAsset[] = [];
        let packageAssetBytes = data.attachment_bytes;
        for (const asset of data.attachment_artifacts) {
          let dataUri: string | undefined;
          if (embed_images && asset.mime_type.startsWith("image/")) {
            const bytes = await readExportArtifact(config.exportRoot!, asset.path, max_attachment_bytes);
            dataUri = `data:${asset.mime_type};base64,${bytes.data.toString("base64")}`;
          }
          packageAssets.push({ ...asset, asset_kind: "work_item_attachment", ...(dataUri ? { data_uri: dataUri } : {}) });
        }
        let automaticModuleRecovery: Awaited<ReturnType<typeof recoverModuleAssets>> | undefined;
        if (!module_asset_manifest_path && recover_module_assets && buildSimulinkRequirementsPackage(data.snapshot, packageAssets).audit.unresolved_inline_assets.some(asset => asset.kind === "module_attachment")) {
          const remainingBytes = max_attachment_bytes - packageAssetBytes, remainingCount = max_attachments - packageAssets.length;
          if (remainingBytes <= 0 || remainingCount <= 0) throw new Error("No attachment budget remains for module image recovery.");
          const snapshotArtifact = await writeExportArtifact({ exportRoot: config.exportRoot!, outputDirectory: output_directory,
            fileName: `module-source-${createHash("sha256").update(stableJson(data.snapshot)).digest("hex")}.json`, data: Buffer.from(stableJson(data.snapshot)) });
          automaticModuleRecovery = await recoverModuleAssets({ exportRoot: config.exportRoot!, instance: config.baseUrl, client }, moduleAssetsSchema.parse({
            snapshot_path: snapshotArtifact.path, output_directory: output_directory ? `${output_directory}/module-assets` : "module-assets", max_attachment_bytes: remainingBytes, max_attachments: Math.min(remainingCount, 1000) }));
          module_asset_manifest_path = automaticModuleRecovery.manifest_artifact.path;
        }
        if (module_asset_manifest_path) {
          const manifestArtifact = await readExportArtifact(config.exportRoot!, module_asset_manifest_path, 100_000_000);
          const parsed: unknown = JSON.parse(manifestArtifact.data.toString("utf8"));
          if (!parsed || typeof parsed !== "object" || !Array.isArray((parsed as { assets?: unknown }).assets)) throw new Error("module_asset_manifest_path 不是有效的模块级图片清单。");
          const manifestSource = (parsed as { source?: { project_id?: string; document_location?: string }; instance?: string; source_snapshot_sha256?: string });
          if ((manifestSource.source && (manifestSource.source.project_id !== context.projectId || manifestSource.source.document_location !== documentLocation)) ||
              (manifestSource.instance && manifestSource.instance !== config.baseUrl) ||
              (manifestSource.source_snapshot_sha256 && manifestSource.source_snapshot_sha256 !== createHash("sha256").update(stableJson(data.snapshot)).digest("hex"))) throw new Error("模块图片清单的实例、文档或来源快照已经变化；请重新恢复图片。");
          for (const [index, candidate] of (parsed as { assets: unknown[] }).assets.entries()) {
            if (!candidate || typeof candidate !== "object") throw new Error(`模块级图片清单第 ${index + 1} 项无效。`);
            const record = candidate as Record<string, unknown>;
            if (typeof record.path !== "string" || typeof record.file_name !== "string" || typeof record.sha256 !== "string") throw new Error(`模块级图片清单第 ${index + 1} 项缺少 path、file_name 或 sha256。`);
            const bytes = await readExportArtifact(config.exportRoot!, record.path, max_attachment_bytes);
            if (packageAssetBytes + bytes.data.byteLength > max_attachment_bytes) throw new Error(`工作项附件与模块级图片累计容量超过上限 ${max_attachment_bytes} 字节。`);
            packageAssetBytes += bytes.data.byteLength;
            const actualSha256 = createHash("sha256").update(bytes.data).digest("hex");
            if (actualSha256.toLowerCase() !== record.sha256.toLowerCase()) throw new Error(`模块级图片哈希不匹配：${record.file_name}`);
            const mimeType = inferMimeType(record.file_name);
            packageAssets.push({
              work_item_id: "", attachment_id: record.file_name, original_file_name: record.file_name,
              mime_type: mimeType, relative_path: record.path, bytes: bytes.data.byteLength, sha256: actualSha256,
              asset_kind: "module_attachment", ...(embed_images && mimeType.startsWith("image/") ? { data_uri: `data:${mimeType};base64,${bytes.data.toString("base64")}` } : {})
            });
          }
        }
        const requirementsPackage = buildSimulinkRequirementsPackage(data.snapshot, packageAssets);
        const nativePdf = data.artifacts.find((artifact) => artifact.file_name.toLowerCase().endsWith(".pdf"));
        const recoveryPlan = createModuleAssetRecoveryPlan(requirementsPackage, nativePdf);
        const stem = defaultExportName(data.document.title ?? data.document.id ?? "polarion-document", "").replace(/\.$/, "");
        const recoveryPlanArtifact = await writeExportArtifact({
          exportRoot: config.exportRoot!, outputDirectory: output_directory,
          fileName: defaultExportName(`${stem}-module-assets-${recoveryPlan.status}`, "json"),
          data: Buffer.from(stableJson(recoveryPlan), "utf8"), sourceUri: data.document.uri
        });
        if (require_complete_images && requirementsPackage.audit.unresolved_inline_assets.length > 0) {
          throw new Error(`仍有 ${requirementsPackage.audit.unresolved_inline_assets.length} 个内联图片引用未取得；已拒绝生成不完整需求包。恢复计划：${recoveryPlanArtifact.path}`);
        }
        const traceManifest = createSimulinkTraceManifest(context.projectId, trace_entries);
        const packageArtifact = await writeExportArtifact({
          exportRoot: config.exportRoot!, outputDirectory: output_directory,
          fileName: defaultExportName(`${stem}-simulink-requirements-package`, "json"),
          data: Buffer.from(stableJson(requirementsPackage), "utf8"), sourceUri: data.document.uri
        });
        const traceArtifact = await writeExportArtifact({
          exportRoot: config.exportRoot!, outputDirectory: output_directory,
          fileName: defaultExportName(`${stem}-simulink-trace-manifest`, "json"),
          data: Buffer.from(stableJson(traceManifest), "utf8"), sourceUri: data.document.uri
        });
        const result = {
          package_artifact: packageArtifact,
          trace_manifest_artifact: traceArtifact,
          asset_manifest_artifact: data.asset_manifest_artifact,
          module_asset_recovery_plan_artifact: recoveryPlanArtifact,
          module_asset_recovery_status: recoveryPlan.status,
          automatic_module_recovery: automaticModuleRecovery ? { status: automaticModuleRecovery.status, recovered_count: automaticModuleRecovery.recovered_count, failures: automaticModuleRecovery.failures, manifest_artifact: automaticModuleRecovery.manifest_artifact } : null,
          native_pdf_artifact: nativePdf,
          requirements_count: requirementsPackage.audit.total_work_items,
          content_nonempty: requirementsPackage.audit.effective_content_nonempty,
          content_empty: requirementsPackage.audit.effective_content_empty,
          unresolved_module_assets: requirementsPackage.audit.unresolved_inline_assets.filter((asset) => asset.kind === "module_attachment").length,
          matlab_importer: "matlab/polarionImportSimulinkRequirementsPackage.m",
          trace_digest: traceManifest.digest
        };
        const markdown = `Simulink Requirements 需求包已生成：${packageArtifact.path}\n\n- 需求条目：${result.requirements_count}\n- 有效正文：${result.content_nonempty}\n- 真空正文：${result.content_empty}\n- 未取得模块级图片：${result.unresolved_module_assets}\n- 追踪清单：${traceArtifact.path}\n- MATLAB 导入器：${result.matlab_importer}`;
        return { content: [{ type: "text", text: textResult(result, markdown, response_format as ResponseFormat) }], structuredContent: result };
      } catch (error: unknown) {
        return errorResult("Simulink Requirements 需求包导出", error);
      }
    }
  );

  server.registerTool(
    "polarion_validate_markdown_export",
    {
      title: "校验 Polarion Markdown 导出质量",
      description:
        "当用户已有隔离目录中的 Markdown 导出物，并要检查 frontmatter、章节层级、需求覆盖率、重复 ID、表格列数、缺图、空章节和超长行时使用；只读取本地产物。",
      inputSchema: z.object({
        markdown_path: z.string().min(1).max(2000),
        snapshot_json_path: z.string().min(1).max(2000).optional(),
        asset_manifest_path: z.string().min(1).max(2000).optional(),
        available_asset_paths: z.array(z.string().min(1).max(2000)).max(5000).default([]),
        require_frontmatter: z.boolean().default(true),
        response_format: responseFormatSchema
      }).strict(),
      annotations: readOnlyAnnotations
    },
    async ({ markdown_path, snapshot_json_path, asset_manifest_path, available_asset_paths, require_frontmatter, response_format }) => {
      try {
        const markdownArtifact = await readExportArtifact(config.exportRoot!, markdown_path, 100_000_000);
        let expectedIds: string[] = [];
        if (snapshot_json_path) {
          const snapshotArtifact = await readExportArtifact(config.exportRoot!, snapshot_json_path, 500_000_000);
          const parsed: unknown = JSON.parse(snapshotArtifact.data.toString("utf8"));
          if (!parsed || typeof parsed !== "object" || !Array.isArray((parsed as { work_items?: unknown }).work_items)) throw new Error("snapshot_json_path 不是有效的文档快照。 ");
          expectedIds = (parsed as { work_items: Array<{ id?: unknown }> }).work_items.map((item) => item.id).filter((id): id is string => typeof id === "string");
        }
        if (asset_manifest_path) {
          const assetManifest = await readExportArtifact(config.exportRoot!, asset_manifest_path, 100_000_000);
          const parsed: unknown = JSON.parse(assetManifest.data.toString("utf8"));
          if (!parsed || typeof parsed !== "object" || !Array.isArray((parsed as { assets?: unknown }).assets)) throw new Error("asset_manifest_path 不是有效的附件映射清单。");
          available_asset_paths = [...available_asset_paths, ...(parsed as { assets: Array<{ relative_path?: unknown }> }).assets.map((asset) => asset.relative_path).filter((path): path is string => typeof path === "string")];
        }
        const quality = validateMarkdown(markdownArtifact.data.toString("utf8"), {
          expectedWorkItemIds: expectedIds,
          availableAssetPaths: available_asset_paths,
          requireFrontmatter: require_frontmatter
        });
        const data = { markdown_path: markdownArtifact.path, snapshot_json_path, asset_manifest_path, quality };
        const markdown = `Markdown 质量校验${quality.passed ? "通过" : "未通过"}。\n\n- 得分：${quality.score}\n- 工作项覆盖率：${quality.work_item_coverage}\n- 表格错列：${quality.inconsistent_table_rows}\n- 缺失图片：${quality.broken_image_references.length}\n- 告警：${quality.warnings.join("、") || "无"}`;
        return { content: [{ type: "text", text: textResult(data, markdown, response_format as ResponseFormat) }], structuredContent: data };
      } catch (error: unknown) {
        return errorResult("Markdown 导出质量校验", error);
      }
    }
  );

  server.registerTool(
    "polarion_generate_evidence_report",
    {
      title: "生成 Polarion 导出证据报告",
      description:
        "当用户要对隔离导出目录中的 PDF、JSON、HTML、Markdown 和附件形成文件清单、格式校验、字节数、SHA-256、覆盖率及缺图汇总时使用；不访问或修改 Polarion。",
      inputSchema: z.object({
        artifact_paths: z.array(z.string().min(1).max(2000)).min(1).max(5000),
        output_directory: z.string().min(1).max(500).optional(),
        file_stem: z.string().min(1).max(180).default("polarion-evidence-report"),
        project_id: projectIdSchema,
        document_location: z.string().min(1).max(500).optional(),
        response_format: responseFormatSchema
      }).strict(),
      annotations: localArtifactAnnotations
    },
    async ({ artifact_paths, output_directory, file_stem, project_id, document_location, response_format }) => {
      try {
        const data = await generateEvidenceArtifacts({ artifactPaths: artifact_paths, outputDirectory: output_directory, fileStem: file_stem, projectId: project_id, documentLocation: document_location });
        const markdown = `证据报告生成完成。\n\n- 产物：${data.report.counts.artifacts}\n- 有效：${data.report.counts.valid_artifacts}\n- 无效：${data.report.counts.invalid_artifacts}\n- 报告：${data.report_artifacts.map((artifact) => artifact.path).join("、")}`;
        return { content: [{ type: "text", text: textResult(data, markdown, response_format as ResponseFormat) }], structuredContent: data };
      } catch (error: unknown) {
        return errorResult("导出证据报告生成", error);
      }
    }
  );

  server.registerTool(
    "polarion_export_documents_batch",
    {
      title: "批量导出 Polarion 文档",
      description:
        "当用户要先预览并摘要确认一批 LiveDoc 的 JSON、HTML、PDF 或附件导出计划，再按同一 run_id 执行、失败重试或断点续跑时使用；只读取 Polarion，状态清单和文档产物仅写入隔离目录。",
      inputSchema: z.object({
        documents: z.array(z.object({
          project_id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/),
          document_location: z.string().min(1).max(500)
        }).strict()).min(1).max(50),
        formats: z.array(z.enum(["json", "html", "markdown", "pdf", "docx"])).min(1).max(5).default(["json", "html", "markdown"]),
        markdown_profile: z.enum(["generic", "obsidian_swrs_wiki"]).default("obsidian_swrs_wiki"),
        include_attachments: z.boolean().default(false),
        max_documents: z.number().int().min(1).max(50).default(20),
        max_work_items_per_document: z.number().int().min(1).max(5000).default(2000),
        max_total_work_items: z.number().int().min(1).max(50_000).default(10_000),
        max_attachments: z.number().int().min(0).max(5000).default(500),
        max_attachment_bytes: z.number().int().min(0).max(2_000_000_000).default(500_000_000),
        max_retries: z.number().int().min(0).max(3).default(1),
        throttle_ms: z.number().int().min(0).max(5000).default(200),
        continue_on_error: z.boolean().default(true),
        documents_per_call: z.number().int().min(1).max(50).default(50).describe("本次最多尝试多少个未完成文档；达到后保存 paused 检查点，用同一 run_id 与摘要续跑。"),
        attachments_per_call: z.number().int().min(1).max(5000).default(50).describe("本次最多发起多少次新附件下载；已校验的本地附件复用不占额度。达到后在附件边界暂停，用同一 run_id 续跑。"),
        background: z.boolean().default(false).describe("摘要确认后启动独立后台作业，自动处理分段；关闭当前 MCP 不会停止已启动作业。"),
        execute: z.boolean().default(false),
        expected_digest: z.string().regex(/^[a-f0-9]{64}$/).optional(),
        run_id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/).optional(),
        response_format: responseFormatSchema
      }).strict(),
      annotations: localArtifactAnnotations
    },
    async ({ documents, formats, markdown_profile, include_attachments, max_documents, max_work_items_per_document, max_total_work_items, max_attachments, max_attachment_bytes, max_retries, throttle_ms, continue_on_error, documents_per_call, attachments_per_call, background, execute, expected_digest, run_id, response_format }) => {
      let execution: Awaited<ReturnType<typeof acquireBatchExecution>> | undefined;
      try {
        const { plan, digest } = createBatchPlan({
          instance: config.baseUrl,
          documents,
          formats: formats as SnapshotFormat[],
          markdownProfile: markdown_profile,
          includeAttachments: include_attachments,
          limits: { max_documents, max_work_items_per_document, max_total_work_items, max_attachments, max_attachment_bytes },
          execution: { max_retries, throttle_ms, continue_on_error }
        });
        const suggestedRunId = `polarion-${digest.slice(0, 12)}`;
        if (!execute) {
          const data = { execute: false, request_digest: digest, suggested_run_id: suggestedRunId, plan };
          const markdown = `批量导出预览完成，尚未读取文档或写入文件。\n\n- 文档数：${plan.documents.length}\n- 格式：${plan.formats.join("、")}\n- 请求摘要：${digest}\n- 建议 run_id：${suggestedRunId}`;
          return { content: [{ type: "text", text: textResult(data, markdown, response_format as ResponseFormat) }], structuredContent: data };
        }
        if (!run_id) throw new Error("执行批量导出必须提供 run_id。请先 dry-run 获取 suggested_run_id。");
        if (!expected_digest || expected_digest !== digest) throw new Error(`expected_digest 与当前计划不一致；当前摘要为 ${digest}。`);
        if (background) {
          const data = await startExportJob(config.exportRoot!, run_id, digest, { documents, formats, markdown_profile, include_attachments, max_documents, max_work_items_per_document, max_total_work_items, max_attachments, max_attachment_bytes, max_retries, throttle_ms, continue_on_error, documents_per_call, attachments_per_call, execute, expected_digest, run_id, response_format: "json" });
          return { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data };
        }
        const backgroundOwner = await getExportJobRuntime(config.exportRoot!, run_id);
        if (backgroundOwner.active && "token" in backgroundOwner && backgroundOwner.token !== process.env.POLARION_BACKGROUND_OWNER) throw new Error("This run_id is already executing as a background job on this host.");
        execution = await acquireBatchExecution(config.exportRoot!, run_id, digest);
        const existingManifest = await loadLatestBatchManifest(config.exportRoot!, run_id);
        let manifest: BatchManifest = existingManifest
          ?? createBatchManifest(run_id, digest, plan, new Date().toISOString());
        if (manifest.request_digest !== digest) throw new Error("run_id 已绑定其他批量计划，拒绝复用。请更换 run_id。");
        if (stableJson(manifest.plan) !== stableJson(plan)) throw new Error("既有运行清单与当前计划内容不一致。");
        let verifiedCompletedArtifacts = 0;
        execution.update({ phase: "verifying_completed_artifacts" });
        for (const entry of manifest.entries.filter(candidate => candidate.status === "completed")) {
          verifiedCompletedArtifacts += await verifyCompletedArtifacts(config.exportRoot!, entry.artifacts);
        }
        let manifestArtifact = existingManifest
          ? await writeBatchManifestCheckpoint({ exportRoot: config.exportRoot!, runId: run_id, manifest, final: manifest.status === "completed" })
          : await writeBatchManifestCheckpoint({ exportRoot: config.exportRoot!, runId: run_id, manifest });
        const entryBytes = (entry: BatchManifest["entries"][number]) => {
          if (entry.attachment_progress) return entry.attachment_progress.bytes;
          let bytes = 0;
          for (const artifact of Array.isArray(entry.artifacts) ? entry.artifacts : []) {
            if (artifact && typeof artifact === "object" && "attachment_bytes" in artifact) {
              bytes += Number((artifact as { attachment_bytes?: unknown }).attachment_bytes ?? 0);
            }
          }
          return bytes;
        };
        const budget: AttachmentBudget = { limit: attachments_per_call, attempted: 0, downloaded: 0, reused: 0 };

        let attemptedThisCall = 0;
        let sliceExhausted = false;
        // A paused call continues the same traversal. Failed documents have
        // already consumed their retry allowance in that traversal; preserve
        // them while advancing to pending documents. Once traversal ends in
        // partial, a new explicit call may retry those failed documents.
        const continuingPausedTraversal = existingManifest?.status === "paused";
        for (const planItem of plan.documents) {
          const entry = manifest.entries.find((candidate) => candidate.key === planItem.key)!;
          if (entry.status === "completed") continue;
          if (continuingPausedTraversal && entry.status === "failed") continue;
          if (attemptedThisCall >= documents_per_call) { sliceExhausted = true; break; }
          attemptedThisCall++;
          manifest.status = "running";
          entry.pause_reason = undefined;
          let completed = false;
          for (let attempt = 0; attempt <= max_retries; attempt += 1) {
            entry.attempts += 1;
            execution.update({ phase: "reading_document", document_key: planItem.key, progress: null });
            manifestArtifact = await writeBatchManifestCheckpoint({ exportRoot: config.exportRoot!, runId: run_id, manifest });
            try {
              const otherEntries = manifest.entries.filter(candidate => candidate.key !== entry.key);
              const remainingWorkItems = max_total_work_items - otherEntries.reduce((sum, candidate) => sum + (candidate.work_item_count ?? 0), 0);
              if (remainingWorkItems <= 0) throw new Error(`批量工作项总数达到上限 ${max_total_work_items}。`);
              const remainingAttachments = max_attachments - otherEntries.reduce((sum, candidate) => sum + (candidate.attachment_progress?.processed ?? candidate.downloaded_attachment_count ?? 0), 0);
              const remainingAttachmentBytes = max_attachment_bytes - otherEntries.reduce((sum, candidate) => sum + entryBytes(candidate), 0);
              const result = await exportDocumentSnapshot({
                projectId: planItem.project_id,
                documentLocation: planItem.document_location,
                outputDirectory: `${run_id}/${planItem.output_directory}`,
                formats: plan.formats,
                includeAttachments: include_attachments,
                maxWorkItems: Math.min(max_work_items_per_document, remainingWorkItems),
                maxAttachments: Math.max(0, remainingAttachments),
                maxAttachmentBytes: Math.max(0, remainingAttachmentBytes),
                markdownProfile: markdown_profile, attachmentBudget: budget, checkCancelled: execution.checkCancelled,
                onSnapshot: async snapshot => {
                  entry.work_item_count = snapshot.counts.work_items;
                  entry.attachment_count = snapshot.counts.attachments;
                  execution!.update({ phase: "processing_document", progress: { attachments_total: snapshot.counts.attachments } });
                  manifestArtifact = await writeBatchManifestCheckpoint({ exportRoot: config.exportRoot!, runId: run_id, manifest });
                },
                onAttachmentProgress: async progress => {
                  // Keep already-recorded disk usage reserved even if a later verification fails.
                  entry.attachment_progress = { ...progress,
                    processed: Math.max(entry.attachment_progress?.processed ?? 0, progress.processed),
                    bytes: Math.max(entry.attachment_progress?.bytes ?? 0, progress.bytes) };
                  execution!.update({ phase: "processing_attachments", progress });
                  if (progress.processed % 10 === 0) manifestArtifact = await writeBatchManifestCheckpoint({ exportRoot: config.exportRoot!, runId: run_id!, manifest });
                }
              });
              execution.update({ phase: "generating_evidence" });
              const evidence = await generateEvidenceArtifacts({
                artifactPaths: [...result.artifacts, ...result.attachment_artifacts].map((artifact) => artifact.path),
                outputDirectory: `${run_id}/${planItem.output_directory}`,
                fileStem: `${result.document.title ?? "polarion-document"}-evidence-report`,
                projectId: planItem.project_id,
                documentLocation: planItem.document_location,
                quality: result.markdown_quality
              });
              entry.status = "completed";
              entry.work_item_count = result.counts.work_items;
              entry.attachment_count = result.counts.attachments;
              entry.downloaded_attachment_count = result.attachment_artifacts.length;
              entry.artifacts = [{ artifacts: result.artifacts, attachment_artifacts: result.attachment_artifacts, attachment_bytes: result.attachment_bytes, skipped_attachments: result.skipped_attachments, evidence }];
              entry.error_code = undefined;
              entry.error_message = undefined;
              completed = true;
              break;
            } catch (error: unknown) {
              if (error instanceof ExportSlicePaused || error instanceof ExportCancelled) {
                entry.status = "pending"; entry.pause_reason = error instanceof ExportCancelled ? "cancelled" : "attachment_budget";
                entry.error_code = undefined; entry.error_message = undefined;
                sliceExhausted = true; break;
              }
              entry.status = "failed";
              entry.error_code = classifyExportError(error);
              entry.error_message = (error instanceof Error ? error.message : String(error)).slice(0, 1000);
              manifest.status = "partial";
              manifestArtifact = await writeBatchManifestCheckpoint({ exportRoot: config.exportRoot!, runId: run_id, manifest });
              if (attempt < max_retries && entry.error_code === "transient_transport") continue;
              break;
            }
          }
          manifestArtifact = await writeBatchManifestCheckpoint({ exportRoot: config.exportRoot!, runId: run_id, manifest });
          if (sliceExhausted) break;
          if (!completed && !continue_on_error) break;
          if (throttle_ms > 0) await new Promise((resolveDelay) => setTimeout(resolveDelay, throttle_ms));
        }
        const allCompleted = manifest.entries.every((entry) => entry.status === "completed");
        manifest.status = allCompleted ? "completed" : sliceExhausted ? "paused" : "partial";
        if (allCompleted && !manifest.completed_at) manifest.completed_at = new Date().toISOString();
        manifestArtifact = await writeBatchManifestCheckpoint({ exportRoot: config.exportRoot!, runId: run_id, manifest, final: allCompleted });
        const completedEntries = manifest.entries.filter(entry => entry.status === "completed");
        const data = {
          execute: true,
          resumed: existingManifest !== undefined,
          attempted_this_call: attemptedThisCall,
          attachment_transfer_this_call: budget,
          completed_artifacts_verified: verifiedCompletedArtifacts,
          resume_available: !allCompleted,
          request_digest: digest,
          manifest,
          manifest_artifact: manifestArtifact,
          totals: {
            documents: manifest.entries.length,
            completed: manifest.entries.filter((entry) => entry.status === "completed").length,
            failed: manifest.entries.filter((entry) => entry.status === "failed").length,
            pending: manifest.entries.filter((entry) => entry.status === "pending").length,
            work_items: completedEntries.reduce((sum, entry) => sum + (entry.work_item_count ?? 0), 0),
            reserved_work_items: manifest.entries.reduce((sum, entry) => sum + (entry.work_item_count ?? 0), 0),
            attachment_inventory: manifest.entries.filter((entry) => entry.status === "completed").reduce((sum, entry) => sum + (entry.attachment_count ?? 0), 0),
            downloaded_attachments: completedEntries.reduce((sum, entry) => sum + (entry.downloaded_attachment_count ?? 0), 0),
            attachment_bytes: completedEntries.reduce((sum, entry) => sum + entryBytes(entry), 0),
            checkpointed_attachments: manifest.entries.reduce((sum, entry) => sum + (entry.attachment_progress?.processed ?? entry.downloaded_attachment_count ?? 0), 0),
            checkpointed_attachment_bytes: manifest.entries.reduce((sum, entry) => sum + entryBytes(entry), 0)
          }
        };
        const markdown = `批量导出${allCompleted ? "完成" : "部分完成"}。\n\n- run_id：${run_id}\n- 成功：${data.totals.completed}/${data.totals.documents}\n- 失败：${data.totals.failed}\n- 清单：${manifestArtifact.path}\n- 请求摘要：${digest}`;
        return { content: [{ type: "text", text: textResult(data, markdown, response_format as ResponseFormat) }], structuredContent: data };
      } catch (error: unknown) {
        return errorResult("批量文档导出", error);
      } finally { execution?.release(); }
    }
  );

  server.registerTool(
    "polarion_export_document_pdf",
    {
      title: "导出 Polarion 文档 PDF",
      description:
        "当用户要把一个已知 Polarion LiveDoc 通过服务器原生导出能力保存为 PDF 证据或离线文档时使用；只读取 Polarion，文件仅写入配置的隔离导出根目录。",
      inputSchema: z.object({
        location: z.string().min(1).max(500).optional(),
        project_id: projectIdSchema,
        polarion_url: polarionUrlSchema,
        output_directory: z.string().min(1).max(500).optional().describe("POLARION_EXPORT_ROOT 下的相对目录。"),
        file_name: z.string().min(1).max(200).regex(/\.pdf$/i, "PDF 导出文件名必须以 .pdf 结尾。").optional(),
        paper_size: z.enum(["A4", "A3", "Letter", "Legal"]).default("A4"),
        orientation: z.enum(["portrait", "landscape"]).default("portrait"),
        fit_to_page_width: z.boolean().default(true),
        generate_bookmarks: z.boolean().default(true),
        include_header_footer: z.boolean().default(true),
        baseline_revision: z.string().regex(/^(?:0|[1-9][0-9]{0,15})$/).optional(),
        response_format: responseFormatSchema
      }).strict(),
      annotations: localArtifactAnnotations
    },
    async ({ location, project_id, polarion_url, output_directory, file_name, paper_size, orientation, fit_to_page_width, generate_bookmarks, include_header_footer, baseline_revision, response_format }) => {
      try {
        const context = resolvePolarionContext(config, { projectId: project_id, polarionUrl: polarion_url });
        const documentLocation = resolveDocumentLocation(config, context, location);
        const document = baseline_revision ? await client.getDocumentInRevision(context.projectId, documentLocation, baseline_revision) : await client.getDocument(context.projectId, documentLocation);
        if (!document.uri) throw new Error(`文档 '${documentLocation}' 未返回 URI。`);
        const content = await client.exportDocumentToPdf(document.uri, {
          paperSize: paper_size,
          orientation,
          fitToPageWidth: fit_to_page_width,
          generateBookmarks: generate_bookmarks,
          includeHeaderFooter: include_header_footer
        });
        if (content.subarray(0, 5).toString("ascii") !== "%PDF-") throw new Error("Polarion 返回内容不是有效的 PDF 文件头。");
        const artifact = await writeExportArtifact({
          exportRoot: config.exportRoot!,
          outputDirectory: output_directory,
          fileName: file_name ?? defaultExportName(document.title ?? document.id, "pdf"),
          data: content,
          sourceUri: document.uri
        });
        const data = { project_id: context.projectId, document_location: documentLocation, source_revision: baseline_revision ? "baseline" : "head", baseline_revision, document, artifact };
        const markdown = `已只读导出 Polarion 文档 PDF：${artifact.path}\n\n- 字节数：${artifact.bytes}\n- SHA-256：${artifact.sha256}\n- 复用既有同内容文件：${artifact.reused}`;
        return { content: [{ type: "text", text: textResult(data, markdown, response_format as ResponseFormat) }], structuredContent: data };
      } catch (error: unknown) {
        return errorResult("PDF 导出", error);
      }
    }
  );

  server.registerTool(
    "polarion_get_attachment",
    {
      title: "下载 Polarion 工作项附件",
      description:
        "当用户要下载指定工作项中的附件、图片或评审证据，并保留来源、大小和哈希信息时使用；只读取 Polarion，文件仅写入配置的隔离导出根目录。",
      inputSchema: z.object({
        work_item_id: workItemIdSchema,
        attachment_id: z.string().min(1).max(200),
        baseline_revision: z.string().regex(/^(?:0|[1-9][0-9]{0,15})$/).optional(),
        project_id: projectIdSchema,
        polarion_url: polarionUrlSchema,
        output_directory: z.string().min(1).max(500).optional().describe("POLARION_EXPORT_ROOT 下的相对目录。"),
        file_name: z.string().min(1).max(200).optional(),
        response_format: responseFormatSchema
      }).strict(),
      annotations: localArtifactAnnotations
    },
    async ({ work_item_id, attachment_id, baseline_revision, project_id, polarion_url, output_directory, file_name, response_format }) => {
      try {
        const context = resolvePolarionContext(config, { projectId: project_id, polarionUrl: polarion_url });
        const item = baseline_revision ? await client.getWorkItemInRevision(context.projectId, work_item_id, baseline_revision) : await client.getWorkItem(context.projectId, work_item_id);
        if (!item.uri) throw new Error(`工作项 '${work_item_id}' 未返回 URI。`);
        const metadata = item.attachments.find((attachment) => attachment.id === attachment_id);
        if (!metadata) throw new Error(`工作项 '${work_item_id}' 中不存在附件 '${attachment_id}'。`);
        const content = await client.getAttachmentContent(item.uri, attachment_id);
        const artifact = await writeExportArtifact({
          exportRoot: config.exportRoot!,
          outputDirectory: output_directory,
          fileName: file_name ?? defaultExportName(metadata.file_name ?? metadata.title ?? attachment_id, metadata.file_name ? "" : "bin"),
          data: content,
          sourceUri: metadata.uri ?? item.uri
        });
        const data = {
          project_id: context.projectId,
          work_item_id,
          attachment_id,
          attachment: metadata,
          source_revision: baseline_revision ? "baseline" : "head",
          baseline_revision,
          length_matches_metadata: metadata.length === undefined ? undefined : metadata.length === artifact.bytes,
          artifact
        };
        const markdown = `已只读下载附件：${artifact.path}\n\n- 字节数：${artifact.bytes}\n- SHA-256：${artifact.sha256}\n- 复用既有同内容文件：${artifact.reused}`;
        return { content: [{ type: "text", text: textResult(data, markdown, response_format as ResponseFormat) }], structuredContent: data };
      } catch (error: unknown) {
        return errorResult("附件下载", error);
      }
    }
  );

  server.registerTool(
    "polarion_get_work_item",
    {
      title: "读取 Polarion 工作项",
      description:
        "当用户已知一个工作项 ID，并要查看其标题、描述、状态、负责人、评论、审批、附件元数据、自定义字段或追踪关系时使用；若要按条件查找多个工作项，应使用 polarion_query_work_items。",
      inputSchema: z
        .object({
          work_item_id: z
            .string()
            .regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/)
            .describe("Polarion 工作项 ID，例如 SWE-1234。"),
          project_id: projectIdSchema,
          polarion_url: polarionUrlSchema,
          response_format: responseFormatSchema
        })
        .strict(),
      annotations: readOnlyAnnotations
    },
    async ({ work_item_id, project_id, polarion_url, response_format }) => {
      try {
        const context = resolvePolarionContext(config, {
          projectId: project_id,
          polarionUrl: polarion_url
        });
        const item = await client.getWorkItem(context.projectId, work_item_id);
        return {
          content: [
            {
              type: "text",
              text: textResult(item, workItemMarkdown(item), response_format as ResponseFormat)
            }
          ],
          structuredContent: item
        };
      } catch (error: unknown) {
        return errorResult("工作项读取", error);
      }
    }
  );

  server.registerTool(
    "polarion_list_work_item_actions",
    {
      title: "查看 Polarion 工作项可用流程动作",
      description:
        "当用户要判断某个工作项当前可以执行哪些审批、发布、退回或其他状态流转，以及动作不可用的原因时使用；该工具只读，不会执行任何流程动作。",
      inputSchema: z
        .object({
          work_item_id: workItemIdSchema,
          project_id: projectIdSchema,
          polarion_url: polarionUrlSchema,
          response_format: responseFormatSchema
        })
        .strict(),
      annotations: readOnlyAnnotations
    },
    async ({ work_item_id, project_id, polarion_url, response_format }) => {
      try {
        const context = resolvePolarionContext(config, {
          projectId: project_id,
          polarionUrl: polarion_url
        });
        const actions = await client.listWorkItemWorkflowActions(context.projectId, work_item_id);
        return {
          content: [
            {
              type: "text",
              text: textResult(actions, workflowActionsMarkdown(actions), response_format as ResponseFormat)
            }
          ],
          structuredContent: actions
        };
      } catch (error: unknown) {
        return errorResult("工作流动作读取", error);
      }
    }
  );

  server.registerTool(
    "polarion_perform_work_item_action",
    {
      title: "执行 Polarion 工作项流程动作",
      description:
        "当用户明确要求依据 Polarion 工作流把某个工作项提交评审、批准、发布、退回或执行其他已配置状态流转时使用；应先调用 polarion_list_work_item_actions 获取当前可用的 action_id。执行前必须精确确认 WORKFLOW:<projectId>:<workItemId>:<actionId>。",
      inputSchema: z
        .object({
          work_item_id: workItemIdSchema,
          action_id: z.number().int().nonnegative(),
          expected_updated: z.string().min(1).max(100).optional(),
          confirmation: z.string().min(1).max(500),
          project_id: projectIdSchema,
          polarion_url: polarionUrlSchema,
          response_format: responseFormatSchema
        })
        .strict(),
      annotations: destructiveUpdateAnnotations
    },
    async ({
      work_item_id,
      action_id,
      expected_updated,
      confirmation,
      project_id,
      polarion_url,
      response_format
    }) => {
      try {
        const context = resolvePolarionContext(config, {
          projectId: project_id,
          polarionUrl: polarion_url,
          requireExplicit: true
        });
        requireWriteConfirmation(
          confirmation,
          `WORKFLOW:${context.projectId}:${work_item_id}:${action_id}`
        );
        requireWriteAccess(config, context.projectId);
        const result = await client.performWorkItemWorkflowAction({
          projectId: context.projectId,
          workItemId: work_item_id,
          actionId: action_id,
          expectedUpdated: expected_updated
        });
        const markdown = result.verified
          ? `工作项 ${work_item_id} 已执行流程动作 ${result.action_name ?? action_id}，并回读确认状态为 ${result.actual_status ?? "未知"}。`
          : `工作项 ${work_item_id} 已执行流程动作 ${result.action_name ?? action_id}，但回读状态 ${result.actual_status ?? "未知"} 与目标状态 ${result.target_status ?? "未提供"} 不一致。`;
        return {
          content: [{ type: "text", text: textResult(result, markdown, response_format as ResponseFormat) }],
          structuredContent: result
        };
      } catch (error: unknown) {
        return errorResult("工作流动作执行", error);
      }
    }
  );

  server.registerTool(
    "polarion_add_work_item_comment",
    {
      title: "添加 Polarion 工作项评论",
      description:
        "当用户明确要求在某个既有需求或工作项上新增评审意见、说明或讨论记录时使用；只新增顶层评论，不修改工作项字段。执行前必须精确确认 COMMENT:<projectId>:<workItemId>。",
      inputSchema: z
        .object({
          work_item_id: workItemIdSchema,
          title: z.string().min(1).max(500),
          content: z.string().min(1).max(50_000),
          content_type: z.enum(["text/plain", "text/html"]).default("text/html"),
          expected_updated: z.string().min(1).max(100).optional(),
          confirmation: z.string().min(1).max(300),
          project_id: projectIdSchema,
          polarion_url: polarionUrlSchema,
          response_format: responseFormatSchema
        })
        .strict(),
      annotations: createAnnotations
    },
    async ({
      work_item_id,
      title,
      content,
      content_type,
      expected_updated,
      confirmation,
      project_id,
      polarion_url,
      response_format
    }) => {
      try {
        const context = resolvePolarionContext(config, {
          projectId: project_id,
          polarionUrl: polarion_url,
          requireExplicit: true
        });
        requireWriteConfirmation(confirmation, `COMMENT:${context.projectId}:${work_item_id}`);
        requireWriteAccess(config, context.projectId);
        const result = await client.addWorkItemComment({
          projectId: context.projectId,
          workItemId: work_item_id,
          title,
          content,
          contentType: content_type,
          expectedUpdated: expected_updated
        });
        const markdown = result.verified
          ? `已在 ${work_item_id} 新增并回读确认评论 ${result.comment_id ?? result.comment_uri ?? "未知"}。`
          : `Polarion 已返回新评论 URI，但在 ${work_item_id} 的回读中未确认标题和正文完全一致。`;
        return {
          content: [{ type: "text", text: textResult(result, markdown, response_format as ResponseFormat) }],
          structuredContent: result
        };
      } catch (error: unknown) {
        return errorResult("工作项评论新增", error);
      }
    }
  );

  server.registerTool(
    "polarion_set_comment_resolved",
    {
      title: "设置 Polarion 评论解决状态",
      description:
        "当用户明确要求把某条既有评审评论标记为已解决或重新打开时使用；不会删除评论或修改工作项状态。执行前必须精确确认 RESOLVE_COMMENT:<projectId>:<workItemId>:<commentId>:<true|false>。",
      inputSchema: z
        .object({
          work_item_id: workItemIdSchema,
          comment_id: z.string().min(1).max(200),
          resolved: z.boolean(),
          expected_updated: z.string().min(1).max(100).optional(),
          confirmation: z.string().min(1).max(500),
          project_id: projectIdSchema,
          polarion_url: polarionUrlSchema,
          response_format: responseFormatSchema
        })
        .strict(),
      annotations: updateAnnotations
    },
    async ({
      work_item_id,
      comment_id,
      resolved,
      expected_updated,
      confirmation,
      project_id,
      polarion_url,
      response_format
    }) => {
      try {
        const context = resolvePolarionContext(config, {
          projectId: project_id,
          polarionUrl: polarion_url,
          requireExplicit: true
        });
        requireWriteConfirmation(
          confirmation,
          `RESOLVE_COMMENT:${context.projectId}:${work_item_id}:${comment_id}:${resolved}`
        );
        requireWriteAccess(config, context.projectId);
        const result = await client.setWorkItemCommentResolved({
          projectId: context.projectId,
          workItemId: work_item_id,
          commentId: comment_id,
          resolved,
          expectedUpdated: expected_updated
        });
        const state = resolved ? "已解决" : "未解决";
        const markdown = result.verified
          ? `评论 ${comment_id} 已设置为${state}并完成独立回读验证。`
          : `Polarion 已执行评论状态请求，但独立回读结果与期望的${state}不一致。`;
        return {
          content: [{ type: "text", text: textResult(result, markdown, response_format as ResponseFormat) }],
          structuredContent: result
        };
      } catch (error: unknown) {
        return errorResult("评论解决状态设置", error);
      }
    }
  );

  server.registerTool(
    "polarion_query_work_items",
    {
      title: "查询 Polarion 工作项",
      description:
        "当用户要在整个项目中按类型、状态、标题或其他 Lucene 条件搜索、筛选或分页查找工作项时使用；已知单一工作项 ID 时应使用 polarion_get_work_item。",
      inputSchema: z
        .object({
          query: z.string().min(1).max(1000).describe("不包含项目条件的 Polarion Lucene 查询。"),
          sort: z.string().min(1).max(100).default("id").describe("Polarion 排序字段。"),
          limit: z.number().int().min(1).max(100).default(20),
          offset: z.number().int().min(0).max(900).default(0),
          project_id: projectIdSchema,
          polarion_url: polarionUrlSchema,
          response_format: responseFormatSchema
        })
        .strict(),
      annotations: readOnlyAnnotations
    },
    async ({ query, sort, limit, offset, project_id, polarion_url, response_format }) => {
      try {
        const context = resolvePolarionContext(config, {
          projectId: project_id,
          polarionUrl: polarion_url
        });
        const page = await client.queryWorkItemsPage(
          context.projectId,
          query,
          sort,
          defaultFields,
          offset,
          limit
        );
        const hasMore = offset + page.items.length < page.total;
        const data: PaginatedWorkItems = {
          project_id: context.projectId,
          query,
          total: page.total,
          count: page.items.length,
          offset,
          has_more: hasMore,
          next_offset: hasMore ? offset + page.items.length : undefined,
          items: page.items
        };
        return {
          content: [
            {
              type: "text",
              text: textResult(data, workItemsMarkdown(data), response_format as ResponseFormat)
            }
          ],
          structuredContent: data
        };
      } catch (error: unknown) {
        return errorResult("工作项查询", error);
      }
    }
  );

  server.registerTool(
    "polarion_list_document_requirements",
    {
      title: "列出 Polarion 文档工作项",
      description:
        "当用户要查看、盘点或分页读取某个已知 LiveDoc/Module 中包含哪些需求或工作项时使用；跨文档条件检索应使用 polarion_query_work_items。",
      inputSchema: z
        .object({
          location: z.string().min(1).max(500).optional(),
          offset: z.number().int().min(0).default(0),
          limit: z.number().int().min(1).max(100).default(30),
          project_id: projectIdSchema,
          polarion_url: polarionUrlSchema,
          response_format: responseFormatSchema
        })
        .strict(),
      annotations: readOnlyAnnotations
    },
    async ({ location, offset, limit, project_id, polarion_url, response_format }) => {
      try {
        const context = resolvePolarionContext(config, {
          projectId: project_id,
          polarionUrl: polarion_url
        });
        const documentLocation = resolveDocumentLocation(config, context, location);
        const result = await client.getDocumentWorkItems(
          context.projectId,
          documentLocation,
          defaultFields
        );
        const total = result.items.length;
        const items = result.items.slice(offset, offset + limit);
        const hasMore = offset + items.length < total;
        const data: PaginatedWorkItems = {
          project_id: context.projectId,
          document_location: documentLocation,
          total,
          count: items.length,
          offset,
          has_more: hasMore,
          next_offset: hasMore ? offset + items.length : undefined,
          items
        };
        return {
          content: [
            {
              type: "text",
              text: textResult(data, workItemsMarkdown(data), response_format as ResponseFormat)
            }
          ],
          structuredContent: data
        };
      } catch (error: unknown) {
        return errorResult("文档工作项列表读取", error);
      }
    }
  );

  server.registerTool(
    "polarion_list_custom_field_definitions",
    {
      title: "列出工作项类型的自定义字段",
      description: "当用户准备写入测试步骤或其他自定义字段，需要先确认目标项目和工作项类型实际配置的字段 ID、名称、数据类型、必填和多值属性时使用；只读，不修改工作项。",
      inputSchema: z.object({ project_id: projectIdSchema, polarion_url: polarionUrlSchema, work_item_type: z.string().min(1).max(100), response_format: responseFormatSchema }).strict(),
      annotations: readOnlyAnnotations
    },
    async ({ project_id, polarion_url, work_item_type, response_format }) => {
      try {
        const context = resolvePolarionContext(config, { projectId: project_id, polarionUrl: polarion_url });
        const fields = await client.listCustomFieldDefinitions(context.projectId, work_item_type);
        const data = { project_id: context.projectId, work_item_type, count: fields.length, fields };
        return { content: [{ type: "text", text: textResult(data, `工作项类型 ${work_item_type} 配置了 ${fields.length} 个自定义字段。`, response_format as ResponseFormat) }], structuredContent: data };
      } catch (error: unknown) { return errorResult("自定义字段定义读取", error); }
    }
  );

  server.registerTool(
    "polarion_set_work_item_custom_fields",
    {
      title: "设置工作项自定义字段",
      description: "当用户明确要求修改已有工作项的一个或多个自定义字段时使用；先核对字段定义和类型，再逐字段写入并独立回读。执行前必须精确确认 CUSTOM_FIELDS:<projectId>:<workItemId>。",
      inputSchema: z.object({
        project_id: projectIdSchema, polarion_url: polarionUrlSchema, work_item_id: workItemIdSchema,
        fields: z.array(customFieldInputSchema).min(1).max(50), expected_updated: z.string().min(1).max(100).optional(),
        confirmation: z.string().min(1).max(300), response_format: responseFormatSchema
      }).strict(),
      annotations: updateAnnotations
    },
    async ({ project_id, polarion_url, work_item_id, fields, expected_updated, confirmation, response_format }) => {
      try {
        const context = resolvePolarionContext(config, { projectId: project_id, polarionUrl: polarion_url, requireExplicit: true });
        requireWriteConfirmation(confirmation, `CUSTOM_FIELDS:${context.projectId}:${work_item_id}`);
        requireWriteAccess(config, context.projectId);
        const result = await client.setWorkItemCustomFields({ projectId: context.projectId, workItemId: work_item_id, fields: fields as PolarionCustomFieldInput[], expectedUpdated: expected_updated });
        return { content: [{ type: "text", text: textResult(result, `自定义字段写入${result.verified ? "并回读验证完成" : "完成，但回读验证未全部通过"}。`, response_format as ResponseFormat) }], structuredContent: result };
      } catch (error: unknown) { return errorResult("自定义字段写入", error); }
    }
  );

  server.registerTool(
    "polarion_create_testcases_batch",
    {
      title: "批量创建结构化测试用例并关联需求",
      description: "当用户要根据需求批量创建 Polarion 测试用例、写入结构化步骤和自定义字段，并自动建立需求追踪关系时使用；默认只做全量预检并返回摘要，execute=true 时必须提交相同摘要和精确确认串。",
      inputSchema: z.object({
        project_id: projectIdSchema, polarion_url: polarionUrlSchema,
        testcase_type: z.string().min(1).max(100).default("testcase"), document_location: z.string().min(1).max(500).optional(),
        test_steps_field: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/).optional(), link_role: linkRoleSchema,
        cases: z.array(z.object({
          client_key: z.string().min(1).max(100), title: z.string().min(1).max(500), description: z.string().max(50_000).optional(),
          requirement_ids: z.array(workItemIdSchema).min(1).max(50), steps: z.array(testStepSchema).max(200).default([]),
          custom_fields: z.array(customFieldInputSchema).max(50).default([])
        }).strict()).min(1).max(50),
        execute: z.boolean().default(false), expected_digest: z.string().regex(/^[a-f0-9]{64}$/).optional(), confirmation: z.string().max(500).optional(),
        continue_on_error: z.boolean().default(false), response_format: responseFormatSchema
      }).strict(),
      annotations: createAnnotations
    },
    async ({ project_id, polarion_url, testcase_type, document_location, test_steps_field, link_role, cases, execute, expected_digest, confirmation, continue_on_error, response_format }) => {
      try {
        const context = resolvePolarionContext(config, { projectId: project_id, polarionUrl: polarion_url, requireExplicit: true });
        const plan = createTestCaseBatchPlan({ project_id: context.projectId, testcase_type, document_location, test_steps_field, link_role, cases: cases as TestCaseDraft[] });
        const confirmationRequired = `BATCH_CREATE_TESTCASES:${context.projectId}:${plan.cases.length}:${plan.digest}`;
        if (execute) {
          if (expected_digest !== plan.digest) throw new Error(`expected_digest 与当前计划不一致；当前摘要为 ${plan.digest}。`);
          requireWriteConfirmation(confirmation ?? "", confirmationRequired);
          requireWriteAccess(config, context.projectId, document_location);
        }
        const definitions = await client.listCustomFieldDefinitions(context.projectId, testcase_type);
        const definitionMap = new Map(definitions.map((field) => [field.id, field]));
        const requestedFields = new Map<string, PolarionCustomFieldInput["value_type"]>();
        for (const item of plan.cases) {
          for (const field of item.custom_fields) requestedFields.set(field.key, field.value_type);
          if (item.steps.length && test_steps_field) requestedFields.set(test_steps_field, "text");
        }
        const fieldErrors = [...requestedFields].flatMap(([key, type]) => {
          const definition = definitionMap.get(key);
          if (!definition) return [`字段 ${key} 未在 ${testcase_type} 类型中定义`];
          return customFieldDefinitionAccepts(definition.type, type) ? [] : [`字段 ${key} 的类型 ${definition.type ?? "unknown"} 与 ${type} 不兼容`];
        });
        const roles = await client.listLinkRoles(context.projectId);
        if (!roles.some((role) => role.id === link_role)) fieldErrors.push(`追踪角色 ${link_role} 未在项目中配置`);
        const requirementIds = [...new Set(plan.cases.flatMap((item) => item.requirement_ids))].sort((a, b) => a.localeCompare(b, "en"));
        const requirements: PolarionWorkItem[] = [];
        for (const id of requirementIds) requirements.push(await client.getWorkItem(context.projectId, id));
        const missing = requirementIds.filter((id, index) => requirements[index]?.id !== id);
        if (missing.length) fieldErrors.push(`以下需求无法读取：${missing.join("、")}`);
        const preflight = { ...plan, confirmation_required: confirmationRequired, ready: fieldErrors.length === 0, errors: fieldErrors, custom_field_definitions: definitions, requirements: requirements.map((item) => ({ id: item.id, title: item.title, updated: item.updated })) };
        if (!execute) return { content: [{ type: "text", text: textResult(preflight, `测试用例批量预检完成：${plan.cases.length} 条，${fieldErrors.length ? `发现 ${fieldErrors.length} 个阻塞项` : "可以执行"}。`, response_format as ResponseFormat) }], structuredContent: preflight };
        if (fieldErrors.length) throw new Error(`Preflight failed: ${fieldErrors.join("; ")}`);
        const journal: Array<Record<string, unknown>> = [];
        for (const draft of plan.cases) {
          try {
            const created = await client.createWorkItem({ projectId: context.projectId, title: draft.title, description: draft.description, type: testcase_type, documentLocation: document_location });
            if (!created.verified || !created.work_item_id) throw new Error(`创建回读验证失败：${(created.verification_errors ?? []).join("、")}`);
            const fields = [...draft.custom_fields];
            if (draft.steps.length && test_steps_field) fields.push({ key: test_steps_field, value_type: "text", value: renderTestStepsHtml(draft.steps) });
            const customFields = fields.length ? await client.setWorkItemCustomFields({ projectId: context.projectId, workItemId: created.work_item_id, fields }) : undefined;
            if (customFields && !customFields.verified) throw new Error("自定义字段回读验证失败");
            const links = [];
            for (const requirementId of draft.requirement_ids) links.push(await client.addWorkItemLink({ projectId: context.projectId, sourceWorkItemId: created.work_item_id, targetWorkItemId: requirementId, role: link_role }));
            if (links.some((link) => !link.verified)) throw new Error("需求追踪关系回读验证失败");
            journal.push({ client_key: draft.client_key, work_item_id: created.work_item_id, status: "verified", custom_fields: customFields, links });
          } catch (error: unknown) {
            journal.push({ client_key: draft.client_key, status: "partial_or_failed", error: error instanceof Error ? error.message : String(error) });
            if (!continue_on_error) break;
          }
        }
        const verified = journal.length === plan.cases.length && journal.every((entry) => entry.status === "verified");
        const result = { project_id: context.projectId, digest: plan.digest, executed: true, verified, journal };
        return { content: [{ type: "text", text: textResult(result, `批量测试用例执行${verified ? "并验证完成" : "未完全成功，已返回逐项日志"}。`, response_format as ResponseFormat) }], structuredContent: result };
      } catch (error: unknown) { return errorResult("批量测试用例创建", error); }
    }
  );

  server.registerTool(
    "polarion_create_work_item",
    {
      title: "创建 Polarion 工作项",
      description:
        "当用户明确要求在某个项目或 LiveDoc 中新增需求、任务等工作项时使用；不要用于修改已有工作项。执行前必须精确确认 CREATE:<projectId>。",
      inputSchema: z
        .object({
          project_id: projectIdSchema,
          polarion_url: polarionUrlSchema,
          document_location: z.string().min(1).max(500).optional(),
          title: z.string().min(1).max(500),
          description: z.string().max(50_000).optional(),
          type: z
            .string()
            .min(1)
            .max(100)
            .describe("目标 Polarion 项目配置的工作项类型，例如 requirement 或 task。"),
          confirmation: z.string().min(1).max(300),
          response_format: responseFormatSchema
        })
        .strict(),
      annotations: createAnnotations
    },
    async ({
      project_id,
      polarion_url,
      document_location,
      title,
      description,
      type,
      confirmation,
      response_format
    }) => {
      try {
        const context = resolvePolarionContext(config, {
          projectId: project_id,
          polarionUrl: polarion_url,
          requireExplicit: true
        });
        requireWriteConfirmation(confirmation, `CREATE:${context.projectId}`);
        const location = document_location ?? context.documentLocation;
        requireWriteAccess(config, context.projectId, location);
        const result = await client.createWorkItem({
          projectId: context.projectId,
          title,
          description,
          type,
          documentLocation: location
        });
        const markdown = result.verified
          ? `Created and verified Polarion work item ${result.work_item_id ?? result.work_item_uri ?? "unknown"} in project ${context.projectId}.`
          : `Created Polarion work item ${result.work_item_id ?? result.work_item_uri ?? "unknown"} in project ${context.projectId}, but readback verification failed: ${(result.verification_errors ?? ["unknown mismatch"]).join(", ")}.`;
        return {
          content: [
            { type: "text", text: textResult(result, markdown, response_format as ResponseFormat) }
          ],
          structuredContent: result
        };
      } catch (error: unknown) {
        return errorResult("工作项创建", error);
      }
    }
  );

  server.registerTool(
    "polarion_update_work_item",
    {
      title: "修改 Polarion 工作项",
      description:
        "当用户明确要求修改已有工作项的标题、描述、类型或状态时使用；维护追踪关系应改用关联工具。执行前必须精确确认 UPDATE:<projectId>:<workItemId>。",
      inputSchema: z
        .object({
          project_id: projectIdSchema,
          polarion_url: polarionUrlSchema,
          work_item_id: workItemIdSchema,
          title: z.string().min(1).max(500).optional(),
          description: z.string().max(50_000).optional(),
          type: z.string().min(1).max(100).optional(),
          status: z.string().min(1).max(100).optional(),
          expected_updated: z.string().min(1).max(100).optional(),
          confirmation: z.string().min(1).max(300),
          response_format: responseFormatSchema
        })
        .strict(),
      annotations: updateAnnotations
    },
    async ({
      project_id,
      polarion_url,
      work_item_id,
      title,
      description,
      type,
      status,
      expected_updated,
      confirmation,
      response_format
    }) => {
      try {
        if ([title, description, type, status].every((value) => value === undefined)) {
          throw new Error("At least one of title, description, type, or status must be provided.");
        }
        const context = resolvePolarionContext(config, {
          projectId: project_id,
          polarionUrl: polarion_url,
          requireExplicit: true
        });
        requireWriteConfirmation(
          confirmation,
          `UPDATE:${context.projectId}:${work_item_id}`
        );
        requireWriteAccess(config, context.projectId);
        const result = await client.updateWorkItem({
          projectId: context.projectId,
          workItemId: work_item_id,
          title,
          description,
          type,
          status,
          expectedUpdated: expected_updated
        });
        const markdown = result.verified
          ? `Updated and verified Polarion work item ${work_item_id} in project ${context.projectId}.`
          : `Updated Polarion work item ${work_item_id} in project ${context.projectId}, but readback verification failed: ${(result.verification_errors ?? ["unknown mismatch"]).join(", ")}.`;
        return {
          content: [
            { type: "text", text: textResult(result, markdown, response_format as ResponseFormat) }
          ],
          structuredContent: result
        };
      } catch (error: unknown) {
        return errorResult("工作项修改", error);
      }
    }
  );

  server.registerTool(
    "polarion_list_link_roles",
    {
      title: "列出 Polarion 追踪关系角色",
      description:
        "当用户询问项目支持哪些追踪关系、需要 role ID，或准备建立/解除关系但角色不确定时使用；该工具只读，不会修改任何关系。",
      inputSchema: z
        .object({
          project_id: projectIdSchema,
          polarion_url: polarionUrlSchema,
          include_hidden: z.boolean().default(false),
          response_format: responseFormatSchema
        })
        .strict(),
      annotations: readOnlyAnnotations
    },
    async ({ project_id, polarion_url, include_hidden, response_format }) => {
      try {
        const context = resolvePolarionContext(config, {
          projectId: project_id,
          polarionUrl: polarion_url
        });
        const allRoles = await client.listLinkRoles(context.projectId);
        const roles = include_hidden ? allRoles : allRoles.filter((role) => role.hidden !== true);
        const data = { project_id: context.projectId, count: roles.length, roles };
        const lines = [
          `# Polarion 追踪关系角色`,
          "",
          `项目：${context.projectId}`,
          `数量：${roles.length}`,
          "",
          ...roles.map(
            (role) =>
              `- ${role.id ?? "未知"}：${role.name ?? "未命名"}${role.default ? "（默认）" : ""}${role.hidden ? "（隐藏）" : ""}`
          )
        ];
        return {
          content: [
            {
              type: "text",
              text: textResult(data, lines.join("\n"), response_format as ResponseFormat)
            }
          ],
          structuredContent: data
        };
      } catch (error: unknown) {
        return errorResult("追踪关系角色读取", error);
      }
    }
  );

  server.registerTool(
    "polarion_add_work_item_link",
    {
      title: "建立 Polarion 工作项追踪关系",
      description:
        "当用户明确要求把需求、模型、测试或其他两个既有工作项按指定角色建立追踪关系时使用；不要用于创建或修改工作项字段。执行前必须精确确认 LINK:<projectId>:<sourceId>:<role>:<targetId>。",
      inputSchema: z
        .object({
          project_id: projectIdSchema,
          polarion_url: polarionUrlSchema,
          source_work_item_id: workItemIdSchema,
          target_work_item_id: workItemIdSchema,
          role: linkRoleSchema,
          expected_updated: z.string().min(1).max(100).optional(),
          confirmation: z.string().min(1).max(500),
          response_format: responseFormatSchema
        })
        .strict(),
      annotations: updateAnnotations
    },
    async ({
      project_id,
      polarion_url,
      source_work_item_id,
      target_work_item_id,
      role,
      expected_updated,
      confirmation,
      response_format
    }) => {
      try {
        if (source_work_item_id === target_work_item_id) {
          throw new Error("Source and target work items must be different.");
        }
        const context = resolvePolarionContext(config, {
          projectId: project_id,
          polarionUrl: polarion_url,
          requireExplicit: true
        });
        requireWriteConfirmation(
          confirmation,
          `LINK:${context.projectId}:${source_work_item_id}:${role}:${target_work_item_id}`
        );
        requireWriteAccess(config, context.projectId);
        const result = await client.addWorkItemLink({
          projectId: context.projectId,
          sourceWorkItemId: source_work_item_id,
          targetWorkItemId: target_work_item_id,
          role,
          expectedUpdated: expected_updated
        });
        const markdown = result.verified
          ? `已建立并回读确认追踪关系：${source_work_item_id} --${role}--> ${target_work_item_id}。`
          : `Polarion 已执行建立链接请求，但回读未发现预期关系：${source_work_item_id} --${role}--> ${target_work_item_id}。`;
        return {
          content: [
            { type: "text", text: textResult(result, markdown, response_format as ResponseFormat) }
          ],
          structuredContent: result
        };
      } catch (error: unknown) {
        return errorResult("追踪关系建立", error);
      }
    }
  );

  server.registerTool(
    "polarion_remove_work_item_link",
    {
      title: "解除 Polarion 工作项追踪关系",
      description:
        "当用户明确要求解除两个既有工作项之间某个特定追踪关系时使用；只删除关系，不删除工作项本身。执行前必须精确确认 UNLINK:<projectId>:<sourceId>:<role>:<targetId>。",
      inputSchema: z
        .object({
          project_id: projectIdSchema,
          polarion_url: polarionUrlSchema,
          source_work_item_id: workItemIdSchema,
          target_work_item_id: workItemIdSchema,
          role: linkRoleSchema,
          expected_updated: z.string().min(1).max(100).optional(),
          confirmation: z.string().min(1).max(500),
          response_format: responseFormatSchema
        })
        .strict(),
      annotations: deleteAnnotations
    },
    async ({
      project_id,
      polarion_url,
      source_work_item_id,
      target_work_item_id,
      role,
      expected_updated,
      confirmation,
      response_format
    }) => {
      try {
        const context = resolvePolarionContext(config, {
          projectId: project_id,
          polarionUrl: polarion_url,
          requireExplicit: true
        });
        requireWriteConfirmation(
          confirmation,
          `UNLINK:${context.projectId}:${source_work_item_id}:${role}:${target_work_item_id}`
        );
        requireWriteAccess(config, context.projectId);
        const result = await client.removeWorkItemLink({
          projectId: context.projectId,
          sourceWorkItemId: source_work_item_id,
          targetWorkItemId: target_work_item_id,
          role,
          expectedUpdated: expected_updated
        });
        const markdown = result.verified
          ? `已解除并回读确认追踪关系：${source_work_item_id} --${role}--> ${target_work_item_id}。`
          : `Polarion 已执行解除链接请求，但回读仍发现该关系：${source_work_item_id} --${role}--> ${target_work_item_id}。`;
        return {
          content: [
            { type: "text", text: textResult(result, markdown, response_format as ResponseFormat) }
          ],
          structuredContent: result
        };
      } catch (error: unknown) {
        return errorResult("追踪关系解除", error);
      }
    }
  );

  server.registerTool(
    "polarion_delete_work_item",
    {
      title: "删除 Polarion 工作项",
      description:
        "当用户明确要求永久删除指定工作项，而不是关闭、作废或修改状态时使用；这是破坏性操作，执行前必须精确确认 DELETE:<projectId>:<workItemId>。",
      inputSchema: z
        .object({
          project_id: projectIdSchema,
          polarion_url: polarionUrlSchema,
          work_item_id: workItemIdSchema,
          expected_updated: z.string().min(1).max(100).optional(),
          confirmation: z.string().min(1).max(300),
          response_format: responseFormatSchema
        })
        .strict(),
      annotations: deleteAnnotations
    },
    async ({ project_id, polarion_url, work_item_id, expected_updated, confirmation, response_format }) => {
      try {
        const context = resolvePolarionContext(config, {
          projectId: project_id,
          polarionUrl: polarion_url,
          requireExplicit: true
        });
        requireWriteConfirmation(
          confirmation,
          `DELETE:${context.projectId}:${work_item_id}`
        );
        requireWriteAccess(config, context.projectId);
        const result = await client.deleteWorkItem(
          context.projectId,
          work_item_id,
          expected_updated
        );
        const markdown = `Deleted Polarion work item ${work_item_id} from project ${context.projectId}.`;
        return {
          content: [
            { type: "text", text: textResult(result, markdown, response_format as ResponseFormat) }
          ],
          structuredContent: result
        };
      } catch (error: unknown) {
        return errorResult("工作项删除", error);
      }
    }
  );

  server.registerTool(
    "polarion_get_current_user",
    {
      title: "读取当前 Polarion 用户",
      description: "当用户要确认当前 MCP 以哪个 Polarion 账号运行、核对审计身份或排查权限时使用；该工具只读，口令认证时返回配置账号的公开用户信息。",
      inputSchema: z.object({ response_format: responseFormatSchema }).strict(),
      annotations: readOnlyAnnotations
    },
    async ({ response_format }) => {
      try {
        const user = await client.getCurrentUser();
        return { content: [{ type: "text", text: textResult(user, `当前 Polarion 用户：${user.name ?? user.id ?? "未知"}（${user.id ?? "无 ID"}）`, response_format as ResponseFormat) }], structuredContent: user };
      } catch (error: unknown) { return errorResult("当前用户读取", error); }
    }
  );

  server.registerTool(
    "polarion_list_project_users",
    {
      title: "列出 Polarion 项目用户",
      description: "当用户要查找项目成员、审批人或负责人 ID，或准备分配工作项但不确定账号时使用；该工具只读，不会改变成员或权限。",
      inputSchema: z.object({ project_id: projectIdSchema, polarion_url: polarionUrlSchema, response_format: responseFormatSchema }).strict(),
      annotations: readOnlyAnnotations
    },
    async ({ project_id, polarion_url, response_format }) => {
      try {
        const context = resolvePolarionContext(config, { projectId: project_id, polarionUrl: polarion_url });
        const users = await client.listProjectUsers(context.projectId);
        const data = { project_id: context.projectId, count: users.length, users };
        return { content: [{ type: "text", text: textResult(data, `项目 ${context.projectId} 共 ${users.length} 个用户。`, response_format as ResponseFormat) }], structuredContent: data };
      } catch (error: unknown) { return errorResult("项目用户读取", error); }
    }
  );

  server.registerTool(
    "polarion_list_allowed_assignees",
    {
      title: "列出工作项允许的负责人",
      description: "当用户准备给某个工作项分配负责人，或排查某账号为何不能被分配时使用；返回该工作项当前允许的负责人列表，不执行分配。",
      inputSchema: z.object({ work_item_id: workItemIdSchema, project_id: projectIdSchema, polarion_url: polarionUrlSchema, response_format: responseFormatSchema }).strict(),
      annotations: readOnlyAnnotations
    },
    async ({ work_item_id, project_id, polarion_url, response_format }) => {
      try {
        const context = resolvePolarionContext(config, { projectId: project_id, polarionUrl: polarion_url });
        const users = await client.listAllowedAssignees(context.projectId, work_item_id);
        const data = { project_id: context.projectId, work_item_id, count: users.length, users };
        return { content: [{ type: "text", text: textResult(data, `工作项 ${work_item_id} 可分配给 ${users.length} 个用户。`, response_format as ResponseFormat) }], structuredContent: data };
      } catch (error: unknown) { return errorResult("允许负责人读取", error); }
    }
  );

  server.registerTool(
    "polarion_manage_work_item_assignee",
    {
      title: "维护工作项负责人",
      description: "当用户明确要求给既有工作项增加或移除负责人时使用；建议先读取允许负责人。执行前必须精确确认 ASSIGNEE:<projectId>:<workItemId>:<add|remove>:<userId>。",
      inputSchema: z.object({ work_item_id: workItemIdSchema, user_id: z.string().min(1).max(100), operation: z.enum(["add", "remove"]), confirmation: z.string().min(1).max(500), project_id: projectIdSchema, polarion_url: polarionUrlSchema, response_format: responseFormatSchema }).strict(),
      annotations: destructiveUpdateAnnotations
    },
    async ({ work_item_id, user_id, operation, confirmation, project_id, polarion_url, response_format }) => {
      try {
        const context = resolvePolarionContext(config, { projectId: project_id, polarionUrl: polarion_url, requireExplicit: true });
        requireWriteConfirmation(confirmation, `ASSIGNEE:${context.projectId}:${work_item_id}:${operation}:${user_id}`); requireWriteAccess(config, context.projectId);
        const result = await client.manageAssignee({ projectId: context.projectId, workItemId: work_item_id, userId: user_id, operation });
        return { content: [{ type: "text", text: textResult(result, `负责人${operation === "add" ? "增加" : "移除"}${result.verified ? "并回读验证完成" : "后回读不一致"}。`, response_format as ResponseFormat) }], structuredContent: result };
      } catch (error: unknown) { return errorResult("负责人维护", error); }
    }
  );

  server.registerTool(
    "polarion_manage_work_item_approval",
    {
      title: "维护工作项审批",
      description: "当用户明确要求增加审批人、设置审批状态或移除审批人时使用；执行前必须精确确认 APPROVAL:<projectId>:<workItemId>:<operation>:<userId>:<status-or-none>。",
      inputSchema: z.object({ work_item_id: workItemIdSchema, user_id: z.string().min(1).max(100), operation: z.enum(["add", "set_status", "remove"]), status: z.string().min(1).max(100).optional(), confirmation: z.string().min(1).max(500), project_id: projectIdSchema, polarion_url: polarionUrlSchema, response_format: responseFormatSchema }).strict(),
      annotations: destructiveUpdateAnnotations
    },
    async ({ work_item_id, user_id, operation, status, confirmation, project_id, polarion_url, response_format }) => {
      try {
        const context = resolvePolarionContext(config, { projectId: project_id, polarionUrl: polarion_url, requireExplicit: true });
        requireWriteConfirmation(confirmation, `APPROVAL:${context.projectId}:${work_item_id}:${operation}:${user_id}:${status ?? "none"}`); requireWriteAccess(config, context.projectId);
        const result = await client.manageApproval({ projectId: context.projectId, workItemId: work_item_id, userId: user_id, operation, status });
        return { content: [{ type: "text", text: textResult(result, `审批维护${result.verified ? "并回读验证完成" : "后回读不一致"}。`, response_format as ResponseFormat) }], structuredContent: result };
      } catch (error: unknown) { return errorResult("审批维护", error); }
    }
  );

  server.registerTool(
    "polarion_manage_work_item_attachment",
    {
      title: "维护工作项附件",
      description: "当用户明确要求上传、新版本替换或删除工作项附件/验证证据时使用；只接受 Base64 内容。执行前必须精确确认 ATTACHMENT:<projectId>:<workItemId>:<operation>:<attachmentId-or-new>。",
      inputSchema: z.object({ work_item_id: workItemIdSchema, operation: z.enum(["create", "update", "delete"]), attachment_id: z.string().min(1).max(200).optional(), file_name: z.string().min(1).max(255).optional(), title: z.string().max(500).optional(), data_base64: z.string().max(20_000_000).optional(), confirmation: z.string().min(1).max(500), project_id: projectIdSchema, polarion_url: polarionUrlSchema, response_format: responseFormatSchema }).strict(),
      annotations: destructiveUpdateAnnotations
    },
    async ({ work_item_id, operation, attachment_id, file_name, title, data_base64, confirmation, project_id, polarion_url, response_format }) => {
      try {
        const context = resolvePolarionContext(config, { projectId: project_id, polarionUrl: polarion_url, requireExplicit: true });
        requireWriteConfirmation(confirmation, `ATTACHMENT:${context.projectId}:${work_item_id}:${operation}:${attachment_id ?? "new"}`); requireWriteAccess(config, context.projectId);
        if (data_base64 && !/^[A-Za-z0-9+/]*={0,2}$/.test(data_base64)) throw new Error("data_base64 is not valid Base64 text.");
        const result = await client.manageAttachment({ projectId: context.projectId, workItemId: work_item_id, operation, attachmentId: attachment_id, fileName: file_name, title, dataBase64: data_base64 });
        return { content: [{ type: "text", text: textResult(result, `附件${operation}操作${result.verified ? "并回读验证完成" : "后回读不一致"}。`, response_format as ResponseFormat) }], structuredContent: result };
      } catch (error: unknown) { return errorResult("附件维护", error); }
    }
  );

  server.registerTool(
    "polarion_get_work_item_history",
    {
      title: "读取工作项变更历史",
      description: "当用户要审计需求何时、由谁、改了哪些字段，或生成变更影响分析时使用；该工具只读，不修改历史或工作项。",
      inputSchema: z.object({ work_item_id: workItemIdSchema, project_id: projectIdSchema, polarion_url: polarionUrlSchema, response_format: responseFormatSchema }).strict(),
      annotations: readOnlyAnnotations
    },
    async ({ work_item_id, project_id, polarion_url, response_format }) => {
      try {
        const context = resolvePolarionContext(config, { projectId: project_id, polarionUrl: polarion_url });
        const changes = await client.getWorkItemHistory(context.projectId, work_item_id);
        const data = { project_id: context.projectId, work_item_id, count: changes.length, changes };
        return { content: [{ type: "text", text: textResult(data, `工作项 ${work_item_id} 共 ${changes.length} 条历史变更。`, response_format as ResponseFormat) }], structuredContent: data };
      } catch (error: unknown) { return errorResult("历史读取", error); }
    }
  );

  server.registerTool(
    "polarion_query_baselines",
    {
      title: "查询 Polarion 基线",
      description: "当用户要盘点项目基线、核对需求基准版本或为审查报告选择比较基线时使用；当前仅提供只读查询，不创建、修改或删除基线。",
      inputSchema: z.object({ query: z.string().min(1).max(1000), sort: z.string().min(1).max(100).default("name"), response_format: responseFormatSchema }).strict(),
      annotations: readOnlyAnnotations
    },
    async ({ query, sort, response_format }) => {
      try {
        const baselines = await client.queryBaselines(query, sort);
        const data = { count: baselines.length, baselines };
        return { content: [{ type: "text", text: textResult(data, `查询到 ${baselines.length} 条 Polarion 基线。`, response_format as ResponseFormat) }], structuredContent: data };
      } catch (error: unknown) { return errorResult("基线查询", error); }
    }
  );

  server.registerTool(
    "polarion_manage_simulink_trace",
    {
      title: "维护 Polarion 与 Simulink 追踪入口",
      description: "当用户明确要求把 Simulink 模型、子系统、块或测试的可导航 URL 挂到 Polarion 工作项，或解除该入口时使用；Simulink 侧链接应外置保存到 .slmx。执行前必须精确确认 SIMULINK_TRACE:<projectId>:<workItemId>:<add|remove>:<url>。",
      inputSchema: z.object({ work_item_id: workItemIdSchema, operation: z.enum(["add", "remove"]), url: z.string().max(4000).refine(isSafeTraceUrl, "Only safe HTTP(S) trace URLs are allowed; executable matlab: URLs are rejected."), role: z.string().min(1).max(100).optional(), confirmation: z.string().min(1).max(5000), project_id: projectIdSchema, polarion_url: polarionUrlSchema, response_format: responseFormatSchema }).strict(),
      annotations: destructiveUpdateAnnotations
    },
    async ({ work_item_id, operation, url, role, confirmation, project_id, polarion_url, response_format }) => {
      try {
        const context = resolvePolarionContext(config, { projectId: project_id, polarionUrl: polarion_url, requireExplicit: true });
        requireWriteConfirmation(confirmation, `SIMULINK_TRACE:${context.projectId}:${work_item_id}:${operation}:${url}`); requireWriteAccess(config, context.projectId);
        const result = await client.manageHyperlink({ projectId: context.projectId, workItemId: work_item_id, operation, url, role });
        if (result.verified !== true) throw new Error("Hyperlink mutation completed but independent readback did not match the requested state.");
        return { content: [{ type: "text", text: textResult(result, `Simulink 追踪入口${operation === "add" ? "建立" : "解除"}${result.verified ? "并回读验证完成" : "后回读不一致"}。`, response_format as ResponseFormat) }], structuredContent: result };
      } catch (error: unknown) { return errorResult("Simulink 追踪入口维护", error); }
    }
  );

  server.registerTool(
    "polarion_batch_workflow",
    {
      title: "预检或批量执行工作流",
      description: "当用户要把一组工作项批量提交、批准或发布时使用；execute=false 只做全量预检并返回绑定工作项、状态和更新时间的摘要，execute=true 仅在摘要未漂移且全部工作项均允许该动作后逐项执行并回读。工作流通常不可逆，失败会明确列出已执行项而不自动回滚。",
      inputSchema: z.object({ work_item_ids: z.array(workItemIdSchema).min(1).max(50), action_id: z.number().int().nonnegative(), execute: z.boolean().default(false), expected_digest: z.string().regex(/^[a-f0-9]{16}$/).optional(), confirmation: z.string().max(500).optional(), project_id: projectIdSchema, polarion_url: polarionUrlSchema, response_format: responseFormatSchema }).strict(),
      annotations: destructiveUpdateAnnotations
    },
    async ({ work_item_ids, action_id, execute, expected_digest, confirmation, project_id, polarion_url, response_format }) => {
      try {
        const ids = [...new Set(work_item_ids)].sort();
        const context = resolvePolarionContext(config, { projectId: project_id, polarionUrl: polarion_url, requireExplicit: execute });
        if (execute) {
          if (!expected_digest) throw new Error("expected_digest is required when execute=true.");
          requireWriteConfirmation(confirmation ?? "", `BATCH_WORKFLOW:${context.projectId}:${action_id}:${ids.length}:${expected_digest}`);
          requireWriteAccess(config, context.projectId);
        }
        const preflight = await Promise.all(ids.map(async (id) => { const actions = await client.listWorkItemWorkflowActions(context.projectId, id); return { work_item_id: id, current_status: actions.current_status, updated: actions.updated, available: actions.available.some((action) => action.action_id === action_id) }; }));
        const digest = createHash("sha256").update(JSON.stringify({ project_id: context.projectId, action_id, preflight })).digest("hex").slice(0, 16);
        const blocked = preflight.filter((entry) => !entry.available || !entry.updated);
        if (!execute) {
          const data = { project_id: context.projectId, action_id, execute: false, digest, confirmation_required: `BATCH_WORKFLOW:${context.projectId}:${action_id}:${ids.length}:${digest}`, ready: blocked.length === 0, preflight };
          return { content: [{ type: "text", text: textResult(data, `批量工作流预检：${ids.length - blocked.length}/${ids.length} 项可执行。`, response_format as ResponseFormat) }], structuredContent: data };
        }
        if (digest !== expected_digest) throw new Error(`Workflow state changed after preflight. Expected digest ${expected_digest}, current digest ${digest}. No workflow action was executed.`);
        if (blocked.length > 0) throw new Error(`Batch preflight failed for: ${blocked.map((entry) => entry.work_item_id).join(", ")}. No workflow action was executed.`);
        const results = [];
        for (const entry of preflight) {
          try {
            const result = await client.performWorkItemWorkflowAction({ projectId: context.projectId, workItemId: entry.work_item_id, actionId: action_id, expectedUpdated: entry.updated });
            if (result.verified !== true) throw new Error(`workflow readback verification failed for ${entry.work_item_id}`);
            results.push(result);
          } catch (workflowError: unknown) {
            throw new Error(`Batch workflow stopped with unknown_at=${entry.work_item_id}: ${workflowError instanceof Error ? workflowError.message : String(workflowError)}. Confirmed partial applied IDs: ${results.map((result) => result.work_item_id).join(", ") || "none"}. The unknown item may have changed if the write succeeded before response/readback failure. Workflow transitions are not automatically rolled back.`);
          }
        }
        const data = { project_id: context.projectId, action_id, execute: true, count: results.length, verified: results.every((entry) => entry.verified), results };
        return { content: [{ type: "text", text: textResult(data, `批量工作流已执行 ${results.length} 项，${data.verified ? "全部回读通过" : "存在回读不一致"}。`, response_format as ResponseFormat) }], structuredContent: data };
      } catch (error: unknown) { return errorResult("批量工作流", error); }
    }
  );

  server.registerTool(
    "polarion_batch_simulink_trace",
    {
      title: "预检或批量维护 Simulink 追踪",
      description: "当用户已经形成需求—模型/测试映射清单，要在正式写入前批量预检，或经确认后批量建立/解除 Polarion 侧 Simulink 追踪入口时使用；预检会返回绑定清单内容的摘要，执行确认必须包含该摘要。",
      inputSchema: z.object({
        operation: z.enum(["add", "remove"]),
        entries: z.array(z.object({ work_item_id: workItemIdSchema, url: z.string().max(4000).refine(isSafeTraceUrl, "Only safe HTTP(S) trace URLs are allowed."), role: z.string().min(1).max(100).optional() }).strict()).min(1).max(100),
        execute: z.boolean().default(false),
        confirmation: z.string().max(500).optional(),
        project_id: projectIdSchema,
        polarion_url: polarionUrlSchema,
        response_format: responseFormatSchema
      }).strict(),
      annotations: destructiveUpdateAnnotations
    },
    async ({ operation, entries, execute, confirmation, project_id, polarion_url, response_format }) => {
      try {
        const context = resolvePolarionContext(config, { projectId: project_id, polarionUrl: polarion_url, requireExplicit: execute });
        const normalized = normalizeTraceEntries(entries);
        const duplicateUrl = normalized.find((entry, index) => index > 0 && entry.work_item_id === normalized[index - 1]?.work_item_id && entry.url === normalized[index - 1]?.url);
        if (duplicateUrl) throw new Error(`Batch contains the same work item and URL more than once: ${duplicateUrl.work_item_id} ${duplicateUrl.url}.`);
        if (operation === "add" && normalized.some((entry) => !entry.role)) throw new Error("Every add entry must provide a hyperlink role.");
        const digest = traceBatchDigest(context.projectId, operation, normalized);
        if (execute) {
          requireWriteConfirmation(confirmation ?? "", `BATCH_SIMULINK_TRACE:${context.projectId}:${operation}:${normalized.length}:${digest}`);
          requireWriteAccess(config, context.projectId);
        }
        const preflight: Array<{
          work_item_id: string;
          url: string;
          role: string;
          work_item_exists: boolean;
          item_updated: string | undefined;
          already_present: boolean;
          duplicate_url_roles: boolean;
          existing_role: string | undefined;
        }> = [];
        for (const entry of normalized) {
          const item = await client.getWorkItem(context.projectId, entry.work_item_id);
          const matching = item.hyperlinks.filter((link) => link.uri === entry.url);
          preflight.push({ ...entry, work_item_exists: item.unresolvable !== true && item.id === entry.work_item_id, item_updated: item.updated, already_present: matching.length === 1, duplicate_url_roles: matching.length > 1, existing_role: matching[0]?.role });
        }
        const blocked = preflight.filter((entry) => !entry.work_item_exists || !entry.item_updated || entry.duplicate_url_roles || (operation === "add" && entry.already_present && entry.existing_role !== entry.role) || (operation === "remove" && entry.already_present && !entry.existing_role));
        const confirmationRequired = `BATCH_SIMULINK_TRACE:${context.projectId}:${operation}:${normalized.length}:${digest}`;
        if (!execute) {
          const data = { project_id: context.projectId, operation, execute: false, digest, confirmation_required: confirmationRequired, ready: blocked.length === 0, preflight };
          return { content: [{ type: "text", text: textResult(data, `Simulink 批量追踪预检：${normalized.length - blocked.length}/${normalized.length} 项就绪；确认摘要 ${digest}。`, response_format as ResponseFormat) }], structuredContent: data };
        }
        if (blocked.length > 0) throw new Error(`Batch trace preflight failed for ${blocked.length} entries. No hyperlink mutation was executed.`);
        const updatedByWorkItem = new Map(preflight.map((entry) => [entry.work_item_id, entry.item_updated!]));
        const journal: Array<{ work_item_id: string; url: string; role: string; operation: "add" | "remove"; after_updated: string }> = [];
        const results = [];
        let unknownAt: { work_item_id: string; url: string } | undefined;
        try {
          for (const entry of preflight) {
            if ((operation === "add" && entry.already_present) || (operation === "remove" && !entry.already_present)) {
              results.push({ ...entry, executed: false, verified: true, no_op: true });
            } else {
              unknownAt = { work_item_id: entry.work_item_id, url: entry.url };
              const expectedUpdated = updatedByWorkItem.get(entry.work_item_id);
              const result = await client.manageHyperlink({ projectId: context.projectId, workItemId: entry.work_item_id, operation, url: entry.url, role: entry.role || undefined, expectedUpdated });
              if (result.verified !== true) throw new Error(`Hyperlink ${operation} readback verification failed for ${entry.work_item_id}.`);
              if (!result.item.updated) throw new Error(`Hyperlink ${operation} readback for ${entry.work_item_id} has no updated timestamp.`);
              updatedByWorkItem.set(entry.work_item_id, result.item.updated);
              journal.push({ work_item_id: entry.work_item_id, url: entry.url, role: entry.role, operation, after_updated: result.item.updated });
              results.push(result);
              unknownAt = undefined;
            }
          }
        } catch (mutationError: unknown) {
          const message = mutationError instanceof Error ? mutationError.message : String(mutationError);
          throw new Error(`Batch trace mutation stopped: ${message}. Confirmed journal: ${JSON.stringify(journal)}. Unknown at: ${unknownAt ? `${unknownAt.work_item_id} ${unknownAt.url}` : "none"}. No automatic rollback was attempted; run a fresh preflight and obtain new confirmation before any correction.`);
        }
        const data = { project_id: context.projectId, operation, execute: true, digest, count: results.length, verified: results.every((entry) => entry.verified === true), results };
        return { content: [{ type: "text", text: textResult(data, `Simulink 批量追踪已处理 ${results.length} 项，${data.verified ? "全部回读通过" : "存在回读不一致"}。`, response_format as ResponseFormat) }], structuredContent: data };
      } catch (error: unknown) { return errorResult("Simulink 批量追踪", error); }
    }
  );

  server.registerTool(
    "polarion_sync_simulink_trace",
    {
      title: "声明式同步 Simulink 追踪",
      description: "当用户已有完整的需求—模型—测试期望清单，要审计 Polarion 当前超链接与清单的增量差异，或经确认后只在限定工作项、URL 前缀和角色范围内同步时使用；预检后状态漂移会导致摘要失配并拒绝写入。",
      inputSchema: z.object({
        scope_work_item_ids: z.array(workItemIdSchema).min(1).max(100),
        desired_entries: z.array(z.object({ work_item_id: workItemIdSchema, url: z.string().max(4000).refine(isSafeTraceUrl, "Only safe HTTP(S) trace URLs are allowed."), role: z.string().min(1).max(100) }).strict()).max(200),
        managed_url_prefixes: z.array(z.string().max(1000).refine(isSafeManagedTracePrefix, "Managed prefixes must be scoped HTTP(S) paths; origin roots and matlab: schemes are rejected.")).min(1).max(10),
        managed_roles: z.array(z.string().min(1).max(100)).min(1).max(10),
        execute: z.boolean().default(false),
        expected_digest: z.string().regex(/^[a-f0-9]{16}$/).optional(),
        confirmation: z.string().max(500).optional(),
        project_id: projectIdSchema,
        polarion_url: polarionUrlSchema,
        response_format: responseFormatSchema
      }).strict(),
      annotations: destructiveUpdateAnnotations
    },
    async ({ scope_work_item_ids, desired_entries, managed_url_prefixes, managed_roles, execute, expected_digest, confirmation, project_id, polarion_url, response_format }) => {
      try {
        const scopeIds = [...new Set(scope_work_item_ids)].sort();
        const desired = normalizeTraceEntries(desired_entries);
        const prefixes = [...new Set(managed_url_prefixes)].sort();
        const roles = [...new Set(managed_roles)].sort();
        const scopeSet = new Set(scopeIds);
        const roleSet = new Set(roles);
        if (desired.some((entry) => !scopeSet.has(entry.work_item_id))) throw new Error("Every desired entry must belong to scope_work_item_ids.");
        if (desired.some((entry) => !roleSet.has(entry.role))) throw new Error("Every desired entry role must belong to managed_roles.");
        if (desired.some((entry) => !prefixes.some((prefix) => urlMatchesManagedTracePrefix(entry.url, prefix)))) throw new Error("Every desired entry URL must match managed_url_prefixes.");
        const context = resolvePolarionContext(config, { projectId: project_id, polarionUrl: polarion_url, requireExplicit: execute });
        if (execute) {
          if (!expected_digest) throw new Error("expected_digest is required when execute=true.");
          requireWriteConfirmation(confirmation ?? "", `SYNC_SIMULINK_TRACE:${context.projectId}:${expected_digest}`);
          requireWriteAccess(config, context.projectId);
        }
        const readCurrent = async () => {
          const entries: Array<{ work_item_id: string; url: string; role: string }> = [];
          const updatedByWorkItem = new Map<string, string>();
          for (const id of scopeIds) {
            const item = await client.getWorkItem(context.projectId, id);
            if (item.unresolvable === true || item.id !== id) throw new Error(`Work item ${id} is not resolvable in project ${context.projectId}.`);
            if (!item.updated) throw new Error(`Work item ${id} did not return an updated timestamp; guarded synchronization cannot continue.`);
            updatedByWorkItem.set(id, item.updated);
            for (const hyperlink of item.hyperlinks) {
              if (!hyperlink.uri) continue;
              entries.push({ work_item_id: id, url: hyperlink.uri, role: hyperlink.role ?? "" });
            }
          }
          return { entries, updatedByWorkItem };
        };
        const initialState = await readCurrent();
        const current = initialState.entries;
        const reconciliation = reconcileTraceEntries(desired, current, prefixes, roles);
        const digest = traceSyncDigest(context.projectId, scopeIds, desired, current, prefixes, roles);
        const confirmationRequired = `SYNC_SIMULINK_TRACE:${context.projectId}:${digest}`;
        const ready = reconciliation.conflicts.length === 0;
        if (!execute) {
          const data = { project_id: context.projectId, execute: false, digest, confirmation_required: confirmationRequired, ready, scope_count: scopeIds.length, ...reconciliation };
          return { content: [{ type: "text", text: textResult(data, `Simulink 声明式同步预检：新增 ${reconciliation.additions.length}，删除 ${reconciliation.removals.length}，角色变更 ${reconciliation.role_changes.length}，冲突 ${reconciliation.conflicts.length}；确认摘要 ${digest}。`, response_format as ResponseFormat) }], structuredContent: data };
        }
        if (digest !== expected_digest) throw new Error(`Trace state changed after preflight. Expected digest ${expected_digest}, current digest ${digest}. No hyperlink mutation was executed.`);
        if (!ready) throw new Error(`Trace reconciliation has ${reconciliation.conflicts.length} unmanaged conflicts. No hyperlink mutation was executed.`);

        const mutateVerified = async (
          entry: (typeof reconciliation.additions)[number],
          operation: "add" | "remove",
          updatedByWorkItem: Map<string, string>
        ) => {
          const expectedUpdated = updatedByWorkItem.get(entry.work_item_id);
          if (!expectedUpdated) throw new Error(`Missing optimistic-lock timestamp for ${entry.work_item_id}.`);
          const result = await client.manageHyperlink({
            projectId: context.projectId,
            workItemId: entry.work_item_id,
            operation,
            url: entry.url,
            role: entry.role,
            expectedUpdated
          });
          if (result.verified !== true) throw new Error(`${operation} hyperlink readback verification failed for ${entry.work_item_id} ${entry.url}.`);
          if (!result.item.updated) throw new Error(`Mutation readback for ${entry.work_item_id} did not return an updated timestamp.`);
          updatedByWorkItem.set(entry.work_item_id, result.item.updated);
          return result;
        };
        const journal: Array<{ entry: (typeof reconciliation.additions)[number]; operation: "add" | "remove"; after_updated: string }> = [];
        let removedCount = 0;
        let addedCount = 0;
        let unknownAt: { entry: (typeof reconciliation.additions)[number]; operation: "add" | "remove" } | undefined;
        try {
          for (const entry of reconciliation.removals) {
            unknownAt = { entry, operation: "remove" };
            const result = await mutateVerified(entry, "remove", initialState.updatedByWorkItem);
            journal.push({ entry, operation: "remove", after_updated: result.item.updated! });
            removedCount += 1;
            unknownAt = undefined;
          }
          for (const entry of reconciliation.additions) {
            unknownAt = { entry, operation: "add" };
            const result = await mutateVerified(entry, "add", initialState.updatedByWorkItem);
            journal.push({ entry, operation: "add", after_updated: result.item.updated! });
            addedCount += 1;
            unknownAt = undefined;
          }
        } catch (mutationError: unknown) {
          const message = mutationError instanceof Error ? mutationError.message : String(mutationError);
          throw new Error(`Trace synchronization stopped: ${message}. Confirmed journal: ${JSON.stringify(journal)}. Unknown at: ${unknownAt ? `${unknownAt.operation} ${unknownAt.entry.work_item_id} ${unknownAt.entry.url}` : "none"}. No automatic rollback was attempted; run a fresh preflight and obtain new confirmation before any correction.`);
        }

        let finalReconciliation;
        let verified = false;
        try {
          const finalCurrent = await readCurrent();
          finalReconciliation = reconcileTraceEntries(desired, finalCurrent.entries, prefixes, roles);
          verified = finalReconciliation.additions.length === 0 && finalReconciliation.removals.length === 0 && finalReconciliation.conflicts.length === 0;
          if (!verified) throw new Error("independent readback did not match the desired manifest");
        } catch (verificationError: unknown) {
          const message = verificationError instanceof Error ? verificationError.message : String(verificationError);
          throw new Error(`Trace synchronization verification failed: ${message}. Confirmed journal: ${JSON.stringify(journal)}. No automatic rollback was attempted because Polarion hyperlink SOAP mutations do not provide atomic compare-and-set. Run a fresh preflight and obtain new confirmation before any correction.`);
        }
        const data = { project_id: context.projectId, execute: true, digest, scope_count: scopeIds.length, removed_count: removedCount, added_count: addedCount, verified, final_reconciliation: finalReconciliation };
        return { content: [{ type: "text", text: textResult(data, `Simulink 声明式同步完成：新增 ${addedCount}，删除 ${removedCount}，独立回读一致。`, response_format as ResponseFormat) }], structuredContent: data };
      } catch (error: unknown) { return errorResult("Simulink 声明式同步", error); }
    }
  );

  return server;
}

void serveStdio(createServer);
console.error("polarion-mcp-server running with guarded write tools on stdio");
