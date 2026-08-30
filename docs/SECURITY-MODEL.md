# Security model

## Trust boundaries

1. The MCP host validates tool input with Zod.
2. The server derives project context only from an explicit project ID, a configured default, or a same-origin Polarion URL.
3. The local launcher decrypts credentials only for the child process.
4. Polarion authenticates every SOAP session and enforces project permissions and workflow rules.
5. Binary exports are confined to `POLARION_EXPORT_ROOT`; callers can select only a relative child directory and cannot overwrite a different existing file.

## Write protection

Write tools require exact confirmation strings:

- `CREATE:<projectId>`
- `UPDATE:<projectId>:<workItemId>`
- `COMMENT:<projectId>:<workItemId>`
- `RESOLVE_COMMENT:<projectId>:<workItemId>:<commentId>:<true|false>`
- `WORKFLOW:<projectId>:<workItemId>:<actionId>`
- `LINK:<projectId>:<sourceId>:<role>:<targetId>`
- `UNLINK:<projectId>:<sourceId>:<role>:<targetId>`
- `DELETE:<projectId>:<workItemId>`

The server rejects missing or mismatched confirmations before issuing a write request. Writes never silently fall back to the configured default project.

Create, update, comment, trace-link maintenance, and delete are normal MCP capabilities. An administrator can explicitly set `POLARION_WRITES_ENABLED=false` to make a deployment read-only. `POLARION_WRITE_PROJECT_IDS` and `POLARION_WRITE_DOCUMENT_LOCATIONS` are optional restrictions: an empty list does not restrict normal editing. A configured project list allows only matching projects; a configured document list is fail-closed and also rejects any write whose LiveDoc location cannot be proven before mutation.

This runtime policy is separate from test isolation. Authenticated read tests force a read-only child process. The live write self-test requires `POLARION_TEST_SANDBOX_ACK=ISOLATED_TEMP_ITEMS_ONLY:<projectId>` plus the exact create-update-link-unlink-comment-resolve-workflow-delete confirmation. It may create, comment on, transition, and delete only its own new project-level temporary items and must never mutate existing formal requirements.

Updates, deletes, link additions, link removals, comment additions, comment-state changes, and workflow actions accept `expected_updated`. If the current source timestamp differs, the operation is rejected before sending a mutation. Create/update operations compare requested fields with an independent readback; link operations use the target item's dedicated backlink API; comment creation checks the returned URI and content; comment-state changes use `isResolvedComment`; workflow execution verifies that the action is currently available and then reads back its declared target status.

## Credential storage

The Windows setup script stores a DPAPI-encrypted secret outside the repository. The file ACL disables inheritance and grants access only to the current Windows user. The repository, git configuration, MCP configuration, and logs must never contain the plaintext secret.

On non-Windows systems, run the server manually with environment variables supplied by an OS credential manager or a process supervisor. Do not create a committed `.env` file.

## Network policy

HTTPS is required for non-local Polarion servers. HTTP is accepted automatically only for `localhost` and `127.0.0.1`; other test systems require the explicit `POLARION_ALLOW_INSECURE_HTTP=true` override.

## Read-only export isolation

Project discovery, Module queries, PDF/snapshot/batch export and attachment download never call Polarion mutation operations. Export tools do create local artifacts, so their MCP `readOnlyHint` is false even though Polarion remains read-only; they are marked non-destructive and idempotent. Files can exist only below an absolute configured export root. Lexical paths and filesystem-resolved real paths are both checked, including rejection of symlink/junction escape. A fully written temporary file is atomically hard-linked into its final name without replacement, and a same-name different-content target is rejected.

Batch dry-run creates no files and binds the normalized document set, formats, Markdown profile, limits and execution policy into a SHA-256 digest. Execution requires the matching digest and a safe `run_id`; immutable manifest checkpoints support recovery without overwriting prior evidence, while a stable `manifest.json` is created only after full completion. Document, work-item and downloaded-attachment count/byte limits fail closed.

Offline HTML and Markdown pass Polarion rich text through an allowlist sanitizer that removes scripts, event handlers and unsafe URL schemes while preserving safe tables, images, colors and scientific subscript/superscript. HTML applies a restrictive CSP and rewrites downloaded images to local relative paths. Markdown validation and evidence generation may read only ordinary files within `POLARION_EXPORT_ROOT`; both lexical and filesystem-resolved paths are checked, symlink/junction escape is rejected, and per-file size limits fail closed. Authenticated integration tests force `POLARION_WRITES_ENABLED=false` and use a newly generated temporary export directory.

## Rich text

Polarion descriptions can contain HTML. The MCP returns this content as data and does not render it. Hosts must sanitize rich text before rendering it into a web page.
