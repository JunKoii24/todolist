param(
    [switch]$ForceIcon
)

$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$iconScript = Join-Path $PSScriptRoot "generate-icon.ps1"
$iconPath = Join-Path $repoRoot "native\HabitDaily.ico"
$sourcePath = Join-Path $repoRoot "native\HabitDailyLauncher.cs"
$buildDir = Join-Path $repoRoot "build"
$outExe = Join-Path $buildDir "HabitDaily.exe"

if ($ForceIcon -or -not (Test-Path $iconPath)) {
    & powershell -NoProfile -ExecutionPolicy Bypass -File $iconScript -OutputPath $iconPath
    if ($LASTEXITCODE -ne 0) {
        throw "Icon generation failed with exit code $LASTEXITCODE"
    }
}

if (-not (Test-Path $buildDir)) {
    New-Item -ItemType Directory -Path $buildDir -Force | Out-Null
}

$cscPath = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $cscPath)) {
    $cscCmd = Get-Command csc.exe -ErrorAction SilentlyContinue
    if ($cscCmd) {
        $cscPath = $cscCmd.Source
    } else {
        throw "Could not find .NET Framework 4.x csc.exe at $cscPath"
    }
}

Push-Location $repoRoot
try {
    & $cscPath `
        /nologo `
        /target:winexe `
        /optimize+ `
        /warnaserror `
        "/win32icon:native\HabitDaily.ico" `
        "/out:build\HabitDaily.exe" `
        /r:System.Windows.Forms.dll `
        /r:System.Drawing.dll `
        /r:System.Web.Extensions.dll `
        /r:System.Net.Http.dll `
        "native\HabitDailyLauncher.cs"

    if ($LASTEXITCODE -ne 0) {
        throw "csc.exe compilation failed with exit code $LASTEXITCODE"
    }
}
finally {
    Pop-Location
}

if (-not (Test-Path $outExe) -or ((Get-Item $outExe).Length -le 0)) {
    throw "Expected compiled executable not found or empty: $outExe"
}

Write-Host "Built native launcher: $outExe"
