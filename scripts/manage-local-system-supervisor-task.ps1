param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('preflight', 'install', 'uninstall', 'status', 'restart')]
  [string] $Mode
)

$ErrorActionPreference = 'Stop'
$taskName = 'GFWebAppLocalSystem'
$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$dataRoot = [IO.Path]::GetFullPath((Join-Path $workspace '.local-data'))
$legacyDatabase = [IO.Path]::GetFullPath((Join-Path $dataRoot 'local_secretary.db'))
$envFile = Join-Path $workspace 'apps\api\.env'

function Get-TaskIfPresent {
  try {
    return Get-ScheduledTask -TaskName $taskName -ErrorAction Stop
  } catch {
    return $null
  }
}

function Get-AccountSid([string] $AccountName) {
  try {
    return ([Security.Principal.NTAccount]::new($AccountName)).Translate(
      [Security.Principal.SecurityIdentifier]
    ).Value
  } catch {
    return $AccountName.ToUpperInvariant()
  }
}

function Test-ExpectedSupervisorTask($Task, [string] $NodePath, [string] $ExpectedPrincipal) {
  if ($null -eq $Task) { return $false }
  $actions = @($Task.Actions)
  $expectedArguments = '--env-file-if-exists=apps/api/.env scripts/local-system-supervisor.mjs start'
  if ($actions.Count -ne 1) { return $false }
  try {
    $taskExecutable = [IO.Path]::GetFullPath($actions[0].Execute)
    $expectedExecutable = [IO.Path]::GetFullPath($NodePath)
    $taskWorkspace = [IO.Path]::GetFullPath($actions[0].WorkingDirectory)
  } catch {
    return $false
  }
  return (
    [string]::Equals($taskExecutable, $expectedExecutable, [StringComparison]::OrdinalIgnoreCase) -and
    [string]::Equals($actions[0].Arguments, $expectedArguments, [StringComparison]::Ordinal) -and
    [string]::Equals($taskWorkspace, $workspace, [StringComparison]::OrdinalIgnoreCase) -and
    [string]::Equals(
      (Get-AccountSid $Task.Principal.UserId),
      (Get-AccountSid $ExpectedPrincipal),
      [StringComparison]::OrdinalIgnoreCase
    )
  )
}

function Get-PrivateRuntimeValues {
  if (-not (Test-Path -LiteralPath $envFile -PathType Leaf)) {
    throw 'The protected apps/api/.env runtime file is missing.'
  }
  $values = @{}
  foreach ($line in [IO.File]::ReadLines($envFile)) {
    if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$') {
      $name = $Matches[1]
      $value = $Matches[2].Trim()
      if ($value.Length -ge 2 -and
          (($value[0] -eq '"' -and $value[$value.Length - 1] -eq '"') -or
           ($value[0] -eq "'" -and $value[$value.Length - 1] -eq "'"))) {
        $value = $value.Substring(1, $value.Length - 2)
      }
      $values[$name] = $value
    }
  }
  return $values
}

function Resolve-PrivateDataFile(
  [string] $Value,
  [string] $SettingName,
  [switch] $AbsoluteRequired
) {
  if ([string]::IsNullOrWhiteSpace($Value)) {
    throw "Set $SettingName to an explicit D: file path before installing auto-start."
  }
  if ($AbsoluteRequired -and -not [IO.Path]::IsPathRooted($Value)) {
    throw "$SettingName must be an absolute D: file path."
  }
  $pathValue = if ([IO.Path]::IsPathRooted($Value)) { $Value } else { Join-Path $workspace $Value }
  $fullPath = [IO.Path]::GetFullPath($pathValue)
  $dataPrefix = $dataRoot.TrimEnd('\') + '\'
  if (-not $fullPath.StartsWith($dataPrefix, [StringComparison]::OrdinalIgnoreCase) -or
      -not $fullPath.StartsWith('D:\', [StringComparison]::OrdinalIgnoreCase)) {
    throw "$SettingName must stay inside the protected D: .local-data directory."
  }
  if ($fullPath -eq $legacyDatabase) {
    throw 'The legacy plaintext database cannot be used by the supervisor task.'
  }
  if (-not (Test-Path -LiteralPath $fullPath -PathType Leaf)) {
    throw "$SettingName must refer to an existing imported/encrypted file."
  }
  $item = Get-Item -LiteralPath $fullPath -Force
  if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
    throw "$SettingName cannot refer to a reparse point."
  }
  return $fullPath
}

function Assert-StartupPreflight {
  if ($workspace -notlike 'D:\*' -or
      -not (Test-Path -LiteralPath $dataRoot -PathType Container)) {
    throw 'The System workspace and protected data directory must be present on D:.'
  }
  if ([IO.Path]::GetFullPath($envFile) -notlike ($workspace.TrimEnd('\') + '\*')) {
    throw 'The runtime environment file escaped the D: workspace.'
  }

  $values = Get-PrivateRuntimeValues
  $databasePath = Resolve-PrivateDataFile $values['SYSTEM_SUPERVISOR_DB_PATH'] 'SYSTEM_SUPERVISOR_DB_PATH' -AbsoluteRequired
  $keyPath = Resolve-PrivateDataFile $values['LOCAL_DB_KEY_PATH'] 'LOCAL_DB_KEY_PATH'

  $gatewayToken = $values['SYSTEM_SUPERVISOR_GATEWAY_TOKEN']
  if ([string]::IsNullOrWhiteSpace($gatewayToken) -or
      [Text.Encoding]::UTF8.GetByteCount($gatewayToken) -lt 32) {
    throw 'Set SYSTEM_SUPERVISOR_GATEWAY_TOKEN to a high-entropy value of at least 32 bytes.'
  }
  $systemToken = $values['SYSTEM_SUPERVISOR_SYSTEM_TOKEN']
  if (-not [string]::IsNullOrWhiteSpace($systemToken) -and
      [Text.Encoding]::UTF8.GetByteCount($systemToken) -lt 32) {
    throw 'SYSTEM_SUPERVISOR_SYSTEM_TOKEN must contain at least 32 bytes when supplied.'
  }

  $databaseStream = [IO.FileStream]::new(
    $databasePath,
    [IO.FileMode]::Open,
    [IO.FileAccess]::Read,
    [IO.FileShare]::ReadWrite
  )
  try {
    if ($databaseStream.Length -lt 16) {
      throw 'The configured encrypted database file is incomplete.'
    }
    $header = New-Object byte[] 16
    $read = $databaseStream.Read($header, 0, $header.Length)
    if ($read -ne $header.Length -or
        [Text.Encoding]::ASCII.GetString($header) -eq "SQLite format 3`0") {
      throw 'The configured database is incomplete or plaintext; use the protected encrypted R2 import path.'
    }
  } finally {
    $databaseStream.Dispose()
  }

  $keyEnvelope = [IO.File]::ReadAllText($keyPath).Trim()
  if (-not $keyEnvelope.StartsWith('GF-LOCAL-DB-KEY-V1:', [StringComparison]::Ordinal)) {
    throw 'LOCAL_DB_KEY_PATH is not a supported DPAPI key file.'
  }

  foreach ($requiredPath in @(
      (Join-Path $workspace 'apps\api\dist\main.js'),
      (Join-Path $workspace 'infra\home-ai-gateway\src\server.mjs')
    )) {
    if (-not (Test-Path -LiteralPath $requiredPath -PathType Leaf)) {
      throw 'Production API and Node Gateway builds must exist before auto-start is installed.'
    }
  }

  $nodeCommand = Get-Command node.exe -ErrorAction Stop
  $nodePath = (& $nodeCommand.Source -p 'process.execPath').Trim()
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $nodePath -PathType Leaf)) {
    throw 'The current Node.js runtime could not be resolved for the scheduled task.'
  }

  & (Join-Path $PSScriptRoot 'local-secrets-acl.ps1') -Mode verify | Out-Null
  if ($LASTEXITCODE -ne 0) {
    throw 'The runtime environment file ACL is not restricted.'
  }
  & (Join-Path $PSScriptRoot 'local-data-acl.ps1') -Mode verify | Out-Null
  if ($LASTEXITCODE -ne 0) {
    throw 'The protected local data ACL is not restricted.'
  }

  return [ordered]@{
    ready = $true
    database_path = $databasePath
    key_path = $keyPath
    node_path = $nodePath
    task_name = $taskName
    principal = [Security.Principal.WindowsIdentity]::GetCurrent().Name
  }
}

if ($Mode -eq 'status') {
  [ordered]@{ task_name = $taskName; registered = $null -ne (Get-TaskIfPresent) } |
    ConvertTo-Json -Compress | Write-Output
  exit 0
}

if ($Mode -eq 'uninstall') {
  if ($null -eq (Get-TaskIfPresent)) {
    [ordered]@{ task_name = $taskName; removed = $false; reason = 'not-registered' } |
      ConvertTo-Json -Compress | Write-Output
    exit 0
  }
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
  [ordered]@{ task_name = $taskName; removed = $true } |
    ConvertTo-Json -Compress | Write-Output
  exit 0
}

$ready = Assert-StartupPreflight
if ($Mode -eq 'preflight') {
  $ready | ConvertTo-Json -Compress | Write-Output
  exit 0
}

$nodePath = $ready.node_path
$principalName = $ready.principal
$existingTask = Get-TaskIfPresent
if ($Mode -eq 'restart') {
  if ($null -eq $existingTask) {
    throw 'The local System scheduled task is not registered; install it before restart.'
  }
  if (-not (Test-ExpectedSupervisorTask $existingTask $nodePath $principalName)) {
    throw 'A different task uses the GFWebAppLocalSystem name; refusing to restart it.'
  }
  if ($existingTask.State -ne 'Running') {
    throw "The local System task must be Running before a controlled restart (state: $($existingTask.State))."
  }

  try {
    $gatewayHealth = Invoke-RestMethod -Method Get -Uri 'http://127.0.0.1:3002/health' -TimeoutSec 3
  } catch {
    throw 'Could not read Gateway health before restart; no services were stopped.'
  }
  if ($null -eq $gatewayHealth.gateway.active_inferences -or
      [int]$gatewayHealth.gateway.active_inferences -ne 0) {
    throw 'Gateway must report zero active inferences before a controlled restart.'
  }

  & $nodePath '--env-file-if-exists=apps/api/.env' 'scripts/local-system-supervisor.mjs' 'stop'
  if ($LASTEXITCODE -ne 0) {
    throw 'The Supervisor did not confirm a graceful stop; the scheduled task was left untouched.'
  }
  $stopDeadline = [DateTime]::UtcNow.AddSeconds(35)
  do {
    Start-Sleep -Milliseconds 500
    $existingTask = Get-TaskIfPresent
    if ($null -eq $existingTask) {
      throw 'The local System task disappeared during restart; refusing to start a replacement.'
    }
  } while ($existingTask.State -eq 'Running' -and [DateTime]::UtcNow -lt $stopDeadline)
  if ($existingTask.State -eq 'Running') {
    throw 'The scheduled task did not finish its graceful shutdown in time; it was not force-stopped.'
  }

  Start-ScheduledTask -TaskName $taskName
  $startDeadline = [DateTime]::UtcNow.AddSeconds(45)
  $lastCheck = $null
  do {
    Start-Sleep -Milliseconds 750
    $checkOutput = & $nodePath '--env-file-if-exists=apps/api/.env' 'scripts/local-system-supervisor.mjs' 'check' 2>$null
    if ($LASTEXITCODE -eq 0) {
      $runningTask = Get-TaskIfPresent
      if ($null -ne $runningTask -and $runningTask.State -eq 'Running') {
        $lastCheck = ($checkOutput | Out-String | ConvertFrom-Json)
        break
      }
    }
  } while ([DateTime]::UtcNow -lt $startDeadline)
  if ($null -eq $lastCheck) {
    throw 'The task restarted, but the configured API/Gateway/Audio readiness check did not pass within 45 seconds.'
  }
  [ordered]@{ task_name = $taskName; restarted = $true; services = $lastCheck } |
    ConvertTo-Json -Compress -Depth 8 | Write-Output
  exit 0
}

$action = New-ScheduledTaskAction `
  -Execute $nodePath `
  -Argument '--env-file-if-exists=apps/api/.env scripts/local-system-supervisor.mjs start' `
  -WorkingDirectory $workspace
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $principalName
$principal = New-ScheduledTaskPrincipal `
  -UserId $principalName `
  -LogonType Interactive `
  -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet `
  -StartWhenAvailable `
  -MultipleInstances IgnoreNew `
  -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -RestartCount 3 `
  -RestartInterval (New-TimeSpan -Minutes 1) `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries
if ($null -ne $existingTask) {
  if (-not (Test-ExpectedSupervisorTask $existingTask $nodePath $principalName)) {
    throw 'A different task already uses the GFWebAppLocalSystem name; refusing to replace it.'
  }
}
Register-ScheduledTask `
  -TaskName $taskName `
  -Action $action `
  -Trigger $trigger `
  -Principal $principal `
  -Settings $settings `
  -Description 'Starts the D: Local System API and Node Gateway after the current user signs in.' `
  -Force | Out-Null
[ordered]@{ task_name = $taskName; registered = $true; trigger = 'at-logon'; principal = $principalName } |
  ConvertTo-Json -Compress | Write-Output
