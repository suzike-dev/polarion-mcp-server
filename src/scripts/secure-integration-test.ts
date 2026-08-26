import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { fileURLToPath } from "node:url";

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
const client = new Client({ name: "polarion-secure-integration-test", version: "0.2.0" });

try {
  await client.connect(transport);
  const status = structured(
    await client.callTool({ name: "polarion_status", arguments: { response_format: "json" } })
  );
  if (status.authenticated !== true) {
    throw new Error(`Polarion authentication failed: ${String(status.message ?? "unknown")}`);
  }

  let guardedWritesRejected: boolean | undefined;
  if (projectId) {
    const create = await client.callTool({
      name: "polarion_create_work_item",
      arguments: { project_id: projectId, title: "must not be sent", type: "task", confirmation: "INVALID" }
    });
    const update = await client.callTool({
      name: "polarion_update_work_item",
      arguments: {
        project_id: projectId,
        work_item_id: workItemId ?? "INVALID-1",
        title: "must not be sent",
        confirmation: "INVALID"
      }
    });
    const remove = await client.callTool({
      name: "polarion_delete_work_item",
      arguments: {
        project_id: projectId,
        work_item_id: workItemId ?? "INVALID-1",
        confirmation: "INVALID"
      }
    });
    guardedWritesRejected = Boolean(create.isError && update.isError && remove.isError);
    if (!guardedWritesRejected) throw new Error("A guarded write tool accepted an invalid confirmation.");
  }

  let documentSummary: UnknownRecord | undefined;
  if (projectId && documentLocation) {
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
    documentSummary = {
      id_present: typeof document.id === "string",
      uri_present: typeof document.uri === "string",
      first_page_count: page.count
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
    workItemSummary = {
      id_matches: item.id === workItemId,
      title_present: typeof item.title === "string"
    };
  }

  process.stdout.write(
    `${JSON.stringify(
      {
        authenticated: true,
        guarded_writes_rejected_without_confirmation: guardedWritesRejected,
        document: documentSummary,
        work_item: workItemSummary
      },
      null,
      2
    )}\n`
  );
} finally {
  await client.close();
}
