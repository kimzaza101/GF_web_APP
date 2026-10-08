$ErrorActionPreference = "Stop"
$entrypoint = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot "node_modules\node-red\red.js")).Path
$processes = Get-CimInstance Win32_Process -Filter "name='node.exe'" |
  Where-Object { $_.CommandLine -and $_.CommandLine.Contains($entrypoint) }

if (-not $processes) {
  Write-Output "Node-RED is not running from this project."
  exit 0
}

foreach ($process in $processes) {
  Stop-Process -Id $process.ProcessId -Force
  Write-Output "Stopped project-local Node-RED (PID $($process.ProcessId))."
}
