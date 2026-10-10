param(
    [Parameter(Mandatory = $true)]
    [string]$SearchTerm,

    [switch]$DryRun
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$CodexRoot = Join-Path $env:USERPROFILE '.codex'
$SessionIndexPattern = 'session_index*.jsonl'
$BackupRoot = Join-Path $env:USERPROFILE (".codex-recovery-backup-{0:yyyyMMdd-HHmmss}" -f (Get-Date))

function Write-Info {
    param([string]$Text)
    Write-Host "[INFO] $Text"
}

function Write-Warn {
    param([string]$Text)
    Write-Host "[WARN] $Text" -ForegroundColor Yellow
}

function Normalize-TreeAttributes {
    param([string]$Path)
    if (-Not (Test-Path -LiteralPath $Path)) { return }
    $mask = [System.IO.FileAttributes]::ReadOnly -bor [System.IO.FileAttributes]::Hidden -bor [System.IO.FileAttributes]::System
    $items = @(Get-Item -LiteralPath $Path -Force) + (Get-ChildItem -LiteralPath $Path -Recurse -Force -ErrorAction SilentlyContinue)
    foreach ($item in $items) {
        try {
            $attrs = $item.Attributes
            if (($attrs -band $mask) -ne 0) {
                $item.Attributes = ($attrs -band (-bnot $mask))
            }
        }
        catch {
            Write-Warn "Could not normalize attributes for $($item.FullName): $($_.Exception.Message)"
        }
    }
}

function Get-SessionIndexMatches {
    $sessionIndexPath = Join-Path $CodexRoot 'session_index.jsonl'
    if (-Not (Test-Path -LiteralPath $sessionIndexPath)) {
        return @()
    }

    $matches = @()
    Get-Content -LiteralPath $sessionIndexPath | ForEach-Object {
        try {
            $obj = $_ | ConvertFrom-Json
            if ($obj.thread_name -and $obj.thread_name -like "*$SearchTerm*") {
                $matches += [pscustomobject]@{
                    Id = $obj.id
                    ThreadName = $obj.thread_name
                    Line = $_
                }
            }
        }
        catch {
            # Ignore malformed lines
        }
    }

    return $matches
}

function Find-SessionFilesBySearchTerm {
    $results = @()
    foreach ($folderName in @('sessions', 'archived_sessions')) {
        $folderPath = Join-Path $CodexRoot $folderName
        if (-Not (Test-Path -LiteralPath $folderPath)) { continue }
        Get-ChildItem -LiteralPath $folderPath -Recurse -Force -File -Filter 'rollout-*.jsonl' -ErrorAction SilentlyContinue | ForEach-Object {
            if (Select-String -Path $_.FullName -Pattern $SearchTerm -SimpleMatch -Quiet -ErrorAction SilentlyContinue) {
                $results += $_
            }
        }
    }
    return $results | Sort-Object -Property FullName -Unique
}

function Get-SessionIdFromSessionFile {
    param([string]$FilePath)
    try {
        $firstLine = Get-Content -LiteralPath $FilePath -TotalCount 1 -ErrorAction Stop
        $meta = $firstLine | ConvertFrom-Json
        return $meta.payload.id
    }
    catch {
        return $null
    }
}

function Copy-PreservedFile {
    param(
        [System.IO.FileInfo]$File
    )
    $relativePath = $File.FullName.Substring($CodexRoot.Length).TrimStart('\','/')
    $destination = Join-Path $BackupRoot $relativePath
    $destinationFolder = Split-Path -Parent $destination
    if (-Not (Test-Path -LiteralPath $destinationFolder)) {
        New-Item -ItemType Directory -Path $destinationFolder -Force | Out-Null
    }
    Copy-Item -LiteralPath $File.FullName -Destination $destination -Force
}

function Close-VSCode {
    $running = Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -like 'Code*' }
    if ($running) {
        Write-Info "VS Code is running; closing processes."
        if ($DryRun) {
            $running | Select-Object Id,ProcessName | Format-Table -AutoSize
        }
        else {
            $running | Stop-Process -Force
            Start-Sleep -Seconds 2
        }
    }
    else {
        Write-Info "VS Code is not running."
    }
}

function Clear-SessionData {
    $pathsToRemove = @(
        Join-Path $CodexRoot 'sessions',
        Join-Path $CodexRoot 'archived_sessions'
    )

    foreach ($path in $pathsToRemove) {
        if (Test-Path -LiteralPath $path) {
            if ($DryRun) {
                Write-Info "Would remove: $path"
            }
            else {
                Normalize-TreeAttributes -Path $path
                Remove-Item -LiteralPath $path -Recurse -Force
            }
        }
    }

    $indexFiles = Get-ChildItem -LiteralPath $CodexRoot -Filter $SessionIndexPattern -File -ErrorAction SilentlyContinue
    foreach ($file in $indexFiles) {
        if ($DryRun) {
            Write-Info "Would remove: $($file.FullName)"
        }
        else {
            Remove-Item -LiteralPath $file.FullName -Force
        }
    }
}

function Restore-PreservedFiles {
    param(
        [System.Collections.Generic.List[System.IO.FileInfo]]$Files,
        [System.Collections.Generic.List[string]]$IndexLines
    )

    foreach ($file in $Files) {
        $relativePath = $file.FullName.Substring($CodexRoot.Length).TrimStart('\','/')
        $dest = Join-Path $CodexRoot $relativePath
        $destFolder = Split-Path -Parent $dest
        if (-Not (Test-Path -LiteralPath $destFolder)) {
            New-Item -ItemType Directory -Path $destFolder -Force | Out-Null
        }
        if ($DryRun) {
            Write-Info "Would restore: $relativePath"
        }
        else {
            Copy-Item -LiteralPath $file.FullName -Destination $dest -Force
        }
    }

    if ($IndexLines.Count -gt 0) {
        $indexPath = Join-Path $CodexRoot 'session_index.jsonl'
        if ($DryRun) {
            Write-Info "Would write $($IndexLines.Count) session_index entries to $indexPath"
        }
        else {
            $IndexLines | Set-Content -LiteralPath $indexPath -Encoding UTF8
        }
    }
}

# Main
if (-Not (Test-Path -LiteralPath $CodexRoot)) {
    throw "Codex folder not found: $CodexRoot"
}

Write-Info "Search term: '$SearchTerm'"
Write-Info "Codex root: $CodexRoot"
Write-Info "Backup root: $BackupRoot"

$indexMatches = @(Get-SessionIndexMatches)
$sessionIds = @()
$preservedIndexLines = @()
if ($indexMatches.Count -gt 0) {
    Write-Info "Found $($indexMatches.Count) matching session_index entry(ies)."
    $sessionIds += $indexMatches | Select-Object -ExpandProperty Id -Unique
    $preservedIndexLines += $indexMatches | Select-Object -ExpandProperty Line
}
else {
    Write-Warn "No matching session_index entries found for '$SearchTerm'."
}

Write-Info "Searching session and archived session files for '$SearchTerm'."
$fileMatches = @(Find-SessionFilesBySearchTerm)
if ($fileMatches.Count -gt 0) {
    Write-Info "Found $($fileMatches.Count) session file(s) containing the search term."
    $sessionIds += ($fileMatches | ForEach-Object { Get-SessionIdFromSessionFile -FilePath $_.FullName }) | Where-Object { $_ } | Sort-Object -Unique
}

if (($indexMatches.Count -eq 0) -and ($fileMatches.Count -eq 0)) {
    Write-Warn "No matching session data found. No action will be taken."
    return
}

$sessionIds = $sessionIds | Where-Object { $_ } | Sort-Object -Unique
if ($sessionIds.Count -eq 0) {
    Write-Warn "No session IDs could be extracted from matched entries. No action will be taken."
    return
}

Write-Info "Session IDs to preserve: $($sessionIds -join ', ')"

$foundSessionFiles = @()
foreach ($id in $sessionIds) {
    $foundSessionFiles += Get-ChildItem -LiteralPath $CodexRoot -Recurse -Force -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -like "*$id*" }
}

$foundSessionFiles = $foundSessionFiles | Sort-Object -Property FullName -Unique
if ($foundSessionFiles.Count -eq 0) {
    Write-Warn "No session files were found matching the extracted session IDs."
}
else {
    Write-Info "Preserving $($foundSessionFiles.Count) session file(s)."
}

# Preserve matched files and index lines in backup
if (-Not $DryRun) {
    New-Item -ItemType Directory -Path $BackupRoot -Force | Out-Null
}

if ($indexMatches.Count -gt 0) {
    $sessionIndexPath = Join-Path $CodexRoot 'session_index.jsonl'
    if (Test-Path -LiteralPath $sessionIndexPath) {
        $destIndex = Join-Path $BackupRoot 'session_index.jsonl'
        if ($DryRun) {
            Write-Info "Would back up session_index.jsonl"
        }
        else {
            Copy-Item -LiteralPath $sessionIndexPath -Destination $destIndex -Force
        }
    }
}

foreach ($file in $foundSessionFiles) {
    if ($DryRun) {
        Write-Info "Would back up session file: $($file.FullName)"
    }
    else {
        Copy-PreservedFile -File $file
    }
}

if (-Not $DryRun) {
    if (Test-Path -LiteralPath $BackupRoot) {
        Write-Info "Backup complete. Files copied to: $BackupRoot"
    }
}

Close-VSCode
Clear-SessionData

if ($DryRun) {
    Write-Info "Dry run complete. No files were deleted or restored."
    return
}

if ($foundSessionFiles.Count -gt 0) {
    Write-Info "Restoring preserved session files."
    Restore-PreservedFiles -Files $foundSessionFiles -IndexLines $preservedIndexLines
}
else {
    Write-Warn "No session files could be restored because none were matched." 
}

Write-Info "Recovery operation complete."
Write-Info "If VS Code was running, it has been closed. You can now reopen it manually."
Write-Info "The backup copy of preserved files is located at: $BackupRoot"
