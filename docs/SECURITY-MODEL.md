# Security model

## Trust boundaries

1. The MCP host validates tool input with Zod.
2. The server derives project context only from an explicit project ID, a configured default, or a same-origin Polarion URL.
3. The local launcher decrypts credentials only for the child process.
4. Polarion authenticates every SOAP session and enforces project permissions and workflow rules.

## Write protection

Write tools require exact confirmation strings:

- `CREATE:<projectId>`
- `UPDATE:<projectId>:<workItemId>`
- `DELETE:<projectId>:<workItemId>`

The server rejects missing or mismatched confirmations before issuing a write request. Writes never silently fall back to the configured default project.

Writes are also disabled unless `POLARION_WRITES_ENABLED=true`. Enabled writes must target a project in `POLARION_WRITE_PROJECT_IDS`; creation inside a LiveDoc additionally requires the exact location in `POLARION_WRITE_DOCUMENT_LOCATIONS`. The default installer explicitly configures read-only mode.

Updates and deletes accept `expected_updated`. If the current Polarion timestamp differs, the operation is rejected before sending a mutation. Create and update operations compare requested fields with an independent readback and report field-level mismatches.

## Credential storage

The Windows setup script stores a DPAPI-encrypted secret outside the repository. The file ACL disables inheritance and grants access only to the current Windows user. The repository, git configuration, MCP configuration, and logs must never contain the plaintext secret.

On non-Windows systems, run the server manually with environment variables supplied by an OS credential manager or a process supervisor. Do not create a committed `.env` file.

## Network policy

HTTPS is required for non-local Polarion servers. HTTP is accepted automatically only for `localhost` and `127.0.0.1`; other test systems require the explicit `POLARION_ALLOW_INSECURE_HTTP=true` override.

## Rich text

Polarion descriptions can contain HTML. The MCP returns this content as data and does not render it. Hosts must sanitize rich text before rendering it into a web page.
