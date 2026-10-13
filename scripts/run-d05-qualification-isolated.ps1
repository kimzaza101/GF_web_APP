param(
  [string]$OutputDirectory = 'D:\GF_web_APP\docs\evidence\D05',
  [switch]$GatewayProfileOnly,
  [ValidateSet(8192, 16384)][int]$ContextLimit = 8192,
  [ValidateSet(8192, 16384)][int]$CandidateContextLimit = 8192
)

$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$ollamaExe = 'D:\Ollama\ollama.exe'
$nodeExe = (Get-Command node.exe -ErrorAction Stop).Source
$pwshExe = (Get-Command pwsh.exe -ErrorAction Stop).Source
$modelRoot = Join-Path $repoRoot '.cache\d05-isolated-models'
$temporaryRoot = Join-Path $repoRoot '.cache\tmp'
$ollamaPort = 11435
$gatewayPort = 3102
$ollamaAddress = "127.0.0.1:$ollamaPort"
$gatewayBaseUrl = "http://127.0.0.1:$gatewayPort"
$stamp = Get-Date -Format 'yyyyMMddTHHmmssfff'
$ollamaStdout = Join-Path $temporaryRoot "d05-ollama-$stamp.stdout.log"
$ollamaStderr = Join-Path $temporaryRoot "d05-ollama-$stamp.stderr.log"
$gatewayStdout = Join-Path $temporaryRoot "d05-gateway-$stamp.stdout.log"
$gatewayStderr = Join-Path $temporaryRoot "d05-gateway-$stamp.stderr.log"
$summaryPath = Join-Path $OutputDirectory "d05-isolated-run-$stamp.json"
$summaryHashPath = "$summaryPath.sha256"
$environmentNames = @(
  'OLLAMA_HOST', 'OLLAMA_MODELS', 'OLLAMA_MAX_LOADED_MODELS',
  'OLLAMA_NUM_PARALLEL', 'OLLAMA_NOPRUNE', 'OLLAMA_NUM_GPU',
  'OLLAMA_LLM_LIBRARY', 'OLLAMA_BASE_URL', 'OLLAMA_MODEL',
  'OLLAMA_PERSONA_MODEL', 'OLLAMA_ROUTER_MODEL', 'OLLAMA_PLANNER_MODEL', 'OLLAMA_DEEP_MODEL',
  'AI_CORE_CONTEXT_LIMIT', 'HYBRID_REQUIRE_ISOLATED', 'HYBRID_EVALUATION_OUTPUT_DIRECTORY', 'HYBRID_EVALUATION_COMPACT',
  'OLLAMA_NUM_CTX', 'OLLAMA_NUM_PREDICT', 'REQUEST_TIMEOUT_MS',
  'MAX_CONCURRENT_REQUESTS', 'PORT', 'HOST', 'GATEWAY_TOKEN',
  'D05_GATEWAY_TOKEN', 'D05_OLLAMA_BASE_URL', 'D05_CANDIDATES',
  'D05_NUM_CTX', 'D05_NUM_PREDICT', 'AI_VECTOR_MEMORY_ENABLED',
  'AI_AUTOMATIC_MEMORY_ENABLED', 'LOCAL_AUDIO_ENABLED', 'TEMP', 'TMP'
)
$previousEnvironment = @{}
foreach ($name in $environmentNames) {
  $previousEnvironment[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
}
$isolatedOllama = $null
$isolatedGateway = $null
$gatewayProfileExit = $null
$hybridExit = $null
$nineBCandidateExit = $null
$cleanupErrors = [System.Collections.Generic.List[string]]::new()
$gpuBaselineSamples = [System.Collections.Generic.List[object]]::new()
$gatewayArtifact = $null
$hybridArtifact = $null
$candidateArtifact = $null
$ollamaVersion = $null
$profileStatus = 'not-run'
$hybridStatus = 'not-run'
$candidateStatus = 'not-run'

function Get-GpuSnapshot {
  $line = & nvidia-smi --query-gpu=memory.used,memory.total --format=csv,noheader,nounits 2>$null
  if ($LASTEXITCODE -ne 0) { throw 'Could not capture the D05 GPU baseline.' }
  $parts = @($line -split ',' | ForEach-Object { [double]$_.Trim() })
  if ($parts.Count -lt 2) { throw 'The D05 GPU baseline was malformed.' }
  return [ordered]@{
    usedMiB = $parts[0]
    totalMiB = $parts[1]
    freeMiB = $parts[1] - $parts[0]
  }
}

function Get-HostSnapshot {
  $os = Get-CimInstance Win32_OperatingSystem
  $freeBytes = [int64]$os.FreePhysicalMemory * 1024
  return [ordered]@{
    at = [DateTimeOffset]::Now.ToString('o')
    freeBytes = $freeBytes
    freeGiB = [math]::Round($freeBytes / 1GB, 2)
  }
}

function Get-ProcessDescendants([int]$RootProcessId) {
  $allProcesses = @(Get-CimInstance Win32_Process)
  $ownedIds = [System.Collections.Generic.HashSet[int]]::new()
  [void]$ownedIds.Add($RootProcessId)
  $added = $true
  while ($added) {
    $added = $false
    foreach ($candidate in $allProcesses) {
      if ($ownedIds.Contains([int]$candidate.ParentProcessId) -and
          $ownedIds.Add([int]$candidate.ProcessId)) {
        $added = $true
      }
    }
  }
  return @($allProcesses | Where-Object {
      $_.ProcessId -ne $RootProcessId -and $ownedIds.Contains([int]$_.ProcessId)
    })
}

function Get-UnsafeOllamaDescendants([object[]]$Descendants, [int]$RootProcessId) {
  return @($Descendants | Where-Object {
      if (!$_.ExecutablePath) { return $true }
      if ($_.ExecutablePath.StartsWith('D:\Ollama\', [StringComparison]::OrdinalIgnoreCase)) { return $false }
      !($_.Name -eq 'conhost.exe' -and
        [int]$_.ParentProcessId -eq $RootProcessId -and
        $_.ExecutablePath -eq (Join-Path $env:WINDIR 'System32\conhost.exe'))
    })
}

function Get-LoadedModels {
  $result = Invoke-RestMethod -Uri "http://$ollamaAddress/api/ps" -TimeoutSec 5
  return @($result.models)
}

function Clear-IsolatedModels {
  foreach ($model in @(Get-LoadedModels)) {
    $body = @{ model = $model.name; prompt = ''; stream = $false; keep_alive = 0 } |
      ConvertTo-Json -Compress
    $null = Invoke-RestMethod -Uri "http://$ollamaAddress/api/generate" `
      -Method Post -ContentType 'application/json' -Body $body -TimeoutSec 90
  }
  $deadline = (Get-Date).AddSeconds(30)
  do {
    $remaining = @(Get-LoadedModels)
    if ($remaining.Count -eq 0) { return }
    Start-Sleep -Milliseconds 500
  } while ((Get-Date) -lt $deadline)
  throw 'D05 isolated Ollama retained a loaded model after unload.'
}

function Assert-StartReserve([string]$Stage) {
  $snapshots = [System.Collections.Generic.List[object]]::new()
  for ($sample = 0; $sample -lt 5; $sample += 1) {
    $snapshots.Add([ordered]@{
        host = Get-HostSnapshot
        gpu = Get-GpuSnapshot
      })
    if ($sample -lt 4) { Start-Sleep -Seconds 3 }
  }
  $worstGpu = $snapshots | Sort-Object { $_.gpu.freeMiB } | Select-Object -First 1
  $worstHost = $snapshots | Sort-Object { $_.host.freeBytes } | Select-Object -First 1
  if ($worstGpu.gpu.freeMiB -lt 4096 -or $worstHost.host.freeBytes -lt 8GB) {
    throw "$Stage preflight stopped: requires at least 4096 MiB free VRAM and 8 GiB free host RAM; observed $($worstGpu.gpu.freeMiB) MiB and $($worstHost.host.freeGiB) GiB."
  }
  return @{
    samples = @($snapshots)
    worstGpu = $worstGpu.gpu
    worstHost = $worstHost.host
  }
}

function Stop-OwnedGateway {
  if (!$isolatedGateway) { return }
  $gatewayPid = [int]$isolatedGateway.Id
  $process = Get-CimInstance Win32_Process -Filter "ProcessId = $gatewayPid"
  $owners = @(Get-NetTCPConnection -State Listen -LocalPort $gatewayPort -ErrorAction SilentlyContinue |
    Select-Object -ExpandProperty OwningProcess -Unique)
  $validProcess = $process -and
    $process.ExecutablePath -eq $nodeExe -and
    $process.CommandLine -match 'infra[\\/]home-ai-gateway[\\/]src[\\/]server\.mjs'
  if ($owners.Count -gt 0 -and ($owners.Count -ne 1 -or $owners[0] -ne $gatewayPid)) {
    throw 'Refusing to stop a Gateway port listener that is not the isolated D05 child.'
  }
  if ($process -and !$validProcess) {
    throw 'Refusing to stop a Node process whose path or command line differs from the isolated D05 Gateway.'
  }
  if ($process) { Stop-Process -Id $gatewayPid -ErrorAction Stop }
  $deadline = (Get-Date).AddSeconds(10)
  while ((Get-Date) -lt $deadline -and
    @(Get-NetTCPConnection -State Listen -LocalPort $gatewayPort -ErrorAction SilentlyContinue).Count -gt 0) {
    Start-Sleep -Milliseconds 250
  }
  if (@(Get-NetTCPConnection -State Listen -LocalPort $gatewayPort -ErrorAction SilentlyContinue).Count -gt 0) {
    throw 'The isolated D05 Gateway port did not close.'
  }
  $script:isolatedGateway = $null
}

function Stop-OwnedOllama {
  if (!$isolatedOllama) { return }
  $rootPid = [int]$isolatedOllama.Id
  $deadline = (Get-Date).AddSeconds(10)
  do {
    $root = Get-CimInstance Win32_Process -Filter "ProcessId = $rootPid"
    $rootValid = !$root -or (
      $root.ExecutablePath -eq $ollamaExe -and
      $root.CommandLine -match '(^|\s)serve(\s|$)'
    )
    $descendants = @(Get-ProcessDescendants -RootProcessId $rootPid)
    $unsafe = @(Get-UnsafeOllamaDescendants -Descendants $descendants -RootProcessId $rootPid)
    $owners = @(Get-NetTCPConnection -State Listen -LocalPort $ollamaPort -ErrorAction SilentlyContinue |
      Select-Object -ExpandProperty OwningProcess -Unique)
    $listenerValid = $owners.Count -eq 0 -or ($owners.Count -eq 1 -and $owners[0] -eq $rootPid)
    if ($rootValid -and $listenerValid -and $unsafe.Count -eq 0) { break }
    Start-Sleep -Milliseconds 250
  } while ((Get-Date) -lt $deadline)
  if (!$rootValid -or !$listenerValid -or $unsafe.Count -gt 0) {
    throw 'Refusing Ollama cleanup because the root, port owner, or a descendant did not match the isolated process allowlist.'
  }
  foreach ($child in $descendants) {
    if (Get-Process -Id $child.ProcessId -ErrorAction SilentlyContinue) {
      Stop-Process -Id $child.ProcessId -ErrorAction SilentlyContinue
    }
  }
  if (Get-Process -Id $rootPid -ErrorAction SilentlyContinue) {
    Stop-Process -Id $rootPid -ErrorAction SilentlyContinue
  }
  $closeDeadline = (Get-Date).AddSeconds(20)
  while ((Get-Date) -lt $closeDeadline -and
    @(Get-NetTCPConnection -State Listen -LocalPort $ollamaPort -ErrorAction SilentlyContinue).Count -gt 0) {
    Start-Sleep -Milliseconds 250
  }
  if (@(Get-NetTCPConnection -State Listen -LocalPort $ollamaPort -ErrorAction SilentlyContinue).Count -gt 0) {
    throw 'Isolated D05 Ollama still owns port 11435 after cleanup.'
  }
  $script:isolatedOllama = $null
}

try {
  if (!(Test-Path -LiteralPath $ollamaExe -PathType Leaf)) { throw 'D:-resident Ollama executable is missing.' }
  if (!(Test-Path -LiteralPath $modelRoot -PathType Container)) { throw 'The isolated D: model store is missing.' }
  if (@(Get-NetTCPConnection -State Listen -LocalPort $ollamaPort, $gatewayPort -ErrorAction SilentlyContinue).Count -gt 0) {
    throw 'Port 11435 or 3102 is occupied; refusing to connect to or stop an unknown service.'
  }
  foreach ($manifest in @(
      'manifests\registry.ollama.ai\scb10x\llama3.1-typhoon2-8b-instruct\latest',
      'manifests\registry.ollama.ai\library\qwen3\1.7b',
      'manifests\registry.ollama.ai\library\qwen3.5\4b',
      'manifests\registry.ollama.ai\library\qwen3.5\9b'
    )) {
    if (!(Test-Path -LiteralPath (Join-Path $modelRoot $manifest) -PathType Leaf)) {
      throw "D05 required isolated model manifest is missing: $manifest"
    }
  }
  $null = New-Item -ItemType Directory -Force -Path $temporaryRoot
  $null = New-Item -ItemType Directory -Force -Path $OutputDirectory

  foreach ($name in $environmentNames) {
    [Environment]::SetEnvironmentVariable($name, $null, 'Process')
  }
  $env:OLLAMA_HOST = $ollamaAddress
  $env:OLLAMA_MODELS = $modelRoot
  $env:OLLAMA_MAX_LOADED_MODELS = '1'
  $env:OLLAMA_NUM_PARALLEL = '1'
  $env:OLLAMA_NOPRUNE = 'true'
  $env:OLLAMA_BASE_URL = "http://$ollamaAddress"
  $env:OLLAMA_MODEL = 'scb10x/llama3.1-typhoon2-8b-instruct'
  $env:OLLAMA_PERSONA_MODEL = 'scb10x/llama3.1-typhoon2-8b-instruct'
  $env:OLLAMA_ROUTER_MODEL = 'qwen3:1.7b'
  $env:OLLAMA_PLANNER_MODEL = 'qwen3.5:4b'
  $env:OLLAMA_DEEP_MODEL = 'qwen3.5:9b'
  $env:OLLAMA_NUM_CTX = [string]$ContextLimit
  $env:AI_CORE_CONTEXT_LIMIT = [string]$ContextLimit
  $env:OLLAMA_NUM_PREDICT = '1024'
  $env:REQUEST_TIMEOUT_MS = '180000'
  $env:MAX_CONCURRENT_REQUESTS = '1'
  $env:PORT = [string]$gatewayPort
  $env:HOST = '127.0.0.1'
  $env:AI_VECTOR_MEMORY_ENABLED = 'false'
  $env:AI_AUTOMATIC_MEMORY_ENABLED = 'false'
  $env:LOCAL_AUDIO_ENABLED = 'false'
  $env:TEMP = $temporaryRoot
  $env:TMP = $temporaryRoot
  $env:D05_OLLAMA_BASE_URL = "http://$ollamaAddress"
  $env:D05_CANDIDATES = 'qwen3.5:9b'
  $env:D05_NUM_CTX = [string]$CandidateContextLimit
  $env:D05_NUM_PREDICT = '1024'
  Remove-Item Env:OLLAMA_NUM_GPU, Env:OLLAMA_LLM_LIBRARY -ErrorAction SilentlyContinue

  $randomBytes = New-Object byte[] 48
  $randomGenerator = [Security.Cryptography.RandomNumberGenerator]::Create()
  try { $randomGenerator.GetBytes($randomBytes) }
  finally { $randomGenerator.Dispose() }
  $temporaryGatewayToken = [BitConverter]::ToString($randomBytes).Replace('-', '').ToLowerInvariant()
  $env:GATEWAY_TOKEN = $temporaryGatewayToken
  $env:D05_GATEWAY_TOKEN = $temporaryGatewayToken

  $profilePreflight = Assert-StartReserve -Stage 'Gateway profile'
  $beforeProfile = @(Get-ChildItem -LiteralPath $OutputDirectory -Filter 'gateway-qualification-*.json' -File |
    Select-Object -ExpandProperty FullName)
  $isolatedOllama = Start-Process -FilePath $ollamaExe -ArgumentList 'serve' `
    -WorkingDirectory $repoRoot -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput $ollamaStdout -RedirectStandardError $ollamaStderr
  $ollamaReady = $false
  $readyDeadline = (Get-Date).AddSeconds(45)
  while ((Get-Date) -lt $readyDeadline) {
    if ($isolatedOllama.HasExited) { throw "Isolated Ollama exited during startup with code $($isolatedOllama.ExitCode)." }
    try {
      $null = Invoke-RestMethod -Uri "http://$ollamaAddress/api/tags" -TimeoutSec 3
      $ollamaReady = $true
      break
    } catch { Start-Sleep -Milliseconds 250 }
  }
  if (!$ollamaReady) { throw 'Isolated D05 Ollama did not become ready.' }
  $versionOutput = (& $ollamaExe --version 2>&1 | Out-String)
  $ollamaVersion = (($versionOutput -split "`r?`n" | Where-Object { $_ -match '^ollama version is ' } | Select-Object -First 1).Trim())
  if (!$ollamaVersion) { throw 'Could not identify the isolated Ollama version.' }
  $tags = Invoke-RestMethod -Uri "http://$ollamaAddress/api/tags" -TimeoutSec 5
  $availableModels = @($tags.models | ForEach-Object { $_.name })
  foreach ($requiredModel in @(
      'scb10x/llama3.1-typhoon2-8b-instruct:latest',
      'qwen3:1.7b',
      'qwen3.5:4b',
      'qwen3.5:9b'
    )) {
    if ($availableModels -notcontains $requiredModel) { throw "Isolated D05 model is not installed: $requiredModel" }
  }
  if (@(Get-LoadedModels).Count -gt 0) { throw 'Isolated Ollama loaded a model before qualification began.' }

  $isolatedGateway = Start-Process -FilePath $nodeExe `
    -ArgumentList 'infra/home-ai-gateway/src/server.mjs' `
    -WorkingDirectory $repoRoot -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput $gatewayStdout -RedirectStandardError $gatewayStderr
  $gatewayReady = $false
  $gatewayReadyDeadline = (Get-Date).AddSeconds(20)
  while ((Get-Date) -lt $gatewayReadyDeadline) {
    if ($isolatedGateway.HasExited) { throw "Isolated Node Gateway exited with code $($isolatedGateway.ExitCode)." }
    $listener = @(Get-NetTCPConnection -State Listen -LocalPort $gatewayPort -ErrorAction SilentlyContinue)
    if ($listener.Count -eq 1 -and $listener[0].OwningProcess -eq $isolatedGateway.Id) {
      $gatewayReady = $true
      break
    }
    Start-Sleep -Milliseconds 250
  }
  if (!$gatewayReady) { throw 'Isolated Node Gateway did not own loopback port 3102 before the qualification deadline.' }

  Write-Output "Gateway profile: port $gatewayPort; isolated Ollama: port $ollamaPort; num_ctx=$ContextLimit; free RAM baseline $($profilePreflight.worstHost.freeGiB) GiB; free VRAM baseline $($profilePreflight.worstGpu.freeMiB) MiB."
  & $pwshExe -NoProfile -NonInteractive -ExecutionPolicy Bypass `
    -File (Join-Path $repoRoot 'scripts\verify-d05-gateway.ps1') `
    -BaseUrl $gatewayBaseUrl -OllamaUrl "http://$ollamaAddress" `
    -OutputDirectory $OutputDirectory -ExpectedContext $ContextLimit
  $gatewayProfileExit = $LASTEXITCODE
  $profileStatus = if ($gatewayProfileExit -eq 0) { 'passed' } else { 'failed' }
  $gatewayArtifact = Get-ChildItem -LiteralPath $OutputDirectory -Filter 'gateway-qualification-*.json' -File |
    Where-Object { $beforeProfile -notcontains $_.FullName } |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1

  Clear-IsolatedModels
  $hybridPreflight = Assert-StartReserve -Stage 'Hybrid router'
  $beforeHybrid = @(Get-ChildItem -LiteralPath $OutputDirectory -Filter 'hybrid-intent-qualification-*.json' -File | Select-Object -ExpandProperty FullName)
  $env:HYBRID_REQUIRE_ISOLATED = 'true'
  $env:HYBRID_EVALUATION_OUTPUT_DIRECTORY = $OutputDirectory
  $env:HYBRID_EVALUATION_COMPACT = 'true'
  & $nodeExe (Join-Path $repoRoot 'scripts\evaluate-hybrid-intent-router.mjs')
  $hybridExit = $LASTEXITCODE
  $hybridStatus = if ($hybridExit -eq 0) { 'passed' } else { 'failed' }
  $hybridArtifact = Get-ChildItem -LiteralPath $OutputDirectory -Filter 'hybrid-intent-qualification-*.json' -File |
    Where-Object { $beforeHybrid -notcontains $_.FullName } |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1

  Clear-IsolatedModels
  Stop-OwnedGateway

  if ($GatewayProfileOnly) {
    $candidateStatus = 'not-run-by-request'
    Write-Output 'Gateway profile-only run requested; standalone candidate benchmark is skipped.'
    $result = if ($gatewayProfileExit -eq 0 -and $hybridExit -eq 0) { 'passed' } else { 'failed' }
  } else {
    $candidatePreflight = Assert-StartReserve -Stage 'Qwen3.5:9B standalone benchmark'
    if (@(Get-LoadedModels).Count -gt 0) { throw 'Refusing standalone candidate benchmark while another model is resident.' }
    $beforeCandidate = @(Get-ChildItem -LiteralPath $OutputDirectory -Filter 'benchmark-results-*.json' -File |
      Select-Object -ExpandProperty FullName)
    Write-Output "Standalone Qwen3.5:9B: num_ctx=$CandidateContextLimit, num_predict=1024; free RAM baseline $($candidatePreflight.worstHost.freeGiB) GiB; free VRAM baseline $($candidatePreflight.worstGpu.freeMiB) MiB."
    & $nodeExe (Join-Path $repoRoot 'scripts\benchmark-d05.mjs')
    $nineBCandidateExit = $LASTEXITCODE
    $candidateStatus = if ($nineBCandidateExit -eq 0) { 'completed' } else { 'failed' }
    $candidateArtifact = Get-ChildItem -LiteralPath $OutputDirectory -Filter 'benchmark-results-*.json' -File |
      Where-Object { $beforeCandidate -notcontains $_.FullName -and $_.Name -notmatch '-partial' } |
      Sort-Object LastWriteTime -Descending | Select-Object -First 1
    Clear-IsolatedModels

    $result = if ($gatewayProfileExit -eq 0 -and $hybridExit -eq 0 -and $nineBCandidateExit -eq 0) { 'passed' } else { 'failed' }
  }
}
catch {
  $cleanupErrors.Add($_.Exception.Message)
  $result = 'failed'
}
finally {
  try { Stop-OwnedGateway } catch { $cleanupErrors.Add($_.Exception.Message) }
  if ($isolatedOllama) {
    try { Clear-IsolatedModels } catch { $cleanupErrors.Add($_.Exception.Message) }
    try { Stop-OwnedOllama } catch { $cleanupErrors.Add($_.Exception.Message) }
  }
  foreach ($name in $environmentNames) {
    [Environment]::SetEnvironmentVariable($name, $previousEnvironment[$name], 'Process')
  }
}

if (@(Get-NetTCPConnection -State Listen -LocalPort $ollamaPort, $gatewayPort -ErrorAction SilentlyContinue).Count -gt 0) {
  $cleanupErrors.Add('A D05 isolated listener remains open after cleanup.')
}
if ($cleanupErrors.Count -gt 0) { $result = 'failed' }

$summary = [ordered]@{
  runAt = [DateTimeOffset]::Now.ToString('o')
  scope = if ($GatewayProfileOnly) { 'gateway-profile-plus-hybrid-router' } else { 'gateway-profile-hybrid-router-and-qwen3.5-9b' }
  status = $result
  ollamaVersion = $ollamaVersion
  ollamaEndpoint = "http://$ollamaAddress"
  modelStore = '.cache/d05-isolated-models'
  gpuPlacement = 'automatic'
  maxLoadedModels = 1
  gatewayContextLimit = $ContextLimit
  routerModel = 'qwen3:1.7b'
  routerContextLimit = 2048
  candidateContextLimit = $CandidateContextLimit
  gatewayProfile = [ordered]@{
    status = $profileStatus
    exitCode = $gatewayProfileExit
    artifact = if ($gatewayArtifact) { [IO.Path]::GetFileName($gatewayArtifact.FullName) } else { $null }
    sha256 = if ($gatewayArtifact) { (Get-FileHash -Algorithm SHA256 -LiteralPath $gatewayArtifact.FullName).Hash.ToLowerInvariant() } else { $null }
  }
  hybridRouter = [ordered]@{
    status = $hybridStatus
    exitCode = $hybridExit
    artifact = if ($hybridArtifact) { [IO.Path]::GetFileName($hybridArtifact.FullName) } else { $null }
    sha256 = if ($hybridArtifact) { (Get-FileHash -Algorithm SHA256 -LiteralPath $hybridArtifact.FullName).Hash.ToLowerInvariant() } else { $null }
  }
  qwen35_9b = [ordered]@{
    status = $candidateStatus
    exitCode = $nineBCandidateExit
    numCtx = $CandidateContextLimit
    numPredict = 1024
    artifact = if ($candidateArtifact) { [IO.Path]::GetFileName($candidateArtifact.FullName) } else { $null }
    sha256 = if ($candidateArtifact) { (Get-FileHash -Algorithm SHA256 -LiteralPath $candidateArtifact.FullName).Hash.ToLowerInvariant() } else { $null }
  }
  cleanup = [ordered]@{
    port11435Closed = @(Get-NetTCPConnection -State Listen -LocalPort $ollamaPort -ErrorAction SilentlyContinue).Count -eq 0
    port3102Closed = @(Get-NetTCPConnection -State Listen -LocalPort $gatewayPort -ErrorAction SilentlyContinue).Count -eq 0
    errors = @($cleanupErrors)
  }
}
$summaryJson = $summary | ConvertTo-Json -Depth 8
[IO.File]::WriteAllText($summaryPath, $summaryJson, [Text.UTF8Encoding]::new($false))
$summaryHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $summaryPath).Hash.ToLowerInvariant()
[IO.File]::WriteAllText($summaryHashPath, "$summaryHash  $([IO.Path]::GetFileName($summaryPath))`n", [Text.UTF8Encoding]::new($false))
$summary | ConvertTo-Json -Depth 8
Write-Output "Summary: $summaryPath"
Write-Output "SHA-256: $summaryHash"
if ($result -ne 'passed') { exit 1 }
