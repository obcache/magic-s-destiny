param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('export', 'import')]
    [string]$Mode,

    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$ScriptArgs = @()
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$projectPath = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$workerScript = Join-Path $PSScriptRoot "run-codex-chat-sync-worker.ps1"

if (-Not (Test-Path -LiteralPath $workerScript)) {
    throw "Worker script not found: $workerScript"
}

$payload = [ordered]@{
    mode = $Mode
    projectPath = $projectPath
    scriptArgs = @($ScriptArgs)
} | ConvertTo-Json -Compress

$payloadBase64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($payload))

Start-Process `
    -FilePath "powershell.exe" `
    -ArgumentList @(
        "-NoProfile",
        "-ExecutionPolicy", "Bypass",
        "-File", $workerScript,
        "-PayloadBase64", $payloadBase64
    ) `
    -WindowStyle Hidden

Write-Host ("Codex chat {0} worker started. VS Code will close, the sync will run, then VS Code will reopen." -f $Mode)
Write-Host ("Progress log: {0}" -f (Join-Path $PSScriptRoot "codex-chat-sync.log"))
