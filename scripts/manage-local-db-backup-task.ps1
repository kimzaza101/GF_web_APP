param(
  [ValidateSet("install", "status", "remove")]
  [string]$Mode = "status"
)

$ErrorActionPreference = "Stop"
$taskName = "GFWebAppLocalDatabaseBackup"
$workspaceRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot "..")).Path
$runnerPath = [System.IO.Path]::GetFullPath(
  (Join-Path $workspaceRoot "scripts\run-local-db-backup.ps1")
)
$runnerArgument = "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$runnerPath`""
$task = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue

if ($Mode -eq "status") {
  if (-not $task) {
    Write-Output "Local database backup task is not installed."
    exit 1
  }
  [pscustomobject]@{
    TaskName = $taskName
    State = $task.State
    ActionMatches = ($task.Actions.Count -eq 1 -and $task.Actions[0].Execute -match "powershell\.exe$" -and $task.Actions[0].Arguments -eq $runnerArgument)
    Trigger = (($task.Triggers | ForEach-Object { $_.StartBoundary }) -join ",")
  } | ConvertTo-Json -Compress
  exit 0
}

if ($Mode -eq "remove") {
  if (-not $task) {
    Write-Output "Local database backup task is already absent."
    exit 0
  }
  $matches = $task.Actions.Count -eq 1 -and
    $task.Actions[0].Execute -match "powershell\.exe$" -and
    $task.Actions[0].Arguments -eq $runnerArgument
  if (-not $matches) {
    throw "Refusing to remove a task whose action does not match this workspace."
  }
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
  Write-Output "Removed the verified local database backup task."
  exit 0
}

if ($task) {
  $matches = $task.Actions.Count -eq 1 -and
    $task.Actions[0].Execute -match "powershell\.exe$" -and
    $task.Actions[0].Arguments -eq $runnerArgument
  if (-not $matches) {
    throw "A task with this name already exists with a different action."
  }
  Write-Output "The verified local database backup task is already installed."
  exit 0
}

$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument $runnerArgument
$trigger = New-ScheduledTaskTrigger -Daily -At "3:00AM"
$settings = New-ScheduledTaskSettingsSet `
  -StartWhenAvailable `
  -MultipleInstances IgnoreNew `
  -ExecutionTimeLimit (New-TimeSpan -Hours 1)
$principal = New-ScheduledTaskPrincipal `
  -UserId "$env:USERDOMAIN\$env:USERNAME" `
  -LogonType Interactive `
  -RunLevel Limited

Register-ScheduledTask `
  -TaskName $taskName `
  -Action $action `
  -Trigger $trigger `
  -Settings $settings `
  -Principal $principal `
  -Description "Creates a daily encrypted backup of the local GF Web App SQLite database on D:." |
  Out-Null
Write-Output "Installed the daily encrypted local database backup task."
