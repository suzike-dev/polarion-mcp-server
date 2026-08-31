import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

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
const isolatedRun = `secure-${Date.now()}`;
const includeDocumentAttachments = process.env.POLARION_TEST_INCLUDE_DOCUMENT_ATTACHMENTS === "true";
const moduleAssetManifestPath = process.env.POLARION_TEST_MODULE_ASSET_MANIFEST?.trim();
const wrapper = fileURLToPath(new URL("../../scripts/start-secure.ps1", import.meta.url));
const childEnv: Record<string, string> = {};
for (const [key, value] of Object.entries(process.env)) {
  if (typeof value === "string") childEnv[key] = value;
}
childEnv.POLARION_NODE_PATH = process.execPath;
// The authenticated integration suite is intentionally read-only even though normal MCP use supports writes.
childEnv.POLARION_WRITES_ENABLED = "false";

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
const client = new Client({ name: "polarion-secure-integration-test", version: "1.7.0" });

try {
  await client.connect(transport);
  const status = structured(
    await client.callTool({ name: "polarion_status", arguments: { response_format: "json" } })
  );
  if (status.authenticated !== true) {
    throw new Error(`Polarion authentication failed: ${String(status.message ?? "unknown")}`);
  }
  if (status.writes_enabled !== false) {
    throw new Error("Read-only integration test requires POLARION_WRITES_ENABLED=false.");
  }
  let capabilityProbeSummary: UnknownRecord | undefined;
  if (projectId) {
    const probe = structured(await client.callTool({
      name: "polarion_probe_read_capabilities",
      arguments: {
        project_id: projectId,
        ...(documentLocation ? { document_location: documentLocation } : {}),
        ...(workItemId ? { work_item_id: workItemId } : {}),
        probe_attachment_content: false,
        max_attachment_bytes: 10_000_000,
        response_format: "json"
      }
    }, { timeout: 120_000 }));
    if (!isRecord(probe.checks)) throw new Error("Read capability probe did not return per-operation checks.");
    capabilityProbeSummary = {
      overall: probe.overall,
      soap_authentication: isRecord(probe.checks.soap_authentication) ? probe.checks.soap_authentication.status : "missing",
      project_read: isRecord(probe.checks.project_read) ? probe.checks.project_read.status : "missing",
      document_read: isRecord(probe.checks.document_read) ? probe.checks.document_read.status : "missing",
      work_item_read: isRecord(probe.checks.work_item_read) ? probe.checks.work_item_read.status : "missing",
      module_attachment_download: isRecord(probe.checks.module_attachment_download) ? probe.checks.module_attachment_download.status : "missing"
    };
  }
  const currentUser = structured(
    await client.callTool({ name: "polarion_get_current_user", arguments: { response_format: "json" } })
  );
  if (typeof currentUser.id !== "string") throw new Error("Current Polarion user did not return an ID.");

  const accessibleProjects = structured(await client.callTool({
    name: "polarion_list_accessible_projects",
    arguments: { include_inactive: true, limit: 10, response_format: "json" }
  }));
  if (typeof accessibleProjects.discovered_count !== "number" || !Array.isArray(accessibleProjects.projects)) {
    throw new Error("Project discovery did not return a structured project inventory.");
  }

  const projectGroups = structured(await client.callTool({
    name: "polarion_list_project_groups",
    arguments: { max_depth: 3, limit: 500, response_format: "json" }
  }));
  if (typeof projectGroups.count !== "number" || !Array.isArray(projectGroups.groups)) {
    throw new Error("Project-group discovery did not return a structured hierarchy.");
  }

  let srsDiscoverySummary: UnknownRecord | undefined;
  if (projectId) {
    const projectSummary = structured(await client.callTool({
      name: "polarion_get_project_summary",
      arguments: {
        project_id: projectId,
        document_limit: 100,
        work_item_count_document_limit: 20,
        response_format: "json"
      }
    }, { timeout: 180_000 }));
    if (typeof projectSummary.module_count !== "number" || !Array.isArray(projectSummary.documents)) {
      throw new Error("Project summary did not return document and content-scale evidence.");
    }
    const found = structured(await client.callTool({
      name: "polarion_find_srs_documents",
      arguments: {
        project_ids: [projectId],
        vehicle_rules: [{ vehicle: "B14", patterns: ["45_SPE25_BQ1_TM_002", "B14"] }],
        min_work_items: 20,
        document_limit_per_project: 100,
        candidate_limit_per_project: 50,
        include_skipped_documents: true,
        response_format: "json"
      }
    }, { timeout: 180_000 }));
    if (!Array.isArray(found.candidates) || found.candidates.length === 0 || found.source_revision !== "head") {
      throw new Error("SRS discovery did not return a non-empty explicit head candidate set.");
    }
    const firstProjectSummary = Array.isArray(found.project_summaries) ? found.project_summaries.find(isRecord) : undefined;
    if (typeof firstProjectSummary?.evaluated_candidate_count !== "number" || firstProjectSummary.evaluated_candidate_count > 50) {
      throw new Error("SRS discovery did not enforce or report the candidate evaluation limit.");
    }
    const selected = structured(await client.callTool({
      name: "polarion_select_latest_srs",
      arguments: { candidates: found.candidates, response_format: "json" }
    }));
    if (!Array.isArray(selected.selected) || selected.selected.length === 0 || selected.source_revision !== "head") {
      throw new Error("Latest-stage SRS selection did not return a selected document.");
    }
    const firstSelected = selected.selected.find(isRecord);
    const selectedCandidate = isRecord(firstSelected?.candidate) ? firstSelected.candidate : undefined;
    srsDiscoverySummary = {
      project_group_count: projectGroups.count,
      module_count: projectSummary.module_count,
      counted_document_count: projectSummary.counted_document_count,
      counted_work_item_count: projectSummary.work_item_count_for_counted_documents,
      srs_candidate_count: found.candidate_count,
      evaluated_candidate_count: firstProjectSummary.evaluated_candidate_count,
      skipped_document_count: Array.isArray(found.skipped_documents) ? found.skipped_documents.length : 0,
      selected_vehicle_count: selected.vehicle_count,
      selected_document_location: selectedCandidate?.document_location,
      selected_stage: selectedCandidate?.stage,
      selected_work_item_count: selectedCandidate?.work_item_count,
      source_revision: selected.source_revision
    };
  }

  let guardedWritesRejected: Record<string, boolean> | undefined;
  if (projectId) {
    const dummyId = "MCP-NOT-A-REAL-WI";
    const targetId = "MCP-NOT-A-REAL-TARGET";
    const traceEntry = { work_item_id: dummyId, url: "https://example.invalid/model/item", role: "implements" };
    const traceDigest = createHash("sha256").update(JSON.stringify({ project_id: projectId, operation: "add", entries: [traceEntry] })).digest("hex").slice(0, 16);
    const mutations = [
      {
        name: "polarion_create_work_item",
        arguments: { project_id: projectId, title: "must not be sent", type: "task", confirmation: `CREATE:${projectId}` }
      },
      {
        name: "polarion_update_work_item",
        arguments: { project_id: projectId, work_item_id: dummyId, title: "must not be sent", confirmation: `UPDATE:${projectId}:${dummyId}` }
      },
      {
        name: "polarion_set_work_item_custom_fields",
        arguments: { project_id: projectId, work_item_id: dummyId, fields: [{ key: "never", value_type: "string", value: "never" }], confirmation: `CUSTOM_FIELDS:${projectId}:${dummyId}` }
      },
      {
        name: "polarion_delete_work_item",
        arguments: { project_id: projectId, work_item_id: dummyId, confirmation: `DELETE:${projectId}:${dummyId}` }
      },
      {
        name: "polarion_add_work_item_link",
        arguments: { project_id: projectId, source_work_item_id: dummyId, target_work_item_id: targetId, role: "relates_to", confirmation: `LINK:${projectId}:${dummyId}:relates_to:${targetId}` }
      },
      {
        name: "polarion_remove_work_item_link",
        arguments: { project_id: projectId, source_work_item_id: dummyId, target_work_item_id: targetId, role: "relates_to", confirmation: `UNLINK:${projectId}:${dummyId}:relates_to:${targetId}` }
      },
      {
        name: "polarion_add_work_item_comment",
        arguments: { project_id: projectId, work_item_id: dummyId, title: "must not be sent", content: "must not be sent", confirmation: `COMMENT:${projectId}:${dummyId}` }
      },
      {
        name: "polarion_set_comment_resolved",
        arguments: { project_id: projectId, work_item_id: dummyId, comment_id: "comment-1", resolved: true, confirmation: `RESOLVE_COMMENT:${projectId}:${dummyId}:comment-1:true` }
      },
      {
        name: "polarion_perform_work_item_action",
        arguments: { project_id: projectId, work_item_id: dummyId, action_id: 1, confirmation: `WORKFLOW:${projectId}:${dummyId}:1` }
      },
      {
        name: "polarion_manage_work_item_assignee",
        arguments: { project_id: projectId, work_item_id: dummyId, user_id: "nobody", operation: "add", confirmation: `ASSIGNEE:${projectId}:${dummyId}:add:nobody` }
      },
      {
        name: "polarion_manage_work_item_approval",
        arguments: { project_id: projectId, work_item_id: dummyId, user_id: "nobody", operation: "add", confirmation: `APPROVAL:${projectId}:${dummyId}:add:nobody:none` }
      },
      {
        name: "polarion_manage_work_item_attachment",
        arguments: { project_id: projectId, work_item_id: dummyId, operation: "create", file_name: "never.txt", title: "never", data_base64: "bmV2ZXI=", confirmation: `ATTACHMENT:${projectId}:${dummyId}:create:new` }
      },
      {
        name: "polarion_manage_simulink_trace",
        arguments: { project_id: projectId, work_item_id: dummyId, operation: "add", url: "https://example.invalid/model", role: "implements", confirmation: `SIMULINK_TRACE:${projectId}:${dummyId}:add:https://example.invalid/model` }
      },
      {
        name: "polarion_batch_workflow",
        arguments: { project_id: projectId, work_item_ids: [dummyId], action_id: 1, execute: true, expected_digest: "0123456789abcdef", confirmation: `BATCH_WORKFLOW:${projectId}:1:1:0123456789abcdef` }
      },
      {
        name: "polarion_batch_simulink_trace",
        arguments: { project_id: projectId, operation: "add", entries: [traceEntry], execute: true, confirmation: `BATCH_SIMULINK_TRACE:${projectId}:add:1:${traceDigest}` }
      },
      {
        name: "polarion_sync_simulink_trace",
        arguments: { project_id: projectId, scope_work_item_ids: [dummyId], desired_entries: [traceEntry], managed_url_prefixes: ["https://example.invalid/model/"], managed_roles: ["implements"], execute: true, expected_digest: "0123456789abcdef", confirmation: `SYNC_SIMULINK_TRACE:${projectId}:0123456789abcdef` }
      }
    ] as const;
    guardedWritesRejected = {};
    for (const mutation of mutations) {
      const result = await client.callTool(mutation);
      const text = result.content.find((block) => block.type === "text");
      const rejected = Boolean(
        result.isError && text?.type === "text" && /writes are disabled/.test(text.text)
      );
      guardedWritesRejected[mutation.name] = rejected;
      if (!rejected) {
        throw new Error(`${mutation.name} was not rejected by read-only mode before network access.`);
      }
    }
  }

  let linkRoleSummary: UnknownRecord | undefined;
  let baselineSummary: UnknownRecord | undefined;
  if (projectId) {
    const roleResult = structured(
      await client.callTool({
        name: "polarion_list_link_roles",
        arguments: { project_id: projectId, include_hidden: true, response_format: "json" }
      })
    );
    linkRoleSummary = {
      count: roleResult.count,
      ids: Array.isArray(roleResult.roles)
        ? roleResult.roles
            .filter(isRecord)
            .map((role) => role.id)
            .filter((id): id is string => typeof id === "string")
        : []
    };
    const projectUsers = structured(await client.callTool({
      name: "polarion_list_project_users",
      arguments: { project_id: projectId, response_format: "json" }
    }));
    linkRoleSummary.project_user_count = projectUsers.count;
    const baselines = structured(await client.callTool({
      name: "polarion_query_baselines",
      arguments: { query: `project.id:${projectId}`, sort: "name", response_format: "json" }
    }));
    const firstBaseline = Array.isArray(baselines.baselines) ? baselines.baselines.find(isRecord) : undefined;
    baselineSummary = { count: baselines.count, first_base_revision: firstBaseline?.base_revision };
    if (typeof firstBaseline?.base_revision === "string") {
      const baselineDocuments = structured(await client.callTool({
        name: "polarion_query_documents_baseline",
        arguments: { project_id: projectId, baseline_revision: firstBaseline.base_revision, limit: 100, response_format: "json" }
      }, { timeout: 180_000 }));
      baselineSummary.document_count = baselineDocuments.count;
      if (documentLocation && Array.isArray(baselineDocuments.documents) && baselineDocuments.documents.some((entry) => isRecord(entry) && (entry.module_location === documentLocation || entry.location === documentLocation))) {
        const baselineExport = structured(await client.callTool({
          name: "polarion_export_document_baseline",
          arguments: { project_id: projectId, location: documentLocation, baseline_revision: firstBaseline.base_revision, output_directory: `${isolatedRun}/baseline`, formats: ["json", "docx"], max_work_items: 5000, max_project_work_items: 10000, response_format: "json" }
        }, { timeout: 300_000, maxTotalTimeout: 420_000 }));
        baselineSummary.exported = baselineExport.source_revision === "baseline" && isRecord(baselineExport.docx_validation) && baselineExport.docx_validation.valid === true;
      }
    }
  }

  let documentSummary: UnknownRecord | undefined;
  if (projectId && documentLocation) {
    const documents = structured(await client.callTool({
      name: "polarion_list_documents",
      arguments: { project_id: projectId, limit: 100, response_format: "json" }
    }));
    const queriedDocuments = structured(await client.callTool({
      name: "polarion_query_documents",
      arguments: { project_id: projectId, query: "title:Software", limit: 10, response_format: "json" }
    }));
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
    const pdfExport = structured(await client.callTool({
      name: "polarion_export_document_pdf",
      arguments: {
        project_id: projectId,
        location: documentLocation,
        output_directory: `${isolatedRun}/pdf`,
        file_name: "document.pdf",
        response_format: "json"
      }
    }, { timeout: 120_000 }));
    if (!isRecord(pdfExport.artifact) || typeof pdfExport.artifact.sha256 !== "string") {
      throw new Error("PDF export did not return a verified artifact.");
    }
    const snapshotExport = structured(await client.callTool({
      name: "polarion_export_document_snapshot",
      arguments: {
        project_id: projectId,
        location: documentLocation,
        output_directory: `${isolatedRun}/snapshot`,
        formats: ["json", "html"],
        include_attachments: false,
        max_work_items: 5000,
        max_attachments: 200,
        max_attachment_bytes: 100_000_000,
        response_format: "json"
      }
    }, { timeout: 180_000 }));
    if (!Array.isArray(snapshotExport.artifacts) || snapshotExport.artifacts.length !== 2) {
      throw new Error("Structured snapshot did not return JSON and HTML artifacts.");
    }
    const unifiedExport = structured(await client.callTool({
      name: "polarion_export_document",
      arguments: {
        project_id: projectId,
        location: documentLocation,
        output_directory: `${isolatedRun}/unified`,
        formats: ["json", "html", "markdown", "docx"],
        output_profile: "obsidian_swrs_wiki",
        include_attachments: includeDocumentAttachments,
        generate_evidence_report: true,
        max_work_items: 5000,
        max_attachments: 200,
        max_attachment_bytes: 100_000_000,
        response_format: "json"
      }
    }, { timeout: 300_000, maxTotalTimeout: 420_000 }));
    if (!Array.isArray(unifiedExport.artifacts) || !isRecord(unifiedExport.markdown_quality) || unifiedExport.markdown_quality.passed !== true || !isRecord(unifiedExport.evidence) || !isRecord(unifiedExport.docx_validation) || unifiedExport.docx_validation.valid !== true) {
      throw new Error("Unified export did not return Markdown quality and evidence closure.");
    }
    const markdownArtifact = unifiedExport.artifacts.find((artifact) => isRecord(artifact) && typeof artifact.file_name === "string" && artifact.file_name.endsWith(".md"));
    const snapshotArtifact = unifiedExport.artifacts.find((artifact) => isRecord(artifact) && typeof artifact.file_name === "string" && artifact.file_name.endsWith(".json") && !artifact.file_name.includes("assets-manifest"));
    const assetManifestArtifact = unifiedExport.artifacts.find((artifact) => isRecord(artifact) && typeof artifact.file_name === "string" && artifact.file_name.includes("assets-manifest"));
    if (!isRecord(markdownArtifact) || typeof markdownArtifact.path !== "string" || !isRecord(snapshotArtifact) || typeof snapshotArtifact.path !== "string") {
      throw new Error("Unified export did not return Markdown and JSON snapshot paths.");
    }
    const markdownValidation = structured(await client.callTool({
      name: "polarion_validate_markdown_export",
      arguments: {
        markdown_path: markdownArtifact.path,
        snapshot_json_path: snapshotArtifact.path,
        ...(isRecord(assetManifestArtifact) && typeof assetManifestArtifact.path === "string" ? { asset_manifest_path: assetManifestArtifact.path } : {}),
        require_frontmatter: true,
        response_format: "json"
      }
    }));
    if (!isRecord(markdownValidation.quality) || markdownValidation.quality.passed !== true) {
      throw new Error("Standalone Markdown validation did not pass the unified export.");
    }
    const evidenceInputPaths = [...unifiedExport.artifacts, ...(Array.isArray(unifiedExport.attachment_artifacts) ? unifiedExport.attachment_artifacts : [])]
      .filter(isRecord).map((artifact) => artifact.path).filter((path): path is string => typeof path === "string");
    const standaloneEvidence = structured(await client.callTool({
      name: "polarion_generate_evidence_report",
      arguments: {
        artifact_paths: evidenceInputPaths,
        output_directory: `${isolatedRun}/unified`,
        file_stem: "standalone-evidence",
        project_id: projectId,
        document_location: documentLocation,
        response_format: "json"
      }
    }));
    if (!isRecord(standaloneEvidence.report) || !isRecord(standaloneEvidence.report.completeness) || standaloneEvidence.report.completeness.work_item_coverage !== 1) {
      throw new Error("Standalone evidence report did not calculate full work-item coverage.");
    }
    const batchArguments = {
      documents: [{ project_id: projectId, document_location: documentLocation }],
      formats: ["json"],
      include_attachments: false,
      max_documents: 1,
      max_work_items_per_document: 5000,
      max_total_work_items: 5000,
      max_attachments: 0,
      max_attachment_bytes: 0,
      max_retries: 0,
      throttle_ms: 0,
      continue_on_error: true,
      response_format: "json"
    };
    const batchPreview = structured(await client.callTool({
      name: "polarion_export_documents_batch", arguments: { ...batchArguments, execute: false }
    }));
    if (typeof batchPreview.request_digest !== "string" || typeof batchPreview.suggested_run_id !== "string") {
      throw new Error("Batch dry-run did not return a request digest and run_id suggestion.");
    }
    const batchExport = structured(await client.callTool({
      name: "polarion_export_documents_batch",
      arguments: {
        ...batchArguments,
        execute: true,
        expected_digest: batchPreview.request_digest,
        run_id: `${isolatedRun}-batch`
      }
    }, { timeout: 180_000 }));
    if (!isRecord(batchExport.manifest) || batchExport.manifest.status !== "completed" || !isRecord(batchExport.manifest_artifact)) {
      throw new Error("Batch export did not complete with a persisted manifest.");
    }
    const batchResume = structured(await client.callTool({
      name: "polarion_export_documents_batch",
      arguments: {
        ...batchArguments,
        execute: true,
        expected_digest: batchPreview.request_digest,
        run_id: `${isolatedRun}-batch`
      }
    }, { timeout: 180_000 }));
    if (!isRecord(batchResume.manifest_artifact) || batchResume.manifest_artifact.reused !== true) {
      throw new Error("Completed batch resume did not reuse the immutable final manifest.");
    }
    documentSummary = {
      id_present: typeof document.id === "string",
      uri_present: typeof document.uri === "string",
      first_page_count: page.count,
      listed_document_count: documents.count,
      queried_document_count: queriedDocuments.count,
      pdf_bytes: pdfExport.artifact.bytes,
      pdf_sha256_present: true,
      snapshot_artifact_count: snapshotExport.artifacts.length,
      snapshot_work_item_count: isRecord(snapshotExport.counts) ? snapshotExport.counts.work_items : undefined,
      snapshot_attachment_inventory_count: isRecord(snapshotExport.counts) ? snapshotExport.counts.attachments : undefined,
      snapshot_downloaded_attachment_count: Array.isArray(snapshotExport.attachment_artifacts) ? snapshotExport.attachment_artifacts.length : 0,
      snapshot_attachment_bytes: snapshotExport.attachment_bytes,
      unified_artifact_count: unifiedExport.artifacts.length,
      unified_asset_count: Array.isArray(unifiedExport.attachment_artifacts) ? unifiedExport.attachment_artifacts.length : 0,
      unified_markdown_quality_passed: unifiedExport.markdown_quality.passed,
      unified_docx_openxml_valid: unifiedExport.docx_validation.valid,
      unified_work_item_coverage: unifiedExport.markdown_quality.work_item_coverage,
      unified_broken_images: Array.isArray(unifiedExport.markdown_quality.broken_image_references) ? unifiedExport.markdown_quality.broken_image_references.length : undefined,
      standalone_evidence_work_item_coverage: standaloneEvidence.report.completeness.work_item_coverage,
      batch_status: batchExport.manifest.status,
      batch_digest_bound: batchExport.request_digest === batchPreview.request_digest,
      batch_resume_reused_manifest: batchResume.manifest_artifact.reused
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
    const query = structured(
      await client.callTool({
        name: "polarion_query_work_items",
        arguments: {
          project_id: projectId,
          query: `id:${workItemId}`,
          offset: 0,
          limit: 1,
          response_format: "json"
        }
      })
    );
    const workflowActions = structured(
      await client.callTool({
        name: "polarion_list_work_item_actions",
        arguments: { project_id: projectId, work_item_id: workItemId, response_format: "json" }
      })
    );
    const allowedAssignees = structured(await client.callTool({
      name: "polarion_list_allowed_assignees",
      arguments: { project_id: projectId, work_item_id: workItemId, response_format: "json" }
    }));
    const history = structured(await client.callTool({
      name: "polarion_get_work_item_history",
      arguments: { project_id: projectId, work_item_id: workItemId, response_format: "json" }
    }));
    let attachmentDownload: UnknownRecord | undefined;
    if (Array.isArray(item.attachments)) {
      const firstAttachment = item.attachments.find((value) => isRecord(value) && typeof value.id === "string");
      if (isRecord(firstAttachment) && typeof firstAttachment.id === "string") {
        const downloaded = structured(await client.callTool({
          name: "polarion_get_attachment",
          arguments: {
            project_id: projectId,
            work_item_id: workItemId,
            attachment_id: firstAttachment.id,
            output_directory: `${isolatedRun}/work-item-attachment`,
            response_format: "json"
          }
        }));
        if (!isRecord(downloaded.artifact) || typeof downloaded.artifact.sha256 !== "string") {
          throw new Error("Attachment download did not return a verified artifact.");
        }
        attachmentDownload = { bytes: downloaded.artifact.bytes, sha256_present: true };
      }
    }
    workItemSummary = {
      id_matches: item.id === workItemId,
      title_present: typeof item.title === "string",
      assignee_count: Array.isArray(item.assignees) ? item.assignees.length : 0,
      comment_count: Array.isArray(item.comments) ? item.comments.length : 0,
      approval_count: Array.isArray(item.approvals) ? item.approvals.length : 0,
      attachment_count: Array.isArray(item.attachments) ? item.attachments.length : 0,
      custom_field_count: Array.isArray(item.custom_fields) ? item.custom_fields.length : 0,
      query_total: query.total,
      query_count: query.count,
      available_action_count: Array.isArray(workflowActions.available) ? workflowActions.available.length : 0,
      unavailable_action_count: Array.isArray(workflowActions.unavailable) ? workflowActions.unavailable.length : 0
      ,allowed_assignee_count: allowedAssignees.count
      ,history_change_count: history.count
      ,attachment_download: attachmentDownload
    };
  }

  let attachmentReadSummary: UnknownRecord | undefined;
  if (projectId) {
    const candidates = structured(await client.callTool({
      name: "polarion_query_work_items",
      arguments: {
        project_id: projectId,
        query: "HAS_VALUE:attachments",
        offset: 0,
        limit: 10,
        response_format: "json"
      }
    }, { timeout: 120_000 }));
    if (Array.isArray(candidates.items)) {
      for (const candidate of candidates.items) {
        if (!isRecord(candidate) || typeof candidate.id !== "string") continue;
        const fullItem = structured(await client.callTool({
          name: "polarion_get_work_item",
          arguments: { project_id: projectId, work_item_id: candidate.id, response_format: "json" }
        }));
        if (!Array.isArray(fullItem.attachments)) continue;
        const metadata = fullItem.attachments.find((value) => isRecord(value) && typeof value.id === "string");
        if (!isRecord(metadata) || typeof metadata.id !== "string") continue;
        const downloaded = structured(await client.callTool({
          name: "polarion_get_attachment",
          arguments: {
            project_id: projectId,
            work_item_id: candidate.id,
            attachment_id: metadata.id,
            output_directory: `${isolatedRun}/attachment-search`,
            response_format: "json"
          }
        }, { timeout: 120_000 }));
        if (!isRecord(downloaded.artifact) || typeof downloaded.artifact.sha256 !== "string") {
          throw new Error("Attachment download did not return a verified artifact.");
        }
        attachmentReadSummary = {
          work_item_id: candidate.id,
          attachment_id: metadata.id,
          bytes: downloaded.artifact.bytes,
          sha256_present: true
        };
        break;
      }
    }
  }

  let simulinkPackageSummary: UnknownRecord | undefined;
  if (projectId && documentLocation && moduleAssetManifestPath) {
    const packageResult = structured(await client.callTool({
      name: "polarion_export_simulink_requirements_package",
      arguments: {
        project_id: projectId,
        location: documentLocation,
        output_directory: `${isolatedRun}/simulink-package`,
        include_attachments: true,
        embed_images: true,
        module_asset_manifest_path: moduleAssetManifestPath,
        require_complete_images: true,
        include_native_pdf_for_module_assets: false,
        max_work_items: 2000,
        max_attachments: 500,
        max_attachment_bytes: 250_000_000,
        trace_entries: [],
        response_format: "json"
      }
    }, { timeout: 600_000 }));
    if (packageResult.requirements_count !== 435 || packageResult.unresolved_module_assets !== 0 || packageResult.module_asset_recovery_status !== "no_missing_assets") {
      throw new Error("Simulink Requirements package live validation did not close requirement or module-image coverage.");
    }
    simulinkPackageSummary = {
      requirements_count: packageResult.requirements_count,
      content_nonempty: packageResult.content_nonempty,
      content_empty: packageResult.content_empty,
      unresolved_module_assets: packageResult.unresolved_module_assets,
      module_asset_recovery_status: packageResult.module_asset_recovery_status,
      package_sha256_present: isRecord(packageResult.package_artifact) && typeof packageResult.package_artifact.sha256 === "string",
      trace_digest_present: typeof packageResult.trace_digest === "string"
    };
  }

  process.stdout.write(
    `${JSON.stringify(
      {
        authenticated: true,
        current_user_id_present: true,
        writes_enabled: false,
        accessible_project_count: accessibleProjects.discovered_count,
        project_group_count: projectGroups.count,
        capability_probe: capabilityProbeSummary,
        srs_discovery: srsDiscoverySummary,
        correctly_confirmed_mutations_rejected_by_read_only_mode: guardedWritesRejected,
        link_roles: linkRoleSummary,
        baselines: baselineSummary,
        document: documentSummary,
        work_item: workItemSummary
        ,attachment_read: attachmentReadSummary
        ,simulink_requirements_package: simulinkPackageSummary
      },
      null,
      2
    )}\n`
  );
} finally {
  await client.close();
}
