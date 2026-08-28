import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";

const serverPath = process.env.MATLAB_MCP_SERVER ?? join(homedir(), ".matlab", "agentic-toolkits", "bin", "matlab-mcp-server.exe");
const matlabRoot = process.env.MATLAB_ROOT ?? "D:/Software/Matlab2025b";
const extensionFile = process.env.SIMULINK_EXTENSION_FILE ?? join(homedir(), ".matlab", "agentic-toolkits", "simulink", "tools", "tools.json");
const repository = resolve(import.meta.dirname, "..");
const isolatedRoot = await mkdtemp(join(tmpdir(), "polarion-mcp-v120-"));
const matlabPath = (value) => value.replaceAll("\\", "/").replaceAll("'", "''");

const transport = new StdioClientTransport({
  command: serverPath,
  args: ["--matlab-root", matlabRoot, "--extension-file", extensionFile],
  env: Object.fromEntries(Object.entries(process.env).filter((entry) => typeof entry[1] === "string"))
});
const client = new Client({ name: "polarion-matlab-integration-test", version: "1.2.0" });

function toolText(result) {
  const block = result.content?.find((entry) => entry.type === "text");
  return block?.text ?? "";
}

try {
  await client.connect(transport);
  const tools = await client.listTools();
  const names = new Set(tools.tools.map((tool) => tool.name));
  for (const required of ["check_matlab_code", "evaluate_matlab_code", "model_overview", "model_read"]) {
    if (!names.has(required)) throw new Error(`MATLAB MCP tool missing: ${required}`);
  }
  const codeCheck = await client.callTool({
    name: "check_matlab_code",
    arguments: { script_path: join(repository, "matlab", "polarionExportTraceManifest.m") }
  });
  if (codeCheck.isError) throw new Error(`MATLAB Code Analyzer failed: ${toolText(codeCheck)}`);
  const root = matlabPath(isolatedRoot);
  const helpers = matlabPath(join(repository, "matlab"));
  const code = [
    `root = '${root}';`,
    `addpath('${helpers}');`,
    "reqSet = slreq.new(fullfile(root, 'trace_req'));",
    "add(reqSet, 'Id', 'SPE-TEMP-1', 'Summary', '隔离追踪测试需求');",
    "save(reqSet);",
    "modelName = 'trace_model';",
    "new_system(modelName);",
    "add_block('simulink/Sources/Constant', [modelName '/TraceBlock']);",
    "save_system(modelName, fullfile(root, [modelName '.slx']));",
    "testFile = sltest.testmanager.TestFile(fullfile(root, 'trace_tests.mldatx'));",
    "testSuite = createTestSuite(testFile, 'isolated suite');",
    "testCase = createTestCase(testSuite, 'simulation', 'isolated test');",
    "linkResult = polarionLinkRequirementArtifacts(reqSet.Filename, 'SPE-TEMP-1', [modelName '/TraceBlock'], testCase);",
    "manifestFile = fullfile(root, 'trace-manifest.json');",
    "manifest = polarionExportTraceManifest(reqSet.Filename, manifestFile, ProjectId='SPE');",
    "assert(numel(manifest.scope_work_item_ids) == 1, 'scope count mismatch');",
    "assert(numel(manifest.desired_entries) == 2, 'entry count mismatch');",
    "assert(all(ismember(string({manifest.desired_entries.role}), [\"implements\", \"verifies\"])), 'role mismatch');",
    "assert(numel(manifest.managed_url_prefixes) == 1, 'managed prefix count mismatch');",
    "assert(strlength(string(manifest.managed_url_prefixes{1})) > strlength('http:'), 'managed URL prefix is too broad');",
    "assert(all(startsWith(string({manifest.desired_entries.url}), string(manifest.managed_url_prefixes{1}))), 'URL prefix mismatch');",
    "decoded = jsondecode(fileread(manifestFile));",
    "assert(numel(decoded.desired_entries) == 2, 'decoded entry count mismatch');",
    "fprintf('MANIFEST_SCOPE=%d\\n', numel(manifest.scope_work_item_ids));",
    "fprintf('MANIFEST_ENTRIES=%d\\n', numel(manifest.desired_entries));",
    "fprintf('IMPLEMENT_LINK=%d\\n', linkResult.implementLinkPresent);",
    "fprintf('VERIFY_LINK=%d\\n', linkResult.verifyLinkPresent);"
  ].join(" ");
  const evaluated = await client.callTool({ name: "evaluate_matlab_code", arguments: { code, project_path: isolatedRoot } });
  if (evaluated.isError) throw new Error(toolText(evaluated));
  const output = toolText(evaluated);
  for (const marker of ["MANIFEST_SCOPE=1", "MANIFEST_ENTRIES=2", "IMPLEMENT_LINK=1", "VERIFY_LINK=1"]) {
    if (!output.includes(marker)) throw new Error(`MATLAB output missing ${marker}: ${output}`);
  }
  const overview = await client.callTool({
    name: "model_overview",
    arguments: { model: join(isolatedRoot, "trace_model.slx"), scope: "root", detail: "interfaces" }
  });
  if (overview.isError || !toolText(overview).includes("trace_model")) throw new Error(`Simulink model_overview failed: ${toolText(overview)}`);
  const modelRead = await client.callTool({
    name: "model_read",
    arguments: { model: join(isolatedRoot, "trace_model.slx"), scope: "root", depth: "0" }
  });
  if (modelRead.isError || !toolText(modelRead).includes("TraceBlock")) throw new Error(`Simulink model_read failed: ${toolText(modelRead)}`);
  const manifest = JSON.parse(await readFile(join(isolatedRoot, "trace-manifest.json"), "utf8"));
  process.stdout.write(`${JSON.stringify({ matlab_mcp: true, matlab_code_analyzer: true, simulink_agentic_toolkit: true, model_overview: true, model_read: true, requirement_count: manifest.scope_work_item_ids.length, trace_entry_count: manifest.desired_entries.length, isolated: true }, null, 2)}\n`);
} finally {
  try {
    await client.callTool({ name: "evaluate_matlab_code", arguments: { code: "bdclose('all'); sltest.testmanager.clear; slreq.clear; cd(tempdir);", project_path: isolatedRoot } });
  } catch {}
  await client.close();
  let cleanupError;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    try {
      await rm(isolatedRoot, { recursive: true, force: true, maxRetries: 3, retryDelay: 250 });
      cleanupError = undefined;
      break;
    } catch (error) {
      cleanupError = error;
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 500));
    }
  }
  if (cleanupError) throw cleanupError;
}
