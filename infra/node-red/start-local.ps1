$ErrorActionPreference = "Stop"

$userFolder = Join-Path $PSScriptRoot ".local-user"
$logFolder = Join-Path $PSScriptRoot "logs"
$tempFolder = Join-Path $PSScriptRoot "..\..\.cache\node-red-temp"
$flowTemplate = Join-Path $PSScriptRoot "flows\p07-supabase-queue-worker.json"
$workerEnvTemplate = Join-Path $PSScriptRoot ".env.example"
$flowFile = Join-Path $userFolder "flows.json"
$adminEnvFile = Join-Path $userFolder "admin.env"
$workerEnvFile = Join-Path $userFolder "worker.env"
$stdoutLog = Join-Path $logFolder "node-red.stdout.log"
$stderrLog = Join-Path $logFolder "node-red.stderr.log"

New-Item -ItemType Directory -Force -Path $userFolder, $logFolder, $tempFolder | Out-Null

function New-RandomSecret([int]$length = 48) {
  $bytes = [byte[]]::new($length)
  $random = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try {
    $random.GetBytes($bytes)
  } finally {
    $random.Dispose()
  }
  return [Convert]::ToBase64String($bytes).TrimEnd("=").Replace("+", "-").Replace("/", "_")
}

if (-not (Test-Path -LiteralPath $adminEnvFile)) {
  $adminUser = "admin"
  $adminPassword = New-RandomSecret 32
  $credentialSecret = New-RandomSecret 48
  $adminLines = @(
    "NODE_RED_ADMIN_USER=$adminUser",
    "NODE_RED_ADMIN_PASSWORD=$adminPassword",
    "NODE_RED_CREDENTIAL_SECRET=$credentialSecret"
  )
  [System.IO.File]::WriteAllLines($adminEnvFile, $adminLines, [System.Text.UTF8Encoding]::new($false))
}

function Import-LocalEnv([string]$path) {
  if (-not (Test-Path -LiteralPath $path)) { return }
  foreach ($line in Get-Content -LiteralPath $path) {
    if ($line -match '^\s*(#|$)') { continue }
    if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$') {
      [Environment]::SetEnvironmentVariable($Matches[1], $Matches[2], "Process")
    }
  }
}

Import-LocalEnv $adminEnvFile
Import-LocalEnv $workerEnvFile

$env:TEMP = $tempFolder
$env:TMP = $tempFolder
$env:NODE_RED_USER_DIR = $userFolder
$env:NODE_RED_FLOW_FILE = $flowFile

if (-not (Test-Path -LiteralPath $flowFile)) {
  if (-not (Test-Path -LiteralPath $flowTemplate)) { throw "Missing Node-RED flow template: $flowTemplate" }
  Copy-Item -LiteralPath $flowTemplate -Destination $flowFile
}
if (-not (Test-Path -LiteralPath $workerEnvFile)) {
  if (-not (Test-Path -LiteralPath $workerEnvTemplate)) { throw "Missing worker environment template: $workerEnvTemplate" }
  Copy-Item -LiteralPath $workerEnvTemplate -Destination $workerEnvFile
}

$listener = Get-NetTCPConnection -State Listen -LocalPort 1880 -ErrorAction SilentlyContinue
if ($listener) {
  throw "Port 1880 is already in use. Inspect the existing process before starting Node-RED."
}

$nodePath = (Get-Command node).Source
$entrypoint = Join-Path $PSScriptRoot "node_modules\node-red\red.js"
$settings = Join-Path $PSScriptRoot "settings.js"
$process = Start-Process -FilePath $nodePath `
  -ArgumentList @($entrypoint, "--userDir", $userFolder, "--settings", $settings, "--port", "1880") `
  -WorkingDirectory $PSScriptRoot `
  -WindowStyle Hidden `
  -PassThru `
  -RedirectStandardOutput $stdoutLog `
  -RedirectStandardError $stderrLog

$ready = $false
for ($attempt = 0; $attempt -lt 180; $attempt++) {
  Start-Sleep -Milliseconds 500
  if ($process.HasExited) { throw "Node-RED exited during startup; inspect $stderrLog" }
  $listener = Get-NetTCPConnection -State Listen -LocalPort 1880 -ErrorAction SilentlyContinue |
    Where-Object { $_.OwningProcess -eq $process.Id }
  if ($listener) {
    if (@($listener | Where-Object { $_.LocalAddress -ne "127.0.0.1" }).Count -gt 0) {
      Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
      throw "Node-RED opened a listener outside 127.0.0.1; the process was stopped."
    }
    $ready = $true
    break
  }
}
if (-not $ready) {
  Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
  throw "Node-RED did not open 127.0.0.1:1880 within 90 seconds; inspect $stderrLog"
}

Write-Output "Node-RED started on http://127.0.0.1:1880 (PID $($process.Id))."
Write-Output "Admin credentials are stored in $adminEnvFile; read them locally when signing in."
Write-Output "Add hosted queue credentials to $workerEnvFile. Never put the Supabase service-role key on this host."
