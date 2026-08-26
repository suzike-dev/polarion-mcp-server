import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { fileURLToPath } from "node:url";

const projectId = process.argv[2];
const ids = process.argv.slice(3);
if (!projectId || ids.length === 0) {
  throw new Error("Usage: check-work-items <projectId> <workItemId...>");
}

const wrapper = fileURLToPath(new URL("../../scripts/start-secure.ps1", import.meta.url));
const env: Record<string, string> = {};
for (const [key, value] of Object.entries(process.env)) {
  if (typeof value === "string") env[key] = value;
}
env.POLARION_NODE_PATH = process.execPath;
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
  env
});
const client = new Client({ name: "polarion-work-item-check", version: "0.2.0" });

try {
  await client.connect(transport);
  const results: Array<Record<string, unknown>> = [];
  for (const id of ids) {
    const result = await client.callTool({
      name: "polarion_get_work_item",
      arguments: { project_id: projectId, work_item_id: id, response_format: "json" }
    });
    const structured = result.structuredContent;
    const item =
      structured && typeof structured === "object" && !Array.isArray(structured)
        ? (structured as Record<string, unknown>)
        : {};
    results.push({
      id,
      tool_error: Boolean(result.isError),
      unresolvable: item.unresolvable,
      live_object: !result.isError && item.unresolvable !== true && item.id === id,
      title: item.title
    });
  }
  process.stdout.write(`${JSON.stringify(results, null, 2)}\n`);
} finally {
  await client.close();
}
