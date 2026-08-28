import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createRequire } from "node:module";
import * as z from "zod/v4";
import { loadConfig } from "./config.js";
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
import type { PaginatedWorkItems, ResponseFormat } from "./types.js";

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

function errorResult(operation: string, error: unknown): { content: [{ type: "text"; text: string }]; isError: true } {
  return {
    content: [{ type: "text", text: operationErrorText(operation, error) }],
    isError: true
  };
}

export function createServer(): McpServer {
  const server = new McpServer({ name: "polarion-mcp-server", version: serverVersion });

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
      annotations: updateAnnotations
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
      annotations: updateAnnotations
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

  return server;
}

void serveStdio(createServer);
console.error("polarion-mcp-server running with guarded write tools on stdio");
