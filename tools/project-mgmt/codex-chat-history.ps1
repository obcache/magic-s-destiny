param(
    [ValidateSet('inspect', 'search', 'export', 'compact', 'baseline', 'diagnose')]
    [string]$Mode = 'export',

    [string]$SearchTerm,
    [string]$SessionId,
    [string]$SessionPath,
    [string]$StartMarker = 'Vector Parallax - Mechanics',
    [string]$CodexRoot = (Join-Path $env:USERPROFILE '.codex'),
    [string]$OutDir,

    [ValidateRange(1, 200)]
    [int]$Top = 20,

    [ValidateRange(10000, 1000000)]
    [int]$MaxChunkChars = 120000,

    [ValidateRange(5, 500)]
    [int]$TailMessages = 80,

    [ValidateRange(200, 200000)]
    [int]$MaxToolOutputChars = 4000,

    [switch]$IncludeToolOutput,
    [switch]$IncludeEvents,
    [switch]$KeepBoilerplate,
    [switch]$CopyRaw
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$ProjectPath = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$DefaultOutputRoot = Join-Path $ProjectPath 'tools/project-mgmt/chat-handoffs'

function Write-Info {
    param([string]$Text)
    Write-Host "[INFO] $Text"
}

function Write-Warn {
    param([string]$Text)
    Write-Host "[WARN] $Text" -ForegroundColor Yellow
}

function Write-Err {
    param([string]$Text)
    Write-Host "[ERROR] $Text" -ForegroundColor Red
}

function Read-SharedLines {
    param([string]$Path)

    $fileMode = [System.IO.FileMode]::Open
    $fileAccess = [System.IO.FileAccess]::Read
    $fileShare = [System.IO.FileShare]::ReadWrite -bor [System.IO.FileShare]::Delete
    $stream = New-Object System.IO.FileStream($Path, $fileMode, $fileAccess, $fileShare)
    $reader = New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::UTF8, $true)
    try {
        while (-Not $reader.EndOfStream) {
            $reader.ReadLine()
        }
    }
    finally {
        $reader.Dispose()
        $stream.Dispose()
    }
}

function ConvertTo-SafeFileName {
    param([string]$Text)
    if ([string]::IsNullOrWhiteSpace($Text)) {
        return 'codex-chat'
    }

    $safe = $Text -replace '[\\/:*?"<>|]+', '-'
    $safe = $safe -replace '\s+', '-'
    $safe = $safe.Trim('-')
    if ($safe.Length -gt 72) {
        $safe = $safe.Substring(0, 72).Trim('-')
    }
    if ([string]::IsNullOrWhiteSpace($safe)) {
        return 'codex-chat'
    }
    return $safe
}

function Format-Bytes {
    param([long]$Bytes)
    if ($Bytes -ge 1GB) {
        return ('{0:n2} GB' -f ($Bytes / 1GB))
    }
    if ($Bytes -ge 1MB) {
        return ('{0:n2} MB' -f ($Bytes / 1MB))
    }
    if ($Bytes -ge 1KB) {
        return ('{0:n2} KB' -f ($Bytes / 1KB))
    }
    return "$Bytes B"
}

function Get-SessionIdFromPath {
    param([string]$Path)
    $name = [System.IO.Path]::GetFileName($Path)
    $match = [regex]::Match($name, 'rollout-.+-(?<id>[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$', 'IgnoreCase')
    if ($match.Success) {
        return $match.Groups['id'].Value
    }
    return $null
}

function Get-PropertyValue {
    param(
        [object]$Object,
        [string]$Name
    )
    if ($null -eq $Object) {
        return $null
    }
    $property = $Object.PSObject.Properties[$Name]
    if ($null -eq $property) {
        return $null
    }
    return $property.Value
}

function Read-SessionIndex {
    param([string]$Root)

    $map = @{}
    if (-Not (Test-Path -LiteralPath $Root)) {
        return $map
    }

    $indexFiles = Get-ChildItem -LiteralPath $Root -Force -File -Filter 'session_index*.jsonl' -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime

    foreach ($file in $indexFiles) {
        foreach ($line in Read-SharedLines -Path $file.FullName) {
            if ([string]::IsNullOrWhiteSpace($line)) {
                continue
            }
            try {
                $obj = $line | ConvertFrom-Json
                if ($obj.id) {
                    $map[[string]$obj.id] = [pscustomobject]@{
                        Id = [string]$obj.id
                        ThreadName = [string]$obj.thread_name
                        UpdatedAt = [string]$obj.updated_at
                        SourceIndex = $file.FullName
                    }
                }
            }
            catch {
                # Keep going; corrupt index lines are handled by diagnose mode.
            }
        }
    }

    return $map
}

function Get-SessionFiles {
    param([string]$Root)

    $files = @()
    foreach ($folderName in @('sessions', 'archived_sessions')) {
        $folder = Join-Path $Root $folderName
        if (Test-Path -LiteralPath $folder) {
            $files += Get-ChildItem -LiteralPath $folder -Recurse -Force -File -Filter 'rollout-*.jsonl' -ErrorAction SilentlyContinue
        }
    }
    return $files | Sort-Object FullName -Unique
}

function Get-SessionRecords {
    param([string]$Root)

    if (-Not (Test-Path -LiteralPath $Root)) {
        throw "Codex root not found: $Root"
    }

    $index = Read-SessionIndex -Root $Root
    $records = @()
    foreach ($file in Get-SessionFiles -Root $Root) {
        $id = Get-SessionIdFromPath -Path $file.FullName
        $indexRecord = $null
        if ($id -and $index.ContainsKey($id)) {
            $indexRecord = $index[$id]
        }

        $relative = $file.FullName
        if ($file.FullName.StartsWith($Root, [System.StringComparison]::OrdinalIgnoreCase)) {
            $relative = $file.FullName.Substring($Root.Length).TrimStart('\', '/')
        }

        $records += [pscustomobject]@{
            Id = $id
            ThreadName = if ($indexRecord) { $indexRecord.ThreadName } else { '' }
            UpdatedAt = if ($indexRecord) { $indexRecord.UpdatedAt } else { '' }
            SizeBytes = [long]$file.Length
            Size = Format-Bytes -Bytes $file.Length
            LastWriteTime = $file.LastWriteTime
            RelativePath = $relative
            Path = $file.FullName
        }
    }

    return $records
}

function Resolve-SessionRecord {
    param(
        [object[]]$Records,
        [string]$Id,
        [string]$Path,
        [string]$Term
    )

    if ($Path) {
        $resolvedPath = [System.IO.Path]::GetFullPath($Path)
        $match = $Records | Where-Object { [System.IO.Path]::GetFullPath($_.Path) -eq $resolvedPath } | Select-Object -First 1
        if ($match) {
            return $match
        }

        if (-Not (Test-Path -LiteralPath $resolvedPath)) {
            throw "Session path not found: $resolvedPath"
        }

        $file = Get-Item -LiteralPath $resolvedPath
        return [pscustomobject]@{
            Id = Get-SessionIdFromPath -Path $file.FullName
            ThreadName = ''
            UpdatedAt = ''
            SizeBytes = [long]$file.Length
            Size = Format-Bytes -Bytes $file.Length
            LastWriteTime = $file.LastWriteTime
            RelativePath = $file.FullName
            Path = $file.FullName
        }
    }

    $matches = @()
    if ($Id) {
        $matches = @($Records | Where-Object { $_.Id -eq $Id -or $_.Path -like "*$Id*" })
    }
    elseif ($Term) {
        $matches = @($Records | Where-Object {
            ($_.ThreadName -like "*$Term*") -or
            ($_.Id -like "*$Term*") -or
            ($_.Path -like "*$Term*")
        })
    }
    else {
        $matches = @($Records)
    }

    if ($matches.Count -eq 0) {
        if ($Term) {
            throw "No session matched search term '$Term'. Use -Mode search to scan full file contents."
        }
        throw "No matching session found."
    }

    $sorted = @($matches | Sort-Object SizeBytes -Descending)
    if ($sorted.Count -gt 1) {
        Write-Warn ("{0} sessions matched; using the largest: {1}" -f $sorted.Count, $sorted[0].Path)
    }
    return $sorted[0]
}

function Get-ContentText {
    param([object]$Content)

    if ($null -eq $Content) {
        return ''
    }
    if ($Content -is [string]) {
        return $Content
    }

    $parts = New-Object System.Collections.Generic.List[string]
    foreach ($part in @($Content)) {
        if ($null -eq $part) {
            continue
        }
        if ($part -is [string]) {
            $parts.Add($part)
            continue
        }

        $text = Get-PropertyValue -Object $part -Name 'text'
        if ($null -ne $text) {
            $parts.Add([string]$text)
            continue
        }

        $partType = Get-PropertyValue -Object $part -Name 'type'
        if ($partType) {
            $parts.Add(("[{0} content omitted]" -f $partType))
        }
    }

    return ($parts -join "`n")
}

function Compress-Boilerplate {
    param(
        [string]$Text,
        [switch]$Keep
    )

    if ($Keep -or [string]::IsNullOrWhiteSpace($Text)) {
        return $Text
    }

    if ($Text -like '# AGENTS.md instructions for *') {
        return '[AGENTS.md bootstrap instructions omitted by codex-chat-history.ps1; rerun with -KeepBoilerplate to keep them.]'
    }

    if ($Text.TrimStart().StartsWith('<environment_context>')) {
        $cwdMatch = [regex]::Match($Text, '<cwd>(?<cwd>.*?)</cwd>', 'Singleline')
        if ($cwdMatch.Success) {
            return ('[environment_context omitted; cwd={0}]' -f $cwdMatch.Groups['cwd'].Value)
        }
        return '[environment_context omitted by codex-chat-history.ps1]'
    }

    $requestMarker = '## My request for Codex:'
    $markerIndex = $Text.IndexOf($requestMarker, [System.StringComparison]::OrdinalIgnoreCase)
    if ($Text -like '# Context from my IDE setup:*' -and $markerIndex -ge 0) {
        return $Text.Substring($markerIndex + $requestMarker.Length).Trim()
    }

    return $Text
}

function Limit-Text {
    param(
        [string]$Text,
        [int]$MaxChars
    )
    if ($null -eq $Text) {
        return ''
    }
    if ($Text.Length -le $MaxChars) {
        return $Text
    }
    return ($Text.Substring(0, $MaxChars) + "`n`n[truncated " + ($Text.Length - $MaxChars) + " chars]")
}

function Convert-LineToTranscriptEntry {
    param(
        [object]$LineObject,
        [switch]$IncludeTool,
        [switch]$Events,
        [switch]$KeepBoot,
        [int]$ToolOutputLimit
    )

    $type = [string](Get-PropertyValue -Object $LineObject -Name 'type')
    $timestamp = [string](Get-PropertyValue -Object $LineObject -Name 'timestamp')
    $payload = Get-PropertyValue -Object $LineObject -Name 'payload'

    if ($type -eq 'session_meta') {
        $id = Get-PropertyValue -Object $payload -Name 'id'
        $cwd = Get-PropertyValue -Object $payload -Name 'cwd'
        $originator = Get-PropertyValue -Object $payload -Name 'originator'
        $cliVersion = Get-PropertyValue -Object $payload -Name 'cli_version'
        $modelProvider = Get-PropertyValue -Object $payload -Name 'model_provider'
        $lines = @(
            "Session: $id",
            "CWD: $cwd",
            "Originator: $originator",
            "CLI version: $cliVersion",
            "Model provider: $modelProvider"
        ) | Where-Object { $_ -notmatch ':\s*$' }

        return [pscustomobject]@{
            Kind = 'meta'
            Role = 'session'
            Timestamp = $timestamp
            Text = ($lines -join "`n")
        }
    }

    if ($type -eq 'event_msg') {
        if (-Not $Events) {
            return $null
        }
        $eventType = [string](Get-PropertyValue -Object $payload -Name 'type')
        $message = [string](Get-PropertyValue -Object $payload -Name 'message')
        if ([string]::IsNullOrWhiteSpace($message)) {
            $message = Limit-Text -Text ($payload | ConvertTo-Json -Depth 10) -MaxChars 2000
        }
        return [pscustomobject]@{
            Kind = 'event'
            Role = $eventType
            Timestamp = $timestamp
            Text = $message
        }
    }

    if ($type -ne 'response_item') {
        return $null
    }

    $payloadType = [string](Get-PropertyValue -Object $payload -Name 'type')
    if ($payloadType -eq 'message') {
        $role = [string](Get-PropertyValue -Object $payload -Name 'role')
        $content = Get-PropertyValue -Object $payload -Name 'content'
        $text = Get-ContentText -Content $content
        $text = Compress-Boilerplate -Text $text -Keep:$KeepBoot
        if ([string]::IsNullOrWhiteSpace($text)) {
            return $null
        }
        return [pscustomobject]@{
            Kind = 'message'
            Role = $role
            Timestamp = $timestamp
            Text = $text
        }
    }

    if ($payloadType -eq 'function_call') {
        $name = [string](Get-PropertyValue -Object $payload -Name 'name')
        $arguments = [string](Get-PropertyValue -Object $payload -Name 'arguments')
        $arguments = Limit-Text -Text $arguments -MaxChars 3000
        return [pscustomobject]@{
            Kind = 'tool_call'
            Role = 'tool_call'
            Timestamp = $timestamp
            Text = ("Tool call: {0}`nArguments: {1}" -f $name, $arguments)
        }
    }

    if ($payloadType -eq 'function_call_output') {
        if (-Not $IncludeTool) {
            return $null
        }
        $output = [string](Get-PropertyValue -Object $payload -Name 'output')
        $output = Limit-Text -Text $output -MaxChars $ToolOutputLimit
        return [pscustomobject]@{
            Kind = 'tool_output'
            Role = 'tool_output'
            Timestamp = $timestamp
            Text = $output
        }
    }

    return $null
}

function Format-TranscriptEntry {
    param([object]$Entry)

    $role = if ($Entry.Role) { $Entry.Role } else { $Entry.Kind }
    $timestamp = if ($Entry.Timestamp) { $Entry.Timestamp } else { 'no timestamp' }
    return "## $role - $timestamp`n`n$($Entry.Text)`n"
}

function Test-StartMarker {
    param(
        [string]$Text,
        [string]$Marker
    )

    if ([string]::IsNullOrWhiteSpace($Marker)) {
        return $true
    }
    if ([string]::IsNullOrWhiteSpace($Text)) {
        return $false
    }
    if ($Text.IndexOf($Marker, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) {
        return $true
    }

    # The original Vizmatic kickoff appears in some logs with this typo; accept it
    # as the same restart point without changing the captured content.
    if ($Marker -ieq 'Vizmatic Primary Task' -and
        $Text.IndexOf('Viszmatic Primary Task', [System.StringComparison]::OrdinalIgnoreCase) -ge 0) {
        return $true
    }

    return $false
}

function Format-BaselineEntry {
    param([object]$Entry)

    $role = if ($Entry.Role) { [string]$Entry.Role } else { [string]$Entry.Kind }
    switch ($role) {
        'user' { $heading = 'User' }
        'assistant' { $heading = 'Assistant' }
        'tool_call' { $heading = 'Tool Call' }
        'tool_output' { $heading = 'Tool Output' }
        default { $heading = $role }
    }

    if ($Entry.Timestamp) {
        return "## $heading`n`n_Time: $($Entry.Timestamp)_`n`n$($Entry.Text)`n"
    }

    return "## $heading`n`n$($Entry.Text)`n"
}

function New-ChunkWriter {
    param(
        [string]$Directory,
        [int]$Limit
    )

    New-Item -ItemType Directory -Path $Directory -Force | Out-Null
    return @{
        Directory = $Directory
        Limit = $Limit
        Index = 0
        Chars = 0
        Writer = $null
        Paths = New-Object System.Collections.Generic.List[string]
    }
}

function Start-NewChunk {
    param([hashtable]$State)

    if ($null -ne $State.Writer) {
        $State.Writer.Dispose()
    }

    $State.Index = [int]$State.Index + 1
    $State.Chars = 0
    $path = Join-Path $State.Directory ('chat-chunk-{0:d3}.md' -f $State.Index)
    $encoding = New-Object System.Text.UTF8Encoding($false)
    $State.Writer = New-Object System.IO.StreamWriter($path, $false, $encoding)
    $State.Paths.Add($path)
    $State.Writer.WriteLine("# Codex Chat Chunk {0:d3}" -f $State.Index)
    $State.Writer.WriteLine()
}

function Write-ChunkText {
    param(
        [hashtable]$State,
        [string]$Text
    )

    if ($null -eq $State.Writer) {
        Start-NewChunk -State $State
    }

    if (($State.Chars -gt 0) -and (($State.Chars + $Text.Length) -gt $State.Limit)) {
        Start-NewChunk -State $State
    }

    $State.Writer.WriteLine($Text)
    $State.Writer.WriteLine()
    $State.Chars = [int]$State.Chars + $Text.Length + 2
}

function Close-ChunkWriter {
    param([hashtable]$State)
    if ($null -ne $State.Writer) {
        $State.Writer.Dispose()
        $State.Writer = $null
    }
}

function New-Stats {
    return [ordered]@{
        Lines = 0
        JsonErrors = 0
        Entries = 0
        MetaEntries = 0
        UserMessages = 0
        AssistantMessages = 0
        ToolCalls = 0
        ToolOutputs = 0
        Events = 0
        FirstTimestamp = ''
        LastTimestamp = ''
        SessionId = ''
        Cwd = ''
    }
}

function Update-StatsFromLine {
    param(
        [object]$Stats,
        [object]$LineObject
    )

    $timestamp = [string](Get-PropertyValue -Object $LineObject -Name 'timestamp')
    if ($timestamp) {
        if (-Not $Stats.FirstTimestamp) {
            $Stats.FirstTimestamp = $timestamp
        }
        $Stats.LastTimestamp = $timestamp
    }

    $type = [string](Get-PropertyValue -Object $LineObject -Name 'type')
    $payload = Get-PropertyValue -Object $LineObject -Name 'payload'
    if ($type -eq 'session_meta') {
        $id = Get-PropertyValue -Object $payload -Name 'id'
        $cwd = Get-PropertyValue -Object $payload -Name 'cwd'
        if ($id) { $Stats.SessionId = [string]$id }
        if ($cwd) { $Stats.Cwd = [string]$cwd }
        $Stats.MetaEntries = [int]$Stats.MetaEntries + 1
    }

    if ($type -eq 'response_item') {
        $payloadType = [string](Get-PropertyValue -Object $payload -Name 'type')
        if ($payloadType -eq 'message') {
            $role = [string](Get-PropertyValue -Object $payload -Name 'role')
            if ($role -eq 'user') { $Stats.UserMessages = [int]$Stats.UserMessages + 1 }
            if ($role -eq 'assistant') { $Stats.AssistantMessages = [int]$Stats.AssistantMessages + 1 }
        }
        elseif ($payloadType -eq 'function_call') {
            $Stats.ToolCalls = [int]$Stats.ToolCalls + 1
        }
        elseif ($payloadType -eq 'function_call_output') {
            $Stats.ToolOutputs = [int]$Stats.ToolOutputs + 1
        }
    }

    if ($type -eq 'event_msg') {
        $Stats.Events = [int]$Stats.Events + 1
    }
}

function Write-MarkdownFile {
    param(
        [string]$Path,
        [string[]]$Lines
    )

    $encoding = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllLines($Path, $Lines, $encoding)
}

function Get-GitStatusText {
    param([string]$Path)

    if (-Not (Test-Path -LiteralPath (Join-Path $Path '.git'))) {
        return '(not a git repository)'
    }

    try {
        $output = & git -C $Path status --short 2>$null
        if ($LASTEXITCODE -ne 0) {
            return '(git status failed)'
        }
        if ($output) {
            return ($output -join "`n")
        }
        return '(clean)'
    }
    catch {
        return "(git status failed: $($_.Exception.Message))"
    }
}

function Convert-SessionToTranscript {
    param(
        [object]$Record,
        [string]$OutputPath
    )

    $stats = New-Stats
    $encoding = New-Object System.Text.UTF8Encoding($false)
    $writer = New-Object System.IO.StreamWriter($OutputPath, $false, $encoding)

    try {
        $writer.WriteLine("# Codex Chat Transcript")
        $writer.WriteLine()
        $writer.WriteLine("- Source: ``$($Record.Path)``")
        $writer.WriteLine("- Session ID: ``$($Record.Id)``")
        $writer.WriteLine("- Thread: $($Record.ThreadName)")
        $writer.WriteLine("- Size: $($Record.Size)")
        $writer.WriteLine()

        foreach ($line in Read-SharedLines -Path $Record.Path) {
            $stats.Lines = [int]$stats.Lines + 1
            if ([string]::IsNullOrWhiteSpace($line)) {
                continue
            }

            try {
                $obj = $line | ConvertFrom-Json
            }
            catch {
                $stats.JsonErrors = [int]$stats.JsonErrors + 1
                continue
            }

            Update-StatsFromLine -Stats $stats -LineObject $obj
            $entry = Convert-LineToTranscriptEntry `
                -LineObject $obj `
                -IncludeTool:$IncludeToolOutput `
                -Events:$IncludeEvents `
                -KeepBoot:$KeepBoilerplate `
                -ToolOutputLimit $MaxToolOutputChars

            if ($null -eq $entry) {
                continue
            }

            $stats.Entries = [int]$stats.Entries + 1
            $writer.WriteLine((Format-TranscriptEntry -Entry $entry))
        }
    }
    finally {
        $writer.Dispose()
    }

    return [pscustomobject]$stats
}

function Write-BaselineFile {
    param(
        [object]$Record,
        [string]$Directory,
        [string]$Marker
    )

    New-Item -ItemType Directory -Path $Directory -Force | Out-Null
    $baselinePath = Join-Path $Directory 'BASELINE.md'
    $manifestPath = Join-Path $Directory 'baseline-manifest.json'
    $stats = New-Stats
    $started = [string]::IsNullOrWhiteSpace($Marker)
    $foundMarker = $started
    $writtenEntries = 0
    $lastEnvelopeKey = ''
    $encoding = New-Object System.Text.UTF8Encoding($false)
    $writer = New-Object System.IO.StreamWriter($baselinePath, $false, $encoding)

    try {
        $writer.WriteLine('Vizmatic Primary Task')
        $writer.WriteLine()
        $writer.WriteLine('Lean restart baseline generated from the Codex JSONL session history.')
        $writer.WriteLine('The file removes JSONL envelopes, repeated bootstrap wrappers, duplicate event syntax, and most tool plumbing. It does not summarize user/assistant message content.')
        $writer.WriteLine()
        $writer.WriteLine('Source session:')
        $writer.WriteLine("- Thread: $($Record.ThreadName)")
        $writer.WriteLine("- Session ID: ``$($Record.Id)``")
        $writer.WriteLine("- Source: ``$($Record.Path)``")
        $writer.WriteLine("- Raw size: $($Record.Size)")
        $writer.WriteLine("- Start marker: ``$Marker``")
        $writer.WriteLine("- Tool outputs included: $([bool]$IncludeToolOutput)")
        $writer.WriteLine("- Event records included: $([bool]$IncludeEvents)")
        $writer.WriteLine()
        $writer.WriteLine('---')
        $writer.WriteLine()

        foreach ($line in Read-SharedLines -Path $Record.Path) {
            $stats.Lines = [int]$stats.Lines + 1
            if ([string]::IsNullOrWhiteSpace($line)) {
                continue
            }

            try {
                $obj = $line | ConvertFrom-Json
            }
            catch {
                $stats.JsonErrors = [int]$stats.JsonErrors + 1
                continue
            }

            Update-StatsFromLine -Stats $stats -LineObject $obj
            $entry = Convert-LineToTranscriptEntry `
                -LineObject $obj `
                -IncludeTool:$IncludeToolOutput `
                -Events:$IncludeEvents `
                -KeepBoot:$KeepBoilerplate `
                -ToolOutputLimit $MaxToolOutputChars

            if ($null -eq $entry) {
                continue
            }

            $stats.Entries = [int]$stats.Entries + 1

            if (-Not $started) {
                if (Test-StartMarker -Text $entry.Text -Marker $Marker) {
                    $started = $true
                    $foundMarker = $true
                }
                else {
                    continue
                }
            }

            # Drop only duplicate envelopes that resolve to the same adjacent role/text.
            # This targets event/response duplication without removing non-adjacent repeats.
            $envelopeKey = "{0}`n{1}" -f $entry.Role, $entry.Text
            if ($envelopeKey -eq $lastEnvelopeKey) {
                continue
            }
            $lastEnvelopeKey = $envelopeKey

            $writer.WriteLine((Format-BaselineEntry -Entry $entry))
            $writtenEntries++
        }
    }
    finally {
        $writer.Dispose()
    }

    if (-Not $foundMarker) {
        Write-Warn "Start marker '$Marker' was not found; BASELINE.md contains only the generated header."
    }

    $manifest = [ordered]@{
        generatedAtUtc = [DateTime]::UtcNow.ToString('o')
        sourcePath = $Record.Path
        sessionId = $Record.Id
        threadName = $Record.ThreadName
        sizeBytes = $Record.SizeBytes
        size = $Record.Size
        startMarker = $Marker
        foundMarker = [bool]$foundMarker
        writtenEntries = $writtenEntries
        includeToolOutput = [bool]$IncludeToolOutput
        includeEvents = [bool]$IncludeEvents
        keepBoilerplate = [bool]$KeepBoilerplate
        stats = $stats
        files = [ordered]@{
            baseline = 'BASELINE.md'
            manifest = 'baseline-manifest.json'
        }
    }
    $manifest | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $manifestPath -Encoding UTF8

    if ($CopyRaw) {
        Copy-Item -LiteralPath $Record.Path -Destination (Join-Path $Directory ([System.IO.Path]::GetFileName($Record.Path))) -Force
    }

    return [pscustomobject]@{
        Directory = $Directory
        Baseline = $baselinePath
        Manifest = $manifestPath
        FoundMarker = [bool]$foundMarker
        WrittenEntries = $writtenEntries
        Stats = [pscustomobject]$stats
    }
}

function Write-CompactPackage {
    param(
        [object]$Record,
        [string]$Directory
    )

    New-Item -ItemType Directory -Path $Directory -Force | Out-Null
    $chunksDir = Join-Path $Directory 'chunks'
    $chunkWriter = New-ChunkWriter -Directory $chunksDir -Limit $MaxChunkChars
    $stats = New-Stats
    $tail = New-Object System.Collections.Generic.Queue[object]

    try {
        foreach ($line in Read-SharedLines -Path $Record.Path) {
            $stats.Lines = [int]$stats.Lines + 1
            if ([string]::IsNullOrWhiteSpace($line)) {
                continue
            }

            try {
                $obj = $line | ConvertFrom-Json
            }
            catch {
                $stats.JsonErrors = [int]$stats.JsonErrors + 1
                continue
            }

            Update-StatsFromLine -Stats $stats -LineObject $obj
            $entry = Convert-LineToTranscriptEntry `
                -LineObject $obj `
                -IncludeTool:$IncludeToolOutput `
                -Events:$IncludeEvents `
                -KeepBoot:$KeepBoilerplate `
                -ToolOutputLimit $MaxToolOutputChars

            if ($null -eq $entry) {
                continue
            }

            $stats.Entries = [int]$stats.Entries + 1
            Write-ChunkText -State $chunkWriter -Text (Format-TranscriptEntry -Entry $entry)

            if ($entry.Kind -eq 'message') {
                $tail.Enqueue($entry)
                while ($tail.Count -gt $TailMessages) {
                    [void]$tail.Dequeue()
                }
            }
        }
    }
    finally {
        Close-ChunkWriter -State $chunkWriter
    }

    $tailPath = Join-Path $Directory 'tail.md'
    $tailLines = New-Object System.Collections.Generic.List[string]
    $tailLines.Add('# Recent Chat Tail')
    $tailLines.Add('')
    $tailLines.Add("Last $TailMessages user/assistant messages from the selected session.")
    $tailLines.Add('')
    foreach ($entry in $tail) {
        $tailLines.Add((Format-TranscriptEntry -Entry $entry))
    }
    Write-MarkdownFile -Path $tailPath -Lines $tailLines.ToArray()

    $instructionsPath = Join-Path $Directory 'compact-instructions.md'
    $chunkNames = @($chunkWriter.Paths | ForEach-Object { 'chunks/' + [System.IO.Path]::GetFileName($_) })
    $instructionLines = @(
        '# Compact Instructions',
        '',
        'Use this when a VS Code Codex chat is too large for remote compaction.',
        '',
        '1. Start a fresh Codex chat in this repository.',
        '2. Ask Codex to read `HANDOFF.md` first.',
        '3. If more history is needed, feed the chunk files one at a time and ask for a running summary. Do not paste every chunk at once.',
        '4. After the last chunk, ask Codex to merge the running summary into `HANDOFF.md`.',
        '',
        'Suggested prompt:',
        '',
        '```text',
        'Read HANDOFF.md and tail.md. Then ask me which chunk you should inspect next. Maintain a concise running summary with goals, decisions, changed files, commands run, blockers, and next actions.',
        '```',
        '',
        'Chunk files:',
        ''
    ) + ($chunkNames | ForEach-Object { "- $_" })
    Write-MarkdownFile -Path $instructionsPath -Lines $instructionLines

    $manifestPath = Join-Path $Directory 'manifest.json'
    $manifest = [ordered]@{
        generatedAtUtc = [DateTime]::UtcNow.ToString('o')
        sourcePath = $Record.Path
        sessionId = $Record.Id
        threadName = $Record.ThreadName
        sizeBytes = $Record.SizeBytes
        size = $Record.Size
        maxChunkChars = $MaxChunkChars
        tailMessages = $TailMessages
        includeToolOutput = [bool]$IncludeToolOutput
        includeEvents = [bool]$IncludeEvents
        keepBoilerplate = [bool]$KeepBoilerplate
        stats = $stats
        files = [ordered]@{
            handoff = 'HANDOFF.md'
            tail = 'tail.md'
            instructions = 'compact-instructions.md'
            chunks = $chunkNames
        }
    }
    $manifest | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $manifestPath -Encoding UTF8

    $handoffPath = Join-Path $Directory 'HANDOFF.md'
    $gitStatus = Get-GitStatusText -Path $ProjectPath
    $handoffLines = @(
        '# Codex Handoff',
        '',
        'This file is a generated starting point. Fill in the project-specific summary after reviewing `tail.md` and any needed chunk files.',
        '',
        '## Source Session',
        '',
        "- Thread: $($Record.ThreadName)",
        "- Session ID: ``$($Record.Id)``",
        "- Source: ``$($Record.Path)``",
        "- Raw size: $($Record.Size)",
        "- First timestamp: $($stats.FirstTimestamp)",
        "- Last timestamp: $($stats.LastTimestamp)",
        "- CWD from session: ``$($stats.Cwd)``",
        "- Generated: $([DateTime]::Now.ToString('yyyy-MM-dd HH:mm:ss zzz'))",
        '',
        '## Working Repo',
        '',
        "- Path: ``$ProjectPath``",
        '',
        '## Git Status When Generated',
        '',
        '```text',
        $gitStatus,
        '```',
        '',
        '## Current Goal',
        '',
        '- TODO: summarize the active goal in one or two sentences.',
        '',
        '## Decisions And Constraints',
        '',
        '- TODO: list decisions that should not be rediscovered.',
        '',
        '## Important Files',
        '',
        '- TODO: list files/modules that matter to the current work.',
        '',
        '## Work Completed',
        '',
        '- TODO: summarize completed implementation or investigation.',
        '',
        '## Commands And Verification',
        '',
        '- TODO: list tests/builds/scripts already run and their outcomes.',
        '',
        '## Open Issues',
        '',
        '- TODO: list blockers, failing tests, or unresolved design questions.',
        '',
        '## Next Actions',
        '',
        '- TODO: write the smallest useful next steps.',
        '',
        '## Package Contents',
        '',
        '- `tail.md` contains the recent end of the conversation.',
        '- `compact-instructions.md` explains how to summarize chunks safely.',
        "- `chunks/` contains $($chunkWriter.Paths.Count) chunk file(s), each capped near $MaxChunkChars characters.",
        '- `manifest.json` contains stats and paths.'
    )
    Write-MarkdownFile -Path $handoffPath -Lines $handoffLines

    if ($CopyRaw) {
        Copy-Item -LiteralPath $Record.Path -Destination (Join-Path $Directory ([System.IO.Path]::GetFileName($Record.Path))) -Force
    }

    return [pscustomobject]@{
        Directory = $Directory
        Handoff = $handoffPath
        Tail = $tailPath
        Instructions = $instructionsPath
        Manifest = $manifestPath
        ChunkCount = $chunkWriter.Paths.Count
        Stats = [pscustomobject]$stats
    }
}

function Invoke-Search {
    param(
        [object[]]$Records,
        [string]$Term
    )

    if ([string]::IsNullOrWhiteSpace($Term)) {
        throw '-SearchTerm is required for -Mode search.'
    }

    Write-Info "Index/path matches for '$Term':"
    $indexMatches = @($Records | Where-Object {
        ($_.ThreadName -like "*$Term*") -or
        ($_.Id -like "*$Term*") -or
        ($_.Path -like "*$Term*")
    } | Sort-Object SizeBytes -Descending | Select-Object -First $Top)

    if ($indexMatches.Count -gt 0) {
        $indexMatches |
            Select-Object @{Name='Size';Expression={$_.Size}}, UpdatedAt, ThreadName, Id, Path |
            Format-Table -AutoSize -Wrap
    }
    else {
        Write-Info 'No index/path matches.'
    }

    Write-Info "Scanning session file contents for '$Term'..."
    $rg = Get-Command rg -ErrorAction SilentlyContinue
    if ($rg) {
        $roots = @()
        foreach ($name in @('sessions', 'archived_sessions')) {
            $path = Join-Path $CodexRoot $name
            if (Test-Path -LiteralPath $path) { $roots += $path }
        }
        if ($roots.Count -eq 0) {
            Write-Warn 'No session folders found.'
            return
        }
        & rg --fixed-strings --ignore-case --line-number --max-count 3 --glob 'rollout-*.jsonl' -- $Term @roots
        return
    }

    Write-Warn 'ripgrep (rg) was not found; falling back to a slower PowerShell scan.'
    $count = 0
    foreach ($record in $Records | Sort-Object SizeBytes -Descending) {
        if (Select-String -LiteralPath $record.Path -Pattern $Term -SimpleMatch -Quiet -ErrorAction SilentlyContinue) {
            $count++
            [pscustomobject]@{
                Size = $record.Size
                ThreadName = $record.ThreadName
                Id = $record.Id
                Path = $record.Path
            } | Format-List
            if ($count -ge $Top) {
                break
            }
        }
    }
}

if (-Not (Test-Path -LiteralPath $CodexRoot)) {
    throw "Codex root not found: $CodexRoot"
}

if ($Mode -eq 'diagnose') {
    $diagnoseScript = Join-Path $PSScriptRoot 'diagnose-codex-corruption.ps1'
    if (-Not (Test-Path -LiteralPath $diagnoseScript)) {
        throw "Diagnostic script not found: $diagnoseScript"
    }
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $diagnoseScript
    exit $LASTEXITCODE
}

$records = @(Get-SessionRecords -Root $CodexRoot)
if ($records.Count -eq 0) {
    throw "No Codex session rollout files found under $CodexRoot"
}

switch ($Mode) {
    'inspect' {
        if ($SessionId -or $SessionPath -or $SearchTerm) {
            $record = Resolve-SessionRecord -Records $records -Id $SessionId -Path $SessionPath -Term $SearchTerm
            Write-Info 'Selected session:'
            $record | Select-Object Size, UpdatedAt, ThreadName, Id, Path | Format-List
            Write-Info 'Tip: run with -Mode compact to create a handoff package for this session.'
        }
        else {
            Write-Info "Largest $Top Codex sessions under $CodexRoot"
            $records |
                Sort-Object SizeBytes -Descending |
                Select-Object -First $Top |
                Select-Object @{Name='Size';Expression={$_.Size}}, UpdatedAt, ThreadName, Id, Path |
                Format-Table -AutoSize -Wrap
        }
    }

    'search' {
        Invoke-Search -Records $records -Term $SearchTerm
    }

    'export' {
        $record = Resolve-SessionRecord -Records $records -Id $SessionId -Path $SessionPath -Term $SearchTerm
        $baseName = ConvertTo-SafeFileName -Text ($(if ($record.ThreadName) { $record.ThreadName } else { $record.Id }))
        if (-Not $OutDir) {
            $OutDir = Join-Path $DefaultOutputRoot ("export-{0}-{1}" -f (Get-Date -Format 'yyyyMMdd-HHmmss'), $baseName)
        }
        New-Item -ItemType Directory -Path $OutDir -Force | Out-Null
        $transcriptPath = Join-Path $OutDir 'transcript.md'
        Write-Info "Exporting transcript to $transcriptPath"
        $stats = Convert-SessionToTranscript -Record $record -OutputPath $transcriptPath
        if ($CopyRaw) {
            Copy-Item -LiteralPath $record.Path -Destination (Join-Path $OutDir ([System.IO.Path]::GetFileName($record.Path))) -Force
        }
        Write-Info "Export complete: $OutDir"
        [pscustomobject]$stats | Format-List
    }

    'baseline' {
        $record = Resolve-SessionRecord -Records $records -Id $SessionId -Path $SessionPath -Term $SearchTerm
        $baseName = ConvertTo-SafeFileName -Text ($(if ($record.ThreadName) { $record.ThreadName } else { $record.Id }))
        if (-Not $OutDir) {
            $OutDir = Join-Path $DefaultOutputRoot ("baseline-{0}-{1}" -f (Get-Date -Format 'yyyyMMdd-HHmmss'), $baseName)
        }
        Write-Info "Creating lean baseline from $($record.Path)"
        Write-Info "Start marker: $StartMarker"
        $result = Write-BaselineFile -Record $record -Directory $OutDir -Marker $StartMarker
        Write-Info "Baseline complete: $($result.Baseline)"
        Write-Info "Entries written: $($result.WrittenEntries)"
        Write-Info "Marker found: $($result.FoundMarker)"
        $result.Stats | Format-List
    }

    'compact' {
        $record = Resolve-SessionRecord -Records $records -Id $SessionId -Path $SessionPath -Term $SearchTerm
        $baseName = ConvertTo-SafeFileName -Text ($(if ($record.ThreadName) { $record.ThreadName } else { $record.Id }))
        if (-Not $OutDir) {
            $OutDir = Join-Path $DefaultOutputRoot ("handoff-{0}-{1}" -f (Get-Date -Format 'yyyyMMdd-HHmmss'), $baseName)
        }
        Write-Info "Creating handoff package from $($record.Path)"
        $result = Write-CompactPackage -Record $record -Directory $OutDir
        Write-Info "Compact package complete: $($result.Directory)"
        Write-Info "Handoff: $($result.Handoff)"
        Write-Info "Tail: $($result.Tail)"
        Write-Info "Chunks: $($result.ChunkCount)"
        $result.Stats | Format-List
    }
}
