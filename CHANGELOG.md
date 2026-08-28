# Changelog

All notable changes to this project are documented in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [0.2.3] - 2026-08-28

### Added

- Add real query totals and bounded `offset`/`limit` result windows.
- Add default-deny write mode with explicit project and LiveDoc location allowlists.
- Add optional `expected_updated` optimistic-concurrency guards for updates and deletes.
- Add field-level readback verification details for creates and updates.

### Fixed

- Keep oversized JSON text responses valid instead of truncating them into malformed JSON.
- Report operation-specific errors and derive the MCP server version from `package.json`.
- Correct document-tool wording and expose current write-policy state in connection status.

### Security

- Configure fresh installations as read-only and reject disabled or non-allowlisted writes before network mutation requests.

## [0.2.2] - 2026-08-26

### Fixed

- Replace the shell-dependent test glob with a Node-based test-file enumerator so `npm test` works on Windows and Linux with Node.js 20, 22, and 24.

## [0.2.1] - 2026-08-26

### Fixed

- Include `src/`, tests, `tsconfig.json`, and npm's publishable `npm-shrinkwrap.json` lockfile in the GitHub Release package so the bundled installer can run `npm ci`, compile, and test from the extracted artifact.

## [0.2.0] - 2026-08-26

### Added

- Eight MCP tools for connection status, document/work-item reads, Lucene queries, document listing, creation, selective updates, and deletion.
- Strict write confirmations bound to project and work-item identifiers.
- Multi-project context via `project_id` or a same-origin Polarion portal URL.
- Windows DPAPI credential setup for password and personal-access-token authentication.
- One-command Codex installer, uninstaller, environment doctor, and reproducible npm build.
- Unit, protocol smoke, authenticated read, and opt-in reversible write tests.
- Public documentation, security model, functional coverage matrix, CI, and SVG architecture diagrams.

### Security

- Removed private server defaults, project identifiers, credentials, and machine-specific paths from distributable source.
- Enforced HTTPS for non-local Polarion endpoints unless explicitly overridden for a trusted test system.
- Disabled all write operations unless an exact confirmation string is supplied.

## [0.1.0] - 2026-08-26

### Added

- Initial read-only SOAP proof of concept.

[0.2.3]: https://github.com/suzike/polarion-mcp-server/releases/tag/v0.2.3
[0.2.2]: https://github.com/suzike/polarion-mcp-server/releases/tag/v0.2.2
[0.2.1]: https://github.com/suzike/polarion-mcp-server/releases/tag/v0.2.1
[0.2.0]: https://github.com/suzike/polarion-mcp-server/releases/tag/v0.2.0
[0.1.0]: https://github.com/suzike/polarion-mcp-server/releases/tag/v0.1.0
