import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { fileURLToPath } from "node:url";

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [fileURLToPath(new URL("../index.js", import.meta.url))],
  env: {
    ...Object.fromEntries(
      Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === "string")
    ),
    POLARION_BASE_URL: process.env.POLARION_BASE_URL ?? "https://polarion.invalid/polarion",
    POLARION_WRITES_ENABLED: "false"
  }
});
const client = new Client({ name: "polarion-mcp-smoke-test", version: "1.2.1" });

function schemaProperties(tool: unknown): Record<string, unknown> {
  if (!tool || typeof tool !== "object") return {};
  const schema = (tool as { inputSchema?: unknown }).inputSchema;
  if (!schema || typeof schema !== "object") return {};
  const properties = (schema as { properties?: unknown }).properties;
  return properties && typeof properties === "object" ? properties as Record<string, unknown> : {};
}

try {
  await client.connect(transport);
  const tools = await client.listTools();
  const names = tools.tools.map((tool) => tool.name).sort();
  const expected = [
    "polarion_add_work_item_comment",
    "polarion_add_work_item_link",
    "polarion_batch_simulink_trace",
    "polarion_batch_workflow",
    "polarion_create_work_item",
    "polarion_delete_work_item",
    "polarion_export_document_pdf",
    "polarion_get_attachment",
    "polarion_get_current_user",
    "polarion_get_document",
    "polarion_get_work_item",
    "polarion_get_work_item_history",
    "polarion_list_accessible_projects",
    "polarion_list_allowed_assignees",
    "polarion_list_document_requirements",
    "polarion_list_documents",
    "polarion_list_link_roles",
    "polarion_list_project_users",
    "polarion_list_work_item_actions",
    "polarion_manage_simulink_trace",
    "polarion_manage_work_item_approval",
    "polarion_manage_work_item_assignee",
    "polarion_manage_work_item_attachment",
    "polarion_perform_work_item_action",
    "polarion_query_baselines",
    "polarion_query_documents",
    "polarion_query_work_items",
    "polarion_remove_work_item_link",
    "polarion_set_comment_resolved",
    "polarion_status",
    "polarion_sync_simulink_trace",
    "polarion_update_work_item"
  ];
  if (JSON.stringify(names) !== JSON.stringify(expected)) {
    throw new Error(`Unexpected tool list: ${JSON.stringify(names)}`);
  }
  for (const tool of tools.tools) {
    if (!tool.description?.includes("当") || !tool.description.includes("时使用")) {
      throw new Error(`${tool.name} description must state a concrete trigger scenario using '当...时使用'.`);
    }
    const annotations = tool.annotations;
    if (!annotations) throw new Error(`${tool.name} is missing MCP annotations.`);
    const createsLocalArtifact = ["polarion_export_document_pdf", "polarion_get_attachment"].includes(tool.name);
    const isRead = !createsLocalArtifact && !["create", "update", "delete", "add_", "remove_", "set_", "perform_", "manage_", "batch_workflow", "batch_simulink_trace", "sync_simulink_trace"].some((verb) =>
      tool.name.includes(verb)
    );
    if (Boolean(annotations.readOnlyHint) !== isRead) {
      throw new Error(`${tool.name} has an incorrect readOnlyHint.`);
    }
    if (["polarion_delete_work_item", "polarion_remove_work_item_link", "polarion_perform_work_item_action", "polarion_batch_workflow", "polarion_manage_work_item_assignee", "polarion_manage_work_item_approval", "polarion_manage_work_item_attachment", "polarion_manage_simulink_trace", "polarion_batch_simulink_trace", "polarion_sync_simulink_trace"].includes(tool.name) && annotations.destructiveHint !== true) {
      throw new Error(`${tool.name} must be marked destructive.`);
    }
    if (createsLocalArtifact && (annotations.destructiveHint !== false || annotations.idempotentHint !== true)) {
      throw new Error(`${tool.name} must declare a non-destructive, idempotent local-file side effect.`);
    }
  }
  const queryTool = tools.tools.find((tool) => tool.name === "polarion_query_work_items");
  const updateTool = tools.tools.find((tool) => tool.name === "polarion_update_work_item");
  const addLinkTool = tools.tools.find((tool) => tool.name === "polarion_add_work_item_link");
  const workflowTool = tools.tools.find((tool) => tool.name === "polarion_perform_work_item_action");
  const pdfExportTool = tools.tools.find((tool) => tool.name === "polarion_export_document_pdf");
  const attachmentDownloadTool = tools.tools.find((tool) => tool.name === "polarion_get_attachment");
  if (!Object.hasOwn(schemaProperties(queryTool), "offset")) {
    throw new Error("polarion_query_work_items must expose offset pagination.");
  }
  if (!Object.hasOwn(schemaProperties(updateTool), "expected_updated")) {
    throw new Error("polarion_update_work_item must expose expected_updated concurrency control.");
  }
  if (!Object.hasOwn(schemaProperties(addLinkTool), "expected_updated")) {
    throw new Error("polarion_add_work_item_link must expose expected_updated concurrency control.");
  }
  if (!Object.hasOwn(schemaProperties(workflowTool), "action_id") || !Object.hasOwn(schemaProperties(workflowTool), "expected_updated")) {
    throw new Error("polarion_perform_work_item_action must expose action_id and expected_updated.");
  }
  if (!Object.hasOwn(schemaProperties(pdfExportTool), "output_directory") || !Object.hasOwn(schemaProperties(attachmentDownloadTool), "output_directory")) {
    throw new Error("Read-only export tools must expose an isolated relative output_directory.");
  }
  const blockedWrite = await client.callTool({
    name: "polarion_create_work_item",
    arguments: {
      project_id: "SANDBOX",
      title: "must not be created",
      type: "task",
      confirmation: "CREATE:SANDBOX",
      response_format: "json"
    }
  });
  const blockedText = blockedWrite.content.find((block) => block.type === "text");
  if (!blockedWrite.isError || blockedText?.type !== "text" || !/writes are disabled/.test(blockedText.text)) {
    throw new Error("Write-disabled mode did not reject a create before network access.");
  }
  process.stdout.write(`${JSON.stringify({ tools: names, trigger_descriptions_verified: true, annotations_verified: true, schemas_verified: true, polarion_write_disabled_verified: true, local_artifact_side_effects_verified: true }, null, 2)}\n`);
} finally {
  await client.close();
}
