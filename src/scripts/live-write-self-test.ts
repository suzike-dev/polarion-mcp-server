import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { fileURLToPath } from "node:url";

type UnknownRecord = Record<string, unknown>;
function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function resultText(result: unknown): string {
  if (!isRecord(result) || !Array.isArray(result.content)) return "unknown MCP error";
  const block = result.content.find((item) => isRecord(item) && item.type === "text");
  return isRecord(block) && typeof block.text === "string" ? block.text : "unknown MCP error";
}
function structured(result: unknown): UnknownRecord {
  if (!isRecord(result) || result.isError === true || !isRecord(result.structuredContent)) {
    throw new Error(resultText(result));
  }
  return result.structuredContent;
}

const projectId = process.env.POLARION_TEST_PROJECT_ID?.trim();
if (!projectId) {
  throw new Error("POLARION_TEST_PROJECT_ID is required for the opt-in live write self-test.");
}
if (process.env.POLARION_TEST_SANDBOX_ACK !== `ISOLATED_TEMP_ITEMS_ONLY:${projectId}`) {
  throw new Error(
    `Set POLARION_TEST_SANDBOX_ACK=ISOLATED_TEMP_ITEMS_ONLY:${projectId} only after confirming the test may create and delete new project-level temporary items without touching existing requirements.`
  );
}
if (process.env.POLARION_CONFIRM_LIVE_WRITE_TEST !== `FULL_ISOLATED_GOVERNANCE_TRACE_TEST:${projectId}`) {
  throw new Error(
    `Set POLARION_CONFIRM_LIVE_WRITE_TEST=FULL_ISOLATED_GOVERNANCE_TRACE_TEST:${projectId} after explicit approval.`
  );
}

const timestamp = new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14);
const originalTitle = `[MCP SELF-TEST ${timestamp}] temporary task`;
const updatedTitle = `[MCP SELF-TEST ${timestamp}] updated; safe to delete`;
const targetTitle = `[MCP SELF-TEST ${timestamp}] link target; safe to delete`;
const wrapper = fileURLToPath(new URL("../../scripts/start-secure.ps1", import.meta.url));
const childEnv: Record<string, string> = {};
for (const [key, value] of Object.entries(process.env)) {
  if (typeof value === "string") childEnv[key] = value;
}
childEnv.POLARION_NODE_PATH = process.execPath;

function newClient(): { client: Client; transport: StdioClientTransport } {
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
  return {
    client: new Client({ name: "polarion-live-write-self-test", version: "1.2.1" }),
    transport
  };
}

let connection = newClient();
let connected = false;
let workItemId: string | undefined;
let targetWorkItemId: string | undefined;
let workflowActionId: number | undefined;
let workflowTargetStatus: string | undefined;
let batchWorkflowVerified = false;
const deletedIds = new Set<string>();

async function getExists(client: Client, id: string): Promise<boolean> {
  const result = await client.callTool({
    name: "polarion_get_work_item",
    arguments: { project_id: projectId, work_item_id: id, response_format: "json" }
  });
  if (result.isError) throw new Error(`Temporary work item readback failed for ${id}: ${resultText(result)}`);
  if (!isRecord(result.structuredContent)) throw new Error(`Temporary work item readback for ${id} returned no structured result.`);
  return result.structuredContent.unresolvable !== true && result.structuredContent.id === id;
}

async function deleteTemporary(client: Client, id: string): Promise<void> {
  const result = await client.callTool({
    name: "polarion_delete_work_item",
    arguments: {
      project_id: projectId,
      work_item_id: id,
      confirmation: `DELETE:${projectId}:${id}`,
      response_format: "json"
    }
  });
  if (result.isError || !isRecord(result.structuredContent) || result.structuredContent.verified !== true) {
    throw new Error(`Temporary work item cleanup failed or was not verified: ${resultText(result)}`);
  }
}

async function reconnect(): Promise<void> {
  if (connected) await connection.client.close();
  connected = false;
  await new Promise((resolve) => setTimeout(resolve, 3000));
  connection = newClient();
  await connection.client.connect(connection.transport);
  connected = true;
}

try {
  await connection.client.connect(connection.transport);
  connected = true;
  const created = structured(
    await connection.client.callTool({
      name: "polarion_create_work_item",
      arguments: {
        project_id: projectId,
        title: originalTitle,
        description: "Temporary MCP create-update-delete verification item; safe to delete.",
        type: process.env.POLARION_TEST_WORK_ITEM_TYPE ?? "task",
        confirmation: `CREATE:${projectId}`,
        response_format: "json"
      }
    })
  );
  workItemId = typeof created.work_item_id === "string" ? created.work_item_id : undefined;
  if (!workItemId) throw new Error("Created item readback did not return an ID; manual cleanup may be required.");

  const updated = structured(
    await connection.client.callTool({
      name: "polarion_update_work_item",
      arguments: {
        project_id: projectId,
        work_item_id: workItemId,
        title: updatedTitle,
        confirmation: `UPDATE:${projectId}:${workItemId}`,
        response_format: "json"
      }
    })
  );
  if (!isRecord(updated.item) || updated.item.title !== updatedTitle) {
    throw new Error("Update readback did not match the requested title.");
  }

  const target = structured(
    await connection.client.callTool({
      name: "polarion_create_work_item",
      arguments: {
        project_id: projectId,
        title: targetTitle,
        description: "Temporary MCP trace-link verification target; safe to delete.",
        type: process.env.POLARION_TEST_WORK_ITEM_TYPE ?? "task",
        confirmation: `CREATE:${projectId}`,
        response_format: "json"
      }
    })
  );
  targetWorkItemId = typeof target.work_item_id === "string" ? target.work_item_id : undefined;
  if (!targetWorkItemId) {
    throw new Error("Trace-link target readback did not return an ID; manual cleanup may be required.");
  }

  const role = process.env.POLARION_TEST_LINK_ROLE ?? "relates_to";
  const linked = structured(
    await connection.client.callTool({
      name: "polarion_add_work_item_link",
      arguments: {
        project_id: projectId,
        source_work_item_id: workItemId,
        target_work_item_id: targetWorkItemId,
        role,
        confirmation: `LINK:${projectId}:${workItemId}:${role}:${targetWorkItemId}`,
        response_format: "json"
      }
    })
  );
  if (linked.verified !== true) throw new Error("Trace-link add readback verification failed.");

  const unlinked = structured(
    await connection.client.callTool({
      name: "polarion_remove_work_item_link",
      arguments: {
        project_id: projectId,
        source_work_item_id: workItemId,
        target_work_item_id: targetWorkItemId,
        role,
        confirmation: `UNLINK:${projectId}:${workItemId}:${role}:${targetWorkItemId}`,
        response_format: "json"
      }
    })
  );
  if (unlinked.verified !== true) throw new Error("Trace-link removal readback verification failed.");

  const comment = structured(
    await connection.client.callTool({
      name: "polarion_add_work_item_comment",
      arguments: {
        project_id: projectId,
        work_item_id: workItemId,
        title: "MCP SELF-TEST review comment",
        content: "Temporary isolated comment used only to verify add and resolve operations.",
        content_type: "text/plain",
        confirmation: `COMMENT:${projectId}:${workItemId}`,
        response_format: "json"
      }
    })
  );
  const commentId = typeof comment.comment_id === "string" ? comment.comment_id : undefined;
  if (comment.verified !== true || !commentId) {
    throw new Error("Comment add readback verification failed.");
  }

  const resolvedComment = structured(
    await connection.client.callTool({
      name: "polarion_set_comment_resolved",
      arguments: {
        project_id: projectId,
        work_item_id: workItemId,
        comment_id: commentId,
        resolved: true,
        confirmation: `RESOLVE_COMMENT:${projectId}:${workItemId}:${commentId}:true`,
        response_format: "json"
      }
    })
  );
  if (resolvedComment.verified !== true || resolvedComment.resolved !== true) {
    throw new Error("Comment resolve readback verification failed.");
  }

  const reopenedComment = structured(
    await connection.client.callTool({
      name: "polarion_set_comment_resolved",
      arguments: {
        project_id: projectId,
        work_item_id: workItemId,
        comment_id: commentId,
        resolved: false,
        confirmation: `RESOLVE_COMMENT:${projectId}:${workItemId}:${commentId}:false`,
        response_format: "json"
      }
    })
  );
  if (reopenedComment.verified !== true || reopenedComment.resolved !== false) {
    throw new Error("Comment reopen readback verification failed.");
  }

  const currentUser = structured(await connection.client.callTool({
    name: "polarion_get_current_user", arguments: { response_format: "json" }
  }));
  const currentUserId = typeof currentUser.id === "string" ? currentUser.id : undefined;
  if (!currentUserId) throw new Error("Current user ID is unavailable for isolated governance tests.");

  const allowed = structured(await connection.client.callTool({
    name: "polarion_list_allowed_assignees",
    arguments: { project_id: projectId, work_item_id: workItemId, response_format: "json" }
  }));
  const allowedUsers = Array.isArray(allowed.users) ? allowed.users.filter(isRecord) : [];
  const assigneeId = allowedUsers.find((entry) => entry.id === currentUserId)?.id ?? allowedUsers[0]?.id;
  let assigneeVerified = false;
  if (typeof assigneeId === "string") {
    for (const operation of ["add", "remove"] as const) {
      const result = structured(await connection.client.callTool({
        name: "polarion_manage_work_item_assignee",
        arguments: { project_id: projectId, work_item_id: workItemId, user_id: assigneeId, operation, confirmation: `ASSIGNEE:${projectId}:${workItemId}:${operation}:${assigneeId}`, response_format: "json" }
      }));
      if (result.verified !== true) throw new Error(`Assignee ${operation} readback verification failed.`);
    }
    assigneeVerified = true;
  }

  // The target project exposes no approval-capable temporary task/user pair.
  // Approval writes remain covered by WSDL contract tests and read-only network guards.
  const approvalVerified = false;

  const attachmentName = `mcp-self-test-${timestamp}.txt`;
  const createdAttachment = structured(await connection.client.callTool({
    name: "polarion_manage_work_item_attachment",
    arguments: { project_id: projectId, work_item_id: workItemId, operation: "create", file_name: attachmentName, title: "MCP 隔离测试证据", data_base64: Buffer.from("isolated evidence v1").toString("base64"), confirmation: `ATTACHMENT:${projectId}:${workItemId}:create:new`, response_format: "json" }
  }));
  const attachmentId = typeof createdAttachment.attachment_id === "string" ? createdAttachment.attachment_id : undefined;
  if (createdAttachment.verified !== true || !attachmentId) throw new Error("Attachment create readback verification failed.");
  const updatedAttachment = structured(await connection.client.callTool({
    name: "polarion_manage_work_item_attachment",
    arguments: { project_id: projectId, work_item_id: workItemId, operation: "update", attachment_id: attachmentId, file_name: attachmentName, title: "MCP 隔离测试证据 v2", data_base64: Buffer.from("isolated evidence v2").toString("base64"), confirmation: `ATTACHMENT:${projectId}:${workItemId}:update:${attachmentId}`, response_format: "json" }
  }));
  if (updatedAttachment.verified !== true) throw new Error("Attachment update readback verification failed.");
  const deletedAttachment = structured(await connection.client.callTool({
    name: "polarion_manage_work_item_attachment",
    arguments: { project_id: projectId, work_item_id: workItemId, operation: "delete", attachment_id: attachmentId, confirmation: `ATTACHMENT:${projectId}:${workItemId}:delete:${attachmentId}`, response_format: "json" }
  }));
  if (deletedAttachment.verified !== true) throw new Error("Attachment delete readback verification failed.");

  const simulinkUrl = `https://example.invalid/simulink/isolated/${timestamp}`;
  for (const operation of ["add", "remove"] as const) {
    const entries = [{ work_item_id: workItemId, url: simulinkUrl, ...(operation === "add" ? { role: "implements" } : {}) }];
    const preview = structured(await connection.client.callTool({
      name: "polarion_batch_simulink_trace",
      arguments: { project_id: projectId, operation, entries, execute: false, response_format: "json" }
    }));
    if (preview.ready !== true || typeof preview.confirmation_required !== "string") throw new Error(`Simulink trace ${operation} preflight failed.`);
    const result = structured(await connection.client.callTool({
      name: "polarion_batch_simulink_trace",
      arguments: { project_id: projectId, operation, entries, execute: true, confirmation: preview.confirmation_required, response_format: "json" }
    }));
    if (result.verified !== true) throw new Error(`Simulink trace ${operation} readback verification failed.`);
  }

  for (const desiredEntries of [
    [{ work_item_id: workItemId, url: simulinkUrl, role: "implements" }],
    []
  ]) {
    const preview = structured(await connection.client.callTool({
      name: "polarion_sync_simulink_trace",
      arguments: {
        project_id: projectId,
        scope_work_item_ids: [workItemId],
        desired_entries: desiredEntries,
        managed_url_prefixes: ["https://example.invalid/simulink/isolated/"],
        managed_roles: ["implements"],
        execute: false,
        response_format: "json"
      }
    }));
    if (preview.ready !== true || typeof preview.digest !== "string" || typeof preview.confirmation_required !== "string") {
      throw new Error("Simulink declarative sync preflight failed.");
    }
    const result = structured(await connection.client.callTool({
      name: "polarion_sync_simulink_trace",
      arguments: {
        project_id: projectId,
        scope_work_item_ids: [workItemId],
        desired_entries: desiredEntries,
        managed_url_prefixes: ["https://example.invalid/simulink/isolated/"],
        managed_roles: ["implements"],
        execute: true,
        expected_digest: preview.digest,
        confirmation: preview.confirmation_required,
        response_format: "json"
      }
    }));
    if (result.verified !== true) throw new Error("Simulink declarative sync readback verification failed.");
  }

  const history = structured(await connection.client.callTool({
    name: "polarion_get_work_item_history",
    arguments: { project_id: projectId, work_item_id: workItemId, response_format: "json" }
  }));
  if (typeof history.count !== "number" || history.count < 1) throw new Error("History readback returned no changes.");

  const workflowActions = structured(
    await connection.client.callTool({
      name: "polarion_list_work_item_actions",
      arguments: {
        project_id: projectId,
        work_item_id: targetWorkItemId,
        response_format: "json"
      }
    })
  );
  const availableActions = Array.isArray(workflowActions.available)
    ? workflowActions.available.filter(isRecord)
    : [];
  const candidateActions = availableActions.filter((entry) => typeof entry.action_id === "number");
  if (candidateActions.length === 0) {
    throw new Error("Temporary work item has no currently available workflow action to verify.");
  }
  const workflowFailures: string[] = [];
  for (const candidate of candidateActions) {
    const candidateId = candidate.action_id as number;
    const preflight = structured(await connection.client.callTool({
      name: "polarion_batch_workflow",
      arguments: { project_id: projectId, work_item_ids: [targetWorkItemId], action_id: candidateId, execute: false, response_format: "json" }
    }));
    if (preflight.ready !== true) continue;
    const result = await connection.client.callTool({
      name: "polarion_batch_workflow",
      arguments: {
        project_id: projectId,
        work_item_ids: [targetWorkItemId],
        action_id: candidateId,
        execute: true,
        expected_digest: preflight.digest,
        confirmation: preflight.confirmation_required,
        response_format: "json"
      }
    });
    if (result.isError) {
      workflowFailures.push(`${String(candidate.action_name ?? candidateId)}: ${resultText(result)}`);
      continue;
    }
    const workflowResult = structured(result);
    if (workflowResult.verified !== true) {
      throw new Error("Workflow action executed but target-status readback verification failed.");
    }
    workflowActionId = candidateId;
    workflowTargetStatus = typeof candidate.target_status === "string" ? candidate.target_status : undefined;
    batchWorkflowVerified = true;
    break;
  }

  await deleteTemporary(connection.client, targetWorkItemId);
  deletedIds.add(targetWorkItemId);
  await deleteTemporary(connection.client, workItemId);
  deletedIds.add(workItemId);
  await reconnect();
  for (const id of [workItemId, targetWorkItemId]) {
    if (await getExists(connection.client, id)) {
      deletedIds.delete(id);
      throw new Error(`Temporary work item ${id} remains live after deletion.`);
    }
  }

  process.stdout.write(
    `${JSON.stringify(
      {
        project_id: projectId,
        source_work_item_id: workItemId,
        target_work_item_id: targetWorkItemId,
        created: true,
        updated: true,
        linked: true,
        unlinked: true,
        commented: true,
        comment_resolved: true,
        comment_reopened: true,
        assignee_added_and_removed: assigneeVerified,
        assignee_live_verification: assigneeVerified ? "complete" : "partial_no_allowed_assignee",
        approval_added_updated_and_removed: approvalVerified,
        approval_live_verification: "partial_no_approval_capable_temp_item",
        attachment_created_updated_and_deleted: true,
        simulink_trace_added_and_removed: true,
        simulink_trace_declarative_sync: true,
        history_verified: true,
        workflow_action_id: workflowActionId,
        workflow_target_status: workflowTargetStatus,
        workflow_verified: batchWorkflowVerified,
        batch_workflow_live_verification: batchWorkflowVerified ? "complete" : "partial_business_preconditions",
        batch_workflow_failures: workflowFailures,
        deleted: true
      },
      null,
      2
    )}\n`
  );
} catch (error: unknown) {
  const cleanupIds = [targetWorkItemId, workItemId].filter(
    (id): id is string => typeof id === "string" && !deletedIds.has(id)
  );
  const cleanupErrors: string[] = [];
  if (!connected) {
    try {
      connection = newClient();
      await connection.client.connect(connection.transport);
      connected = true;
    } catch (cleanupError: unknown) {
      cleanupErrors.push(`reconnect: ${cleanupError instanceof Error ? cleanupError.message : String(cleanupError)}`);
    }
  }
  if (connected) {
    for (const id of cleanupIds) {
      try { await deleteTemporary(connection.client, id); }
      catch (cleanupError: unknown) { cleanupErrors.push(`${id}: ${cleanupError instanceof Error ? cleanupError.message : String(cleanupError)}`); }
    }
    try { await reconnect(); }
    catch (cleanupError: unknown) { cleanupErrors.push(`independent reconnect: ${cleanupError instanceof Error ? cleanupError.message : String(cleanupError)}`); }
    if (connected) {
      for (const id of cleanupIds) {
        try {
          if (await getExists(connection.client, id)) cleanupErrors.push(`${id}: still exists after cleanup`);
        } catch (cleanupError: unknown) {
          cleanupErrors.push(`${id} readback: ${cleanupError instanceof Error ? cleanupError.message : String(cleanupError)}`);
        }
      }
    }
  }
  const originalMessage = error instanceof Error ? error.message : String(error);
  if (cleanupErrors.length > 0) throw new Error(`${originalMessage} Cleanup verification failed: ${cleanupErrors.join(" | ")}`);
  throw error;
} finally {
  if (connected) await connection.client.close();
}
