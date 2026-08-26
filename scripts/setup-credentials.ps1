[CmdletBinding()]
param(
    [ValidateSet('password', 'access_token')]
    [string]$AuthMode,
    [string]$CredentialPath = (Join-Path $env:LOCALAPPDATA 'PolarionMcp\credentials.json')
)

$ErrorActionPreference = 'Stop'

if (-not $env:LOCALAPPDATA) {
    throw 'LOCALAPPDATA is not available for the current Windows user.'
}

if (-not $AuthMode) {
    $AuthMode = Read-Host 'Authentication mode (password/access_token)'
}
if ($AuthMode -notin @('password', 'access_token')) {
    throw "Authentication mode must be 'password' or 'access_token'."
}

$username = ''
$secret = $null
if ($AuthMode -eq 'password') {
    $credential = Get-Credential -Message 'Enter your Polarion username and password.'
    if (-not $credential) {
        throw 'Credential entry was cancelled.'
    }
    $username = $credential.UserName
    $secret = $credential.Password
}
else {
    $secret = Read-Host 'Enter your Polarion personal access token' -AsSecureString
    if (-not $secret -or $secret.Length -eq 0) {
        throw 'Access token entry was cancelled or empty.'
    }
}

$directory = Split-Path -Parent $CredentialPath
New-Item -ItemType Directory -Force -Path $directory | Out-Null

$payload = [ordered]@{
    version      = 2
    auth_mode    = $AuthMode
    username     = $username
    secret_dpapi = ConvertFrom-SecureString -SecureString $secret
}
$json = $payload | ConvertTo-Json
[IO.File]::WriteAllText($CredentialPath, $json, [Text.UTF8Encoding]::new($false))

$identity = [System.Security.Principal.WindowsIdentity]::GetCurrent()
$fileSecurity = [System.Security.AccessControl.FileSecurity]::new()
$fileSecurity.SetOwner($identity.User)
$fileSecurity.SetAccessRuleProtection($true, $false)
$accessRule = [System.Security.AccessControl.FileSystemAccessRule]::new(
    $identity.User,
    [System.Security.AccessControl.FileSystemRights]::FullControl,
    [System.Security.AccessControl.AccessControlType]::Allow
)
$fileSecurity.AddAccessRule($accessRule)
Set-Acl -LiteralPath $CredentialPath -AclObject $fileSecurity

Write-Output "Polarion MCP credential store created at: $CredentialPath"
Write-Output 'The secret is encrypted with Windows DPAPI for the current user and was not written to the MCP configuration.'
