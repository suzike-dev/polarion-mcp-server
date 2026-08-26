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
    POLARION_BASE_URL: process.env.POLARION_BASE_URL ?? "https://polarion.invalid/polarion"
  }
});
const client = new Client({ name: "polarion-mcp-smoke-test", version: "0.1.0" });

try {
  await client.connect(transport);
  const tools = await client.listTools();
  const names = tools.tools.map((tool) => tool.name).sort();
  const expected = [
    "polarion_create_work_item",
    "polarion_delete_work_item",
    "polarion_get_document",
    "polarion_get_work_item",
    "polarion_list_document_requirements",
    "polarion_query_work_items",
    "polarion_status",
    "polarion_update_work_item"
  ];
  if (JSON.stringify(names) !== JSON.stringify(expected)) {
    throw new Error(`Unexpected tool list: ${JSON.stringify(names)}`);
  }
  for (const tool of tools.tools) {
    const annotations = tool.annotations;
    if (!annotations) throw new Error(`${tool.name} is missing MCP annotations.`);
    const isRead = !tool.name.includes("create") && !tool.name.includes("update") && !tool.name.includes("delete");
    if (Boolean(annotations.readOnlyHint) !== isRead) {
      throw new Error(`${tool.name} has an incorrect readOnlyHint.`);
    }
    if (tool.name === "polarion_delete_work_item" && annotations.destructiveHint !== true) {
      throw new Error("polarion_delete_work_item must be marked destructive.");
    }
  }
  process.stdout.write(`${JSON.stringify({ tools: names, annotations_verified: true }, null, 2)}\n`);
} finally {
  await client.close();
}
