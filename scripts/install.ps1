param(
    [string]$InstallDir = (Join-Path $env:LOCALAPPDATA "Programs\HabitDaily"),
    [string]$ZipPath = "",
    [switch]$SkipShortcuts
)

$ErrorActionPreference = "Stop"
$ProgressPreference = 'SilentlyContinue'

$normalizedInstallDir = [System.IO.Path]::GetFullPath($InstallDir).TrimEnd('\')

if ([string]::IsNullOrWhiteSpace($ZipPath)) {
    $candidates = @(
        (Join-Path $PSScriptRoot "HabitDaily-win-x64.zip"),
        (Join-Path (Split-Path -Parent $PSScriptRoot) "dist\HabitDaily-win-x64.zip")
    )
    foreach ($c in $candidates) {
        if (Test-Path $c) {
            $ZipPath = $c
            break
        }
    }
}

if ([string]::IsNullOrWhiteSpace($ZipPath) -or -not (Test-Path $ZipPath)) {
    throw "Could not locate HabitDaily-win-x64.zip."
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

if (-not (Test-Path $normalizedInstallDir)) {
    New-Item -ItemType Directory -Path $normalizedInstallDir -Force | Out-Null
}

Add-Type -AssemblyName System.IO.Compression.FileSystem
$zipArchive = [System.IO.Compression.ZipFile]::OpenRead($ZipPath)
try {
    foreach ($entry in $zipArchive.Entries) {
        $relPath = $entry.FullName -replace '/', '\'
        $destPath = [System.IO.Path]::GetFullPath((Join-Path $normalizedInstallDir $relPath))
        if (-not $destPath.StartsWith($normalizedInstallDir, [System.StringComparison]::OrdinalIgnoreCase)) {
            throw "Unsafe zip entry path: $($entry.FullName)"
        }
        if ([string]::IsNullOrEmpty($entry.Name)) {
            if (-not (Test-Path $destPath)) {
                New-Item -ItemType Directory -Path $destPath -Force | Out-Null
            }
        }
        else {
            $destParent = Split-Path -Parent $destPath
            if (-not (Test-Path $destParent)) {
                New-Item -ItemType Directory -Path $destParent -Force | Out-Null
            }
            [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $destPath, $true)
        }
    }
}
finally {
    $zipArchive.Dispose()
}

$localUninstall = Join-Path $PSScriptRoot "uninstall.ps1"
if (Test-Path $localUninstall) {
    Copy-Item -Path $localUninstall -Destination (Join-Path $normalizedInstallDir "uninstall.ps1") -Force
}

$exePath = Join-Path $normalizedInstallDir "HabitDaily.exe"
if (-not (Test-Path $exePath)) {
    throw "Installation incomplete: missing $exePath"
}

$version = "1.0.0"
$pkgJsonPath = Join-Path $normalizedInstallDir "app\package.json"
if (Test-Path $pkgJsonPath) {
    try {
        $pkg = Get-Content -Path $pkgJsonPath -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($pkg.version) {
            $version = [string]$pkg.version
        }
    }
    catch {
    }
}

if (-not $SkipShortcuts) {
    $shell = New-Object -ComObject WScript.Shell

    $desktopDir = [Environment]::GetFolderPath("Desktop")
    if ($desktopDir -and (Test-Path $desktopDir)) {
        $desktopShortcut = $shell.CreateShortcut((Join-Path $desktopDir "Habit Daily.lnk"))
        $desktopShortcut.TargetPath = $exePath
        $desktopShortcut.WorkingDirectory = $normalizedInstallDir
        $desktopShortcut.IconLocation = "$exePath,0"
        $desktopShortcut.Description = "Habit Daily Tracker"
        $desktopShortcut.Save()
    }

    $programsDir = [Environment]::GetFolderPath("Programs")
    if ($programsDir) {
        $startFolder = Join-Path $programsDir "Habit Daily"
        if (-not (Test-Path $startFolder)) {
            New-Item -ItemType Directory -Path $startFolder -Force | Out-Null
        }

        $mainShortcut = $shell.CreateShortcut((Join-Path $startFolder "Habit Daily.lnk"))
        $mainShortcut.TargetPath = $exePath
        $mainShortcut.WorkingDirectory = $normalizedInstallDir
        $mainShortcut.IconLocation = "$exePath,0"
        $mainShortcut.Description = "Habit Daily Tracker"
        $mainShortcut.Save()

        $widgetShortcut = $shell.CreateShortcut((Join-Path $startFolder "Habit Daily Mini-Widget.lnk"))
        $widgetShortcut.TargetPath = $exePath
        $widgetShortcut.Arguments = "--widget"
        $widgetShortcut.WorkingDirectory = $normalizedInstallDir
        $widgetShortcut.IconLocation = "$exePath,0"
        $widgetShortcut.Description = "Habit Daily Mini-Widget (Always on Top)"
        $widgetShortcut.Save()
    }
}

$regPath = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\HabitDaily"
$totalBytes = (Get-ChildItem -Path $normalizedInstallDir -Recurse -File -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum).Sum
$sizeKb = [int][Math]::Max(1, [Math]::Round(($totalBytes / 1KB)))
$installedUninstall = Join-Path $normalizedInstallDir "uninstall.ps1"

try {
    if (-not (Test-Path $regPath)) {
        New-Item -Path $regPath -Force -ErrorAction Stop | Out-Null
    }
    Set-ItemProperty -Path $regPath -Name "DisplayName" -Value "Habit Daily" -Type String -ErrorAction Stop
    Set-ItemProperty -Path $regPath -Name "DisplayVersion" -Value $version -Type String -ErrorAction Stop
    Set-ItemProperty -Path $regPath -Name "Publisher" -Value "Habit Daily Contributors" -Type String -ErrorAction Stop
    Set-ItemProperty -Path $regPath -Name "InstallLocation" -Value $normalizedInstallDir -Type String -ErrorAction Stop
    Set-ItemProperty -Path $regPath -Name "DisplayIcon" -Value $exePath -Type String -ErrorAction Stop
    Set-ItemProperty -Path $regPath -Name "UninstallString" -Value "powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$installedUninstall`"" -Type String -ErrorAction Stop
    Set-ItemProperty -Path $regPath -Name "NoModify" -Value 1 -Type DWord -ErrorAction Stop
    Set-ItemProperty -Path $regPath -Name "NoRepair" -Value 1 -Type DWord -ErrorAction Stop
    Set-ItemProperty -Path $regPath -Name "EstimatedSize" -Value $sizeKb -Type DWord -ErrorAction Stop
}
catch [System.Security.SecurityException], [System.UnauthorizedAccessException] {
    Write-Warning "Skipped HKCU Uninstall registry entry due to restricted permissions: $($_.Exception.Message)"
}

Write-Host "Installed Habit Daily $version to $normalizedInstallDir"
