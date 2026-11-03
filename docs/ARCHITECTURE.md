# Architecture

The server is a local stdio MCP written in strict TypeScript. It communicates with Polarion through the WSDL published by the target installation.

## Components

Version 1.10.0 adds persistent read pages (`read-pages.ts`), snapshot/resource caches (`export-cache.ts`), background task locking/cancellation (`batch-runtime.ts`, `export-jobs.ts`), HTTP resume (`http-resume.ts`), module resources (`module-assets.ts`), table/XLSX exchange, document subtree moves (`document-structure.ts`), vault three-way sync, requirement impact analysis and a durable write journal. Fixed numeric revisions are validated in `revisions.ts`; historical resources never fall back to HEAD. SOAP is the primary business transport; explicit REST and same-origin module HTTP are used where supported.

- `src/index.ts`: tool schemas, annotations, confirmation gates, and MCP handlers.
- `src/context.ts`: project/document resolution from explicit IDs and same-origin portal URLs.
- `src/soap.ts`: SOAP 1.1 sessions, XML parsing, response normalization, and CRUD operations.
- `src/artifacts.ts`: isolated artifact export/read, lexical and real-path containment checks, ordinary-file enforcement, size limits, atomic file creation, SHA-256 evidence, same-content reuse, and conflicting-overwrite rejection.
- `src/export.ts`: deterministic document snapshots, sanitized high-fidelity offline HTML, local asset rewriting, canonical batch plans, SHA-256 request digests, manifest state, and actionable export error classification.
- `src/markdown.ts`: safe Polarion rich-text conversion to generic or Obsidian Markdown, merged-table expansion, asset mapping, trace markers, and structural quality validation.
- `src/evidence.ts`: deterministic PDF/JSON/HTML/Markdown/binary validation, SHA-256 inventory, completeness metrics, and JSON/Markdown evidence reports.
- `src/selection.ts`: deterministic SRS/SWR keyword matching, token-bounded stage detection, vehicle classification, version extraction, candidate ranking, and Chinese selection/rejection evidence.
- Batch export is a local-artifact state machine: dry-run creates no files; execution binds the full normalized plan, formats and Markdown profile to `expected_digest` and `run_id`; immutable checkpoints preserve progress; a stable final manifest is emitted only when every document completes. Completed entries are skipped on resume, while mismatched plans are rejected before Polarion reads. Each completed document can carry Markdown quality and evidence-report artifacts.
- Project discovery uses `getRootProjectGroup`, `getContainedGroups`, `getDeepContainedProjects`, and `getProject`; document discovery uses project-scoped `queryModules`, while bounded content counting uses `getModuleWorkItemUris`. Native PDF and attachment bytes use `exportDocumentToPDF` and `getAttachment` without changing Polarion state.
- SRS discovery is deliberately split into an online read phase and an offline decision phase. The online phase scans only explicit projects and preserves skipped/error/truncation evidence. The offline selector groups candidates by vehicle and applies stable tie-breakers. This release reports `head` explicitly and does not label current data as a Polarion baseline.
- Traceability operations use Polarion's `workitem-link-role` enumeration plus `addLinkedItem`/`removeLinkedItem`, followed by target-side `getBackLinkedWorkitems` verification of the exact source URI and role.
- Declarative Simulink synchronization compares a bounded desired manifest with independently read remote hyperlinks. Its digest binds the complete desired state, current state, work-item scope, URL prefixes, and roles. Execution journals confirmed mutations and performs final independent readback; because Polarion hyperlink SOAP lacks atomic conditional writes, failures expose confirmed/unknown state and require a fresh preflight instead of automatic rollback.
- Review context is normalized from the WorkItem SOAP graph; workflow inspection combines `getAvailableActions` and `getUnavailableActions` without side effects. Formal transitions recheck the selected action, call `performWorkflowAction`, and read back the target status.
- Review mutations use `addComment` plus URI-based content readback, and `setResolvedComment` plus the independent `isResolvedComment` verification operation.
- `scripts/setup-credentials.ps1`: Windows DPAPI credential enrollment.
- `scripts/start-secure.ps1`: transient secret injection and MCP process launch.
- `scripts/install.ps1`: reproducible build and user-level Codex registration.

The repository does not include a browser extension. A browser-capable MCP host can read the active Polarion tab URL and pass it to `polarion_url`; all actual requirement reads and writes still go through this MCP server.

Write calls are normal MCP capabilities and pass through explicit target context plus an exact operation confirmation. Administrators can optionally disable writes or configure project/document allowlists. Updates and deletes can additionally require the caller's last-seen `updated` timestamp. Mutation results are read back and field-checked before being reported as verified. Automated integration tests use a separate isolation policy and cannot treat existing formal requirements as test data.
