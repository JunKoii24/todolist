param(
    [string]$InstallDir = (Join-Path $env:LOCALAPPDATA "Programs\HabitDaily"),
    [switch]$SkipShortcuts
)

$ErrorActionPreference = "Stop"
$ProgressPreference = 'SilentlyContinue'

$normalizedInstallDir = [System.IO.Path]::GetFullPath($InstallDir).TrimEnd('\')

$currentLoc = (Get-Location).Path
if ($currentLoc.StartsWith($normalizedInstallDir, [System.StringComparison]::OrdinalIgnoreCase)) {
    Set-Location $env:TEMP
}

function Stop-InstalledProcesses {
    param([string]$TargetDir)

    $usedCim = $false
    try {
        $procs = Get-CimInstance Win32_Process -Filter "Name='HabitDaily.exe' OR Name='node.exe'" -ErrorAction Stop
        $usedCim = $true
        foreach ($p in $procs) {
            $exePath = $p.ExecutablePath
            $cmdLine = $p.CommandLine
            $matchesDir = $false
            if ($exePath -and $exePath.StartsWith($TargetDir, [System.StringComparison]::OrdinalIgnoreCase)) {
                $matchesDir = $true
            }
            elseif ($cmdLine -and ($cmdLine.IndexOf($TargetDir, [System.StringComparison]::OrdinalIgnoreCase) -ge 0)) {
                $matchesDir = $true
            }

            if ($matchesDir) {
                try {
                    Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue
                }
                catch {
                }
            }
        }
    }
    catch {
    }

    if (-not $usedCim) {
        $procs = Get-Process -Name 'HabitDaily', 'node' -ErrorAction SilentlyContinue
        foreach ($p in $procs) {
            $procPath = $null
            try { $procPath = $p.Path } catch {}
            if (-not $procPath) {
                try { $procPath = $p.MainModule.FileName } catch {}
            }
            if ($procPath -and $procPath.StartsWith($TargetDir, [System.StringComparison]::OrdinalIgnoreCase)) {
                try {
                    Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
                }
                catch {
                }
            }
        }
    }
    Start-Sleep -Milliseconds 300
}

Stop-InstalledProcesses -TargetDir $normalizedInstallDir

if (-not $SkipShortcuts) {
    $desktopDir = [Environment]::GetFolderPath("Desktop")
    if ($desktopDir) {
        $desktopShortcut = Join-Path $desktopDir "Habit Daily.lnk"
        if (Test-Path $desktopShortcut) {
            Remove-Item -Path $desktopShortcut -Force -ErrorAction SilentlyContinue
        }
    }

    $programsDir = [Environment]::GetFolderPath("Programs")
    if ($programsDir) {
        $startFolder = Join-Path $programsDir "Habit Daily"
        if (Test-Path $startFolder) {
            Remove-Item -Path $startFolder -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
}

$regPath = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\HabitDaily"
try {
    if (Test-Path $regPath) {
        Remove-Item -Path $regPath -Force -ErrorAction SilentlyContinue
    }
}
catch [System.Security.SecurityException], [System.UnauthorizedAccessException] {
    Write-Warning "Skipped HKCU Uninstall registry cleanup due to restricted permissions: $($_.Exception.Message)"
}

if (Test-Path $normalizedInstallDir) {
    $removed = $false
    for ($attempt = 0; $attempt -lt 6; $attempt++) {
        try {
            Remove-Item -Path $normalizedInstallDir -Recurse -Force -ErrorAction Stop
            $removed = $true
            break
        }
        catch {
            Start-Sleep -Milliseconds 400
        }
    }
    if (-not $removed -and (Test-Path $normalizedInstallDir)) {
        throw "Failed to remove install directory: $normalizedInstallDir"
    }
}

Write-Host "Uninstalled Habit Daily from $normalizedInstallDir"
