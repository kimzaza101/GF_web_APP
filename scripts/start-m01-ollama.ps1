param(
  [switch]$Stop,
  [ValidateSet('m01', 'p08', 'eg2')]
  [string]$ModelStore = 'm01'
)

$ErrorActionPreference = 'Stop'
$repoRoot = 'D:\GF_web_APP'
$root = if ($ModelStore -eq 'p08') {
  Join-Path $repoRoot '.cache\d05-isolated-models'
}
elseif ($ModelStore -eq 'eg2') {
  Join-Path $repoRoot '.cache\m01-embeddinggemma2-models'
}
else {
  Join-Path $repoRoot '.cache\m01-ollama-models'
}
$expectedModelDigest = if ($ModelStore -eq 'eg2') {
  'b1c5cd86ea5c215099d4f3a1564ab8e7ec897c87f1b87cac92c1713254e3f995'
}
else { '' }
$port = 11435
$hostAddress = "127.0.0.1:$port"
$runSuffix = Get-Date -Format 'yyyyMMddTHHmmssfff'
$stdoutPath = "D:\GF_web_APP\.cache\m01-ollama-$runSuffix.stdout.log"
$stderrPath = "D:\GF_web_APP\.cache\m01-ollama-$runSuffix.stderr.log"
$pidPath = 'D:\GF_web_APP\.cache\m01-ollama.pid'
$modelStoreStatePath = 'D:\GF_web_APP\.cache\m01-ollama-model-store.txt'
$tempRoot = 'D:\GF_web_APP\.cache\tmp'

function Assert-OnlyM01ModelInventory([string[]]$Names) {
  $manifestPath = Join-Path $root 'manifests-v2\ollama.com\library\embeddinggemma\latest'
  if (!(Test-Path -LiteralPath $manifestPath -PathType Leaf)) {
    throw 'Isolated EmbeddingGemma runner manifest is missing.'
  }
  try {
    $manifest = Get-Content -Raw -LiteralPath $manifestPath | ConvertFrom-Json -ErrorAction Stop
  }
  catch {
    throw 'Isolated EmbeddingGemma runner manifest is invalid.'
  }

  $allowed = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
  [void]$allowed.Add('embeddinggemma:latest')
  foreach ($variant in @($manifest.manifests)) {
    if ($variant.runner -notmatch '^[a-z0-9_-]{1,40}$' -or
        $variant.digest -notmatch '^sha256:([0-9a-f]{64})$') {
      throw 'Isolated EmbeddingGemma runner manifest contains an invalid variant.'
    }
    [void]$allowed.Add("$($variant.runner):$($Matches[1])")
  }

  if (!($Names -contains 'embeddinggemma:latest')) {
    throw 'EmbeddingGemma is absent from the isolated Ollama inventory.'
  }
  $unexpected = @($Names | Where-Object { !$allowed.Contains($_) } | Select-Object -Unique)
  if ($unexpected.Count -gt 0) {
    throw "Unexpected model inventory outside EmbeddingGemma's declared runners: $($unexpected -join ', ')"
  }
}

function Assert-P08MemoryProfile([string[]]$Names) {
  if (!($Names -contains 'embeddinggemma:latest')) {
    throw 'The P08 isolated store has no EmbeddingGemma tag.'
  }
  $manifestPath = Join-Path $root 'manifests-v2\ollama.com\library\embeddinggemma\latest'
  try {
    $manifest = Get-Content -Raw -LiteralPath $manifestPath | ConvertFrom-Json -ErrorAction Stop
  }
  catch {
    throw 'The P08 EmbeddingGemma manifest list is missing or invalid.'
  }
  $llamacppVariants = @($manifest.manifests | Where-Object {
      $_.runner -eq 'llamacpp' -and $_.digest -match '^sha256:([0-9a-f]{64})$'
    })
  if ($llamacppVariants.Count -ne 1) {
    throw 'The P08 EmbeddingGemma manifest does not declare exactly one llama.cpp profile.'
  }
  $script:expectedModelDigest = $llamacppVariants[0].digest.Substring(7)
}

function Assert-EmbeddingGemma2Candidate([string[]]$Names) {
  $expectedTag = 'embeddinggemma-2:270m'
  $expectedManifestDigest = 'b1c5cd86ea5c215099d4f3a1564ab8e7ec897c87f1b87cac92c1713254e3f995'
  $expectedConfigDigest = 'sha256:0560717b09fab5091a68f4709daeba91600fcdfa60356244ccaf967478314a66'
  $expectedModelDigest = 'sha256:6f1bd4ac6c5df7444f9cca7ca36cafe6cfa34cd6f49fefb1e0b4be8143aed8bc'
  $manifestPath = Join-Path $root 'manifests-v2\ollama.com\library\embeddinggemma-2\270m'
  if (!(Test-Path -LiteralPath $manifestPath -PathType Leaf)) {
    throw 'Isolated EmbeddingGemma 2 candidate manifest is missing.'
  }
  if ((Get-FileHash -LiteralPath $manifestPath -Algorithm SHA256).Hash.ToLowerInvariant() -ne $expectedManifestDigest) {
    throw 'Isolated EmbeddingGemma 2 manifest does not match the pinned tag digest.'
  }
  try {
    $manifest = Get-Content -Raw -LiteralPath $manifestPath | ConvertFrom-Json -ErrorAction Stop
  }
  catch {
    throw 'Isolated EmbeddingGemma 2 manifest is invalid.'
  }
  if ($manifest.schemaVersion -ne 2 -or $manifest.config.digest -ne $expectedConfigDigest -or
      @($manifest.layers).Count -ne 1 -or $manifest.layers[0].digest -ne $expectedModelDigest) {
    throw 'Isolated EmbeddingGemma 2 manifest contents do not match the pinned profile.'
  }
  foreach ($digest in @($expectedConfigDigest, $expectedModelDigest)) {
    $blob = Join-Path $root ('blobs\sha256-' + $digest.Substring(7))
    if (!(Test-Path -LiteralPath $blob -PathType Leaf) -or
        (Get-FileHash -LiteralPath $blob -Algorithm SHA256).Hash.ToLowerInvariant() -ne $digest.Substring(7)) {
      throw 'An isolated EmbeddingGemma 2 model blob is missing or has the wrong digest.'
    }
  }
  if (!($Names -contains $expectedTag)) {
    throw 'The isolated Ollama inventory does not contain the pinned EmbeddingGemma 2 tag.'
  }
  $unexpected = @($Names | Where-Object { $_ -ne $expectedTag } | Select-Object -Unique)
  if ($unexpected.Count -gt 0) {
    throw 'The EmbeddingGemma 2 M01 store contains an unexpected model tag.'
  }
  $script:expectedModelDigest = $expectedManifestDigest
}

function Stop-M01OwnedRunnerProcesses([int]$ServerProcessId, [datetime]$ServerStartTime) {
  $children = @(Get-CimInstance Win32_Process | Where-Object ParentProcessId -eq $ServerProcessId)
  $runners = @($children | Where-Object Name -eq 'llama-server.exe')
  $consoleHosts = @($children | Where-Object Name -eq 'conhost.exe')
  if ($runners.Count -gt 1 -or @($children | Where-Object {
        $_.Name -notin @('llama-server.exe', 'conhost.exe')
      }).Count -gt 0) {
    throw 'M01 cleanup found an unexpected direct child of the isolated Ollama server.'
  }
  if (@($consoleHosts | Where-Object {
        $_.ExecutablePath -ne 'C:\Windows\System32\conhost.exe' -or
        $_.CreationDate -lt $ServerStartTime
      }).Count -gt 0) {
    throw 'M01 cleanup refused a console host that does not belong to this isolated Ollama server.'
  }

  foreach ($runner in $runners) {
    $modelPrefix = "--model $root\blobs\"
    if ($runner.ExecutablePath -ne 'D:\Ollama\lib\ollama\llama-server.exe' -or
        $runner.CommandLine -notlike "*$modelPrefix*" -or
        $runner.CommandLine -notlike '*--host 127.0.0.1*' -or
        $runner.CreationDate -lt $ServerStartTime) {
      throw 'M01 cleanup refused a runner outside the isolated model store or loopback host.'
    }
    $runnerChildren = @(Get-CimInstance Win32_Process | Where-Object ParentProcessId -eq $runner.ProcessId)
    if (@($runnerChildren | Where-Object {
          $_.Name -ne 'conhost.exe' -or $_.ExecutablePath -ne 'C:\Windows\System32\conhost.exe' -or
          $_.CreationDate -lt $runner.CreationDate
        }).Count -gt 0) {
      throw 'M01 cleanup found an unexpected child of the isolated model runner.'
    }
    $connections = @(Get-NetTCPConnection -OwningProcess $runner.ProcessId -ErrorAction SilentlyContinue)
    if (@($connections | Where-Object {
          $_.LocalAddress -ne '127.0.0.1' -or $_.RemoteAddress -notin @('127.0.0.1', '0.0.0.0')
        }).Count -gt 0) {
      throw 'M01 cleanup refused a runner with a non-loopback network connection.'
    }

    Stop-Process -Id $runner.ProcessId
    $deadline = (Get-Date).AddSeconds(10)
    while ((Get-Date) -lt $deadline -and (Get-Process -Id $runner.ProcessId -ErrorAction SilentlyContinue)) {
      Start-Sleep -Milliseconds 200
    }
    if (Get-Process -Id $runner.ProcessId -ErrorAction SilentlyContinue) {
      throw 'M01 cleanup could not stop the isolated model runner.'
    }

    $remainingRunnerChildren = @(Get-CimInstance Win32_Process | Where-Object ParentProcessId -eq $runner.ProcessId)
    foreach ($child in $remainingRunnerChildren) {
      if ($child.Name -ne 'conhost.exe' -or $child.ExecutablePath -ne 'C:\Windows\System32\conhost.exe' -or
          $child.CreationDate -lt $runner.CreationDate) {
        throw 'M01 cleanup refused a console process that no longer matches the isolated runner.'
      }
      Stop-Process -Id $child.ProcessId
    }
    if (@(Get-CimInstance Win32_Process | Where-Object ParentProcessId -eq $runner.ProcessId).Count -gt 0) {
      throw 'M01 cleanup left a child of the isolated model runner.'
    }
  }
}

function Stop-M01ServerAfterStartupFailure([int]$ProcessId, [datetime]$StartedAt) {
  $process = Get-CimInstance Win32_Process -Filter "ProcessId = $ProcessId"
  $listeners = @(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue)
  if ($process) {
    if ($process.ExecutablePath -ne 'D:\Ollama\ollama.exe' -or
        $process.CommandLine -notmatch '(^|\s)serve(\s|$)') {
      throw 'M01 startup cleanup refused a PID that no longer matches the owned Ollama server.'
    }
    if ($listeners.Count -gt 1 -or @($listeners | Where-Object {
          $_.LocalAddress -ne '127.0.0.1' -or $_.OwningProcess -ne $ProcessId
        }).Count -gt 0) {
      throw 'M01 startup cleanup refused an unexpected listener owner or bind address.'
    }
  }
  elseif ($listeners.Count -gt 0) {
    throw 'M01 startup cleanup found a listener after the server process exited.'
  }

  $processStartTime = if ($process) { [datetime]$process.CreationDate } else { $StartedAt }
  Stop-M01OwnedRunnerProcesses $ProcessId $processStartTime
  if ($process) {
    Stop-Process -Id $ProcessId
    $deadline = (Get-Date).AddSeconds(10)
    while ((Get-Date) -lt $deadline -and (Get-Process -Id $ProcessId -ErrorAction SilentlyContinue)) {
      Start-Sleep -Milliseconds 200
    }
    if (Get-Process -Id $ProcessId -ErrorAction SilentlyContinue) {
      throw 'M01 startup cleanup could not stop the owned Ollama server.'
    }
  }
  $remainingConsoleHosts = @(Get-CimInstance Win32_Process | Where-Object ParentProcessId -eq $ProcessId)
  foreach ($child in $remainingConsoleHosts) {
    if ($child.Name -ne 'conhost.exe' -or
        $child.ExecutablePath -ne 'C:\Windows\System32\conhost.exe' -or
        $child.CreationDate -lt $processStartTime) {
      throw 'M01 startup cleanup refused a process that no longer matches the stopped Ollama server.'
    }
    Stop-Process -Id $child.ProcessId
  }
  if (@(Get-CimInstance Win32_Process | Where-Object ParentProcessId -eq $ProcessId).Count -gt 0) {
    throw 'M01 startup cleanup left a child of the isolated Ollama server.'
  }
  if (@(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue).Count -gt 0) {
    throw 'M01 startup cleanup left a listener open.'
  }
  if (Test-Path -LiteralPath $pidPath) {
    if ([int](Get-Content -Raw -LiteralPath $pidPath) -ne $ProcessId) {
      throw 'M01 startup cleanup refused a PID record that changed unexpectedly.'
    }
    Remove-Item -LiteralPath $pidPath
  }
  if (Test-Path -LiteralPath $modelStoreStatePath) {
    if ((Get-Content -Raw -LiteralPath $modelStoreStatePath).Trim() -ne $ModelStore) {
      throw 'M01 startup cleanup refused a model-store record that changed unexpectedly.'
    }
    Remove-Item -LiteralPath $modelStoreStatePath
  }
}

if ($Stop) {
  if (!(Test-Path -LiteralPath $pidPath)) {
    throw 'No recorded M01 isolated Ollama PID; refusing to search or stop processes.'
  }
  if (!(Test-Path -LiteralPath $modelStoreStatePath)) {
    throw 'No recorded M01 model-store identity; refusing to stop the server.'
  }
  $recordedModelStore = (Get-Content -Raw -LiteralPath $modelStoreStatePath).Trim()
  if ($recordedModelStore -notin @('m01', 'p08', 'eg2')) {
    throw 'Recorded M01 model-store identity is invalid; refusing to stop the server.'
  }
  $root = if ($recordedModelStore -eq 'p08') {
    Join-Path $repoRoot '.cache\d05-isolated-models'
  }
  elseif ($recordedModelStore -eq 'eg2') {
    Join-Path $repoRoot '.cache\m01-embeddinggemma2-models'
  }
  else {
    Join-Path $repoRoot '.cache\m01-ollama-models'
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
  Stop-M01OwnedRunnerProcesses $recordedPid ([datetime]$process.CreationDate)
  Stop-Process -Id $recordedPid
  $deadline = (Get-Date).AddSeconds(10)
  while ((Get-Date) -lt $deadline -and (Get-Process -Id $recordedPid -ErrorAction SilentlyContinue)) {
    Start-Sleep -Milliseconds 200
  }
  if (Get-Process -Id $recordedPid -ErrorAction SilentlyContinue) {
    throw 'Could not stop the owned M01 Ollama server.'
  }
  $remainingConsoleHosts = @(Get-CimInstance Win32_Process | Where-Object ParentProcessId -eq $recordedPid)
  foreach ($child in $remainingConsoleHosts) {
    if ($child.Name -ne 'conhost.exe' -or
        $child.ExecutablePath -ne 'C:\Windows\System32\conhost.exe' -or
        $child.CreationDate -lt [datetime]$process.CreationDate) {
      throw 'M01 cleanup refused a process that no longer matches the stopped Ollama server.'
    }
    Stop-Process -Id $child.ProcessId
  }
  if (@(Get-CimInstance Win32_Process | Where-Object ParentProcessId -eq $recordedPid).Count -gt 0) {
    throw 'M01 cleanup left a child of the isolated Ollama server.'
  }
  if (@(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue).Count -gt 0) {
    throw 'M01 cleanup left a listener open.'
  }
  Remove-Item -LiteralPath $pidPath
  Remove-Item -LiteralPath $modelStoreStatePath
  Write-Output "Stopped isolated M01 Ollama PID $recordedPid on $hostAddress."
  exit 0
}

$requiredManifest = if ($ModelStore -eq 'eg2') {
  Join-Path $root 'manifests-v2\ollama.com\library\embeddinggemma-2\270m'
}
else {
  Join-Path $root 'manifests\registry.ollama.ai\library\embeddinggemma\latest'
}
if (!(Test-Path -LiteralPath $requiredManifest -PathType Leaf)) {
  throw 'Verified isolated embedding model manifest is missing.'
}
$listeners = @(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue)
if ($listeners.Count -gt 0) {
  throw "Port $port is already occupied; refusing to connect to or stop an unknown process."
}
if ((Test-Path -LiteralPath $pidPath) -or (Test-Path -LiteralPath $modelStoreStatePath)) {
  throw 'M01 server state artifact already exists; refusing to overwrite.'
}
New-Item -ItemType Directory -Path $tempRoot -Force | Out-Null
$env:OLLAMA_HOST = $hostAddress
$env:OLLAMA_MODELS = $root
$env:OLLAMA_MAX_LOADED_MODELS = '1'
$env:OLLAMA_NUM_PARALLEL = '1'
$env:OLLAMA_NOPRUNE = 'true'
$env:M01_EXPECTED_MODEL_DIGEST = ''
Remove-Item Env:OLLAMA_NUM_GPU, Env:OLLAMA_LLM_LIBRARY, Env:OLLAMA_VULKAN, Env:GGML_VK_VISIBLE_DEVICES -ErrorAction SilentlyContinue
$env:TEMP = $tempRoot
$env:TMP = $tempRoot
  $serverStartedAt = Get-Date
  $server = Start-Process -FilePath 'D:\Ollama\ollama.exe' -ArgumentList 'serve' `
  -WorkingDirectory 'D:\GF_web_APP' -WindowStyle Hidden -PassThru `
  -RedirectStandardOutput $stdoutPath -RedirectStandardError $stderrPath
try {
  Set-Content -LiteralPath $pidPath -Value $server.Id -NoNewline
  Set-Content -LiteralPath $modelStoreStatePath -Value $ModelStore -NoNewline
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
    throw "Isolated Ollama failed readiness; server PID $($server.Id), exit=$exitCode."
  }
  $tags = Invoke-RestMethod "http://$hostAddress/api/tags" -TimeoutSec 5
  $names = @($tags.models | ForEach-Object { [string]$_.name })
  if ($ModelStore -eq 'p08') {
    Assert-P08MemoryProfile $names
    $env:M01_EXPECTED_MODEL_DIGEST = $expectedModelDigest
  }
  elseif ($ModelStore -eq 'eg2') {
    Assert-EmbeddingGemma2Candidate $names
    $env:M01_EXPECTED_MODEL_DIGEST = $expectedModelDigest
  }
  else {
    Assert-OnlyM01ModelInventory $names
  }
  Write-Output "M01 isolated Ollama ready: PID=$($server.Id), host=$hostAddress, modelStore=$ModelStore, expectedDigest=$expectedModelDigest, tags=$($names -join ', '); evaluator verifies automatic GPU placement."
  Get-Content -Raw -LiteralPath $stderrPath -ErrorAction SilentlyContinue |
    Select-String -Pattern 'OLLAMA_MODELS|unused blobs|error|ERROR'
}
catch {
  $startError = $_
  try { Stop-M01ServerAfterStartupFailure $server.Id $serverStartedAt }
  catch { Write-Error "M01 startup cleanup failed: $($_.Exception.Message)" }
  throw $startError
}
