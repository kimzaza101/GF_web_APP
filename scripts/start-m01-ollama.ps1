param(
  [switch]$Stop
)

$ErrorActionPreference = 'Stop'
$root = 'D:\GF_web_APP\.cache\m01-ollama-models'
$port = 11435
$hostAddress = "127.0.0.1:$port"
$runSuffix = Get-Date -Format 'yyyyMMddTHHmmssfff'
$stdoutPath = "D:\GF_web_APP\.cache\m01-ollama-$runSuffix.stdout.log"
$stderrPath = "D:\GF_web_APP\.cache\m01-ollama-$runSuffix.stderr.log"
$pidPath = 'D:\GF_web_APP\.cache\m01-ollama.pid'
$tempRoot = 'D:\GF_web_APP\.cache\tmp'

if ($Stop) {
  if (!(Test-Path -LiteralPath $pidPath)) {
    throw 'No recorded M01 isolated Ollama PID; refusing to search or stop processes.'
  }
  $recordedPid = [int](Get-Content -Raw -LiteralPath $pidPath)
  $listener = @(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue |
    Where-Object { $_.LocalAddress -eq '127.0.0.1' })
  if ($listener.Count -ne 1 -or $listener[0].OwningProcess -ne $recordedPid) {
    throw 'Port owner does not match the recorded M01 PID; refusing to stop it.'
  }
  $process = Get-CimInstance Win32_Process -Filter "ProcessId = $recordedPid"
  if (!$process -or $process.ExecutablePath -ne 'D:\Ollama\ollama.exe') {
    throw 'Recorded PID is not D:\Ollama\ollama.exe; refusing to stop it.'
  }
  Stop-Process -Id $recordedPid
  Remove-Item -LiteralPath $pidPath
  Write-Output "Stopped isolated M01 Ollama PID $recordedPid on $hostAddress."
  exit 0
}

if (!(Test-Path -LiteralPath (Join-Path $root 'manifests\registry.ollama.ai\library\embeddinggemma\latest'))) {
  throw 'Verified isolated EmbeddingGemma manifest is missing.'
}
$listeners = @(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue)
if ($listeners.Count -gt 0) {
  throw "Port $port is already occupied; refusing to connect to or stop an unknown process."
}
if (Test-Path -LiteralPath $pidPath) { throw 'M01 server PID artifact already exists; refusing to overwrite.' }
New-Item -ItemType Directory -Path $tempRoot -Force | Out-Null
$env:OLLAMA_HOST = $hostAddress
$env:OLLAMA_MODELS = $root
$env:OLLAMA_NUM_GPU = '0'
Remove-Item Env:OLLAMA_LLM_LIBRARY, Env:OLLAMA_VULKAN, Env:GGML_VK_VISIBLE_DEVICES -ErrorAction SilentlyContinue
$env:TEMP = $tempRoot
$env:TMP = $tempRoot
$server = Start-Process -FilePath 'D:\Ollama\ollama.exe' -ArgumentList 'serve' `
  -WorkingDirectory 'D:\GF_web_APP' -WindowStyle Hidden -PassThru `
  -RedirectStandardOutput $stdoutPath -RedirectStandardError $stderrPath
Set-Content -LiteralPath $pidPath -Value $server.Id -NoNewline
$deadline = (Get-Date).AddSeconds(30)
$ready = $false
while ((Get-Date) -lt $deadline) {
  Start-Sleep -Milliseconds 500
  if ($server.HasExited) { break }
  try {
    $null = Invoke-RestMethod "http://$hostAddress/api/tags" -TimeoutSec 2
    $ready = $true
    break
  } catch { }
}
if (!$ready) {
  $exitCode = if ($server.HasExited) { $server.ExitCode } else { 'still-running' }
  throw "Isolated Ollama failed readiness; recorded PID $($server.Id), exit=$exitCode. Inspect the D: logs."
}
$tags = Invoke-RestMethod "http://$hostAddress/api/tags" -TimeoutSec 5
$names = @($tags.models | ForEach-Object { $_.name })
if ($names.Count -ne 1 -or $names[0] -ne 'embeddinggemma:latest') {
  throw "Unexpected model inventory: $($names -join ', ')"
}
Write-Output "M01 isolated Ollama ready: PID=$($server.Id), host=$hostAddress, model=$($names[0]); evaluator enforces CPU placement per request."
Get-Content -Raw -LiteralPath $stderrPath -ErrorAction SilentlyContinue |
  Select-String -Pattern 'OLLAMA_MODELS|unused blobs|error|ERROR'
