import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const pkg = JSON.parse(await readFile(new URL("package.json", root), "utf8"));
const client = new Client({ name: "tool-reference", version: pkg.version });
try {
  await client.connect(new StdioClientTransport({ command: process.execPath,
    args: [fileURLToPath(new URL("dist/index.js", root))],
    env: { POLARION_BASE_URL: "https://polarion.invalid/polarion", POLARION_WRITES_ENABLED: "false" }
  }));
  const { tools } = await client.listTools();
  tools.sort((a, b) => a.name.localeCompare(b.name));
  const lines = ["# MCP 工具完整参数", "", `版本 ${pkg.version} · ${tools.length} 个工具。由真实 MCP tools/list 生成；更新命令：npm run build && node scripts/generate-tool-reference.mjs。`, "", "实际权限由运行配置和 Polarion 决定。下列 JSON Schema 是参数契约；确认字符串格式、容量边界与失败语义见各工具 description。", ""];
  for (const tool of tools) lines.push(`## ${tool.name}`, "", tool.description ?? "", "", "```json", JSON.stringify(tool.inputSchema, null, 2), "```", "");
  await writeFile(new URL("docs/TOOL-SCHEMAS.md", root), lines.join("\n"));
  console.log(`TOOL_REFERENCE_OK version=${pkg.version} tools=${tools.length}`);
} finally { await client.close(); }
