import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import * as z from "zod/v4";
import { loadConfig } from "./config.js";
import {
  requireWriteConfirmation,
  resolveDocumentLocation,
  resolvePolarionContext
} from "./context.js";
import {
  documentMarkdown,
  statusMarkdown,
  textResult,
  workItemMarkdown,
  workItemsMarkdown
} from "./format.js";
import { PolarionSoapClient } from "./soap.js";
import type { PaginatedWorkItems, ResponseFormat } from "./types.js";

const config = loadConfig();
const client = new PolarionSoapClient(config);

const responseFormatSchema = z
  .enum(["markdown", "json"])
  .default("markdown")
  .describe("Response format: markdown for reading or json for machine processing.");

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
  .describe("Explicit Polarion project ID. For writes, project_id or polarion_url is required.");

const polarionUrlSchema = z
  .url()
  .max(2000)
  .optional()
  .describe("Polarion browser URL used to derive the project and, for wiki pages, document location.");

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

function errorResult(error: unknown): { content: [{ type: "text"; text: string }]; isError: true } {
  const message = error instanceof Error ? error.message : String(error);
  return {
    content: [{ type: "text", text: `Polarion read failed: ${message}` }],
    isError: true
  };
}

export function createServer(): McpServer {
  const server = new McpServer({ name: "polarion-mcp-server", version: "0.2.0" });

  server.registerTool(
    "polarion_status",
    {
      title: "Check Polarion connection",
      description:
        "Check whether the configured Polarion SOAP WSDL is reachable and, when credentials are configured, whether read authentication succeeds. Does not modify Polarion.",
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
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "polarion_get_document",
    {
      title: "Get Polarion document metadata",
      description:
        "Read metadata for one LiveDoc/Module in the configured project. The project is fixed by POLARION_PROJECT_ID and cannot be overridden by tool input.",
      inputSchema: z
        .object({
          location: z
            .string()
            .min(1)
            .max(500)
            .optional()
            .describe("Document location relative to the project document root."),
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
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "polarion_get_work_item",
    {
      title: "Get Polarion work item",
      description:
        "Read one work item by ID from the configured Polarion project, including its description and trace links. Does not modify the work item.",
      inputSchema: z
        .object({
          work_item_id: z
            .string()
            .regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/)
            .describe("Polarion work item ID, for example SWE-1234."),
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
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "polarion_query_work_items",
    {
      title: "Query Polarion work items",
      description:
        "Run a Lucene work-item query scoped automatically to the configured project. Results are read-only and limited to 100 items.",
      inputSchema: z
        .object({
          query: z.string().min(1).max(1000).describe("Polarion Lucene query without a project clause."),
          sort: z.string().min(1).max(100).default("id").describe("Polarion sort field."),
          limit: z.number().int().min(1).max(100).default(20),
          project_id: projectIdSchema,
          polarion_url: polarionUrlSchema,
          response_format: responseFormatSchema
        })
        .strict(),
      annotations: readOnlyAnnotations
    },
    async ({ query, sort, limit, project_id, polarion_url, response_format }) => {
      try {
        const context = resolvePolarionContext(config, {
          projectId: project_id,
          polarionUrl: polarion_url
        });
        const items = await client.queryWorkItems(
          context.projectId,
          query,
          sort,
          defaultFields,
          limit
        );
        const data: PaginatedWorkItems = {
          project_id: context.projectId,
          query,
          total: items.length,
          count: items.length,
          offset: 0,
          has_more: false,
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
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "polarion_list_document_requirements",
    {
      title: "List requirements in a Polarion document",
      description:
        "Read requirements contained in one Polarion LiveDoc/Module. Results are paginated after retrieval and never modify the document.",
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
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "polarion_create_work_item",
    {
      title: "Create a Polarion work item",
      description:
        "Create one work item in an explicitly selected Polarion project. If polarion_url points to a wiki document, the item is created in that document. Requires confirmation exactly matching CREATE:<projectId>. Never call without the user's explicit approval.",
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
            .describe("Work item type configured on the target Polarion server, for example requirement or task."),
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
        const result = await client.createWorkItem({
          projectId: context.projectId,
          title,
          description,
          type,
          documentLocation: location
        });
        const markdown = `Created Polarion work item ${result.work_item_id ?? result.work_item_uri ?? "unknown"} in project ${context.projectId}.`;
        return {
          content: [
            { type: "text", text: textResult(result, markdown, response_format as ResponseFormat) }
          ],
          structuredContent: result
        };
      } catch (error: unknown) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "polarion_update_work_item",
    {
      title: "Update a Polarion work item",
      description:
        "Update selected fields on one existing work item in an explicitly selected project. Requires confirmation exactly matching UPDATE:<projectId>:<workItemId>. Omitted fields are not sent. Never call without the user's explicit approval.",
      inputSchema: z
        .object({
          project_id: projectIdSchema,
          polarion_url: polarionUrlSchema,
          work_item_id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/),
          title: z.string().min(1).max(500).optional(),
          description: z.string().max(50_000).optional(),
          type: z.string().min(1).max(100).optional(),
          status: z.string().min(1).max(100).optional(),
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
        const result = await client.updateWorkItem({
          projectId: context.projectId,
          workItemId: work_item_id,
          title,
          description,
          type,
          status
        });
        const markdown = `Updated Polarion work item ${work_item_id} in project ${context.projectId}.`;
        return {
          content: [
            { type: "text", text: textResult(result, markdown, response_format as ResponseFormat) }
          ],
          structuredContent: result
        };
      } catch (error: unknown) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "polarion_delete_work_item",
    {
      title: "Delete a Polarion work item",
      description:
        "Permanently delete one work item from an explicitly selected project. Requires confirmation exactly matching DELETE:<projectId>:<workItemId>. This is destructive and must never be called without the user's immediate explicit approval.",
      inputSchema: z
        .object({
          project_id: projectIdSchema,
          polarion_url: polarionUrlSchema,
          work_item_id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/),
          confirmation: z.string().min(1).max(300),
          response_format: responseFormatSchema
        })
        .strict(),
      annotations: deleteAnnotations
    },
    async ({ project_id, polarion_url, work_item_id, confirmation, response_format }) => {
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
        const result = await client.deleteWorkItem(context.projectId, work_item_id);
        const markdown = `Deleted Polarion work item ${work_item_id} from project ${context.projectId}.`;
        return {
          content: [
            { type: "text", text: textResult(result, markdown, response_format as ResponseFormat) }
          ],
          structuredContent: result
        };
      } catch (error: unknown) {
        return errorResult(error);
      }
    }
  );

  return server;
}

void serveStdio(createServer);
console.error("polarion-mcp-server running with guarded write tools on stdio");
