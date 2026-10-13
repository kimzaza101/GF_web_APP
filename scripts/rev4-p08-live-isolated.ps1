param(
  [switch]$EnableMemoryProbe,
  [switch]$SkipRouterEvaluation,
  [ValidateSet(8192, 16384)][int]$ContextLimit = 8192
)

$ErrorActionPreference = 'Stop'

$repoRoot = 'D:\GF_web_APP'
$ollamaExe = 'D:\Ollama\ollama.exe'
$modelRoot = Join-Path $repoRoot '.cache\d05-isolated-models'
$temporaryRoot = Join-Path $repoRoot '.cache\tmp'
$pidPath = Join-Path $repoRoot '.cache\p08-live-ollama.pid'
$port = 11435
$hostAddress = "127.0.0.1:$port"
$stamp = Get-Date -Format 'yyyyMMddTHHmmssfff'
$stdoutPath = Join-Path $repoRoot ".cache\p08-live-ollama-$stamp.stdout.log"
$stderrPath = Join-Path $repoRoot ".cache\p08-live-ollama-$stamp.stderr.log"
$isolatedServer = $null
$testExit = 1

function Get-FreeLoopbackPortPair {
  for ($apiCandidate = 3101; $apiCandidate -lt 50000; $apiCandidate += 2) {
    $apiListener = $null
    $gatewayListener = $null
    try {
      $apiListener = [System.Net.Sockets.TcpListener]::new(
        [System.Net.IPAddress]::Loopback,
        $apiCandidate
      )
      $apiListener.Start()
      $gatewayListener = [System.Net.Sockets.TcpListener]::new(
        [System.Net.IPAddress]::Loopback,
        ($apiCandidate + 1)
      )
      $gatewayListener.Start()
      return [ordered]@{
        api = $apiCandidate
        gateway = $apiCandidate + 1
      }
    }
    catch {
      # Keep searching only in this isolated range; never disturb an owner.
    }
    finally {
      if ($gatewayListener) { $gatewayListener.Stop() }
      if ($apiListener) { $apiListener.Stop() }
    }
  }
  throw 'No free adjacent loopback ports were available for isolated P08 services.'
}

function Get-OwnedOllamaDescendants([int]$RootProcessId) {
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

function Get-OllamaModels {
  return @((Invoke-RestMethod -Uri "http://$hostAddress/api/tags" -TimeoutSec 5).models)
}

function Get-LoadedOllamaModels {
  return @((Invoke-RestMethod -Uri "http://$hostAddress/api/ps" -TimeoutSec 5).models)
}

function Clear-IsolatedOllamaModels([int]$OwnerProcessId, [string[]]$KnownModels) {
  $listenerOwners = @(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue |
    Select-Object -ExpandProperty OwningProcess -Unique)
  if ($listenerOwners.Count -eq 0 -or $listenerOwners -notcontains $OwnerProcessId) {
    throw 'Refusing to unload models unless the isolated Ollama process owns port 11435.'
  }

  foreach ($model in @(Get-LoadedOllamaModels)) {
    if ($KnownModels -notcontains $model.name) {
      throw "Refusing to unload a model outside the isolated P08 tag inventory: $($model.name)"
    }
    $unloadBody = @{ model = $model.name; prompt = ''; stream = $false; keep_alive = 0 } |
      ConvertTo-Json -Compress
    $null = Invoke-RestMethod -Uri "http://$hostAddress/api/generate" -Method Post `
      -ContentType 'application/json' -Body $unloadBody -TimeoutSec 60
  }

  $unloadDeadline = (Get-Date).AddSeconds(30)
  do {
    $loaded = @(Get-LoadedOllamaModels)
    if ($loaded.Count -eq 0) { break }
    Start-Sleep -Milliseconds 500
  } while ((Get-Date) -lt $unloadDeadline)
  if ($loaded.Count -gt 0) {
    throw 'Router qualification left an isolated model resident before the Gateway test.'
  }
}

try {
  if (!(Test-Path -LiteralPath $ollamaExe)) { throw 'D:-resident Ollama executable is missing.' }
  foreach ($requiredModel in @(
      'manifests\registry.ollama.ai\library\qwen3.5\9b',
      'manifests\registry.ollama.ai\library\qwen3.5\4b',
      'manifests\registry.ollama.ai\library\qwen3\1.7b',
      'manifests\registry.ollama.ai\library\embeddinggemma\latest',
      'manifests\registry.ollama.ai\scb10x\llama3.1-typhoon2-8b-instruct\latest'
    )) {
    if (!(Test-Path -LiteralPath (Join-Path $modelRoot $requiredModel))) {
      throw "Isolated D: model manifest is missing: $requiredModel"
    }
  }
  if (Test-Path -LiteralPath $pidPath) {
    throw 'A previous P08 isolated-server PID record exists; refusing to overwrite it.'
  }
  if (@(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue).Count -gt 0) {
    throw 'Port 11435 is occupied; refusing to connect to or stop an unknown service.'
  }
  $gpuLine = & nvidia-smi --query-gpu=memory.used,memory.total --format=csv,noheader,nounits
  if ($LASTEXITCODE -ne 0) { throw 'Unable to capture the GPU baseline.' }
  $gpuParts = @(($gpuLine | Select-Object -First 1) -split ',' | ForEach-Object { [double]$_.Trim() })
  if ($gpuParts.Count -lt 2) { throw 'GPU baseline output was malformed.' }
  $gpuFreeMiB = $gpuParts[1] - $gpuParts[0]
  $hostFreeBytes = [int64](Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory * 1024
  # DeepPlanner's guarded start reserve is 10 GiB. The last full isolated P08
  # route passed after a 10.45 GiB entry preflight, so use the same 10 GiB
  # reserve both before Router evaluation and after releasing its models.
  # RuntimeResourceGuard keeps its own per-model RAM and VRAM checks.
  $minimumFreeRamBytes = 10GB
  if ($gpuFreeMiB -lt 4096 -or $hostFreeBytes -lt $minimumFreeRamBytes) {
    throw "Live inference stopped at preflight: free GPU $gpuFreeMiB MiB; free host RAM $([math]::Round($hostFreeBytes / 1GB, 2)) GiB; required GPU 4096 MiB and host RAM $([math]::Round($minimumFreeRamBytes / 1GB, 0)) GiB."
  }

  New-Item -ItemType Directory -Path $temporaryRoot -Force | Out-Null
  $env:OLLAMA_HOST = $hostAddress
  $env:OLLAMA_MODELS = $modelRoot
  $env:OLLAMA_MAX_LOADED_MODELS = '1'
  $env:OLLAMA_NUM_PARALLEL = '1'
  $env:OLLAMA_NOPRUNE = 'true'
  $env:TEMP = $temporaryRoot
  $env:TMP = $temporaryRoot
  Remove-Item Env:OLLAMA_NUM_GPU -ErrorAction SilentlyContinue

  $isolatedServer = Start-Process -FilePath $ollamaExe -ArgumentList 'serve' `
    -WorkingDirectory $repoRoot -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput $stdoutPath -RedirectStandardError $stderrPath
  Set-Content -LiteralPath $pidPath -Value $isolatedServer.Id -NoNewline

  $ready = $false
  $startupDeadline = (Get-Date).AddSeconds(45)
  while ((Get-Date) -lt $startupDeadline) {
    if ($isolatedServer.HasExited) { throw "Isolated Ollama exited during startup with code $($isolatedServer.ExitCode)." }
    try {
      $null = Get-OllamaModels
      $ready = $true
      break
    }
    catch { Start-Sleep -Milliseconds 500 }
  }
  if (!$ready) { throw 'Isolated Ollama did not become ready on 127.0.0.1:11435.' }

  $models = @(Get-OllamaModels | ForEach-Object { $_.name })
  $startupText = (Get-Content -Raw -LiteralPath $stderrPath -ErrorAction SilentlyContinue) +
    (Get-Content -Raw -LiteralPath $stdoutPath -ErrorAction SilentlyContinue)
  if ($startupText -match 'total unused blobs removed:\s*(?!0\b)\d+') {
    throw 'Ollama reported a nonzero model-store garbage collection; qualification is stopped.'
  }
  if (@(Get-LoadedOllamaModels).Count -gt 0) {
    throw 'Isolated Ollama was not empty before qualification; refusing to unload preloaded models.'
  }

  $env:OLLAMA_BASE_URL = 'http://127.0.0.1:11435'
  $env:OLLAMA_PERSONA_MODEL = 'scb10x/llama3.1-typhoon2-8b-instruct'
  $env:OLLAMA_ROUTER_MODEL = 'qwen3:1.7b'
  $env:OLLAMA_PLANNER_MODEL = 'qwen3.5:4b'
  $env:OLLAMA_DEEP_MODEL = 'qwen3.5:9b'
  $env:EMBEDDING_MODEL = 'embeddinggemma:latest'
  $env:OLLAMA_NUM_CTX = [string]$ContextLimit
  $env:AI_CORE_CONTEXT_LIMIT = [string]$ContextLimit
  $env:OLLAMA_NUM_PREDICT = '1024'
  $servicePorts = Get-FreeLoopbackPortPair
  $env:SYSTEM_SUPERVISOR_API_PORT = [string]$servicePorts.api
  $env:SYSTEM_SUPERVISOR_GATEWAY_PORT = [string]$servicePorts.gateway
  if ($EnableMemoryProbe) {
    $env:REV4_LIVE_MEMORY_MODE = 'true'
  }
  else {
    Remove-Item Env:REV4_LIVE_MEMORY_MODE -ErrorAction SilentlyContinue
  }
  Write-Output (ConvertTo-Json -Compress ([ordered]@{
        ollamaPid = $isolatedServer.Id
        ollamaEndpoint = $hostAddress
        modelTags = $models
        contextLimit = $ContextLimit
        apiPort = $servicePorts.api
        gatewayPort = $servicePorts.gateway
        gpuFreeMiB = $gpuFreeMiB
        hostFreeGiB = [math]::Round($hostFreeBytes / 1GB, 2)
        placement = 'automatic'
        maxLoadedModels = 1
        memoryProbeEnabled = [bool]$EnableMemoryProbe
      }))

  if (!$SkipRouterEvaluation) {
    $env:HYBRID_REQUIRE_ISOLATED = 'true'
    $env:HYBRID_EVALUATION_OUTPUT_DIRECTORY = Join-Path $repoRoot 'docs\evidence\D05'
    $env:HYBRID_EVALUATION_COMPACT = 'true'
    $routerEvaluationStartedAt = Get-Date
    & node.exe (Join-Path $repoRoot 'scripts\evaluate-hybrid-intent-router.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'Hybrid routing failed; the live System test was not started.' }
    $routerEvidence = Get-ChildItem -LiteralPath $env:HYBRID_EVALUATION_OUTPUT_DIRECTORY `
      -Filter 'hybrid-intent-qualification-*.json' -File |
      Where-Object { $_.LastWriteTime -ge $routerEvaluationStartedAt } |
      Sort-Object LastWriteTime -Descending |
      Select-Object -First 1
    if (!$routerEvidence) { throw 'The live Router evaluation did not produce a fresh qualification artifact.' }
    $env:REV4_P08_ROUTER_QUALIFICATION_ARTIFACT = $routerEvidence.FullName
  }

  # The Router evaluator loads models outside the Gateway resource guard. Its
  # Ollama server is isolated and owned by this runner, so release only models
  # listed by that isolated server before the new Gateway guard starts.
  Clear-IsolatedOllamaModels -OwnerProcessId $isolatedServer.Id -KnownModels $models
  $postRouterFreeBytes = [int64](Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory * 1024
  $postRouterGpuLine = & nvidia-smi --query-gpu=memory.used,memory.total --format=csv,noheader,nounits
  if ($LASTEXITCODE -ne 0) { throw 'Unable to capture the post-Router GPU preflight.' }
  $postRouterGpuParts = @(($postRouterGpuLine | Select-Object -First 1) -split ',' | ForEach-Object { [double]$_.Trim() })
  if ($postRouterGpuParts.Count -lt 2) { throw 'Post-Router GPU output was malformed.' }
  $postRouterGpuFreeMiB = $postRouterGpuParts[1] - $postRouterGpuParts[0]
  if ($postRouterFreeBytes -lt $minimumFreeRamBytes -or $postRouterGpuFreeMiB -lt 4096) {
    throw "Live P08 stopped after Router cleanup: free GPU $postRouterGpuFreeMiB MiB; free host RAM $([math]::Round($postRouterFreeBytes / 1GB, 2)) GiB; required GPU 4096 MiB and host RAM $([math]::Round($minimumFreeRamBytes / 1GB, 0)) GiB."
  }
  Write-Output (ConvertTo-Json -Compress ([ordered]@{
        phase = 'post-router-model-unload-preflight'
        unloadedModelCount = @(Get-LoadedOllamaModels).Count
        gpuFreeMiB = $postRouterGpuFreeMiB
        hostFreeGiB = [math]::Round($postRouterFreeBytes / 1GB, 2)
      }))

  npm run test:rev4:p08:live
  $testExit = $LASTEXITCODE
}
catch {
  Write-Error $_
  $testExit = 1
}
finally {
  if ($isolatedServer) {
    try {
      foreach ($model in @(Get-LoadedOllamaModels)) {
        $unloadBody = @{ model = $model.name; prompt = ''; stream = $false; keep_alive = 0 } |
          ConvertTo-Json -Compress
        $null = Invoke-RestMethod -Uri "http://$hostAddress/api/generate" -Method Post `
          -ContentType 'application/json' -Body $unloadBody -TimeoutSec 60
      }
      $unloadDeadline = (Get-Date).AddSeconds(30)
      do {
        Start-Sleep -Milliseconds 500
        $loaded = @(Get-LoadedOllamaModels)
      } while ($loaded.Count -gt 0 -and (Get-Date) -lt $unloadDeadline)
      if ($loaded.Count -gt 0) { throw 'Could not unload isolated P08 models before shutdown.' }
    }
    catch { Write-Output "ISOLATED_MODEL_UNLOAD_CHECK_FAILED: $($_.Exception.Message)" }

    # Ollama may reap a runner a moment after /api/ps reports it unloaded.
    # Retry the ownership snapshot briefly so a transient CIM race does not
    # strand the isolated server; unknown descendants still cause refusal.
    $ownershipDeadline = (Get-Date).AddSeconds(10)
    do {
      $rootProcess = Get-CimInstance Win32_Process -Filter "ProcessId = $($isolatedServer.Id)"
      $rootIsExpected = !$rootProcess -or (
        $rootProcess.ExecutablePath -eq $ollamaExe -and
        $rootProcess.CommandLine -match '(^|\s)serve(\s|$)'
      )
      $descendants = @(Get-OwnedOllamaDescendants -RootProcessId $isolatedServer.Id)
      $unsafeDescendants = @($descendants | Where-Object {
          if (!$_.ExecutablePath) { return $true }
          if ($_.ExecutablePath.StartsWith('D:\Ollama\', [StringComparison]::OrdinalIgnoreCase)) { return $false }
          !($_.Name -eq 'conhost.exe' -and
            [int]$_.ParentProcessId -eq $isolatedServer.Id -and
            $_.ExecutablePath -eq (Join-Path $env:WINDIR 'System32\conhost.exe'))
        })
      $listenerOwners = @(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue |
        Select-Object -ExpandProperty OwningProcess -Unique)
      $listenerIsOwned = $listenerOwners.Count -eq 0 -or $listenerOwners -contains $isolatedServer.Id
      if ($rootIsExpected -and $listenerIsOwned -and $unsafeDescendants.Count -eq 0) { break }
      Start-Sleep -Milliseconds 250
    } while ((Get-Date) -lt $ownershipDeadline)

    if ($rootIsExpected -and $listenerIsOwned -and $unsafeDescendants.Count -eq 0) {
      foreach ($child in $descendants) {
        if (Get-Process -Id $child.ProcessId -ErrorAction SilentlyContinue) {
          Stop-Process -Id $child.ProcessId -ErrorAction SilentlyContinue
        }
      }
      if ($listenerOwners.Count -eq 0 -or $listenerOwners -contains $isolatedServer.Id) {
        if (Get-Process -Id $isolatedServer.Id -ErrorAction SilentlyContinue) {
          Stop-Process -Id $isolatedServer.Id -ErrorAction SilentlyContinue
        }
      }
    }
    else {
      Write-Output 'REFUSED_TO_STOP: An Ollama child did not resolve inside D:\Ollama; PID evidence is retained.'
    }

    $closeDeadline = (Get-Date).AddSeconds(20)
    while ((Get-Date) -lt $closeDeadline -and
      @(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue).Count -gt 0) {
      Start-Sleep -Milliseconds 250
    }
    $remainingListener = @(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue)
    if ($remainingListener.Count -eq 0) {
      Remove-Item -LiteralPath $pidPath -ErrorAction SilentlyContinue
      Write-Output 'Isolated Ollama port 11435 is closed.'
    }
    else {
      Write-Output "Isolated Ollama remains on 11435; PID record retained at $pidPath."
    }
  }
}

exit $testExit
