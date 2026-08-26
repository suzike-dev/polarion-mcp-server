[CmdletBinding()]
param([string]$McpName = 'polarion')

$ErrorActionPreference = 'Continue'
$checks = [ordered]@{}
$checks.Windows = $env:OS -eq 'Windows_NT'
$checks.Node = [bool](Get-Command node -ErrorAction SilentlyContinue)
$checks.Npm = [bool](Get-Command npm -ErrorAction SilentlyContinue)
$checks.Codex = [bool](Get-Command codex -ErrorAction SilentlyContinue)
$checks.CredentialStore = Test-Path -LiteralPath (Join-Path $env:LOCALAPPDATA 'PolarionMcp\credentials.json')

if ($checks.Codex) {
    codex mcp get $McpName *> $null
    $checks.McpRegistered = $LASTEXITCODE -eq 0
}
else {
    $checks.McpRegistered = $false
}

Push-Location ([IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..')))
try {
    npm run build *> $null
    $checks.Build = $LASTEXITCODE -eq 0
    npm test *> $null
    $checks.Tests = $LASTEXITCODE -eq 0
}
finally {
    Pop-Location
}

$checks.GetEnumerator() | ForEach-Object {
    [pscustomobject]@{ Check = $_.Key; Passed = [bool]$_.Value }
} | Format-Table -AutoSize

if ($checks.Values -contains $false) { exit 1 }
Write-Output 'POLARION_MCP_DOCTOR_OK'
