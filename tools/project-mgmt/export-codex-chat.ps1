param(
    [ValidateRange(16, 4096)]
    [int]$ChunkSizeMB = 90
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

function Split-FileIntoChunks {
    param(
        [Parameter(Mandatory = $true)][string]$InputFile,
        [Parameter(Mandatory = $true)][string]$OutputFolder,
        [Parameter(Mandatory = $true)][long]$ChunkSizeBytes,
        [Parameter(Mandatory = $true)][string]$BaseName
    )

    $buffer = New-Object byte[] 1048576
    $chunkIndex = 1
    $parts = @()

    $inputStream = [System.IO.File]::OpenRead($InputFile)
    try {
        while ($inputStream.Position -lt $inputStream.Length) {
            $partName = "{0}.part{1:d4}" -f $BaseName, $chunkIndex
            $partPath = Join-Path $OutputFolder $partName
            $parts += $partName

            $partStream = [System.IO.File]::Create($partPath)
            try {
                [long]$written = 0
                while ($written -lt $ChunkSizeBytes -and $inputStream.Position -lt $inputStream.Length) {
                    $remaining = $ChunkSizeBytes - $written
                    $toRead = [Math]::Min($buffer.Length, $remaining)
                    $read = $inputStream.Read($buffer, 0, [int]$toRead)
                    if ($read -le 0) { break }
                    $partStream.Write($buffer, 0, $read)
                    $written += $read
                }
            }
            finally {
                $partStream.Dispose()
            }

            $chunkIndex++
        }
    }
    finally {
        $inputStream.Dispose()
    }

    return $parts
}

$projectPath = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$sourceFolder = Join-Path $env:USERPROFILE ".codex"
$bundleFolder = Join-Path $projectPath "tools/project-mgmt/.codex-bundle"
$bundleZipName = ".codex.zip"
$bundleZipPath = Join-Path $bundleFolder $bundleZipName
$manifestPath = Join-Path $bundleFolder "manifest.json"
$chunkSizeBytes = [long]$ChunkSizeMB * 1MB
$tempSnapshot = Join-Path ([System.IO.Path]::GetTempPath()) ("codex-export-" + [Guid]::NewGuid().ToString("N"))

if (-Not (Test-Path $sourceFolder)) {
    Write-Error "Source folder not found: $sourceFolder"
    exit 1
}

Assert-VSCodeNotRunning

if (Test-Path $bundleFolder) {
    Normalize-TreeAttributes -RootPath $bundleFolder
    Remove-Item -Recurse -Force $bundleFolder
}
New-Item -ItemType Directory -Path $bundleFolder | Out-Null

try {
    New-Item -ItemType Directory -Path $tempSnapshot | Out-Null
    Write-Host "Snapshotting $sourceFolder ..."
    Copy-Item -Path (Join-Path $sourceFolder '*') -Destination $tempSnapshot -Recurse -Force
    Write-Host "Normalizing snapshot attributes ..."
    Normalize-TreeAttributes -RootPath $tempSnapshot

    Add-Type -AssemblyName System.IO.Compression.FileSystem
    Write-Host "Creating archive $bundleZipPath ..."
    [System.IO.Compression.ZipFile]::CreateFromDirectory(
        $tempSnapshot,
        $bundleZipPath,
        [System.IO.Compression.CompressionLevel]::Optimal,
        $false
    )

    $zipFile = Get-Item $bundleZipPath
    $zipHash = Get-Sha256Hex -Path $bundleZipPath

    Write-Host ("Splitting archive into {0} MB chunks ..." -f $ChunkSizeMB)
    $parts = Split-FileIntoChunks -InputFile $bundleZipPath -OutputFolder $bundleFolder -ChunkSizeBytes $chunkSizeBytes -BaseName $bundleZipName

    $manifest = [ordered]@{
        format = 'codex-chat-bundle-v1'
        createdAtUtc = [DateTime]::UtcNow.ToString('o')
        sourceFolder = $sourceFolder
        archive = [ordered]@{
            name = $bundleZipName
            sizeBytes = [long]$zipFile.Length
            sha256 = $zipHash
        }
        chunk = [ordered]@{
            sizeBytes = $chunkSizeBytes
            count = $parts.Count
            files = $parts
        }
    }

    $manifest | ConvertTo-Json -Depth 8 | Set-Content -Path $manifestPath -Encoding UTF8
    Remove-Item -Path $bundleZipPath -Force

    Write-Host "Export complete."
    Write-Host ("Bundle folder: {0}" -f $bundleFolder)
    Write-Host ("Parts created: {0}" -f $parts.Count)
    Write-Host ("Manifest: {0}" -f $manifestPath)
}
finally {
    if (Test-Path $tempSnapshot) {
        Normalize-TreeAttributes -RootPath $tempSnapshot
        Remove-Item -Recurse -Force $tempSnapshot
    }
}

