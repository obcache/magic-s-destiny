param(
    [Parameter(Mandatory = $true)]
    [string]$PayloadBase64
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$logPath = Join-Path $PSScriptRoot "codex-chat-sync.log"

function Write-Log {
    param([Parameter(Mandatory = $true)][string]$Message)
    $line = "[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $Message
    Add-Content -Path $logPath -Value $line -Encoding UTF8
}

function Resolve-VSCodeCommand {
    $cmd = Get-Command "code.cmd" -ErrorAction SilentlyContinue
    if ($cmd) {
        return $cmd.Source
    }

    $cmd = Get-Command "code" -ErrorAction SilentlyContinue
    if ($cmd) {
        return $cmd.Source
    }

    $candidates = @(
        (Join-Path $env:LOCALAPPDATA "Programs\Microsoft VS Code\Code.exe"),
        (Join-Path $env:LOCALAPPDATA "Programs\Microsoft VS Code Insiders\Code - Insiders.exe"),
        (Join-Path $env:ProgramFiles "Microsoft VS Code\Code.exe"),
        (Join-Path ${env:ProgramFiles(x86)} "Microsoft VS Code\Code.exe")
    )

    foreach ($candidate in $candidates) {
        if ($candidate -and (Test-Path -LiteralPath $candidate)) {
            return $candidate
        }
    }

    return $null
}

function Close-VSCode {
    $processes = @(Get-Process -ErrorAction SilentlyContinue | Where-Object {
        $_.ProcessName -like "Code*"
    })

    if ($processes.Count -eq 0) {
        Write-Log "VS Code is not running."
        return
    }

    Write-Log ("Closing VS Code process(es): {0}" -f (($processes | Select-Object -ExpandProperty Id) -join ", "))
    foreach ($process in $processes) {
        try {
            if ($process.MainWindowHandle -ne 0) {
                [void]$process.CloseMainWindow()
            }
        }
        catch {
            Write-Log ("CloseMainWindow failed for PID {0}: {1}" -f $process.Id, $_.Exception.Message)
        }
    }

    $deadline = (Get-Date).AddSeconds(20)
    do {
        Start-Sleep -Milliseconds 500
        $remaining = @(Get-Process -ErrorAction SilentlyContinue | Where-Object {
            $_.ProcessName -like "Code*"
        })
    } while ($remaining.Count -gt 0 -and (Get-Date) -lt $deadline)

    if ($remaining.Count -gt 0) {
        Write-Log ("Force-stopping remaining VS Code process(es): {0}" -f (($remaining | Select-Object -ExpandProperty Id) -join ", "))
        foreach ($process in $remaining) {
            try {
                Stop-Process -Id $process.Id -Force -ErrorAction Stop
            }
            catch {
                Write-Log ("Stop-Process failed for PID {0}: {1}" -f $process.Id, $_.Exception.Message)
            }
        }
    }
}

$payloadJson = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($PayloadBase64))
$payload = $payloadJson | ConvertFrom-Json
$mode = [string]$payload.mode
$projectPath = [string]$payload.projectPath
$scriptArgs = @($payload.scriptArgs)

Set-Content -Path $logPath -Value ("[{0}] Codex chat {1} worker starting." -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $mode) -Encoding UTF8

$codeCommand = Resolve-VSCodeCommand
$exitCode = 0

try {
    if (-Not (Test-Path -LiteralPath $projectPath)) {
        throw "Project path not found: $projectPath"
    }

    Set-Location -LiteralPath $projectPath
    Close-VSCode

    $targetScript = if ($mode -eq "export") {
        Join-Path $PSScriptRoot "export-codex-chat.ps1"
    }
    else {
        Join-Path $PSScriptRoot "import-codex-chat.ps1"
    }

    if (-Not (Test-Path -LiteralPath $targetScript)) {
        throw "Sync script not found: $targetScript"
    }

    Write-Log ("Running {0} {1}" -f $targetScript, ($scriptArgs -join " "))
    & $targetScript @scriptArgs 2>&1 | ForEach-Object {
        Write-Log ([string]$_)
    }

    if ($LASTEXITCODE -and $LASTEXITCODE -ne 0) {
        throw "Sync script exited with code $LASTEXITCODE"
    }

    Write-Log "Codex chat sync completed."
}
catch {
    $exitCode = 1
    Write-Log ("ERROR: {0}" -f $_.Exception.Message)
}
finally {
    if ($codeCommand) {
        try {
            Write-Log ("Restarting VS Code: {0}" -f $codeCommand)
            Start-Process -FilePath $codeCommand -ArgumentList @("-n", $projectPath)
        }
        catch {
            Write-Log ("Failed to restart VS Code: {0}" -f $_.Exception.Message)
        }
    }
    else {
        Write-Log "VS Code command not found; reopen the project manually."
    }
}

exit $exitCode
