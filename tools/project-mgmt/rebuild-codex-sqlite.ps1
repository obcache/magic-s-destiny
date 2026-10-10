param(
    [switch]$CloseVSCode,
    [switch]$DryRun
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$CodexRoot = Join-Path $env:USERPROFILE '.codex'
$Timestamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$BackupRoot = Join-Path $env:USERPROFILE ".codex-sqlite-backup-$Timestamp"
$SqliteFiles = @(
    'state_5.sqlite',
    'state_5.sqlite-wal',
    'state_5.sqlite-shm',
    'state_5.sqlite.pre-repair-20260427-015312'
)

function Write-Info {
    param([string]$Text)
    Write-Host "[INFO] $Text"
}

function Write-Warn {
    param([string]$Text)
    Write-Host "[WARN] $Text" -ForegroundColor Yellow
}

function Close-VSCode {
    $running = Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -like 'Code*' }
    if ($running) {
        Write-Info 'Closing VS Code processes.'
        if ($DryRun) {
            $running | Select-Object Id,ProcessName | Format-Table -AutoSize
            return
        }
        $running | Stop-Process -Force
        Start-Sleep -Seconds 2
        Write-Info 'VS Code has been stopped.'
    }
    else {
        Write-Info 'VS Code is not running.'
    }
}

function Backup-And-Remove {
    param([string]$RelPath)

    $source = Join-Path $CodexRoot $RelPath
    if (-Not (Test-Path -LiteralPath $source)) {
        Write-Warn "File not found: $source"
        return
    }

    $dest = Join-Path $BackupRoot $RelPath
    $destDir = Split-Path -Parent $dest
    if (-Not (Test-Path -LiteralPath $destDir)) {
        if (-Not $DryRun) { New-Item -ItemType Directory -Path $destDir -Force | Out-Null }
    }

    if ($DryRun) {
        Write-Info "Would copy $source to $dest"
        Write-Info "Would remove $source"
        return
    }

    Copy-Item -LiteralPath $source -Destination $dest -Force
    Remove-Item -LiteralPath $source -Force
    Write-Info "Backed up and removed $RelPath"
}

if (-Not (Test-Path -LiteralPath $CodexRoot)) {
    throw "Codex root folder not found: $CodexRoot"
}

Write-Info "Codex root: $CodexRoot"
Write-Info "Backup root: $BackupRoot"
if ($CloseVSCode) {
    Close-VSCode
}

if (-Not $DryRun) {
    New-Item -ItemType Directory -Path $BackupRoot -Force | Out-Null
}

foreach ($relative in $SqliteFiles) {
    Backup-And-Remove -RelPath $relative
}

Write-Host ''
Write-Info 'Rebuild operation complete.'
if ($DryRun) {
    Write-Info 'Dry run only; no files were removed.'
}
else {
    Write-Info 'Please restart VS Code after this completes to allow Codex to rebuild a fresh SQLite cache.'
}
