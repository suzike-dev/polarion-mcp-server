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
if (process.env.POLARION_WRITES_ENABLED !== "true") {
  throw new Error("POLARION_WRITES_ENABLED=true is required for the opt-in live write self-test.");
}
const allowedProjects = (process.env.POLARION_WRITE_PROJECT_IDS ?? "")
  .split(",")
  .map((entry) => entry.trim())
  .filter(Boolean);
if (!allowedProjects.includes(projectId)) {
  throw new Error("POLARION_TEST_PROJECT_ID must be present in POLARION_WRITE_PROJECT_IDS.");
}
if (process.env.POLARION_CONFIRM_LIVE_WRITE_TEST !== `CREATE_UPDATE_DELETE:${projectId}`) {
  throw new Error(
    `Set POLARION_CONFIRM_LIVE_WRITE_TEST=CREATE_UPDATE_DELETE:${projectId} after explicit approval.`
  );
}

const timestamp = new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14);
const originalTitle = `[MCP SELF-TEST ${timestamp}] temporary task`;
const updatedTitle = `[MCP SELF-TEST ${timestamp}] updated; safe to delete`;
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
    client: new Client({ name: "polarion-live-write-self-test", version: "0.2.0" }),
    transport
  };
}

let connection = newClient();
let connected = false;
let workItemId: string | undefined;
let deleted = false;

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

  await deleteTemporary(connection.client, workItemId);
  await reconnect();
  deleted = !(await getExists(connection.client, workItemId));
  if (!deleted) throw new Error(`Temporary work item ${workItemId} remains live after deletion.`);

  process.stdout.write(
    `${JSON.stringify(
      { project_id: projectId, work_item_id: workItemId, created: true, updated: true, deleted: true },
      null,
      2
    )}\n`
  );
} catch (error: unknown) {
  if (workItemId && !deleted) {
    try {
      if (!connected) {
        connection = newClient();
        await connection.client.connect(connection.transport);
        connected = true;
      }
      await deleteTemporary(connection.client, workItemId);
    } catch (cleanupError: unknown) {
      throw new Error(
        `${error instanceof Error ? error.message : String(error)} Cleanup failed for ${workItemId}: ${
          cleanupError instanceof Error ? cleanupError.message : String(cleanupError)
        }`
      );
    }
  }
  throw error;
} finally {
  if (connected) await connection.client.close();
}
