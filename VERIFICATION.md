# Release verification

Version: 0.2.2  
Date: 2026-08-26

## Automated

- Strict TypeScript build: pass.
- Unit and SOAP contract tests: pass.
- MCP stdio tool discovery: eight tools found with expected names.
- Invalid create/update/delete confirmations: rejected before network writes.
- Production dependency audit: no known vulnerabilities at release time.
- npm package dry run: distributable files resolve without `node_modules` or credentials.

## Live Polarion MCP verification

The following paths were verified against a private Polarion installation without publishing its URL, project identifiers, credentials, or requirement content:

- WSDL reachability and SOAP authentication.
- LiveDoc metadata and contained-work-item listing.
- Direct work-item readback.
- Project-level temporary work-item creation.
- Selective title update with readback.
- Deletion with a subsequent `unresolvable=true` tombstone and no live object remaining.

## Conditional or intentionally deferred

- Global Lucene query: implemented, but one test account was denied by Polarion endpoint permissions. See `docs/FUNCTIONAL-COVERAGE.md`.
- Create directly inside a formal LiveDoc: contract-tested but not executed against a formal document to avoid an unnecessary revision/audit event.
- Non-empty trace-link sample: parser and response contract tested; live coverage depends on available project data.
- Browser active-tab association: URL parsing tested; automatic tab selection depends on the MCP host's browser capability.
