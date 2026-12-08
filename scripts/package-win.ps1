$ErrorActionPreference = "Stop"
$ProgressPreference = 'SilentlyContinue'

$repoRoot = Split-Path -Parent $PSScriptRoot
$buildScript = Join-Path $PSScriptRoot "build-native.ps1"

Write-Host "Running build-native.ps1..."
& powershell -NoProfile -ExecutionPolicy Bypass -File $buildScript
if ($LASTEXITCODE -ne 0) {
    throw "build-native.ps1 failed with exit code $LASTEXITCODE"
}

$exePath = Join-Path $repoRoot "build\HabitDaily.exe"
$pkgJsonPath = Join-Path $repoRoot "package.json"
$srcDir = Join-Path $repoRoot "src"
$publicDir = Join-Path $repoRoot "public"
$motionVendorPath = Join-Path $publicDir "vendor\motion.min.js"
$gsapVendorPath = Join-Path $publicDir "vendor\gsap.min.js"
$installScript = Join-Path $PSScriptRoot "install.ps1"
$uninstallScript = Join-Path $PSScriptRoot "uninstall.ps1"

foreach ($required in @($exePath, $pkgJsonPath, $srcDir, $publicDir, $motionVendorPath, $gsapVendorPath, $installScript, $uninstallScript)) {
    if (-not (Test-Path $required)) {
        throw "Required packaging input missing: $required"
    }
}

$nodeCmd = Get-Command node.exe -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
    $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
}
if (-not $nodeCmd -or -not (Test-Path $nodeCmd.Source)) {
    throw "Could not locate node.exe to bundle into portable runtime."
}
$nodeExePath = $nodeCmd.Source

$distDir = Join-Path $repoRoot "dist"
$portableDir = Join-Path $distDir "HabitDaily-win-x64"
$zipPath = Join-Path $distDir "HabitDaily-win-x64.zip"
$setupExePath = Join-Path $distDir "HabitDaily-Setup.exe"
$shaPath = Join-Path $distDir "SHA256SUMS.txt"

if (Test-Path $portableDir) {
    Remove-Item -Path $portableDir -Recurse -Force
}
if (Test-Path $zipPath) {
    Remove-Item -Path $zipPath -Force
}
if (Test-Path $setupExePath) {
    Remove-Item -Path $setupExePath -Force
}

New-Item -ItemType Directory -Path $distDir -Force | Out-Null
New-Item -ItemType Directory -Path $portableDir -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $portableDir "runtime\node") -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $portableDir "app") -Force | Out-Null

Copy-Item -Path $exePath -Destination (Join-Path $portableDir "HabitDaily.exe") -Force
Copy-Item -Path $nodeExePath -Destination (Join-Path $portableDir "runtime\node\node.exe") -Force
Copy-Item -Path $pkgJsonPath -Destination (Join-Path $portableDir "app\package.json") -Force
Copy-Item -Path $srcDir -Destination (Join-Path $portableDir "app\src") -Recurse -Force
Copy-Item -Path $publicDir -Destination (Join-Path $portableDir "app\public") -Recurse -Force
foreach ($vendorFile in @("app\public\vendor\motion.min.js", "app\public\vendor\gsap.min.js")) {
    if (-not (Test-Path (Join-Path $portableDir $vendorFile))) {
        throw "Packaged offline vendor missing: $vendorFile"
    }
}

$readmeText = @"
Habit Daily v2.2 for Windows (Portable x64)
===========================================

What's New in v2.2:
- Tactile Neumorphic Soft-Stone (Light) & Architectural Slate-Mist (Dark) UI with Warm Solar Amber & Fresh Emerald accents.
- Offline GSAP v3 timelines + Motion v12 spring physics (public/vendor/gsap.min.js & motion.min.js) with zero external network requests.
- Left-to-right 60fps Warm Amber -> Fresh Emerald Liquid Fill countdown timer with automatic SQLite completion and cross-window sync.
- Live Mini-Widget (Always on Top) & native Windows reminder popups.

Quick Start:
- Double-click HabitDaily.exe to launch Habit Daily.
- Use the system tray icon to open the main app, open the Always-on-Top Mini-Widget,
  pause/resume today's reminders, or exit cleanly.

CLI Flags:
- --widget           Open directly in Mini-Widget mode
- --minimized        Start minimized in the system tray
- --data-dir <path>  Override data directory (default: %APPDATA%\HabitDaily)
- --port <number>    Bind local server to a specific loopback port
- --no-browser       Start backend + tray without opening a browser window
- --quit             Gracefully stop the running instance for the given --data-dir

Data Storage:
Your SQLite database and settings are stored locally in %APPDATA%\HabitDaily\habitdaily.db.
"@
[System.IO.File]::WriteAllText((Join-Path $portableDir "README.txt"), $readmeText, (New-Object System.Text.UTF8Encoding($false)))

Write-Host "Creating portable zip: $zipPath"
Add-Type -AssemblyName System.IO.Compression.FileSystem
if (Test-Path $zipPath) {
    Remove-Item -Path $zipPath -Force
}
[System.IO.Compression.ZipFile]::CreateFromDirectory($portableDir, $zipPath, [System.IO.Compression.CompressionLevel]::Optimal, $false)
if (-not (Test-Path $zipPath) -or ((Get-Item $zipPath).Length -le 0)) {
    throw "Failed to create portable zip archive: $zipPath"
}

$stagingDir = Join-Path ([System.IO.Path]::GetTempPath()) ("habitdaily-iexpress-" + [System.Guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $stagingDir -Force | Out-Null
try {
    Copy-Item -Path $installScript -Destination (Join-Path $stagingDir "install.ps1") -Force
    Copy-Item -Path $uninstallScript -Destination (Join-Path $stagingDir "uninstall.ps1") -Force
    Copy-Item -Path $zipPath -Destination (Join-Path $stagingDir "HabitDaily-win-x64.zip") -Force

    $installCmdContent = "@echo off`r`nsetlocal`r`npowershell.exe -NoProfile -ExecutionPolicy Bypass -File `"%~dp0install.ps1`"`r`nexit /b %ERRORLEVEL%`r`n"
    [System.IO.File]::WriteAllText((Join-Path $stagingDir "install.cmd"), $installCmdContent, [System.Text.Encoding]::ASCII)

    $sedPath = Join-Path $stagingDir "HabitDailySetup.sed"
    $sedContent = @"
[Version]
Class=IEXPRESS
SEDVersion=3
[Options]
PackagePurpose=InstallApp
ShowInstallProgramWindow=0
HideExtractAnimation=1
UseLongFileName=1
InsideCompressed=0
CAB_FixedSize=0
CAB_ResvCodeSigning=0
RebootMode=N
InstallPrompt=%InstallPrompt%
DisplayLicense=%DisplayLicense%
FinishMessage=%FinishMessage%
TargetName=%TargetName%
FriendlyName=%FriendlyName%
AppLaunched=%AppLaunched%
PostInstallCmd=%PostInstallCmd%
AdminQuietInstCmd=%AdminQuietInstCmd%
UserQuietInstCmd=%UserQuietInstCmd%
SourceFiles=SourceFiles
[Strings]
InstallPrompt=
DisplayLicense=
FinishMessage=
TargetName=$setupExePath
FriendlyName=Habit Daily Setup
AppLaunched=cmd.exe /c install.cmd
PostInstallCmd=<None>
AdminQuietInstCmd=
UserQuietInstCmd=
FILE0="install.cmd"
FILE1="install.ps1"
FILE2="uninstall.ps1"
FILE3="HabitDaily-win-x64.zip"
[SourceFiles]
SourceFiles0=$stagingDir
[SourceFiles0]
%FILE0%=
%FILE1%=
%FILE2%=
%FILE3%=
"@
    [System.IO.File]::WriteAllText($sedPath, $sedContent, [System.Text.Encoding]::ASCII)

    Write-Host "Building IExpress setup executable: $setupExePath"
    $proc = Start-Process -FilePath "iexpress.exe" -ArgumentList "/N", "/Q", $sedPath -Wait -PassThru
    if ($proc.ExitCode -ne 0) {
        throw "iexpress.exe exited with code $($proc.ExitCode)"
    }
}
finally {
    if (Test-Path $stagingDir) {
        Remove-Item -Path $stagingDir -Recurse -Force -ErrorAction SilentlyContinue
    }
}

if (-not (Test-Path $setupExePath) -or ((Get-Item $setupExePath).Length -le 0)) {
    throw "Setup executable missing or empty: $setupExePath"
}

$zipHash = (Get-FileHash -Path $zipPath -Algorithm SHA256).Hash.ToLowerInvariant()
$setupHash = (Get-FileHash -Path $setupExePath -Algorithm SHA256).Hash.ToLowerInvariant()
$sumsContent = "$zipHash  HabitDaily-win-x64.zip`r`n$setupHash  HabitDaily-Setup.exe`r`n"
[System.IO.File]::WriteAllText($shaPath, $sumsContent, (New-Object System.Text.UTF8Encoding($false)))

Write-Host "Packaging complete:"
Write-Host "  Portable dir : $portableDir"
Write-Host "  Portable zip : $zipPath"
Write-Host "  Installer    : $setupExePath ($((Get-Item $setupExePath).Length) bytes)"
Write-Host "  Checksums    : $shaPath"
