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
const client = new Client({ name: "polarion-mcp-smoke-test", version: "1.6.0" });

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
    "polarion_analyze_requirement_impact",
    "polarion_batch_simulink_trace",
    "polarion_batch_workflow",
    "polarion_cancel_export",
    "polarion_compare_document_snapshots",
    "polarion_create_testcases_batch",
    "polarion_create_work_item",
    "polarion_delete_work_item",
    "polarion_diagnose",
    "polarion_edit_complex_table",
    "polarion_export_document",
    "polarion_export_document_assets",
    "polarion_export_document_baseline",
    "polarion_export_document_docx",
    "polarion_export_document_markdown",
    "polarion_export_document_pdf",
    "polarion_export_document_snapshot",
    "polarion_export_documents_batch",
    "polarion_export_simulink_requirements_package",
    "polarion_export_table_xlsx",
    "polarion_find_srs_documents",
    "polarion_generate_evidence_report",
    "polarion_get_attachment",
    "polarion_get_current_user",
    "polarion_get_document",
    "polarion_get_document_context",
    "polarion_get_export_run",
    "polarion_get_project_summary",
    "polarion_get_work_item",
    "polarion_get_work_item_history",
    "polarion_inspect_table_write",
    "polarion_inspect_write_operation",
    "polarion_list_accessible_projects",
    "polarion_list_allowed_assignees",
    "polarion_list_custom_field_definitions",
    "polarion_list_document_requirements",
    "polarion_list_documents",
    "polarion_list_link_roles",
    "polarion_list_project_groups",
    "polarion_list_project_users",
    "polarion_list_work_item_actions",
    "polarion_manage_simulink_trace",
    "polarion_manage_work_item_approval",
    "polarion_manage_work_item_assignee",
    "polarion_manage_work_item_attachment",
    "polarion_manage_work_item_table",
    "polarion_move_document_part",
    "polarion_perform_work_item_action",
    "polarion_probe_extended_capabilities",
    "polarion_probe_read_capabilities",
    "polarion_query_baselines",
    "polarion_query_documents",
    "polarion_query_documents_baseline",
    "polarion_query_work_items",
    "polarion_read_work_items_page",
    "polarion_recover_module_assets",
    "polarion_remove_work_item_link",
    "polarion_select_latest_srs",
    "polarion_set_comment_resolved",
    "polarion_set_work_item_custom_fields",
    "polarion_status",
    "polarion_sync_knowledge_snapshot",
    "polarion_sync_simulink_trace",
    "polarion_sync_vault",
    "polarion_update_work_item",
    "polarion_validate_markdown_export",
    "polarion_validate_model_interface"
  ];
  if (JSON.stringify(names) !== JSON.stringify(expected)) {
    throw new Error(`Unexpected tool list: ${JSON.stringify(names)}`);
  }
  const diagnosis = await client.callTool({ name: "polarion_diagnose", arguments: { response_format: "json" } });
  const diagnosisData = diagnosis.structuredContent as { deployment?: { status?: string; tool_names?: string[]; compiled_js_sha256?: string }; remote_checked?: boolean } | undefined;
  if (diagnosis.isError || diagnosisData?.remote_checked !== false || diagnosisData.deployment?.status !== "available" ||
      JSON.stringify(diagnosisData.deployment.tool_names) !== JSON.stringify(names) || !/^[a-f0-9]{64}$/.test(diagnosisData.deployment.compiled_js_sha256 ?? "")) {
    throw new Error("Local diagnosis must identify the built deployment and actual tool list without network access.");
  }
  for (const tool of tools.tools) {
    if (!tool.description?.includes("当") || !tool.description.includes("时使用")) {
      throw new Error(`${tool.name} description must state a concrete trigger scenario using '当...时使用'.`);
    }
    const annotations = tool.annotations;
    if (!annotations) throw new Error(`${tool.name} is missing MCP annotations.`);
    const createsLocalArtifact = ["polarion_read_work_items_page", "polarion_recover_module_assets", "polarion_cancel_export", "polarion_analyze_requirement_impact", "polarion_export_table_xlsx", "polarion_validate_model_interface", "polarion_compare_document_snapshots", "polarion_sync_knowledge_snapshot", "polarion_export_document", "polarion_export_document_assets", "polarion_export_document_baseline", "polarion_export_document_docx", "polarion_export_document_markdown", "polarion_export_document_pdf", "polarion_export_document_snapshot", "polarion_export_documents_batch", "polarion_export_simulink_requirements_package", "polarion_generate_evidence_report", "polarion_get_attachment", "polarion_get_document_context"].includes(tool.name);
    const isRead = !createsLocalArtifact && !["create", "update", "delete", "add_", "remove_", "set_", "perform_", "manage_", "move_", "edit_", "sync_vault", "batch_workflow", "batch_simulink_trace", "sync_simulink_trace"].some((verb) =>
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
  const tableTool = tools.tools.find((tool) => tool.name === "polarion_manage_work_item_table");
  if (!Object.hasOwn(schemaProperties(tableTool), "structure") || !Object.hasOwn(schemaProperties(tableTool), "io_validation") || tableTool?.annotations?.destructiveHint !== true) {
    throw new Error("Table tool must expose structural edits, explicit I/O validation and destructive-operation annotations.");
  }
  const addLinkTool = tools.tools.find((tool) => tool.name === "polarion_add_work_item_link");
  const workflowTool = tools.tools.find((tool) => tool.name === "polarion_perform_work_item_action");
  const pdfExportTool = tools.tools.find((tool) => tool.name === "polarion_export_document_pdf");
  const snapshotExportTool = tools.tools.find((tool) => tool.name === "polarion_export_document_snapshot");
  const batchExportTool = tools.tools.find((tool) => tool.name === "polarion_export_documents_batch");
  const attachmentDownloadTool = tools.tools.find((tool) => tool.name === "polarion_get_attachment");
  const unifiedExportTool = tools.tools.find((tool) => tool.name === "polarion_export_document");
  const markdownExportTool = tools.tools.find((tool) => tool.name === "polarion_export_document_markdown");
  const assetExportTool = tools.tools.find((tool) => tool.name === "polarion_export_document_assets");
  const markdownValidationTool = tools.tools.find((tool) => tool.name === "polarion_validate_markdown_export");
  const evidenceTool = tools.tools.find((tool) => tool.name === "polarion_generate_evidence_report");
  const simulinkPackageTool = tools.tools.find((tool) => tool.name === "polarion_export_simulink_requirements_package");
  const projectGroupsTool = tools.tools.find((tool) => tool.name === "polarion_list_project_groups");
  const projectSummaryTool = tools.tools.find((tool) => tool.name === "polarion_get_project_summary");
  const srsDiscoveryTool = tools.tools.find((tool) => tool.name === "polarion_find_srs_documents");
  const srsSelectionTool = tools.tools.find((tool) => tool.name === "polarion_select_latest_srs");
  const capabilityProbeTool = tools.tools.find((tool) => tool.name === "polarion_probe_read_capabilities");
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
  if (!Object.hasOwn(schemaProperties(pdfExportTool), "output_directory") || !Object.hasOwn(schemaProperties(snapshotExportTool), "output_directory") || !Object.hasOwn(schemaProperties(attachmentDownloadTool), "output_directory")) {
    throw new Error("Read-only export tools must expose an isolated relative output_directory.");
  }
  if (!Object.hasOwn(schemaProperties(batchExportTool), "expected_digest") || !Object.hasOwn(schemaProperties(batchExportTool), "run_id") || !Object.hasOwn(schemaProperties(batchExportTool), "execute") || !Object.hasOwn(schemaProperties(batchExportTool), "attachments_per_call")) {
    throw new Error("Batch export must expose dry-run, digest binding and resumable run_id controls.");
  }
  if (!Object.hasOwn(schemaProperties(projectGroupsTool), "max_depth") || !Object.hasOwn(schemaProperties(projectSummaryTool), "work_item_count_document_limit")) {
    throw new Error("Project discovery and summary tools must expose bounded traversal and counting controls.");
  }
  if (!Object.hasOwn(schemaProperties(srsDiscoveryTool), "candidate_limit_per_project") || !Object.hasOwn(schemaProperties(srsSelectionTool), "stage_order")) {
    throw new Error("SRS discovery and selection tools must expose candidate and stage policies.");
  }
  if (!Object.hasOwn(schemaProperties(unifiedExportTool), "output_profile") || !Object.hasOwn(schemaProperties(markdownExportTool), "include_attachments") || !Object.hasOwn(schemaProperties(assetExportTool), "max_attachment_bytes")) {
    throw new Error("Unified, Markdown and asset export tools must expose output profile and bounded attachment controls.");
  }
  if (!Object.hasOwn(schemaProperties(markdownValidationTool), "markdown_path") || !Object.hasOwn(schemaProperties(evidenceTool), "artifact_paths")) {
    throw new Error("Markdown validation and evidence tools must expose isolated artifact inputs.");
  }
  if (!Object.hasOwn(schemaProperties(simulinkPackageTool), "trace_entries") || !Object.hasOwn(schemaProperties(simulinkPackageTool), "include_attachments") || !Object.hasOwn(schemaProperties(simulinkPackageTool), "include_native_pdf_for_module_assets")) {
    throw new Error("Simulink Requirements package export must expose trace entries and bounded attachment controls.");
  }
  if (!Object.hasOwn(schemaProperties(capabilityProbeTool), "probe_attachment_content") || !Object.hasOwn(schemaProperties(capabilityProbeTool), "max_attachment_bytes")) {
    throw new Error("Read capability probe must expose explicit and bounded attachment-content probing.");
  }
  const batchArguments = {
    documents: [{ project_id: "SANDBOX", document_location: "Requirements/Test" }],
    formats: ["json"],
    include_attachments: false,
    max_documents: 1,
    max_work_items_per_document: 10,
    max_total_work_items: 10,
    max_attachments: 0,
    max_attachment_bytes: 0,
    max_retries: 0,
    throttle_ms: 0,
    continue_on_error: true,
    response_format: "json"
  };
  const batchPreview = await client.callTool({ name: "polarion_export_documents_batch", arguments: { ...batchArguments, execute: false } });
  if (batchPreview.isError || typeof (batchPreview.structuredContent as { request_digest?: unknown } | undefined)?.request_digest !== "string") {
    throw new Error("Batch export dry-run must work without Polarion network access.");
  }
  const rejectedBatch = await client.callTool({
    name: "polarion_export_documents_batch",
    arguments: { ...batchArguments, execute: true, expected_digest: "0".repeat(64), run_id: "smoke-mismatch" }
  });
  const rejectedBatchText = rejectedBatch.content.find((block) => block.type === "text");
  if (!rejectedBatch.isError || rejectedBatchText?.type !== "text" || !/expected_digest/.test(rejectedBatchText.text)) {
    throw new Error("Batch export did not reject a mismatched execution digest before network access.");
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
  const blockedTable = await client.callTool({ name: "polarion_manage_work_item_table", arguments: {
    project_id: "SANDBOX", work_item_id: "REQ-1", execute: true, response_format: "json"
  } });
  const tableError = blockedTable.content.find(block => block.type === "text");
  if (!blockedTable.isError || tableError?.type !== "text" || !/writes are disabled/.test(tableError.text)) {
    throw new Error("Table mutation must reject writes before network access in read-only mode.");
  }
  const blockedText = blockedWrite.content.find((block) => block.type === "text");
  if (!blockedWrite.isError || blockedText?.type !== "text" || !/writes are disabled/.test(blockedText.text)) {
    throw new Error("Write-disabled mode did not reject a create before network access.");
  }
  process.stdout.write(`${JSON.stringify({ tools: names, trigger_descriptions_verified: true, annotations_verified: true, schemas_verified: true, polarion_write_disabled_verified: true, local_artifact_side_effects_verified: true }, null, 2)}\n`);
} finally {
  await client.close();
}
