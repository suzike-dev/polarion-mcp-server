import { readFileSync } from "node:fs";

function readBuildInfo() {
  try {
    const value = JSON.parse(readFileSync(new URL("./build-info.json", import.meta.url), "utf8")) as Record<string, unknown>;
    if (value.schema_version !== "1.0" || !Array.isArray(value.tool_names) ||
        typeof value.compiled_js_sha256 !== "string" || !/^[a-f0-9]{64}$/.test(value.compiled_js_sha256)) {
      throw new Error("Invalid build metadata");
    }
    return { status: "available", ...value, node_version: process.version,
      provenance_note: "source_tags 标识基线提交；source_modified=true 表示构建包含本地改动，不等于原版发布包。工具清单为构建清单，可与 MCP tools/list 对照。" };
  } catch {
    return { status: "unavailable", node_version: process.version,
      next_action: "运行 npm run build 生成构建标识，然后重启当前 MCP 进程。" };
  }
}

// Capture once: rebuilding files on disk must not relabel an already-running server process.
const runningBuild = readBuildInfo();
const processStartedAt = new Date(Date.now() - process.uptime() * 1000).toISOString();
export function deploymentInfo() {
  return { ...runningBuild, process_started_at: processStartedAt };
}
