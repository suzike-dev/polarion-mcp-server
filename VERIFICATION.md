# Release verification

Version: 0.2.4
Date: 2026-08-28

## Automated

- Strict TypeScript build: pass.
- Unit and SOAP contract tests: 22/22 pass.
- MCP stdio tool discovery: eight tools found with expected names.
- Query pagination and `expected_updated` schemas: verified through MCP discovery.
- Normal write capability is enabled when no administrator override is configured.
- Explicit administrator read-only mode rejects a correctly confirmed create before network access.
- Empty allowlists do not restrict normal editing; configured allowlists restrict only non-matching targets.
- The live write self-test requires an isolated-disposable Sandbox acknowledgement in addition to the exact operation confirmation.
- Stale update/delete timestamps: rejected by isolated contract tests before mutation requests.
- Create/update field-level readback mismatch reporting: verified by isolated contract tests.
- Oversized JSON text response remains valid JSON: verified.
- Production dependency audit: no known vulnerabilities at release time.
- npm package dry run: `polarion-mcp-server@0.2.4`, 87 files, no bundled credentials.

## Live Polarion MCP verification

The following read-only paths were verified against a private Polarion installation without publishing credentials or requirement content:

- WSDL reachability and SOAP authentication.
- LiveDoc metadata and contained-work-item listing.
- Direct work-item readback.
- Lucene query count and one-item page readback.
- The authenticated integration suite forces `writes_enabled=false` in its own child process.
- A correctly confirmed create request is rejected by that test-only read-only policy before any Polarion write request.

No create, update, delete, link, attachment, comment, workflow, baseline, or LiveDoc mutation was sent to the current production Polarion project during v0.2.4 verification.

The project-level create/update/delete evidence recorded for v0.2.2 came from a disposable temporary work item and was not repeated for v0.2.4.

## Conditional or intentionally deferred

- Create directly inside a formal LiveDoc: contract-tested but not executed against a formal document to avoid an unnecessary revision/audit event.
- Non-empty trace-link sample: parser and response contract tested; live coverage depends on available project data.
- Browser active-tab association: URL parsing tested; automatic tab selection depends on the MCP host's browser capability.
- Real write validation for v0.2.4: intentionally not executed because the available Polarion project is production and must remain unchanged. A separate disposable Polarion project is required before repeating the isolated write self-test.
