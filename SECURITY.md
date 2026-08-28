# Security Policy

## Supported versions

Security fixes are provided for the latest tagged release.

## Reporting a vulnerability

Do not open a public issue for credential exposure, authentication bypass, command injection, or destructive-operation bypass. Use GitHub's private vulnerability reporting feature for this repository.

Include the affected version, platform, reproduction steps, and impact. Never include a real Polarion password, token, session ID, cookie, or private requirement content.

## Credential model

- The repository contains no credentials.
- The Windows installer stores secrets outside the repository at `%LOCALAPPDATA%\PolarionMcp\credentials.json`.
- Secrets are encrypted with Windows DPAPI and restricted to the current Windows user.
- `config.toml` contains only non-secret server and project settings.
- Passwords and tokens exist as environment variables only inside the MCP child process and are removed by the launcher on exit.

## Destructive operations

Create, update, and delete tools require explicit target context and exact confirmation strings. Polarion remains the authority for user permissions, workflow restrictions, and audit history.

When a document-location allowlist is configured, writes without a provable LiveDoc location are rejected. Simulink trace links accept only guarded HTTP(S) navigation URLs; executable `matlab:` schemes and origin-wide managed prefixes are rejected. Work-item timestamps are a best-effort pre-write drift check, not atomic compare-and-set: Polarion hyperlink SOAP has no conditional revision parameter. Composite mutations therefore report confirmed and unknown items and never auto-rollback; correction requires a fresh preflight and confirmation.
