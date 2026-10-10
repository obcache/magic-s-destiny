param(
    [switch]$DeleteBundleAfterImport
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Assert-VSCodeNotRunning {
    $running = Get-Process -ErrorAction SilentlyContinue | Where-Object {
        $_.ProcessName -like 'Code*'
    }

    if ($running) {
        Write-Host "cannot execute with vs code running"
        exit 1
    }
}

function Normalize-TreeAttributes {
    param(
        [Parameter(Mandatory = $true)][string]$RootPath
    )

    if (-Not (Test-Path -LiteralPath $RootPath)) {
        return
    }

    $mask = [System.IO.FileAttributes]::ReadOnly -bor [System.IO.FileAttributes]::Hidden -bor [System.IO.FileAttributes]::System
    $items = @()
    $items += Get-Item -LiteralPath $RootPath -Force
    $items += Get-ChildItem -LiteralPath $RootPath -Recurse -Force -ErrorAction SilentlyContinue

    foreach ($item in $items) {
        try {
            $attrs = $item.Attributes
            if (($attrs -band $mask) -ne 0) {
                $item.Attributes = ($attrs -band (-bnot $mask))
            }
        }
        catch {
            Write-Verbose ("Could not normalize attributes for {0}: {1}" -f $item.FullName, $_.Exception.Message)
        }
    }
}

function Assert-ImportedSessionHealth {
    param(
        [Parameter(Mandatory = $true)][string]$ImportedCodexRoot
    )

    $sessionRoot = Join-Path $ImportedCodexRoot "sessions"
    if (-Not (Test-Path -LiteralPath $sessionRoot)) {
        return
    }

    $zeroByteRollouts = Get-ChildItem -LiteralPath $sessionRoot -Recurse -File -Filter "rollout-*.jsonl" -ErrorAction SilentlyContinue |
        Where-Object { $_.Length -eq 0 }

    if ($zeroByteRollouts) {
        throw ("Import validation failed: detected zero-byte rollout files (example: {0})" -f $zeroByteRollouts[0].FullName)
    }
}

function Get-Sha256Hex {
    param(
        [Parameter(Mandatory = $true)][string]$Path
    )

    $stream = [System.IO.File]::OpenRead($Path)
    try {
        $sha = [System.Security.Cryptography.SHA256]::Create()
        try {
            $hashBytes = $sha.ComputeHash($stream)
        }
        finally {
            $sha.Dispose()
        }
    }
    finally {
        $stream.Dispose()
    }

    return ([System.BitConverter]::ToString($hashBytes) -replace '-', '').ToLowerInvariant()
}

function Join-ChunkFiles {
    param(
        [Parameter(Mandatory = $true)][string]$InputFolder,
        [Parameter(Mandatory = $true)][string[]]$PartFiles,
        [Parameter(Mandatory = $true)][string]$OutputFile
    )

    $buffer = New-Object byte[] 1048576
    $outStream = [System.IO.File]::Create($OutputFile)
    try {
        foreach ($part in $PartFiles) {
            $partPath = Join-Path $InputFolder $part
            if (-Not (Test-Path $partPath)) {
                throw "Missing chunk file: $partPath"
            }
            $inStream = [System.IO.File]::OpenRead($partPath)
            try {
                while (($read = $inStream.Read($buffer, 0, $buffer.Length)) -gt 0) {
                    $outStream.Write($buffer, 0, $read)
                }
            }
            finally {
                $inStream.Dispose()
            }
        }
    }
    finally {
        $outStream.Dispose()
    }
}

function Remove-LocalCodexArchives {
    param(
        [Parameter(Mandatory = $true)][string]$ArchiveRoot
    )

    if (-Not (Test-Path -LiteralPath $ArchiveRoot)) {
        return
    }

    $targets = Get-ChildItem -LiteralPath $ArchiveRoot -Force -Recurse -ErrorAction SilentlyContinue |
        Where-Object {
            $_.Name -like '.codex*' -and $_.FullName -notlike "$env:USERPROFILE\.codex*"
        } |
        Sort-Object { $_.FullName.Length } -Descending

    $removed = 0
    foreach ($item in $targets) {
        try {
            Normalize-TreeAttributes -RootPath $item.FullName
            Remove-Item -LiteralPath $item.FullName -Recurse -Force -ErrorAction SilentlyContinue
            if (-Not (Test-Path -LiteralPath $item.FullName)) {
                $removed++
            }
        }
        catch {
            Write-Verbose ("Could not remove archived codex artifact {0}: {1}" -f $item.FullName, $_.Exception.Message)
        }
    }

    if ($targets.Count -gt 0) {
        Write-Host ("Archived codex cleanup: removed {0} of {1} artifact(s)." -f $removed, $targets.Count)
    }
    else {
        Write-Host "Archived codex cleanup: no artifacts found."
    }
}

$projectPath = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$destinationFolder = Join-Path $env:USERPROFILE ".codex"
$bundleFolder = Join-Path $projectPath "tools/project-mgmt/.codex-bundle"
$manifestPath = Join-Path $bundleFolder "manifest.json"
$legacyZip = Join-Path $projectPath "tools/project-mgmt/.codex.zip"
$backupRoot = Join-Path $env:USERPROFILE ".codex-backups"

Assert-VSCodeNotRunning

if (-Not (Test-Path $manifestPath)) {
    if (Test-Path $legacyZip) {
        Write-Host ("Legacy bundle detected: {0}" -f $legacyZip)
        if (-Not (Test-Path $destinationFolder)) {
            New-Item -ItemType Directory -Path $destinationFolder | Out-Null
        }
        Expand-Archive -Path $legacyZip -DestinationPath $destinationFolder -Force
        Write-Host "Legacy import complete."
        Remove-LocalCodexArchives -ArchiveRoot (Join-Path $projectPath "tools/project-mgmt")
        exit 0
    }
    Write-Error "Bundle manifest not found: $manifestPath"
    exit 1
}

$manifest = Get-Content -Path $manifestPath -Raw | ConvertFrom-Json
if ($manifest.format -ne 'codex-chat-bundle-v1') {
    Write-Error ("Unsupported bundle format: {0}" -f $manifest.format)
    exit 1
}

$archiveName = [string]$manifest.archive.name
$archiveHash = [string]$manifest.archive.sha256
$partFiles = @($manifest.chunk.files)
if ($partFiles.Count -lt 1) {
    Write-Error "No chunk files listed in manifest."
    exit 1
}

$tempZip = Join-Path $bundleFolder $archiveName
$tempExtractRoot = Join-Path ([System.IO.Path]::GetTempPath()) ("codex-import-" + [Guid]::NewGuid().ToString("N"))
$tempExtractCodex = Join-Path $tempExtractRoot ".codex"

try {
    Write-Host "Reassembling archive from chunks ..."
    Join-ChunkFiles -InputFolder $bundleFolder -PartFiles $partFiles -OutputFile $tempZip

    $actualHash = Get-Sha256Hex -Path $tempZip
    if ($actualHash -ne $archiveHash.ToLowerInvariant()) {
        throw ("SHA256 mismatch after reassembly. Expected {0}, got {1}" -f $archiveHash, $actualHash)
    }

    New-Item -ItemType Directory -Path $tempExtractCodex -Force | Out-Null

    Write-Host ("Extracting archive to temporary path {0} ..." -f $tempExtractCodex)
    Expand-Archive -Path $tempZip -DestinationPath $tempExtractCodex -Force

    Assert-ImportedSessionHealth -ImportedCodexRoot $tempExtractCodex

    if (Test-Path -LiteralPath $destinationFolder) {
        $timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
        $backupPath = Join-Path $backupRoot ("codex-" + $timestamp)
        New-Item -ItemType Directory -Path $backupRoot -Force | Out-Null
        Write-Host ("Backing up existing .codex to {0} ..." -f $backupPath)
        Move-Item -LiteralPath $destinationFolder -Destination $backupPath
    }

    Write-Host ("Promoting imported .codex into {0} ..." -f $destinationFolder)
    Move-Item -LiteralPath $tempExtractCodex -Destination $destinationFolder
    Write-Host "Import complete."
}
finally {
    if (Test-Path $tempZip) {
        Remove-Item -Path $tempZip -Force
    }
    if (Test-Path -LiteralPath $tempExtractRoot) {
        Normalize-TreeAttributes -RootPath $tempExtractRoot
        Remove-Item -LiteralPath $tempExtractRoot -Recurse -Force
    }
}

if ($DeleteBundleAfterImport) {
    Write-Host ("Removing bundle folder {0} ..." -f $bundleFolder)
    Remove-Item -Recurse -Force $bundleFolder
}

Remove-LocalCodexArchives -ArchiveRoot (Join-Path $projectPath "tools/project-mgmt")

