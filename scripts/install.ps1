[CmdletBinding()]
param(
    [string]$BaseUrl,
    [string]$DefaultProject,
    [string]$DefaultDocumentLocation,
    [string]$ExportRoot,
    [ValidateSet('password', 'access_token')]
    [string]$AuthMode = 'password',
    [string]$McpName = 'polarion',
    [switch]$SkipCredentials,
    [switch]$SkipBuild,
    [switch]$Force
)

$ErrorActionPreference = 'Stop'

if ($env:OS -ne 'Windows_NT') {
    throw 'The bundled secure installer currently supports Windows only. See README for manual cross-platform environment-variable setup.'
}

$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$startScript = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot 'start-secure.ps1'))
$setupScript = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot 'setup-credentials.ps1'))
$powershellExe = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'

$node = Get-Command node -ErrorAction SilentlyContinue
$npm = Get-Command npm -ErrorAction SilentlyContinue
$codex = Get-Command codex -ErrorAction SilentlyContinue
if (-not $node -or -not $npm) {
    throw 'Node.js 22.12+ and npm are required. Install Node.js, reopen PowerShell, and rerun this installer.'
}
if (-not $codex) {
    throw 'Codex CLI is required for automatic registration. Install or update Codex, then rerun this installer.'
}
$nodeVersion = [Version]((& $node.Source --version).TrimStart('v'))
if ($nodeVersion -lt [Version]'22.12.0') {
    throw "Node.js 22.12+ is required; detected $nodeVersion."
}

if (-not $BaseUrl) {
    $BaseUrl = Read-Host 'Polarion portal base URL (for example https://polarion.example.com/polarion)'
}
$BaseUrl = $BaseUrl.Trim().TrimEnd('/')
if (-not [Uri]::IsWellFormedUriString($BaseUrl, [UriKind]::Absolute)) {
    throw 'BaseUrl must be an absolute HTTP(S) URL.'
}
$baseUri = [Uri]$BaseUrl
if ($baseUri.Scheme -notin @('http', 'https') -or $baseUri.UserInfo -or $baseUri.Query -or $baseUri.Fragment) {
    throw 'BaseUrl must be an HTTP(S) portal URL without credentials, query parameters, or a fragment.'
}
if ($baseUri.Scheme -ne 'https' -and $baseUri.Host -notin @('localhost', '127.0.0.1')) {
    throw 'Use HTTPS for non-local Polarion servers.'
}
if ($ExportRoot) {
    # .NET Framework / Windows PowerShell 5.1 has no IsPathFullyQualified.
    # Reject drive-relative C:folder and root-relative \folder as well.
    if ($ExportRoot -notmatch '^(?:[A-Za-z]:[\\/]|\\\\[^\\/]+[\\/][^\\/]+(?:[\\/]|$))') {
        throw 'ExportRoot must be an absolute path.'
    }
    $ExportRoot = [IO.Path]::GetFullPath($ExportRoot)
}

if (-not $SkipBuild) {
    Push-Location $repoRoot
    try {
        & $npm.Source ci
        if ($LASTEXITCODE -ne 0) { throw 'npm ci failed.' }
        & $npm.Source run build
        if ($LASTEXITCODE -ne 0) { throw 'npm run build failed.' }
        & $npm.Source test
        if ($LASTEXITCODE -ne 0) { throw 'npm test failed.' }
    }
    finally {
        Pop-Location
    }
}

if (-not $SkipCredentials) {
    & $powershellExe -NoLogo -NoProfile -ExecutionPolicy Bypass -File $setupScript -AuthMode $AuthMode
    if ($LASTEXITCODE -ne 0) { throw 'Credential setup failed.' }
}

$codexHome = if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Join-Path $HOME '.codex' }
$configPath = Join-Path $codexHome 'config.toml'
if (Test-Path -LiteralPath $configPath) {
    $backup = "$configPath.$(Get-Date -Format 'yyyyMMdd-HHmmss').bak"
    Copy-Item -LiteralPath $configPath -Destination $backup
    Write-Output "Backed up Codex configuration to: $backup"
}

& $codex.Source mcp get $McpName *> $null
$exists = $LASTEXITCODE -eq 0
if ($exists -and -not $Force) {
    throw "MCP server '$McpName' already exists. Rerun with -Force to replace it; the Codex config backup has already been created."
}
if ($exists) {
    & $codex.Source mcp remove $McpName
    if ($LASTEXITCODE -ne 0) { throw "Failed to remove existing MCP server '$McpName'." }
}

$arguments = @(
    'mcp', 'add', $McpName,
    '--env', "POLARION_BASE_URL=$BaseUrl",
    '--env', "POLARION_AUTH_MODE=$AuthMode",
    '--env', "POLARION_NODE_PATH=$($node.Source)"
)
if ($DefaultProject) {
    $arguments += @('--env', "POLARION_PROJECT_ID=$DefaultProject")
}
if ($DefaultDocumentLocation) {
    $arguments += @('--env', "POLARION_DOCUMENT_LOCATION=$DefaultDocumentLocation")
}
if ($ExportRoot) {
    $arguments += @('--env', "POLARION_EXPORT_ROOT=$ExportRoot")
}
$arguments += @(
    '--', $powershellExe,
    '-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-File', $startScript
)
& $codex.Source @arguments
if ($LASTEXITCODE -ne 0) { throw 'Codex MCP registration failed.' }

& $codex.Source mcp get $McpName
if ($LASTEXITCODE -ne 0) { throw 'Codex could not read the newly registered MCP entry.' }

Write-Output ''
Write-Output "Polarion MCP '$McpName' installed successfully. Restart Codex before first use."
Write-Output 'No username, password, or access token was written to config.toml.'
