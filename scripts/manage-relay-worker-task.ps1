param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('preflight', 'install', 'uninstall', 'status')]
  [string] $Mode
)

$ErrorActionPreference = 'Stop'
$taskName = 'GFWebAppRelayWorker'
$workspaceRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$workerRoot = [IO.Path]::GetFullPath((Join-Path $workspaceRoot 'infra\home-ai-worker'))
$workerEntry = Join-Path $workerRoot 'src\relay-worker.mjs'
$protectedConfig = Join-Path $workspaceRoot 'infra\home-ai-worker.local-user\relay-worker.dpapi'
$publicConfig = Join-Path $workspaceRoot 'infra\home-ai-worker.local-user\relay-pc-public.json'
$nodeCommand = Get-Command node.exe -ErrorAction Stop
$nodePath = (& $nodeCommand.Source -p 'process.execPath').Trim()
$taskArguments = 'src/relay-worker.mjs'
$principalName = [Security.Principal.WindowsIdentity]::GetCurrent().Name

function Get-RelayTask {
  return Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
}

function Test-TaskPrincipalMatches($Task) {
  try {
    $expectedSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $actualAccount = [Security.Principal.NTAccount]::new($Task.Principal.UserId)
    $actualSid = $actualAccount.Translate([Security.Principal.SecurityIdentifier]).Value
    return $actualSid -eq $expectedSid
  } catch {
    return $false
  }
}

function Assert-ExpectedRelayTask($Task) {
  if ($null -eq $Task) { return }
  $actions = @($Task.Actions)
  if ($actions.Count -ne 1 -or
      $actions[0].Execute -ne $nodePath -or
      $actions[0].Arguments -ne $taskArguments -or
      $actions[0].WorkingDirectory -ne $workerRoot -or
      -not (Test-TaskPrincipalMatches $Task)) {
    throw 'A different scheduled task already uses the GFWebAppRelayWorker name; refusing to replace it.'
  }
}

function Assert-RelayWorkerPreflight {
  if ($workspaceRoot -notlike 'D:\*' -or
      $workerRoot -notlike ($workspaceRoot.TrimEnd('\') + '\*')) {
    throw 'The relay worker and its configuration must remain under the D: workspace.'
  }
  foreach ($path in @($workerRoot, $workerEntry, $protectedConfig, $publicConfig)) {
    if (-not (Test-Path -LiteralPath $path)) {
      throw 'The worker source or protected relay configuration is missing.'
    }
    $item = Get-Item -LiteralPath $path -Force
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
      throw 'Relay worker task paths cannot refer to reparse points.'
    }
  }
  if (-not (Get-Command pwsh.exe -ErrorAction SilentlyContinue) -and
      -not (Get-Command powershell.exe -ErrorAction SilentlyContinue)) {
    throw 'PowerShell is required to decrypt the current-user DPAPI configuration.'
  }
  & $nodePath --check $workerEntry
  if ($LASTEXITCODE -ne 0) {
    throw 'The relay worker source failed Node.js syntax validation.'
  }
  $expectedTask = Get-RelayTask
  Assert-ExpectedRelayTask $expectedTask
  return [ordered]@{
    ready = $true
    task_name = $taskName
    node_path = $nodePath
    worker_directory = $workerRoot
    principal = $principalName
    trigger = 'at-logon'
  }
}

if ($Mode -eq 'status') {
  $task = Get-RelayTask
  [ordered]@{
    task_name = $taskName
    registered = $null -ne $task
    state = if ($task) { $task.State.ToString() } else { 'missing' }
    principal = if ($task) { $task.Principal.UserId } else { $null }
  } | ConvertTo-Json -Compress | Write-Output
  exit 0
}

if ($Mode -eq 'uninstall') {
  $task = Get-RelayTask
  if ($null -eq $task) {
    [ordered]@{ task_name = $taskName; removed = $false; reason = 'not-registered' } |
      ConvertTo-Json -Compress | Write-Output
    exit 0
  }
  Assert-ExpectedRelayTask $task
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
  [ordered]@{ task_name = $taskName; removed = $true } |
    ConvertTo-Json -Compress | Write-Output
  exit 0
}

$ready = Assert-RelayWorkerPreflight
if ($Mode -eq 'preflight') {
  $ready | ConvertTo-Json -Compress | Write-Output
  exit 0
}

$action = New-ScheduledTaskAction `
  -Execute $nodePath `
  -Argument $taskArguments `
  -WorkingDirectory $workerRoot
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
Register-ScheduledTask `
  -TaskName $taskName `
  -Action $action `
  -Trigger $trigger `
  -Principal $principal `
  -Settings $settings `
  -Description 'Starts the DPAPI-protected D: PC relay worker after the current user signs in.' `
  -Force | Out-Null
[ordered]@{
  task_name = $taskName
  registered = $true
  trigger = 'at-logon'
  principal = $principalName
  restart_on_failure = $true
} | ConvertTo-Json -Compress | Write-Output
