[CmdletBinding()]
param(
    [string]$McpName = 'polarion',
    [switch]$RemoveCredentials
)

$ErrorActionPreference = 'Stop'
$codex = Get-Command codex -ErrorAction Stop
$codexHome = if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Join-Path $HOME '.codex' }
$configPath = Join-Path $codexHome 'config.toml'
if (Test-Path -LiteralPath $configPath) {
    $backup = "$configPath.$(Get-Date -Format 'yyyyMMdd-HHmmss').bak"
    Copy-Item -LiteralPath $configPath -Destination $backup
    Write-Output "Backed up Codex configuration to: $backup"
}
& $codex.Source mcp remove $McpName
if ($LASTEXITCODE -ne 0) { throw "Failed to remove MCP server '$McpName'." }

if ($RemoveCredentials) {
    $credentialPath = Join-Path $env:LOCALAPPDATA 'PolarionMcp\credentials.json'
    if (Test-Path -LiteralPath $credentialPath) {
        Remove-Item -LiteralPath $credentialPath -Force
        Write-Output 'Removed the current Windows user credential store.'
    }
}
Write-Output "Removed Codex MCP registration '$McpName'. Repository files were not deleted."
