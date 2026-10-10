param(
    [switch]$RemoveCorrupt,
    [switch]$DryRun
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$CodexRoot = Join-Path $env:USERPROFILE '.codex'
$BackupRoot = Join-Path $env:USERPROFILE (".codex-corruption-backup-{0:yyyyMMdd-HHmmss}" -f (Get-Date))

function Write-Info {
    param([string]$Text)
    Write-Host "[INFO] $Text"
}

function Write-Warn {
    param([string]$Text)
    Write-Host "[WARN] $Text" -ForegroundColor Yellow
}

function Write-ErrorLine {
    param([string]$Text)
    Write-Host "[ERROR] $Text" -ForegroundColor Red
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

function Backup-File {
    param([string]$FilePath)
    if (-Not (Test-Path -LiteralPath $FilePath)) { return }

    if (-Not $DryRun) {
        $relative = $FilePath.Substring($CodexRoot.Length).TrimStart('\','/')
        $dest = Join-Path $BackupRoot $relative
        $destDir = Split-Path -Parent $dest
        if (-Not (Test-Path -LiteralPath $destDir)) {
            New-Item -ItemType Directory -Path $destDir -Force | Out-Null
        }
        Copy-Item -LiteralPath $FilePath -Destination $dest -Force
    }
    Write-Info "Backed up: $FilePath"
}

function Move-CorruptFile {
    param([string]$Path)
    if (-Not (Test-Path -LiteralPath $Path)) { return }
    $relative = $Path.Substring($CodexRoot.Length).TrimStart('\','/')
    $dest = Join-Path $BackupRoot $relative
    $destDir = Split-Path -Parent $dest
    if (-Not (Test-Path -LiteralPath $destDir)) {
        New-Item -ItemType Directory -Path $destDir -Force | Out-Null
    }
    if ($DryRun) {
        Write-Info "Would move corrupt file to: $dest"
    }
    else {
        Move-Item -LiteralPath $Path -Destination $dest -Force
        Write-Info "Moved corrupt file to: $dest"
    }
}

function Test-JsonLineFile {
    param(
        [string]$Path
    )
    $result = [ordered]@{
        Path = $Path
        Exists = $false
        Valid = $true
        CheckedLines = 0
        Errors = @()
    }

    if (-Not (Test-Path -LiteralPath $Path)) {
        $result.Exists = $false
        $result.Valid = $false
        return [pscustomobject]$result
    }

    $result.Exists = $true
    try {
        $lineNumber = 0
        Get-Content -LiteralPath $Path -Encoding UTF8 | ForEach-Object {
            $lineNumber++
            if ([string]::IsNullOrWhiteSpace($_)) { return }
            try {
                $_ | ConvertFrom-Json | Out-Null
            }
            catch {
                $result.Valid = $false
                $result.Errors += [pscustomobject]@{ Line = $lineNumber; Message = $_.Exception.Message; Sample = $_.Substring(0,[Math]::Min(300,$_.Length)) }
                if ($result.Errors.Count -ge 20) { throw 'MaxErrorsReached' }
            }
        }
        $result.CheckedLines = $lineNumber
    }
    catch [System.Management.Automation.StopAllPipelineExceptions] {
        # preserve existing errors
    }
    catch {
        if ($_.Exception.Message -ne 'MaxErrorsReached') {
            $result.Valid = $false
            $result.Errors += [pscustomobject]@{ Line = 0; Message = $_.Exception.Message; Sample = '' }
        }
    }

    return [pscustomobject]$result
}

function Test-JsonFile {
    param([string]$Path)
    $result = [ordered]@{
        Path = $Path
        Exists = $false
        Valid = $true
        Error = $null
    }
    if (-Not (Test-Path -LiteralPath $Path)) {
        $result.Exists = $false
        $result.Valid = $false
        return [pscustomobject]$result
    }
    $result.Exists = $true
    try {
        Get-Content -LiteralPath $Path -Encoding UTF8 -Raw | ConvertFrom-Json | Out-Null
    }
    catch {
        $result.Valid = $false
        $result.Error = $_.Exception.Message
    }
    return [pscustomobject]$result
}

function Test-SqliteFile {
    param([string]$Path)
    $result = [ordered]@{
        Path = $Path
        Exists = $false
        Valid = $false
        Output = $null
        Error = $null
    }
    if (-Not (Test-Path -LiteralPath $Path)) {
        $result.Exists = $false
        $result.Error = 'missing'
        return [pscustomobject]$result
    }
    $result.Exists = $true

    $python = Get-Command python -ErrorAction SilentlyContinue
    if (-Not $python) {
        $result.Error = 'Python not found in PATH; cannot validate SQLite'
        return [pscustomobject]$result
    }

    $tmpScript = Join-Path $env:TEMP ("codex-sqlite-test-{0}.py" -f ([guid]::NewGuid().ToString('N')))
    $escapedPath = $Path -replace "'","''"
    $script = @"
import json, sqlite3, sys
path = r'$escapedPath'
try:
    con = sqlite3.connect(path)
    cur = con.cursor()
    cur.execute('PRAGMA integrity_check;')
    rows = cur.fetchall()
    print(json.dumps(rows))
except Exception as e:
    print('ERROR:' + str(e))
    sys.exit(1)
finally:
    try:
        con.close()
    except:
        pass
"@
    Set-Content -Path $tmpScript -Value $script -Encoding UTF8
    $output = & python $tmpScript 2>&1
    $exit = $LASTEXITCODE
    Remove-Item -LiteralPath $tmpScript -Force -ErrorAction SilentlyContinue

    if ($exit -ne 0) {
        $result.Output = $output -join "\n"
        $result.Error = 'sqlite check failed'
        return [pscustomobject]$result
    }

    $result.Output = $output -join "\n"
    $result.Valid = $false
    if ($result.Output -match '^ERROR:') {
        $result.Error = $result.Output
        return [pscustomobject]$result
    }
    try {
        $json = $result.Output | ConvertFrom-Json
        if ($json.Count -gt 0 -and $json[0] -eq 'ok') {
            $result.Valid = $true
        }
        else {
            $result.Error = "integrity_check returned failure"
            $result.Output = $result.Output
        }
    }
    catch {
        $result.Error = "Failed to parse SQLite output: $($_.Exception.Message)"
    }
    return [pscustomobject]$result
}

function ValidateFile {
    param([string]$Path)
    if ($Path -like '*.jsonl') {
        return Test-JsonLineFile -Path $Path
    }
    if ($Path -like '*.json') {
        return Test-JsonFile -Path $Path
    }
    return $null
}

function RecordCorruptFile {
    param([pscustomobject]$CheckResult)
    if (-Not $CheckResult) { return }
    if (-Not $CheckResult.Exists) { return }
    if ($CheckResult.Valid) { return }
    $global:CorruptFiles += $CheckResult
}

if (-Not (Test-Path -LiteralPath $CodexRoot)) {
    throw "Codex root not found: $CodexRoot"
}

$CorruptFiles = @()
$CheckResults = @()

Write-Info "Running Codex corruption diagnostics in: $CodexRoot"
Write-Info "Backup root will be: $BackupRoot"

$topLevelJsons = @(
    '.codex-global-state.json',
    '.codex-global-state - Copy.json',
    'auth.json',
    'models_cache.json',
    'session_index.jsonl',
    'session_index.jsonl.pre-merge-20260427-015506',
    'session_index.jsonl.pre-normalize-20260427-015444',
    'session_index.jsonl.pre-rebuild-20260427-015430'
)
foreach ($fileName in $topLevelJsons) {
    $filePath = Join-Path $CodexRoot $fileName
    $check = ValidateFile -Path $filePath
    if ($check -ne $null) {
        $CheckResults += $check
        RecordCorruptFile -CheckResult $check
        Write-Info ([string]::Format('Checked {0}: Exists={1} Valid={2}', $fileName, $check.Exists, $check.Valid))
        if (-Not $check.Valid -and $check.Errors) {
            $check.Errors | Select-Object -First 3 | ForEach-Object { Write-Warn ([string]::Format('  Line {0}: {1}', $_.Line, $_.Message)) }
        }
        elseif (-Not $check.Valid -and $check.Error) {
            Write-Warn "  Error: $($check.Error)"
        }
    }
}

$sessionDirs = @('sessions','archived_sessions')
foreach ($sessionDir in $sessionDirs) {
    $path = Join-Path $CodexRoot $sessionDir
    if (-Not (Test-Path -LiteralPath $path)) { continue }
    Write-Info "Scanning rollouts under $sessionDir"
    Get-ChildItem -LiteralPath $path -Recurse -Force -File -Filter 'rollout-*.jsonl' -ErrorAction SilentlyContinue | ForEach-Object {
        $check = Test-JsonLineFile -Path $_.FullName
        $CheckResults += $check
        if (-Not $check.Valid) {
            RecordCorruptFile -CheckResult $check
            Write-Warn "Bad JSON in $($_.FullName): $($check.Errors.Count) error(s)"
            $check.Errors | Select-Object -First 5 | ForEach-Object { Write-Warn "  Line $($_.Line): $($_.Message)" }
        }
    }
}

$sqliteFiles = @(
    'state_5.sqlite',
    'state_5.sqlite.pre-repair-20260427-015312',
    'logs_2.sqlite'
)
foreach ($sqliteName in $sqliteFiles) {
    $path = Join-Path $CodexRoot $sqliteName
    if (-Not (Test-Path -LiteralPath $path)) { continue }
    Write-Info "Checking SQLite file $sqliteName"
    $check = Test-SqliteFile -Path $path
    $CheckResults += $check
    if ($check.Valid) {
        Write-Info "  SQLite OK: $sqliteName"
    }
    else {
        RecordCorruptFile -CheckResult $check
        Write-Warn "  SQLite corruption found: $sqliteName"
        if ($check.Error) { Write-Warn "  $($check.Error)" }
        if ($check.Output) { Write-Warn "  Output snippet: $($check.Output.Substring(0,[Math]::Min(500,$check.Output.Length)))" }
    }
}

Write-Host ''
Write-Info "Diagnostic summary"
Write-Info "Total checks: $($CheckResults.Count)"
Write-Info "Corrupt or invalid items: $($CorruptFiles.Count)"
if ($CorruptFiles.Count -gt 0) {
    Write-Host ''
    Write-Warn "Corrupt items detected"
    foreach ($item in $CorruptFiles) {
        Write-Warn "- $($item.Path)"
        if ($item.PSObject.Properties['Errors'] -and $item.Errors) {
            $item.Errors | Select-Object -First 3 | ForEach-Object { Write-Warn "    Line $($_.Line): $($_.Message)" }
        }
        if ($item.Error) {
            Write-Warn "    Error: $($item.Error)"
        }
        if ($item.PSObject.Properties['Output'] -and $item.Output) {
            Write-Warn "    Output snippet: $($item.Output.Substring(0,[Math]::Min(500,$item.Output.Length)))"
        }
    }
}

if ($RemoveCorrupt -and $CorruptFiles.Count -gt 0) {
    Write-Host ''
    if (-Not $DryRun) {
        New-Item -ItemType Directory -Path $BackupRoot -Force | Out-Null
    }
    Write-Info "Removing corrupt items and backing them up to $BackupRoot"
    foreach ($item in $CorruptFiles) {
        if ($item.Path -like '*.sqlite*') {
            $paths = @($item.Path)
            if ($item.Path -eq (Join-Path $CodexRoot 'state_5.sqlite')) {
                $paths += Join-Path $CodexRoot 'state_5.sqlite-wal'
                $paths += Join-Path $CodexRoot 'state_5.sqlite-shm'
            }
            foreach ($p in $paths | Select-Object -Unique) {
                if (Test-Path -LiteralPath $p) {
                    Move-CorruptFile -Path $p
                }
            }
        }
        else {
            Move-CorruptFile -Path $item.Path
        }
    }
    Write-Info "Corrupt files were moved aside. If this affected a SQLite state DB, Codex may rebuild that cache on next startup."
}

if ($CorruptFiles.Count -eq 0) {
    Write-Info "No corruption detected in the scanned Codex files."
}
else {
    if (-Not $RemoveCorrupt) {
        Write-Warn "Run this script again with -RemoveCorrupt to move the bad files into a backup folder and let Codex rebuild the remaining data."
    }
}

Write-Info "Done."
