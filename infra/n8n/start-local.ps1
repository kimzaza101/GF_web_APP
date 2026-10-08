$ErrorActionPreference = "Stop"

$userFolder = Join-Path $PSScriptRoot ".local-user"
$logFolder = Join-Path $PSScriptRoot "logs"
$repoRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot "..\.."))
$tempFolder = Join-Path $repoRoot ".cache\n8n-temp"

New-Item -ItemType Directory -Force -Path $userFolder, $logFolder, $tempFolder | Out-Null

$env:N8N_USER_FOLDER = $userFolder
$env:TEMP = $tempFolder
$env:TMP = $tempFolder
$env:N8N_HOST = "127.0.0.1"
$env:N8N_LISTEN_ADDRESS = "127.0.0.1"
$env:N8N_PORT = "5678"
$env:N8N_PROTOCOL = "http"
$env:N8N_PERSONALIZATION_ENABLED = "false"
$env:N8N_DIAGNOSTICS_ENABLED = "false"
$env:N8N_VERSION_NOTIFICATIONS_ENABLED = "false"
$env:EXECUTIONS_DATA_SAVE_ON_ERROR = "none"
$env:EXECUTIONS_DATA_SAVE_ON_SUCCESS = "none"
$env:EXECUTIONS_DATA_SAVE_ON_PROGRESS = "false"
$env:EXECUTIONS_DATA_SAVE_MANUAL_EXECUTIONS = "false"
$env:EXECUTIONS_DATA_PRUNE = "true"
$env:EXECUTIONS_DATA_MAX_AGE = "24"
$env:EXECUTIONS_TIMEOUT = "120"
$env:N8N_BLOCK_ENV_ACCESS_IN_NODE = "true"
$env:N8N_LOG_LEVEL = "info"

Set-Location $PSScriptRoot
& npm run start
