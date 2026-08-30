import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function structured(result: unknown): UnknownRecord {
  if (!isRecord(result) || result.isError === true || !isRecord(result.structuredContent)) {
    const text =
      isRecord(result) && Array.isArray(result.content)
        ? result.content.find((block) => isRecord(block) && block.type === "text")
        : undefined;
    throw new Error(isRecord(text) && typeof text.text === "string" ? text.text : "MCP tool failed.");
  }
  return result.structuredContent;
}

const projectId = process.env.POLARION_TEST_PROJECT_ID?.trim();
const documentLocation = process.env.POLARION_TEST_DOCUMENT_LOCATION?.trim();
const workItemId = process.env.POLARION_TEST_WORK_ITEM_ID?.trim();
const wrapper = fileURLToPath(new URL("../../scripts/start-secure.ps1", import.meta.url));
const childEnv: Record<string, string> = {};
for (const [key, value] of Object.entries(process.env)) {
  if (typeof value === "string") childEnv[key] = value;
}
childEnv.POLARION_NODE_PATH = process.execPath;
// The authenticated integration suite is intentionally read-only even though normal MCP use supports writes.
childEnv.POLARION_WRITES_ENABLED = "false";

const transport = new StdioClientTransport({
  command: "C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe",
  args: [
    "-NoLogo",
    "-NoProfile",
    "-NonInteractive",
    "-ExecutionPolicy",
    "Bypass",
    "-File",
    wrapper
  ],
  env: childEnv
});
const client = new Client({ name: "polarion-secure-integration-test", version: "1.2.1" });

try {
  await client.connect(transport);
  const status = structured(
    await client.callTool({ name: "polarion_status", arguments: { response_format: "json" } })
  );
  if (status.authenticated !== true) {
    throw new Error(`Polarion authentication failed: ${String(status.message ?? "unknown")}`);
  }
  if (status.writes_enabled !== false) {
    throw new Error("Read-only integration test requires POLARION_WRITES_ENABLED=false.");
  }
  const currentUser = structured(
    await client.callTool({ name: "polarion_get_current_user", arguments: { response_format: "json" } })
  );
  if (typeof currentUser.id !== "string") throw new Error("Current Polarion user did not return an ID.");

  const accessibleProjects = structured(await client.callTool({
    name: "polarion_list_accessible_projects",
    arguments: { include_inactive: true, limit: 10, response_format: "json" }
  }));
  if (typeof accessibleProjects.discovered_count !== "number" || !Array.isArray(accessibleProjects.projects)) {
    throw new Error("Project discovery did not return a structured project inventory.");
  }

  let guardedWritesRejected: Record<string, boolean> | undefined;
  if (projectId) {
    const dummyId = "MCP-NOT-A-REAL-WI";
    const targetId = "MCP-NOT-A-REAL-TARGET";
    const traceEntry = { work_item_id: dummyId, url: "https://example.invalid/model/item", role: "implements" };
    const traceDigest = createHash("sha256").update(JSON.stringify({ project_id: projectId, operation: "add", entries: [traceEntry] })).digest("hex").slice(0, 16);
    const mutations = [
      {
        name: "polarion_create_work_item",
        arguments: { project_id: projectId, title: "must not be sent", type: "task", confirmation: `CREATE:${projectId}` }
      },
      {
        name: "polarion_update_work_item",
        arguments: { project_id: projectId, work_item_id: dummyId, title: "must not be sent", confirmation: `UPDATE:${projectId}:${dummyId}` }
      },
      {
        name: "polarion_delete_work_item",
        arguments: { project_id: projectId, work_item_id: dummyId, confirmation: `DELETE:${projectId}:${dummyId}` }
      },
      {
        name: "polarion_add_work_item_link",
        arguments: { project_id: projectId, source_work_item_id: dummyId, target_work_item_id: targetId, role: "relates_to", confirmation: `LINK:${projectId}:${dummyId}:relates_to:${targetId}` }
      },
      {
        name: "polarion_remove_work_item_link",
        arguments: { project_id: projectId, source_work_item_id: dummyId, target_work_item_id: targetId, role: "relates_to", confirmation: `UNLINK:${projectId}:${dummyId}:relates_to:${targetId}` }
      },
      {
        name: "polarion_add_work_item_comment",
        arguments: { project_id: projectId, work_item_id: dummyId, title: "must not be sent", content: "must not be sent", confirmation: `COMMENT:${projectId}:${dummyId}` }
      },
      {
        name: "polarion_set_comment_resolved",
        arguments: { project_id: projectId, work_item_id: dummyId, comment_id: "comment-1", resolved: true, confirmation: `RESOLVE_COMMENT:${projectId}:${dummyId}:comment-1:true` }
      },
      {
        name: "polarion_perform_work_item_action",
        arguments: { project_id: projectId, work_item_id: dummyId, action_id: 1, confirmation: `WORKFLOW:${projectId}:${dummyId}:1` }
      },
      {
        name: "polarion_manage_work_item_assignee",
        arguments: { project_id: projectId, work_item_id: dummyId, user_id: "nobody", operation: "add", confirmation: `ASSIGNEE:${projectId}:${dummyId}:add:nobody` }
      },
      {
        name: "polarion_manage_work_item_approval",
        arguments: { project_id: projectId, work_item_id: dummyId, user_id: "nobody", operation: "add", confirmation: `APPROVAL:${projectId}:${dummyId}:add:nobody:none` }
      },
      {
        name: "polarion_manage_work_item_attachment",
        arguments: { project_id: projectId, work_item_id: dummyId, operation: "create", file_name: "never.txt", title: "never", data_base64: "bmV2ZXI=", confirmation: `ATTACHMENT:${projectId}:${dummyId}:create:new` }
      },
      {
        name: "polarion_manage_simulink_trace",
        arguments: { project_id: projectId, work_item_id: dummyId, operation: "add", url: "https://example.invalid/model", role: "implements", confirmation: `SIMULINK_TRACE:${projectId}:${dummyId}:add:https://example.invalid/model` }
      },
      {
        name: "polarion_batch_workflow",
        arguments: { project_id: projectId, work_item_ids: [dummyId], action_id: 1, execute: true, expected_digest: "0123456789abcdef", confirmation: `BATCH_WORKFLOW:${projectId}:1:1:0123456789abcdef` }
      },
      {
        name: "polarion_batch_simulink_trace",
        arguments: { project_id: projectId, operation: "add", entries: [traceEntry], execute: true, confirmation: `BATCH_SIMULINK_TRACE:${projectId}:add:1:${traceDigest}` }
      },
      {
        name: "polarion_sync_simulink_trace",
        arguments: { project_id: projectId, scope_work_item_ids: [dummyId], desired_entries: [traceEntry], managed_url_prefixes: ["https://example.invalid/model/"], managed_roles: ["implements"], execute: true, expected_digest: "0123456789abcdef", confirmation: `SYNC_SIMULINK_TRACE:${projectId}:0123456789abcdef` }
      }
    ] as const;
    guardedWritesRejected = {};
    for (const mutation of mutations) {
      const result = await client.callTool(mutation);
      const text = result.content.find((block) => block.type === "text");
      const rejected = Boolean(
        result.isError && text?.type === "text" && /writes are disabled/.test(text.text)
      );
      guardedWritesRejected[mutation.name] = rejected;
      if (!rejected) {
        throw new Error(`${mutation.name} was not rejected by read-only mode before network access.`);
      }
    }
  }

  let linkRoleSummary: UnknownRecord | undefined;
  let baselineSummary: UnknownRecord | undefined;
  if (projectId) {
    const roleResult = structured(
      await client.callTool({
        name: "polarion_list_link_roles",
        arguments: { project_id: projectId, include_hidden: true, response_format: "json" }
      })
    );
    linkRoleSummary = {
      count: roleResult.count,
      ids: Array.isArray(roleResult.roles)
        ? roleResult.roles
            .filter(isRecord)
            .map((role) => role.id)
            .filter((id): id is string => typeof id === "string")
        : []
    };
    const projectUsers = structured(await client.callTool({
      name: "polarion_list_project_users",
      arguments: { project_id: projectId, response_format: "json" }
    }));
    linkRoleSummary.project_user_count = projectUsers.count;
    const baselines = structured(await client.callTool({
      name: "polarion_query_baselines",
      arguments: { query: `project.id:${projectId}`, sort: "name", response_format: "json" }
    }));
    baselineSummary = { count: baselines.count };
  }

  let documentSummary: UnknownRecord | undefined;
  if (projectId && documentLocation) {
    const documents = structured(await client.callTool({
      name: "polarion_list_documents",
      arguments: { project_id: projectId, limit: 100, response_format: "json" }
    }));
    const queriedDocuments = structured(await client.callTool({
      name: "polarion_query_documents",
      arguments: { project_id: projectId, query: "title:Software", limit: 10, response_format: "json" }
    }));
    const document = structured(
      await client.callTool({
        name: "polarion_get_document",
        arguments: { project_id: projectId, location: documentLocation, response_format: "json" }
      })
    );
    const page = structured(
      await client.callTool({
        name: "polarion_list_document_requirements",
        arguments: {
          project_id: projectId,
          location: documentLocation,
          offset: 0,
          limit: 1,
          response_format: "json"
        }
      })
    );
    const pdfExport = structured(await client.callTool({
      name: "polarion_export_document_pdf",
      arguments: {
        project_id: projectId,
        location: documentLocation,
        output_directory: "secure-integration",
        file_name: "document.pdf",
        response_format: "json"
      }
    }, { timeout: 120_000 }));
    if (!isRecord(pdfExport.artifact) || typeof pdfExport.artifact.sha256 !== "string") {
      throw new Error("PDF export did not return a verified artifact.");
    }
    documentSummary = {
      id_present: typeof document.id === "string",
      uri_present: typeof document.uri === "string",
      first_page_count: page.count,
      listed_document_count: documents.count,
      queried_document_count: queriedDocuments.count,
      pdf_bytes: pdfExport.artifact.bytes,
      pdf_sha256_present: true
    };
  }

  let workItemSummary: UnknownRecord | undefined;
  if (projectId && workItemId) {
    const item = structured(
      await client.callTool({
        name: "polarion_get_work_item",
        arguments: { project_id: projectId, work_item_id: workItemId, response_format: "json" }
      })
    );
    const query = structured(
      await client.callTool({
        name: "polarion_query_work_items",
        arguments: {
          project_id: projectId,
          query: `id:${workItemId}`,
          offset: 0,
          limit: 1,
          response_format: "json"
        }
      })
    );
    const workflowActions = structured(
      await client.callTool({
        name: "polarion_list_work_item_actions",
        arguments: { project_id: projectId, work_item_id: workItemId, response_format: "json" }
      })
    );
    const allowedAssignees = structured(await client.callTool({
      name: "polarion_list_allowed_assignees",
      arguments: { project_id: projectId, work_item_id: workItemId, response_format: "json" }
    }));
    const history = structured(await client.callTool({
      name: "polarion_get_work_item_history",
      arguments: { project_id: projectId, work_item_id: workItemId, response_format: "json" }
    }));
    let attachmentDownload: UnknownRecord | undefined;
    if (Array.isArray(item.attachments)) {
      const firstAttachment = item.attachments.find((value) => isRecord(value) && typeof value.id === "string");
      if (isRecord(firstAttachment) && typeof firstAttachment.id === "string") {
        const downloaded = structured(await client.callTool({
          name: "polarion_get_attachment",
          arguments: {
            project_id: projectId,
            work_item_id: workItemId,
            attachment_id: firstAttachment.id,
            output_directory: "secure-integration",
            response_format: "json"
          }
        }));
        if (!isRecord(downloaded.artifact) || typeof downloaded.artifact.sha256 !== "string") {
          throw new Error("Attachment download did not return a verified artifact.");
        }
        attachmentDownload = { bytes: downloaded.artifact.bytes, sha256_present: true };
      }
    }
    workItemSummary = {
      id_matches: item.id === workItemId,
      title_present: typeof item.title === "string",
      assignee_count: Array.isArray(item.assignees) ? item.assignees.length : 0,
      comment_count: Array.isArray(item.comments) ? item.comments.length : 0,
      approval_count: Array.isArray(item.approvals) ? item.approvals.length : 0,
      attachment_count: Array.isArray(item.attachments) ? item.attachments.length : 0,
      custom_field_count: Array.isArray(item.custom_fields) ? item.custom_fields.length : 0,
      query_total: query.total,
      query_count: query.count,
      available_action_count: Array.isArray(workflowActions.available) ? workflowActions.available.length : 0,
      unavailable_action_count: Array.isArray(workflowActions.unavailable) ? workflowActions.unavailable.length : 0
      ,allowed_assignee_count: allowedAssignees.count
      ,history_change_count: history.count
      ,attachment_download: attachmentDownload
    };
  }

  let attachmentReadSummary: UnknownRecord | undefined;
  if (projectId) {
    const candidates = structured(await client.callTool({
      name: "polarion_query_work_items",
      arguments: {
        project_id: projectId,
        query: "HAS_VALUE:attachments",
        offset: 0,
        limit: 10,
        response_format: "json"
      }
    }, { timeout: 120_000 }));
    if (Array.isArray(candidates.items)) {
      for (const candidate of candidates.items) {
        if (!isRecord(candidate) || typeof candidate.id !== "string") continue;
        const fullItem = structured(await client.callTool({
          name: "polarion_get_work_item",
          arguments: { project_id: projectId, work_item_id: candidate.id, response_format: "json" }
        }));
        if (!Array.isArray(fullItem.attachments)) continue;
        const metadata = fullItem.attachments.find((value) => isRecord(value) && typeof value.id === "string");
        if (!isRecord(metadata) || typeof metadata.id !== "string") continue;
        const downloaded = structured(await client.callTool({
          name: "polarion_get_attachment",
          arguments: {
            project_id: projectId,
            work_item_id: candidate.id,
            attachment_id: metadata.id,
            output_directory: "secure-integration",
            response_format: "json"
          }
        }, { timeout: 120_000 }));
        if (!isRecord(downloaded.artifact) || typeof downloaded.artifact.sha256 !== "string") {
          throw new Error("Attachment download did not return a verified artifact.");
        }
        attachmentReadSummary = {
          work_item_id: candidate.id,
          attachment_id: metadata.id,
          bytes: downloaded.artifact.bytes,
          sha256_present: true
        };
        break;
      }
    }
  }

  process.stdout.write(
    `${JSON.stringify(
      {
        authenticated: true,
        current_user_id_present: true,
        writes_enabled: false,
        accessible_project_count: accessibleProjects.discovered_count,
        correctly_confirmed_mutations_rejected_by_read_only_mode: guardedWritesRejected,
        link_roles: linkRoleSummary,
        baselines: baselineSummary,
        document: documentSummary,
        work_item: workItemSummary
        ,attachment_read: attachmentReadSummary
      },
      null,
      2
    )}\n`
  );
} finally {
  await client.close();
}
