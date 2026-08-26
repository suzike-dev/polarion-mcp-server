# Installation and troubleshooting

## Installer parameters

| Parameter | Meaning |
|---|---|
| `BaseUrl` | Required Polarion portal root, including `/polarion` when used by the installation |
| `DefaultProject` | Optional default project; tools can override it per call |
| `DefaultDocumentLocation` | Optional default LiveDoc location |
| `AuthMode` | `password` or `access_token` |
| `McpName` | Codex registration name; default `polarion` |
| `SkipCredentials` | Keep an existing DPAPI credential store |
| `SkipBuild` | Skip npm build/test only when artifacts are already verified |
| `Force` | Replace an existing MCP registration after backing up Codex config |

## Common failures

### WSDL is unreachable

Open `${POLARION_BASE_URL}/ws/services/TrackerWebService?wsdl`. Check VPN, reverse proxy, TLS certificates, and the Polarion base path.

### Authentication fails

Run `scripts/setup-credentials.ps1` again. If PAT login is disabled by the server, choose password authentication. Do not paste secrets into issues or logs.

### `Not authorized`

Authentication succeeded, but Polarion denied the endpoint or object. Check global/project SOAP permissions, project roles, work-item permissions, and workflow restrictions.

### MCP does not appear after installation

Run `codex mcp get polarion`, then restart Codex. The installer creates a user-level entry. If you used another name, pass it to `scripts/doctor.ps1 -McpName <name>`.

### Node is unavailable inside Codex

Rerun the installer. It registers the resolved absolute Node.js path as the non-secret `POLARION_NODE_PATH` environment variable.

### Credential store cannot be decrypted

DPAPI data is bound to the Windows user that created it. Rerun credential setup as the current Windows user; do not copy `credentials.json` between accounts or computers.
