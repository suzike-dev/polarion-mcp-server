import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";

const serverPath = process.env.MATLAB_MCP_SERVER ?? join(homedir(), ".matlab", "agentic-toolkits", "bin", "matlab-mcp-server.exe");
const matlabRoot = process.env.MATLAB_ROOT ?? [
  "C:/Program Files/MATLAB/R2023b",
  "D:/Software/Matlab2025b",
  "C:/Program Files/MATLAB/R2025b"
].find((candidate) => existsSync(join(candidate, "bin", "matlab.exe")));
if (!matlabRoot) throw new Error("No supported MATLAB installation found. Set MATLAB_ROOT to R2023b or R2025b.");
const extensionFile = process.env.SIMULINK_EXTENSION_FILE ?? join(homedir(), ".matlab", "agentic-toolkits", "simulink", "tools", "tools.json");
const repository = resolve(import.meta.dirname, "..");
const isolatedRoot = await mkdtemp(join(tmpdir(), "polarion-mcp-v121-"));
const matlabPath = (value) => value.replaceAll("\\", "/").replaceAll("'", "''");

const transport = new StdioClientTransport({
  command: serverPath,
  args: ["--matlab-root", matlabRoot, "--matlab-session-mode", "new", "--extension-file", extensionFile],
  env: Object.fromEntries(Object.entries(process.env).filter((entry) => typeof entry[1] === "string"))
});
const client = new Client({ name: "polarion-matlab-integration-test", version: "1.5.0" });
const callTool = (params) => client.callTool(params, { timeout: 180_000, maxTotalTimeout: 300_000 });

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
  const matlabHelpers = [
    "polarionAuditTraceability.m",
    "polarionExportTraceManifest.m",
    "polarionGenerateTraceabilityMatrix.m",
    "polarionImportReqIF.m",
    "polarionLinkRequirementArtifacts.m",
    "polarionLinkSimulink.m",
    "polarionTraceSourceKind.m"
  ];
  for (const helper of matlabHelpers) {
    const codeCheck = await callTool({
      name: "check_matlab_code",
      arguments: { script_path: join(repository, "matlab", helper) }
    });
    if (codeCheck.isError) throw new Error(`MATLAB Code Analyzer failed for ${helper}: ${toolText(codeCheck)}`);
  }
  const root = matlabPath(isolatedRoot);
  const helpers = matlabPath(join(repository, "matlab"));
  const code = [
    `root = '${root}';`,
    `addpath('${helpers}');`,
    "helperFiles = dir(fullfile(fileparts(which('polarionExportTraceManifest')), '*.m')); analyzerCount = 0; for helperIndex = 1:numel(helperFiles), analyzerCount = analyzerCount + numel(checkcode(fullfile(helperFiles(helperIndex).folder, helperFiles(helperIndex).name), '-id')); end; assert(analyzerCount == 0, 'MATLAB Code Analyzer returned findings');",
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
    "linkResult2 = polarionLinkRequirementArtifacts(reqSet.Filename, 'SPE-TEMP-1', [modelName '/TraceBlock'], testCase);",
    "assert(linkResult2.createdLinkCount == 0 && linkResult2.existingLinkCount == 2, 'link helper is not idempotent');",
    "swappedRejected = false; try, polarionLinkRequirementArtifacts(reqSet.Filename, 'SPE-TEMP-1', testCase, [modelName '/TraceBlock']); catch swappedError, swappedRejected = strcmp(swappedError.identifier, 'polarion:InvalidTraceSource'); end;",
    "assert(swappedRejected, 'link helper accepted swapped model/test artifacts');",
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
    "audit = polarionAuditTraceability(reqSet.Filename);",
    "assert(audit.implementedCount == 1 && audit.invalidImplementSourceCount == 0, 'model implementation classification mismatch');",
    "assert(audit.verifiedByTestCount == 1 && audit.invalidVerifySourceCount == 0, 'test verification classification mismatch');",
    "requirement = find(reqSet, 'Type', 'Requirement', 'ID', 'SPE-TEMP-1');",
    "incoming = inLinks(requirement); validImplementIndex = find(string({incoming.Type}) == 'Implement', 1); remove(incoming(validImplementIndex));",
    "badImplement = slreq.createLink(testCase, requirement); badImplement.Type = 'Implement'; badImplementAudit = polarionAuditTraceability(reqSet.Filename);",
    "assert(badImplementAudit.implementedCount == 0 && badImplementAudit.invalidImplementSourceCount == 1, 'invalid Implement source produced implementation coverage'); remove(badImplement);",
    "polarionLinkRequirementArtifacts(reqSet.Filename, 'SPE-TEMP-1', [modelName '/TraceBlock'], testCase);",
    "badLink = slreq.createLink([modelName '/TraceBlock'], requirement); badLink.Type = 'Verify';",
    "badAudit = polarionAuditTraceability(reqSet.Filename);",
    "assert(badAudit.verifiedByTestCount == 1 && badAudit.invalidVerifySourceCount == 1, 'invalid Verify source was not reported');",
    "invalidRejected = false; try, polarionExportTraceManifest(reqSet.Filename, '', ProjectId='SPE'); catch exportError, invalidRejected = strcmp(exportError.identifier, 'polarion:InvalidTraceSource'); end;",
    "assert(invalidRejected, 'invalid Verify source was exported'); remove(badLink);",
    "incoming = inLinks(requirement); verifyIndex = find(string({incoming.Type}) == 'Verify', 1); remove(incoming(verifyIndex));",
    "singleFile = fullfile(root, 'trace-manifest-single.json'); polarionExportTraceManifest(reqSet.Filename, singleFile, ProjectId='SPE');",
    "singleText = fileread(singleFile); assert(~isempty(regexp(singleText, '\"desired_entries\"\\s*:\\s*\\[', 'once')), 'single desired entry was not encoded as a JSON array');",
    "incoming = inLinks(requirement); for linkIndex = numel(incoming):-1:1, remove(incoming(linkIndex)); end;",
    "emptyFile = fullfile(root, 'trace-manifest-empty.json'); emptyManifest = polarionExportTraceManifest(reqSet.Filename, emptyFile, ProjectId='SPE', ManagedUrlPrefixes=string(manifest.managed_url_prefixes));",
    "emptyDecoded = jsondecode(fileread(emptyFile)); assert(isempty(emptyManifest.desired_entries) && isempty(emptyDecoded.desired_entries), 'empty desired manifest mismatch');",
    "assert(numel(emptyManifest.managed_url_prefixes) == 1, 'empty manifest lost its managed boundary');",
    "fprintf('MANIFEST_SCOPE=%d\\n', numel(manifest.scope_work_item_ids));",
    "fprintf('MANIFEST_ENTRIES=%d\\n', numel(manifest.desired_entries));",
    "fprintf('IMPLEMENT_LINK=%d\\n', linkResult.implementLinkPresent);",
    "fprintf('VERIFY_LINK=%d\\n', linkResult.verifyLinkPresent);"
    ,"fprintf('MATLAB_RELEASE=%s\\n', version('-release'));"
  ].join(" ");
  const evaluated = await callTool({ name: "evaluate_matlab_code", arguments: { code, project_path: isolatedRoot } });
  if (evaluated.isError) throw new Error(toolText(evaluated));
  const output = toolText(evaluated);
  for (const marker of ["MANIFEST_SCOPE=1", "MANIFEST_ENTRIES=2", "IMPLEMENT_LINK=1", "VERIFY_LINK=1"]) {
    if (!output.includes(marker)) throw new Error(`MATLAB output missing ${marker}: ${output}`);
  }
  const overview = await callTool({
    name: "model_overview",
    arguments: { model: join(isolatedRoot, "trace_model.slx"), scope: "root", detail: "interfaces" }
  });
  if (overview.isError || !toolText(overview).includes("trace_model")) throw new Error(`Simulink model_overview failed: ${toolText(overview)}`);
  const modelRead = await callTool({
    name: "model_read",
    arguments: { model: join(isolatedRoot, "trace_model.slx"), scope: "root", depth: "0" }
  });
  if (modelRead.isError || !toolText(modelRead).includes("TraceBlock")) throw new Error(`Simulink model_read failed: ${toolText(modelRead)}`);
  const manifest = JSON.parse(await readFile(join(isolatedRoot, "trace-manifest.json"), "utf8"));
  const release = output.match(/MATLAB_RELEASE=([^\s]+)/)?.[1] ?? "unknown";
  process.stdout.write(`${JSON.stringify({ matlab_release: release, matlab_root: matlabRoot, matlab_mcp: true, matlab_code_analyzer: true, matlab_helpers_checked: matlabHelpers.length, simulink_agentic_toolkit: true, model_overview: true, model_read: true, requirement_count: manifest.scope_work_item_ids.length, trace_entry_count: manifest.desired_entries.length, idempotency_verified: true, swapped_artifacts_rejected: true, invalid_implement_rejected: true, invalid_verify_rejected: true, empty_manifest_verified: true, isolated: true }, null, 2)}\n`);
} finally {
  try {
    await callTool({ name: "evaluate_matlab_code", arguments: { code: "bdclose('all'); sltest.testmanager.clear; slreq.clear; cd(tempdir);", project_path: isolatedRoot } });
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
