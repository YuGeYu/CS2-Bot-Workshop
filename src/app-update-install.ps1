$ErrorActionPreference = 'Stop'
$job = $env:RAIN_ALLEY_UPDATE_JOB | ConvertFrom-Json
Remove-Item Env:RAIN_ALLEY_UPDATE_JOB -ErrorAction SilentlyContinue
$backup = $job.stage + '-previous'
$failure = Join-Path $job.workspace 'install-failed.txt'
$ready = Join-Path $job.workspace ('started-' + $job.startToken)
$stageMoved = $false
$oldMoved = $false
$parentExited = $false
$newProcess = $null
$launchOptions = @{}
if ($job.profile) {
  $launchOptions.ArgumentList = '--user-data-dir="' + $job.profile + '"'
}

function Move-InstallDirectory([string]$From, [string]$To) {
  for ($i = 0; $i -lt 16; $i++) {
    try { [IO.Directory]::Move($From, $To); return }
    catch { if ($i -eq 15) { throw }; Start-Sleep -Milliseconds 350 }
  }
}
try {
  [IO.File]::WriteAllText((Join-Path $job.workspace ('waiting-' + $job.startToken)), 'ok')
  $parent = Get-Process -Id $job.parentPid -ErrorAction SilentlyContinue
  if ($parent -and -not $parent.WaitForExit(45000)) { throw 'The previous process did not exit.' }
  $parentExited = $true
  $algorithm = [Security.Cryptography.SHA256]::Create()
  $stream = [IO.File]::OpenRead($job.file)
  try { $hash = [BitConverter]::ToString($algorithm.ComputeHash($stream)).Replace('-', '') }
  finally { $stream.Dispose(); $algorithm.Dispose() }
  if ($hash -ine $job.sha256) { throw 'Installer hash mismatch.' }
  $setup = Start-Process -WindowStyle Hidden -FilePath $job.file -ArgumentList ('/S /RAINUPDATE /D=' + $job.stage) -WorkingDirectory $job.workspace -Wait -PassThru -ErrorAction Stop
  if ($setup.ExitCode -ne 0) { throw ('Installer exit code: ' + $setup.ExitCode) }
  $stamp = Join-Path $job.stage $job.marker
  $appName = Split-Path -Leaf $job.executable
  $target = $job.version -replace '-[^\x00-\x7F]+([0-9]+)$','-ea.$1'
  $actual = (Get-Content -LiteralPath $stamp -Raw).Trim()
  # Older, hash-verified early installers wrote only the numeric base.
  if ($target.Contains('-ea.') -and $actual -eq $target.Split('-')[0]) {
    [IO.File]::WriteAllText($stamp,$target)
    $actual = $target
  }
  if ($actual -ne $target -or
    -not (Test-Path -LiteralPath (Join-Path $job.stage $appName) -PathType Leaf) -or
    -not (Test-Path -LiteralPath (Join-Path $job.stage 'Uninstall.exe') -PathType Leaf) -or
    -not (Test-Path -LiteralPath (Join-Path $job.stage 'resources\app.asar') -PathType Leaf)) { throw 'Installer output does not match the release.' }
  Set-Location -LiteralPath $job.workspace
  Move-InstallDirectory $job.installed $backup
  $oldMoved = $true
  Move-InstallDirectory $job.stage $job.installed
  $stageMoved = $true
  $env:RAIN_ALLEY_UPDATE_READY = $job.startToken
  try { $newProcess = Start-Process @launchOptions -FilePath $job.executable -WorkingDirectory $job.installed -PassThru -ErrorAction Stop }
  finally { Remove-Item Env:RAIN_ALLEY_UPDATE_READY -ErrorAction SilentlyContinue }
  $deadline = [DateTime]::UtcNow.AddSeconds(60)
  while (-not (Test-Path -LiteralPath $ready)) {
    if ($newProcess.HasExited -or [DateTime]::UtcNow -ge $deadline) { throw 'The new application did not open.' }
    Start-Sleep -Milliseconds 300
  }
  # Keep a recoverable copy, including files the player added to the old directory.
  $previous = $job.installed + '.update-previous-' + $job.startToken.Substring(0,8)
  Move-Item -LiteralPath $backup -Destination $previous -ErrorAction SilentlyContinue
  try {
    $uninstallKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\RainAlleyLetters'
    if ((Get-ItemProperty -LiteralPath $uninstallKey -Name InstallLocation).InstallLocation -eq $job.installed) {
      Set-ItemProperty -LiteralPath $uninstallKey -Name DisplayVersion -Value $job.version
    }
  } catch {}
  Remove-Item -LiteralPath $job.file, $failure -Force -ErrorAction SilentlyContinue
} catch {
  $reason = $_.Exception.Message
  if ($oldMoved) {
    if ($newProcess -and -not $newProcess.HasExited) { try { $newProcess.Kill(); [void]$newProcess.WaitForExit(5000) } catch {} }
    try {
      if ($stageMoved) { Move-InstallDirectory $job.installed $job.stage }
      Move-InstallDirectory $backup $job.installed
    } catch { $reason = 'Rollback copy: ' + $backup + '; ' + $reason }
  }
  [IO.File]::WriteAllText($failure, $reason)
  if ($parentExited -and (Test-Path -LiteralPath $job.executable)) {
    try { Start-Process @launchOptions -FilePath $job.executable -WorkingDirectory $job.installed -ErrorAction Stop } catch {}
  }
} finally {
  Remove-Item -LiteralPath $ready -Force -ErrorAction SilentlyContinue
  if (Test-Path -LiteralPath $job.stage) { Remove-Item -LiteralPath $job.stage -Recurse -Force -ErrorAction SilentlyContinue }
}


