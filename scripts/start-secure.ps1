[CmdletBinding()]
param(
    [string]$CredentialPath = (Join-Path $env:LOCALAPPDATA 'PolarionMcp\credentials.json'),
    [switch]$ValidateOnly
)

$ErrorActionPreference = 'Stop'

$securityModule = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\Modules\Microsoft.PowerShell.Security\Microsoft.PowerShell.Security.psd1'
Import-Module -Name $securityModule -Force -ErrorAction Stop

if (-not (Test-Path -LiteralPath $CredentialPath -PathType Leaf)) {
    throw "Polarion MCP credentials are missing. Run scripts/setup-credentials.ps1 first."
}

$payload = Get-Content -LiteralPath $CredentialPath -Raw -Encoding utf8 | ConvertFrom-Json
if ($payload.version -eq 1) {
    $authMode = 'password'
    $username = [string]$payload.username
    $encryptedSecret = [string]$payload.password_dpapi
}
elseif ($payload.version -eq 2) {
    $authMode = [string]$payload.auth_mode
    $username = [string]$payload.username
    $encryptedSecret = [string]$payload.secret_dpapi
}
else {
    throw 'The Polarion MCP credential store is invalid or unsupported.'
}
if ($authMode -notin @('password', 'access_token') -or [string]::IsNullOrWhiteSpace($encryptedSecret)) {
    throw 'The Polarion MCP credential store has invalid authentication metadata.'
}
if ($authMode -eq 'password' -and [string]::IsNullOrWhiteSpace($username)) {
    throw 'Password authentication requires a username in the credential store.'
}

$secureSecret = ConvertTo-SecureString -String $encryptedSecret
$passwordPointer = [IntPtr]::Zero
try {
    Remove-Item Env:POLARION_USERNAME -ErrorAction SilentlyContinue
    Remove-Item Env:POLARION_PASSWORD -ErrorAction SilentlyContinue
    Remove-Item Env:POLARION_ACCESS_TOKEN -ErrorAction SilentlyContinue
    $passwordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureSecret)
    $plainSecret = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordPointer)
    $env:POLARION_AUTH_MODE = $authMode
    if ($authMode -eq 'password') {
        $env:POLARION_USERNAME = $username
        $env:POLARION_PASSWORD = $plainSecret
    }
    else {
        $env:POLARION_ACCESS_TOKEN = $plainSecret
    }

    if ($ValidateOnly) {
        Write-Output 'POLARION_CREDENTIAL_STORE_OK'
        exit 0
    }

    $serverPath = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\dist\index.js'))
    if (-not (Test-Path -LiteralPath $serverPath -PathType Leaf)) {
        throw "Polarion MCP build output is missing: $serverPath"
    }

    $nodePath = $env:POLARION_NODE_PATH
    if ([string]::IsNullOrWhiteSpace($nodePath)) {
        $nodeCommand = Get-Command node -ErrorAction SilentlyContinue
        if ($nodeCommand) {
            $nodePath = $nodeCommand.Source
        }
    }
    if ([string]::IsNullOrWhiteSpace($nodePath) -or -not (Test-Path -LiteralPath $nodePath -PathType Leaf)) {
        throw 'Node.js executable is unavailable. Set the non-secret POLARION_NODE_PATH environment variable.'
    }

    & $nodePath $serverPath
    exit $LASTEXITCODE
}
finally {
    if ($passwordPointer -ne [IntPtr]::Zero) {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPointer)
    }
    Remove-Item Env:POLARION_USERNAME -ErrorAction SilentlyContinue
    Remove-Item Env:POLARION_PASSWORD -ErrorAction SilentlyContinue
    Remove-Item Env:POLARION_ACCESS_TOKEN -ErrorAction SilentlyContinue
    Remove-Item Env:POLARION_AUTH_MODE -ErrorAction SilentlyContinue
}
