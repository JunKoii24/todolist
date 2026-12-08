$ErrorActionPreference = "Stop"
$ProgressPreference = 'SilentlyContinue'

$repoRoot = Split-Path -Parent $PSScriptRoot
$distDir = Join-Path $repoRoot "dist"
$portableDir = Join-Path $distDir "HabitDaily-win-x64"
$portableExe = Join-Path $portableDir "HabitDaily.exe"
$zipPath = Join-Path $distDir "HabitDaily-win-x64.zip"
$setupExe = Join-Path $distDir "HabitDaily-Setup.exe"
$shaPath = Join-Path $distDir "SHA256SUMS.txt"
$installScript = Join-Path $PSScriptRoot "install.ps1"
$uninstallScript = Join-Path $PSScriptRoot "uninstall.ps1"

$portableMotionVendor = Join-Path $portableDir "app\public\vendor\motion.min.js"
$portableGsapVendor = Join-Path $portableDir "app\public\vendor\gsap.min.js"
foreach ($req in @($portableExe, $portableMotionVendor, $portableGsapVendor, $zipPath, $setupExe, $shaPath, $installScript, $uninstallScript)) {
    if (-not (Test-Path $req)) {
        throw "Required packaged artifact missing: $req"
    }
}

# Verify SHA256SUMS.txt matches HabitDaily-win-x64.zip and HabitDaily-Setup.exe
$shaMap = @{}
foreach ($line in (Get-Content -Path $shaPath -Encoding UTF8)) {
    $trimmed = $line.Trim()
    if (-not $trimmed) { continue }
    if ($trimmed -match '^([0-9a-fA-F]{64})\s+(.+?)\s*$') {
        $shaMap[$Matches[2].Trim()] = $Matches[1].ToLowerInvariant()
    }
    else {
        throw "Malformed line in SHA256SUMS.txt: $trimmed"
    }
}
foreach ($artifact in @(
    @{ Name = "HabitDaily-win-x64.zip"; Path = $zipPath },
    @{ Name = "HabitDaily-Setup.exe"; Path = $setupExe }
)) {
    if (-not $shaMap.ContainsKey($artifact.Name)) {
        throw "SHA256SUMS.txt missing entry for $($artifact.Name)"
    }
    $actualHash = (Get-FileHash -Path $artifact.Path -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($actualHash -ne $shaMap[$artifact.Name]) {
        throw "SHA256 mismatch for $($artifact.Name): expected $($shaMap[$artifact.Name]), got $actualHash"
    }
}
Write-Host "SHA256SUMS.txt verified 100% for HabitDaily-win-x64.zip and HabitDaily-Setup.exe."

function Get-FreePort {
    $listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, 0)
    $listener.Start()
    $p = $listener.LocalEndpoint.Port
    $listener.Stop()
    return $p
}

function Wait-ForHealth {
    param([int]$Port, [int]$TimeoutSec = 15)
    $url = "http://127.0.0.1:$Port/api/health"
    $deadline = (Get-Date).AddSeconds($TimeoutSec)
    while ((Get-Date) -lt $deadline) {
        try {
            $resp = Invoke-RestMethod -Uri $url -Method Get -TimeoutSec 2
            if ($resp.status -eq "ok") {
                return $resp
            }
        }
        catch {
        }
        Start-Sleep -Milliseconds 250
    }
    throw "Timed out waiting for health endpoint at $url"
}

function Assert-NoOrphanProcesses {
    param(
        [string]$DataDir,
        [int[]]$KnownPids = @()
    )

    foreach ($knownPid in $KnownPids) {
        if ($knownPid -gt 0) {
            $alive = Get-Process -Id $knownPid -ErrorAction SilentlyContinue
            if ($alive) {
                throw "Found orphan process still running: $($alive.ProcessName) (PID $knownPid)"
            }
        }
    }

    $instanceJson = Join-Path $DataDir "instance.json"
    if (Test-Path $instanceJson) {
        throw "Expected instance.json to be removed on clean shutdown: $instanceJson"
    }

    $usedCim = $false
    try {
        $procs = Get-CimInstance Win32_Process -Filter "Name='HabitDaily.exe' OR Name='node.exe'" -ErrorAction Stop
        $usedCim = $true
        $orphans = @()
        foreach ($p in $procs) {
            if ($p.CommandLine -and ($p.CommandLine.IndexOf($DataDir, [System.StringComparison]::OrdinalIgnoreCase) -ge 0)) {
                $orphans += "$($p.Name) (PID $($p.ProcessId))"
            }
        }
        if ($orphans.Count -gt 0) {
            throw "Found orphan processes for $DataDir : $($orphans -join ', ')"
        }
    }
    catch {
        if ($usedCim) {
            throw
        }
    }

    if (-not $usedCim) {
        $procs = Get-Process -Name 'HabitDaily', 'node' -ErrorAction SilentlyContinue
        foreach ($p in $procs) {
            $procPath = $null
            try { $procPath = $p.Path } catch {}
            if (-not $procPath) {
                try { $procPath = $p.MainModule.FileName } catch {}
            }
            if ($procPath -and $procPath.StartsWith($portableDir, [System.StringComparison]::OrdinalIgnoreCase)) {
                throw "Found orphan packaged process still running from $portableDir : $($p.ProcessName) (PID $($p.Id))"
            }
        }
    }
}

$tmpRoot = Join-Path ([System.IO.Path]::GetTempPath()) ("habitdaily-smoke-" + [System.Guid]::NewGuid().ToString("N"))
$tmpDataDir = Join-Path $tmpRoot "data"
$tmpInstallDir = Join-Path $tmpRoot "install"
New-Item -ItemType Directory -Path $tmpDataDir -Force | Out-Null

try {
    # 1. Verify portable HabitDaily.exe lifecycle + SQLite persistence
    $port1 = Get-FreePort
    Write-Host "Launching portable HabitDaily.exe on port $port1..."
    $proc1 = Start-Process -FilePath $portableExe -ArgumentList "--data-dir", $tmpDataDir, "--port", "$port1", "--no-browser" -PassThru

    $health = Wait-ForHealth -Port $port1
    if ($health.version -ne "2.2.1") {
        throw "Expected /api/health version '2.2.1', got '$($health.version)'"
    }
    $nodePid1 = [int]$health.pid
    Write-Host "Health OK: version=$($health.version), pid=$($health.pid), dataDir=$($health.dataDir)"

    $habitPayload = @{
        title = "Smoke Test Hydration"
        quote = "Packaged persistence check"
        icon = "water"
        color = "#0EA5E9"
        scheduleType = "daily"
        targetType = "counter"
        targetCount = 4
        unit = "glasses"
    } | ConvertTo-Json -Compress
    $utf8Bytes = [System.Text.Encoding]::UTF8.GetBytes($habitPayload)

    $created = Invoke-RestMethod -Uri "http://127.0.0.1:$port1/api/habits" -Method Post -Body $utf8Bytes -ContentType "application/json; charset=utf-8"
    if (-not $created.habit -or -not $created.habit.id) {
        throw "Failed to create habit in portable smoke test."
    }
    $createdId = $created.habit.id
    Write-Host "Created habit id=$createdId"

    $timedPayload = @{
        title = "Smoke Test Focus Timer"
        quote = "Timer persistence check"
        icon = "clock"
        color = "#8B5CF6"
        scheduleType = "daily"
        targetType = "check"
        targetCount = 1
        timerSeconds = 45
    } | ConvertTo-Json -Compress
    $timedBytes = [System.Text.Encoding]::UTF8.GetBytes($timedPayload)

    $createdTimed = Invoke-RestMethod -Uri "http://127.0.0.1:$port1/api/habits" -Method Post -Body $timedBytes -ContentType "application/json; charset=utf-8"
    if (-not $createdTimed.habit -or -not $createdTimed.habit.id -or ([int]$createdTimed.habit.timerSeconds -ne 45)) {
        throw "Failed to create timed habit (timerSeconds=45) in portable smoke test."
    }
    $createdTimedId = $createdTimed.habit.id
    Write-Host "Created timed habit id=$createdTimedId (timerSeconds=$($createdTimed.habit.timerSeconds))"

    Write-Host "Closing portable instance 1 via --quit..."
    $quit1 = Start-Process -FilePath $portableExe -ArgumentList "--quit", "--data-dir", $tmpDataDir -Wait -PassThru
    if ($quit1.ExitCode -ne 0) {
        throw "--quit exited with code $($quit1.ExitCode)"
    }
    if (-not $proc1.HasExited) {
        $null = $proc1.WaitForExit(5000)
    }
    if (-not $proc1.HasExited) {
        throw "Portable instance 1 did not exit cleanly on --quit"
    }
    Start-Sleep -Milliseconds 300
    Assert-NoOrphanProcesses -DataDir $tmpDataDir -KnownPids @($proc1.Id, $nodePid1)

    # Relaunch and verify SQLite persistence
    $port2 = Get-FreePort
    Write-Host "Relaunching portable HabitDaily.exe on port $port2 to verify persistence..."
    $proc2 = Start-Process -FilePath $portableExe -ArgumentList "--data-dir", $tmpDataDir, "--port", "$port2", "--no-browser" -PassThru
    $health2 = Wait-ForHealth -Port $port2
    if ($health2.version -ne "2.2.1") {
        throw "Expected /api/health version '2.2.1' after relaunch, got '$($health2.version)'"
    }
    $nodePid2 = [int]$health2.pid

    $listResp = Invoke-RestMethod -Uri "http://127.0.0.1:$port2/api/habits" -Method Get
    $found = $listResp.habits | Where-Object { $_.id -eq $createdId -and $_.title -eq "Smoke Test Hydration" }
    if (-not $found) {
        throw "Persistence check failed: habit $createdId not found after relaunch!"
    }
    $foundTimed = $listResp.habits | Where-Object { $_.id -eq $createdTimedId -and $_.title -eq "Smoke Test Focus Timer" -and ([int]$_.timerSeconds -eq 45) }
    if (-not $foundTimed) {
        throw "Persistence check failed: timed habit $createdTimedId (timerSeconds=45) not found after relaunch!"
    }
    Write-Host "Persistence verified across relaunch (including timerSeconds=45)."

    Write-Host "Closing portable instance 2 via --quit..."
    $quit2 = Start-Process -FilePath $portableExe -ArgumentList "--quit", "--data-dir", $tmpDataDir -Wait -PassThru
    if ($quit2.ExitCode -ne 0) {
        throw "--quit (relaunch) exited with code $($quit2.ExitCode)"
    }
    if (-not $proc2.HasExited) {
        $null = $proc2.WaitForExit(5000)
    }
    Start-Sleep -Milliseconds 300
    Assert-NoOrphanProcesses -DataDir $tmpDataDir -KnownPids @($proc2.Id, $nodePid2)
    Write-Host "Zero orphan processes confirmed."

    # 2. Verify Setup.exe PE header and install/uninstall scripts
    $setupInfo = Get-Item $setupExe
    if ($setupInfo.Length -le 0) {
        throw "HabitDaily-Setup.exe is empty."
    }
    $fs = [System.IO.File]::OpenRead($setupExe)
    try {
        $b0 = $fs.ReadByte()
        $b1 = $fs.ReadByte()
        if ($b0 -ne 0x4D -or $b1 -ne 0x5A) {
            throw "HabitDaily-Setup.exe does not have a valid PE MZ header."
        }
    }
    finally {
        $fs.Dispose()
    }
    Write-Host "HabitDaily-Setup.exe PE MZ header verified ($($setupInfo.Length) bytes)."

    Write-Host "Testing install.ps1 into $tmpInstallDir (-SkipShortcuts)..."
    & powershell -NoProfile -ExecutionPolicy Bypass -File $installScript -InstallDir $tmpInstallDir -ZipPath $zipPath -SkipShortcuts
    if ($LASTEXITCODE -ne 0) {
        throw "install.ps1 failed with exit code $LASTEXITCODE"
    }
    foreach ($installedFile in @(
        (Join-Path $tmpInstallDir "HabitDaily.exe"),
        (Join-Path $tmpInstallDir "runtime\node\node.exe"),
        (Join-Path $tmpInstallDir "app\src\server.mjs"),
        (Join-Path $tmpInstallDir "app\public\vendor\gsap.min.js"),
        (Join-Path $tmpInstallDir "app\public\vendor\motion.min.js"),
        (Join-Path $tmpInstallDir "app\public\vendor\motion-engine.js"),
        (Join-Path $tmpInstallDir "app\public\js\mascots.js"),
        (Join-Path $tmpInstallDir "app\public\js\timer.js"),
        (Join-Path $tmpInstallDir "app\public\js\animations.js"),
        (Join-Path $tmpInstallDir "uninstall.ps1")
    )) {
        if (-not (Test-Path $installedFile)) {
            throw "Installed file missing: $installedFile"
        }
    }

    $canWriteRegistry = $false
    try {
        $regProbe = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey("Software\Microsoft\Windows\CurrentVersion\Uninstall", $true)
        if ($regProbe) {
            $canWriteRegistry = $true
            $regProbe.Dispose()
        }
    }
    catch {
        $canWriteRegistry = $false
    }

    $regPath = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\HabitDaily"
    if ($canWriteRegistry) {
        if (-not (Test-Path $regPath)) {
            throw "Uninstall registry entry missing after install.ps1"
        }
    }
    else {
        Write-Host "HKCU Uninstall registry assertion skipped (sandbox denies registry writes)."
    }

    Write-Host "Testing uninstall.ps1 from $tmpInstallDir (-SkipShortcuts)..."
    & powershell -NoProfile -ExecutionPolicy Bypass -File $uninstallScript -InstallDir $tmpInstallDir -SkipShortcuts
    if ($LASTEXITCODE -ne 0) {
        throw "uninstall.ps1 failed with exit code $LASTEXITCODE"
    }
    if (Test-Path $tmpInstallDir) {
        throw "Install directory still exists after uninstall.ps1: $tmpInstallDir"
    }
    if ($canWriteRegistry -and (Test-Path $regPath)) {
        throw "Uninstall registry entry still exists after uninstall.ps1"
    }
    Write-Host "install.ps1 and uninstall.ps1 verified cleanly."
}
finally {
    try { Start-Process -FilePath $portableExe -ArgumentList "--quit", "--data-dir", $tmpDataDir -Wait -ErrorAction SilentlyContinue } catch {}
    $cleanedViaCim = $false
    try {
        $leftovers = Get-CimInstance Win32_Process -Filter "Name='HabitDaily.exe' OR Name='node.exe'" -ErrorAction Stop
        $cleanedViaCim = $true
        foreach ($p in $leftovers) {
            if ($p.CommandLine -and ($p.CommandLine.IndexOf($tmpRoot, [System.StringComparison]::OrdinalIgnoreCase) -ge 0)) {
                try { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue } catch {}
            }
        }
    }
    catch {
    }
    if (-not $cleanedViaCim) {
        $leftovers = Get-Process -Name 'HabitDaily', 'node' -ErrorAction SilentlyContinue
        foreach ($p in $leftovers) {
            $procPath = $null
            try { $procPath = $p.Path } catch {}
            if (-not $procPath) {
                try { $procPath = $p.MainModule.FileName } catch {}
            }
            if ($procPath -and ($procPath.StartsWith($portableDir, [System.StringComparison]::OrdinalIgnoreCase) -or $procPath.StartsWith($tmpRoot, [System.StringComparison]::OrdinalIgnoreCase))) {
                try { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue } catch {}
            }
        }
    }
    if (Test-Path $tmpRoot) {
        Remove-Item -Path $tmpRoot -Recurse -Force -ErrorAction SilentlyContinue
    }
}

Write-Host "All packaged smoke tests PASSED."
