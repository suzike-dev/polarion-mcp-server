# Architecture

The server is a local stdio MCP written in strict TypeScript. It communicates with Polarion through the WSDL published by the target installation.

## Components

- `src/index.ts`: tool schemas, annotations, confirmation gates, and MCP handlers.
- `src/context.ts`: project/document resolution from explicit IDs and same-origin portal URLs.
- `src/soap.ts`: SOAP 1.1 sessions, XML parsing, response normalization, and CRUD operations.
- `scripts/setup-credentials.ps1`: Windows DPAPI credential enrollment.
- `scripts/start-secure.ps1`: transient secret injection and MCP process launch.
- `scripts/install.ps1`: reproducible build and user-level Codex registration.

The repository does not include a browser extension. A browser-capable MCP host can read the active Polarion tab URL and pass it to `polarion_url`; all actual requirement reads and writes still go through this MCP server.

Write calls pass through four independent gates: explicit target context, default-disabled write policy, project/document allowlists, and an exact operation confirmation. Updates and deletes can additionally require the caller's last-seen `updated` timestamp. Mutation results are read back and field-checked before being reported as verified.
