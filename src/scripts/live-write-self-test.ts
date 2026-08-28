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
if (process.env.POLARION_CONFIRM_LIVE_WRITE_TEST !== `CREATE_UPDATE_LINK_UNLINK_COMMENT_RESOLVE_WORKFLOW_DELETE:${projectId}`) {
  throw new Error(
    `Set POLARION_CONFIRM_LIVE_WRITE_TEST=CREATE_UPDATE_LINK_UNLINK_COMMENT_RESOLVE_WORKFLOW_DELETE:${projectId} after explicit approval.`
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
    client: new Client({ name: "polarion-live-write-self-test", version: "0.6.0" }),
    transport
  };
}

let connection = newClient();
let connected = false;
let workItemId: string | undefined;
let targetWorkItemId: string | undefined;
let workflowActionId: number | undefined;
let workflowTargetStatus: string | undefined;
const deletedIds = new Set<string>();

async function getExists(client: Client, id: string): Promise<boolean> {
  const result = await client.callTool({
    name: "polarion_get_work_item",
    arguments: { project_id: projectId, work_item_id: id, response_format: "json" }
  });
  if (result.isError || !isRecord(result.structuredContent)) return false;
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
  if (result.isError) throw new Error(`Temporary work item cleanup failed: ${resultText(result)}`);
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
    const result = await connection.client.callTool({
      name: "polarion_perform_work_item_action",
      arguments: {
        project_id: projectId,
        work_item_id: targetWorkItemId,
        action_id: candidateId,
        confirmation: `WORKFLOW:${projectId}:${targetWorkItemId}:${candidateId}`,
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
    break;
  }
  if (workflowActionId === undefined) {
    throw new Error(`No available workflow action passed its configured preconditions: ${workflowFailures.join(" | ")}`);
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
        workflow_action_id: workflowActionId,
        workflow_target_status: workflowTargetStatus,
        workflow_verified: true,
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
  if (cleanupIds.length > 0) {
    try {
      if (!connected) {
        connection = newClient();
        await connection.client.connect(connection.transport);
        connected = true;
      }
      for (const id of cleanupIds) await deleteTemporary(connection.client, id);
    } catch (cleanupError: unknown) {
      throw new Error(
        `${error instanceof Error ? error.message : String(error)} Cleanup failed for ${cleanupIds.join(", ")}: ${
          cleanupError instanceof Error ? cleanupError.message : String(cleanupError)
        }`
      );
    }
  }
  throw error;
} finally {
  if (connected) await connection.client.close();
}
