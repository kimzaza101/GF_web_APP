$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$BaseUrl = 'http://127.0.0.1:11435'
$IsolatedRoot = 'D:\GF_web_APP\.cache\d05-isolated-models'
$CacheRoot = 'D:\GF_web_APP\.cache'
$ServerLog = 'D:\GF_web_APP\.cache\d05-vram-ollama-20261009T105819.stderr.log'
$MinimumHeadroomMiB = 2048
$ConcurrentStartHeadroomMiB = 4096
$RunId = [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssfffZ', [Globalization.CultureInfo]::InvariantCulture)
$EvidenceDir = Split-Path -Parent $PSCommandPath
$RawPath = Join-Path $EvidenceDir "vram-co-residency-$RunId.json"
$CheckpointPath = Join-Path $EvidenceDir "vram-co-residency-$RunId.checkpoint.json"
$HashPath = "$RawPath.sha256"

if ($BaseUrl -ne 'http://127.0.0.1:11435') { throw 'Refusing to run against any endpoint other than isolated 11435.' }
if (!(Test-Path -LiteralPath $IsolatedRoot -PathType Container)) { throw "Isolated model root missing: $IsolatedRoot" }
if (!(Test-Path -LiteralPath $ServerLog -PathType Leaf)) { throw "Isolated startup log missing: $ServerLog" }
foreach ($path in @($RawPath, $CheckpointPath, $HashPath)) {
  if (Test-Path -LiteralPath $path) { throw "Refusing to overwrite existing evidence: $path" }
}

$env:TEMP = $CacheRoot
$env:TMP = $CacheRoot
$env:OLLAMA_MODELS = $IsolatedRoot
$env:D05_OLLAMA_BASE_URL = $BaseUrl

$script:Http = [System.Net.Http.HttpClient]::new()
$script:Http.Timeout = [TimeSpan]::FromMinutes(10)
$script:Results = [System.Collections.Generic.List[object]]::new()
$script:Data = [ordered]@{
  schema = 'd05-vram-co-residency-v1'
  runId = $RunId
  status = 'running'
  startedUtc = [DateTime]::UtcNow.ToString('o')
  startedLocal = (Get-Date).ToString('o')
  endpoint = $BaseUrl
  ollamaVersion = $null
  server = $null
  startup = $null
  environment = $null
  host = $null
  manifests = @()
  baseline = $null
  singleProfiles = @()
  coResident = $null
  final = $null
  limitations = @(
    'Hardware/runtime measurements only; no semantic score or P08 model selection.',
    'A deliberate OOM/VRAM exhaustion test is not run; recovery evidence is bounded to unload/reload at safe headroom.'
  )
  blocker = $null
  artifacts = $null
}

$Models = @(
  [pscustomobject]@{
    key = 'qwen35_9b_llamacpp'
    tag = 'llamacpp:c97eb11d70b1acdc88af01eef566c1fe4f7fbe93eb1afc06871132f293ff425a'
    apiDigest = 'c97eb11d70b1acdc88af01eef566c1fe4f7fbe93eb1afc06871132f293ff425a'
    manifestRelative = 'manifests\registry.ollama.ai\library\llamacpp\c97eb11d70b1acdc88af01eef566c1fe4f7fbe93eb1afc06871132f293ff425a'
    manifestSha256 = 'c97eb11d70b1acdc88af01eef566c1fe4f7fbe93eb1afc06871132f293ff425a'
    quantization = 'Q4_K_M'
  },
  [pscustomobject]@{
    key = 'qwen35_4b'
    tag = 'qwen3.5:4b'
    apiDigest = 'd8b0f5e9760cd1682034f292d7ef72ec46f432149be0df7574bf2d6e92e38c04'
    manifestRelative = 'manifests\registry.ollama.ai\library\qwen3.5\4b'
    manifestSha256 = 'e0b8c85c75aad2573ff49bec177ebb1013772fba665a53d64c04266439a2222d'
    quantization = 'Q4_K_M'
  }
)

function Get-ApiJson([string]$Path) {
  return Invoke-RestMethod -Uri "$BaseUrl$Path" -Method Get -TimeoutSec 20
}

function Get-ApiPs {
  $response = Get-ApiJson '/api/ps'
  return @($response.models)
}

function Get-GpuSample {
  $raw = & nvidia-smi.exe --query-gpu=name,memory.total,memory.used,memory.free --format=csv,noheader,nounits 2>$null
  if ($LASTEXITCODE -ne 0 -or !$raw) { throw 'nvidia-smi GPU memory query failed.' }
  $parts = @(([string]$raw).Trim() -split ',\s*')
  if ($parts.Count -lt 4) { throw "Unexpected nvidia-smi output: $raw" }
  return [pscustomobject]@{
    name = $parts[0]
    totalMiB = [int]$parts[1]
    usedMiB = [int]$parts[2]
    freeMiB = [int]$parts[3]
  }
}

function Get-ProcessSnapshot {
  $all = @(Get-CimInstance Win32_Process)
  $known = [System.Collections.Generic.List[int]]::new()
  $known.Add([int]$script:ServerPid)
  $changed = $true
  while ($changed) {
    $changed = $false
    foreach ($proc in $all) {
      if (($known -contains [int]$proc.ParentProcessId) -and !($known -contains [int]$proc.ProcessId)) {
        $known.Add([int]$proc.ProcessId)
        $changed = $true
      }
    }
  }

  $rows = [System.Collections.Generic.List[object]]::new()
  foreach ($id in $known) {
    $proc = $all | Where-Object { [int]$_.ProcessId -eq $id } | Select-Object -First 1
    if (!$proc) { continue }
    $rows.Add([pscustomobject]@{
      pid = [int]$proc.ProcessId
      parentPid = [int]$proc.ParentProcessId
      name = [string]$proc.Name
      executablePath = [string]$proc.ExecutablePath
      commandLine = [string]$proc.CommandLine
      workingSetBytes = [int64]$proc.WorkingSetSize
      privateBytes = [int64]$proc.PrivatePageCount
      role = if ([int]$proc.ProcessId -eq [int]$script:ServerPid) { 'ollama-server' } else { 'ollama-descendant' }
    })
  }

  $client = Get-CimInstance Win32_Process -Filter "ProcessId=$PID" -ErrorAction SilentlyContinue
  if ($client) {
    $rows.Add([pscustomobject]@{
      pid = [int]$client.ProcessId
      parentPid = [int]$client.ParentProcessId
      name = [string]$client.Name
      executablePath = [string]$client.ExecutablePath
      commandLine = [string]$client.CommandLine
      workingSetBytes = [int64]$client.WorkingSetSize
      privateBytes = [int64]$client.PrivatePageCount
      role = 'benchmark-client'
    })
  }
  return @($rows)
}

function Get-PerfSnapshot {
  return [pscustomobject]@{
    utc = [DateTime]::UtcNow.ToString('o')
    gpu = Get-GpuSample
    processes = Get-ProcessSnapshot
  }
}

function Get-HostMemory {
  $os = Get-CimInstance Win32_OperatingSystem
  return [pscustomobject]@{
    freeGiB = [Math]::Round(($os.FreePhysicalMemory / 1MB), 2)
    totalGiB = [Math]::Round(($os.TotalVisibleMemorySize / 1MB), 2)
    freeBytes = [int64]$os.FreePhysicalMemory * 1024
    totalBytes = [int64]$os.TotalVisibleMemorySize * 1024
  }
}

function Write-Checkpoint {
  $script:Data.updatedUtc = [DateTime]::UtcNow.ToString('o')
  $json = ConvertTo-Json -InputObject $script:Data -Depth 100
  [System.IO.File]::WriteAllText($CheckpointPath, $json, [System.Text.UTF8Encoding]::new($false))
}

function Get-ProcessPeaks($Snapshots) {
  $flat = foreach ($sample in $Snapshots) { foreach ($proc in $sample.processes) { $proc } }
  return @($flat | Group-Object pid | ForEach-Object {
    $items = @($_.Group)
    $maxWs = ($items | Measure-Object -Property workingSetBytes -Maximum).Maximum
    $maxPrivate = ($items | Measure-Object -Property privateBytes -Maximum).Maximum
    $last = $items[-1]
    [pscustomobject]@{
      pid = [int]$_.Name
      name = $last.name
      role = $last.role
      executablePath = $last.executablePath
      maxWorkingSetBytes = [int64]$maxWs
      maxPrivateBytes = [int64]$maxPrivate
      samples = $items.Count
    }
  })
}

function New-GenerateContent([string]$Tag, [int]$NumCtx, [int]$NumPredict, [int]$Seed) {
  $body = [ordered]@{
    model = $Tag
    prompt = 'Reply with a short Thai sentence saying you are ready.'
    stream = $false
    keep_alive = '10m'
    options = [ordered]@{
      num_ctx = $NumCtx
      num_predict = $NumPredict
      temperature = 0.1
      seed = $Seed
    }
  }
  $json = ConvertTo-Json -InputObject $body -Depth 20 -Compress
  return [System.Net.Http.StringContent]::new($json, [System.Text.Encoding]::UTF8, 'application/json')
}

function Convert-Response([System.Net.Http.HttpResponseMessage]$Response, [double]$ClientMs, $Samples, $Tag, $Kind, $NumCtx, $NumPredict, $ApiPsBefore) {
  $content = $Response.Content.ReadAsStringAsync().GetAwaiter().GetResult()
  if (!$Response.IsSuccessStatusCode) { throw "HTTP $([int]$Response.StatusCode) for $Tag/${Kind}: $content" }
  $result = $content | ConvertFrom-Json
  if ($result.error) { throw "Ollama error for $Tag/${Kind}: $($result.error)" }
  $apiPsAfter = Get-ApiPs
  $gpuRows = @($Samples | ForEach-Object { $_.gpu })
  $evalTokSec = $null
  if ([double]$result.eval_duration -gt 0) { $evalTokSec = [Math]::Round(([double]$result.eval_count / ([double]$result.eval_duration / 1e9)), 3) }
  $text = [string]$result.response
  if ($text.Length -gt 240) { $text = $text.Substring(0, 240) }
  return [pscustomobject]@{
    status = 'complete'
    model = $Tag
    kind = $Kind
    numCtx = $NumCtx
    numPredict = $NumPredict
    clientWallMs = [Math]::Round($ClientMs, 2)
    totalDurationMs = [Math]::Round(([double]$result.total_duration / 1e6), 2)
    loadDurationMs = [Math]::Round(([double]$result.load_duration / 1e6), 2)
    promptEvalCount = $result.prompt_eval_count
    promptEvalDurationNs = $result.prompt_eval_duration
    evalCount = $result.eval_count
    evalDurationNs = $result.eval_duration
    evalTokensPerSec = $evalTokSec
    doneReason = $result.done_reason
    responsePreview = $text
    apiPsBefore = $ApiPsBefore
    apiPsAfter = $apiPsAfter
    gpuPeakUsedMiB = if ($gpuRows.Count) { [int](($gpuRows | Measure-Object -Property usedMiB -Maximum).Maximum) } else { $null }
    gpuMinimumFreeMiB = if ($gpuRows.Count) { [int](($gpuRows | Measure-Object -Property freeMiB -Minimum).Minimum) } else { $null }
    processPeaks = Get-ProcessPeaks $Samples
    samples = @($Samples)
  }
}

function Invoke-TrackedGenerate([string]$Label, [string]$Tag, [int]$NumCtx, [int]$NumPredict, [string]$Kind, [int]$FreeGuardMiB = $MinimumHeadroomMiB) {
  $apiPsBefore = Get-ApiPs
  $content = New-GenerateContent $Tag $NumCtx $NumPredict 42005
  $cts = [System.Threading.CancellationTokenSource]::new()
  $timer = [Diagnostics.Stopwatch]::StartNew()
  $task = $script:Http.PostAsync("$BaseUrl/api/generate", $content, $cts.Token)
  $samples = [System.Collections.Generic.List[object]]::new()
  $aborted = $false
  $abortReason = $null
  $lastProcessSample = [DateTime]::UtcNow
  $samples.Add((Get-PerfSnapshot))
  while (!$task.IsCompleted) {
    Start-Sleep -Milliseconds 500
    $now = [DateTime]::UtcNow
    $snapshot = Get-PerfSnapshot
    $samples.Add($snapshot)
    if ($snapshot.gpu.freeMiB -lt $FreeGuardMiB) {
      $aborted = $true
      $abortReason = "Free VRAM $($snapshot.gpu.freeMiB) MiB fell below guard $FreeGuardMiB MiB."
      $cts.Cancel()
      break
    }
  }
  while (!$task.IsCompleted) { Start-Sleep -Milliseconds 250 }
  $timer.Stop()
  $samples.Add((Get-PerfSnapshot))
  if ($aborted) {
    return [pscustomobject]@{
      status = 'aborted-low-vram'
      model = $Tag
      kind = $Kind
      label = $Label
      numCtx = $NumCtx
      numPredict = $NumPredict
      clientWallMs = [Math]::Round($timer.Elapsed.TotalMilliseconds, 2)
      abortReason = $abortReason
      gpuPeakUsedMiB = [int](($samples | ForEach-Object { $_.gpu.usedMiB } | Measure-Object -Maximum).Maximum)
      gpuMinimumFreeMiB = [int](($samples | ForEach-Object { $_.gpu.freeMiB } | Measure-Object -Minimum).Minimum)
      processPeaks = Get-ProcessPeaks $samples
      samples = @($samples)
    }
  }
  try {
    $response = $task.GetAwaiter().GetResult()
    return Convert-Response $response $timer.Elapsed.TotalMilliseconds $samples $Tag $Kind $NumCtx $NumPredict $apiPsBefore
  } catch {
    return [pscustomobject]@{
      status = 'failed'
      model = $Tag
      kind = $Kind
      label = $Label
      numCtx = $NumCtx
      numPredict = $NumPredict
      clientWallMs = [Math]::Round($timer.Elapsed.TotalMilliseconds, 2)
      error = $_.Exception.Message
      apiPsBefore = $apiPsBefore
      apiPsAfter = Get-ApiPs
      gpuPeakUsedMiB = [int](($samples | ForEach-Object { $_.gpu.usedMiB } | Measure-Object -Maximum).Maximum)
      gpuMinimumFreeMiB = [int](($samples | ForEach-Object { $_.gpu.freeMiB } | Measure-Object -Minimum).Minimum)
      processPeaks = Get-ProcessPeaks $samples
      samples = @($samples)
    }
  } finally {
    $content.Dispose()
    $cts.Dispose()
  }
}

function Invoke-TrackedConcurrent($Requests, [int]$FreeGuardMiB = 3072) {
  $entries = [System.Collections.Generic.List[object]]::new()
  foreach ($request in $Requests) {
    $apiPsBefore = Get-ApiPs
    $content = New-GenerateContent $request.tag $request.numCtx $request.numPredict 42005
    $cts = [System.Threading.CancellationTokenSource]::new()
    $startUtc = [DateTime]::UtcNow
    $task = $script:Http.PostAsync("$BaseUrl/api/generate", $content, $cts.Token)
    $entries.Add([pscustomobject]@{ request = $request; content = $content; cts = $cts; task = $task; startUtc = $startUtc; apiPsBefore = $apiPsBefore })
  }
  $samples = [System.Collections.Generic.List[object]]::new()
  $samples.Add((Get-PerfSnapshot))
  $aborted = $false
  $abortReason = $null
  while (@($entries | Where-Object { !$_.task.IsCompleted }).Count -gt 0) {
    Start-Sleep -Milliseconds 500
    $snapshot = Get-PerfSnapshot
    $snapshot | Add-Member -NotePropertyName apiPs -NotePropertyValue (Get-ApiPs)
    $samples.Add($snapshot)
    if ($snapshot.gpu.freeMiB -lt $FreeGuardMiB) {
      $aborted = $true
      $abortReason = "Concurrent requests cancelled: free VRAM $($snapshot.gpu.freeMiB) MiB fell below guard $FreeGuardMiB MiB."
      foreach ($entry in $entries) { $entry.cts.Cancel() }
      break
    }
  }
  while (@($entries | Where-Object { !$_.task.IsCompleted }).Count -gt 0) { Start-Sleep -Milliseconds 250 }
  $results = [System.Collections.Generic.List[object]]::new()
  foreach ($entry in $entries) {
    $wallMs = ([DateTime]::UtcNow - $entry.startUtc).TotalMilliseconds
    try {
      if ($aborted) { throw $abortReason }
      $response = $entry.task.GetAwaiter().GetResult()
      $results.Add((Convert-Response $response $wallMs $samples $entry.request.tag 'concurrent' $entry.request.numCtx $entry.request.numPredict $entry.apiPsBefore))
    } catch {
      $results.Add([pscustomobject]@{ status = if ($aborted) { 'aborted-low-vram' } else { 'failed' }; model = $entry.request.tag; kind = 'concurrent'; numCtx = $entry.request.numCtx; numPredict = $entry.request.numPredict; clientWallMs = [Math]::Round($wallMs, 2); error = $_.Exception.Message })
    } finally {
      $entry.content.Dispose()
      $entry.cts.Dispose()
    }
  }
  return [pscustomobject]@{
    status = if ($aborted) { 'aborted-low-vram' } elseif (($results | Where-Object { $_.status -ne 'complete' }).Count -gt 0) { 'partial' } else { 'complete' }
    abortReason = $abortReason
    startUtc = ($entries | Select-Object -First 1).startUtc.ToString('o')
    endUtc = [DateTime]::UtcNow.ToString('o')
    requestResults = @($results)
    sharedGpuPeakUsedMiB = [int](($samples | ForEach-Object { $_.gpu.usedMiB } | Measure-Object -Maximum).Maximum)
    sharedGpuMinimumFreeMiB = [int](($samples | ForEach-Object { $_.gpu.freeMiB } | Measure-Object -Minimum).Minimum)
    samples = @($samples)
  }
}

function Unload-Model([string]$Tag) {
  $body = ConvertTo-Json -InputObject @{ model = $Tag; keep_alive = 0; prompt = ''; stream = $false } -Compress
  $response = Invoke-RestMethod -Uri "$BaseUrl/api/generate" -Method Post -ContentType 'application/json' -Body $body -TimeoutSec 90
  if ($response.error) { throw "Unload failed for ${Tag}: $($response.error)" }
  $deadline = [DateTime]::UtcNow.AddSeconds(30)
  do {
    $ps = Get-ApiPs
    if (!(@($ps | Where-Object { $_.name -eq $Tag -or $_.model -eq $Tag }).Count)) { return [pscustomobject]@{ tag = $Tag; status = 'unloaded'; apiPs = $ps } }
    Start-Sleep -Milliseconds 500
  } while ([DateTime]::UtcNow -lt $deadline)
  throw "Timed out waiting for $Tag to unload on isolated 11435."
}

function Verify-IsolatedModels {
  $tags = (Get-ApiJson '/api/tags').models
  $manifestRows = [System.Collections.Generic.List[object]]::new()
  $allBlobDigests = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
  foreach ($definition in $Models) {
    $entry = $tags | Where-Object { $_.name -eq $definition.tag } | Select-Object -First 1
    if (!$entry) { throw "Required isolated tag missing: $($definition.tag)" }
    if ($entry.digest -ne $definition.apiDigest) { throw "API tag digest changed for $($definition.tag): $($entry.digest)" }
    if ($entry.details.quantization_level -ne $definition.quantization) { throw "Quantization mismatch for $($definition.tag)." }
    $manifest = Join-Path $IsolatedRoot $definition.manifestRelative
    if (!(Test-Path -LiteralPath $manifest -PathType Leaf)) { throw "Missing isolated manifest: $manifest" }
    $manifestHash = (Get-FileHash -LiteralPath $manifest -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($manifestHash -ne $definition.manifestSha256) { throw "Manifest file SHA mismatch for $($definition.tag): $manifestHash" }
    $manifestObject = Get-Content -LiteralPath $manifest -Raw | ConvertFrom-Json
    if ($definition.tag -eq 'qwen3.5:4b') {
      $apiManifestLayer = @($manifestObject.layers | Where-Object { $_.mediaType -eq 'application/vnd.docker.distribution.manifest.v2+json' })
      if ($apiManifestLayer.Count -ne 1 -or $apiManifestLayer[0].digest -ne "sha256:$($definition.apiDigest)") {
        throw 'qwen3.5:4b API digest does not match its manifest-list child digest layer.'
      }
    }
    $refs = @($manifestObject.config.digest)
    foreach ($layer in $manifestObject.layers) { $refs += $layer.digest }
    $refs = @($refs | Where-Object { $_ } | Sort-Object -Unique)
    $refRows = [System.Collections.Generic.List[object]]::new()
    foreach ($digest in $refs) {
      $hex = $digest -replace '^sha256:', ''
      $blobPath = Join-Path $IsolatedRoot "blobs\sha256-$hex"
      if (!(Test-Path -LiteralPath $blobPath -PathType Leaf)) { throw "Missing blob $digest for $($definition.tag)" }
      $hash = (Get-FileHash -LiteralPath $blobPath -Algorithm SHA256).Hash.ToLowerInvariant()
      if ($hash -ne $hex) { throw "Blob hash mismatch for ${digest}: $hash" }
      [void]$allBlobDigests.Add($digest)
      $refRows.Add([pscustomobject]@{ digest = $digest; bytes = (Get-Item -LiteralPath $blobPath).Length; sha256 = $hash })
    }
    $manifestRows.Add([pscustomobject]@{
      tag = $definition.tag
      apiDigest = $entry.digest
      apiSizeBytes = $entry.size
      format = $entry.details.format
      family = $entry.details.family
      quantization = $entry.details.quantization_level
      runner = $entry.details.runner
      manifestPath = $manifest
      manifestSha256 = $manifestHash
      configDigest = $manifestObject.config.digest
      layerCount = $manifestObject.layers.Count
      uniqueBlobRefs = @($refRows)
    })
  }
  $registeredManifests = @(Get-ChildItem -LiteralPath (Join-Path $IsolatedRoot 'manifests\registry.ollama.ai') -File -Recurse)
  if ($registeredManifests.Count -ne 2) { throw "Expected exactly 2 registry manifests; found $($registeredManifests.Count)." }
  $blobFiles = @(Get-ChildItem -LiteralPath (Join-Path $IsolatedRoot 'blobs') -File)
  if ($blobFiles.Count -ne $allBlobDigests.Count) { throw "Unexpected isolated blob count: found $($blobFiles.Count), refs $($allBlobDigests.Count)." }
  return @($manifestRows)
}

function Assert-OnlyExpectedModelsLoaded {
  $expectedTags = @($Models | ForEach-Object { $_.tag })
  $loaded = Get-ApiPs
  $unexpected = @($loaded | Where-Object { ($expectedTags -notcontains $_.name) -and ($expectedTags -notcontains $_.model) })
  if ($unexpected.Count) { throw "Unexpected model(s) resident on isolated 11435; refusing to unload: $($unexpected.name -join ', ')" }
  return @($loaded)
}

function Run-SingleProfile([string]$CandidateKey, [string]$Tag, [int]$NumCtx, [int]$NumPredict) {
  $label = "$CandidateKey-$NumCtx-$NumPredict"
  $loaded = Assert-OnlyExpectedModelsLoaded
  if ($loaded.Count) { throw "Single profile $label requires an empty isolated runner; found $($loaded.name -join ', ')." }
  $before = Get-GpuSample
  $row = [ordered]@{
    candidate = $CandidateKey
    model = $Tag
    numCtx = $NumCtx
    numPredict = $NumPredict
    status = 'running'
    startFreeMiB = $before.freeMiB
    cold = $null
    warm = @()
    coldAfterApiPs = @()
    warmAfterApiPs = @()
    unload = $null
    blocker = $null
  }
  if ($before.freeMiB -lt ($MinimumHeadroomMiB + 2048)) {
    $row.status = 'skipped-low-baseline-headroom'
    $row.blocker = "Free VRAM $($before.freeMiB) MiB is below the conservative single-load gate."
    return [pscustomobject]$row
  }
  Write-Output "PROFILE start $label; baseline free VRAM $($before.freeMiB) MiB"
  $cold = Invoke-TrackedGenerate $label $Tag $NumCtx $NumPredict 'cold' $MinimumHeadroomMiB
  $row.cold = $cold
  if ($cold.status -ne 'complete') {
    $row.status = $cold.status
    $row.blocker = $cold.error
    $row.coldAfterApiPs = @(Get-ApiPs)
    $script:Data.singleProfiles += [pscustomobject]$row
    Write-Checkpoint
    throw "Cold profile failed/aborted: $label"
  }
  $row.coldAfterApiPs = @(Get-ApiPs)
  for ($repeat = 1; $repeat -le 3; $repeat++) {
    $gpu = Get-GpuSample
    if ($gpu.freeMiB -lt $MinimumHeadroomMiB) {
      $row.blocker = "Warm repeat $repeat not started; free VRAM $($gpu.freeMiB) MiB is below guard."
      break
    }
    $warm = Invoke-TrackedGenerate "$label-warm-$repeat" $Tag $NumCtx $NumPredict "warm-$repeat" $MinimumHeadroomMiB
    $row.warm += $warm
    $row.warmAfterApiPs = @(Get-ApiPs)
    if ($warm.status -ne 'complete') {
      $row.blocker = $warm.error
      break
    }
  }
  $row.status = if ($row.blocker) { 'partial' } elseif ($row.warm.Count -eq 3) { 'complete' } else { 'partial' }
  $row.unload = Unload-Model $Tag
  $script:Data.singleProfiles += [pscustomobject]$row
  Write-Checkpoint
  Write-Output "PROFILE done $label; status=$($row.status)"
  if ($row.status -ne 'complete') { throw "Profile incomplete: $label" }
  return [pscustomobject]$row
}

function Run-CoResident {
  $tag9 = $Models[0].tag
  $tag4 = $Models[1].tag
  $row = [ordered]@{
    status = 'running'
    numCtx = 8192
    numPredictForSingleRequests = 256
    candidates = @($Models | ForEach-Object { [pscustomobject]@{ tag = $_.tag; apiDigest = $_.apiDigest } })
    coldLoads = @()
    residentApiPs = @()
    residentGpu = $null
    warmRequests = @()
    concurrency = $null
    unloadReload = @()
    headroomGateMiB = $MinimumHeadroomMiB
    concurrentStartGateMiB = $ConcurrentStartHeadroomMiB
    blocker = $null
    pressureSimulation = 'not-run: deliberate VRAM exhaustion was excluded for host stability.'
  }
  $empty = Assert-OnlyExpectedModelsLoaded
  if ($empty.Count) { throw 'Co-resident matrix requires no models loaded at start.' }
  $baseline = Get-GpuSample
  if ($baseline.freeMiB -lt ($ConcurrentStartHeadroomMiB + 4096)) {
    $row.status = 'skipped-low-baseline-headroom'
    $row.blocker = "Free VRAM $($baseline.freeMiB) MiB is below the conservative co-resident gate."
    return [pscustomobject]$row
  }
  Write-Output "CORESIDENT start; free VRAM $($baseline.freeMiB) MiB"
  $cold9 = Invoke-TrackedGenerate 'co-resident-9b-cold' $tag9 8192 256 'co-resident-cold' $MinimumHeadroomMiB
  $row.coldLoads += $cold9
  if ($cold9.status -ne 'complete') { throw '9B co-resident cold load failed/aborted.' }
  $loadedAfter9 = Get-ApiPs
  $freeAfter9 = (Get-GpuSample).freeMiB
  $size4 = $null
  $single4 = $script:Data.singleProfiles | Where-Object { $_.candidate -eq 'qwen35_4b' -and $_.numCtx -eq 8192 } | Select-Object -First 1
  if ($single4 -and $single4.coldAfterApiPs.Count) {
    $size4 = [int64](($single4.coldAfterApiPs | Where-Object { $_.name -eq $tag4 -or $_.model -eq $tag4 } | Select-Object -First 1).size_vram)
  }
  $estimatedSecondLoadMiB = if ($size4) { [Math]::Ceiling($size4 / 1MB) } else { 4096 }
  if ($freeAfter9 -lt ($estimatedSecondLoadMiB + $ConcurrentStartHeadroomMiB)) {
    $row.status = 'skipped-second-model-headroom'
    $row.blocker = "After 9B load free VRAM was $freeAfter9 MiB; needed estimated 4B VRAM $estimatedSecondLoadMiB MiB plus $ConcurrentStartHeadroomMiB MiB reserve."
    $row.unloadReload += Unload-Model $tag9
    return [pscustomobject]$row
  }
  $cold4 = Invoke-TrackedGenerate 'co-resident-4b-cold' $tag4 8192 256 'co-resident-cold' $MinimumHeadroomMiB
  $row.coldLoads += $cold4
  if ($cold4.status -ne 'complete') { throw '4B co-resident cold load failed/aborted.' }
  $row.residentApiPs = @(Get-ApiPs)
  $row.residentGpu = Get-GpuSample
  if ($row.residentGpu.freeMiB -lt $MinimumHeadroomMiB) {
    $row.status = 'loaded-below-headroom-gate'
    $row.blocker = "Both models loaded but headroom $($row.residentGpu.freeMiB) MiB fell below required $MinimumHeadroomMiB MiB; no warm/concurrent work was started."
    $row.unloadReload += Unload-Model $tag4
    $row.unloadReload += Unload-Model $tag9
    return [pscustomobject]$row
  }
  foreach ($tag in @($tag9, $tag4)) {
    for ($repeat = 1; $repeat -le 3; $repeat++) {
      $gpu = Get-GpuSample
      if ($gpu.freeMiB -lt $MinimumHeadroomMiB) {
        $row.blocker = "Sequential warm repeat stopped at $($gpu.freeMiB) MiB free."
        break
      }
      $warm = Invoke-TrackedGenerate "co-resident-warm-$repeat" $tag 8192 256 "co-resident-warm-$repeat" $MinimumHeadroomMiB
      $row.warmRequests += $warm
      if ($warm.status -ne 'complete') { $row.blocker = "Warm request failed or crossed headroom guard for $tag."; break }
    }
    if ($row.blocker) { break }
  }
  $current = Get-GpuSample
  if (!$row.blocker -and $current.freeMiB -ge $ConcurrentStartHeadroomMiB) {
    $row.concurrency = Invoke-TrackedConcurrent @(
      [pscustomobject]@{ tag = $tag9; numCtx = 8192; numPredict = 128 },
      [pscustomobject]@{ tag = $tag4; numCtx = 8192; numPredict = 128 }
    ) 3072
  } else {
    $row.concurrency = [pscustomobject]@{ status = 'skipped-low-headroom'; freeMiB = $current.freeMiB; requiredMiB = $ConcurrentStartHeadroomMiB }
  }
  $row.unloadReload += Unload-Model $tag4
  $row.unloadReload += [pscustomobject]@{ event = '9B remained resident after 4B unload'; apiPs = @(Get-ApiPs); gpu = Get-GpuSample }
  $recovery9 = Invoke-TrackedGenerate 'co-resident-recovery-9b' $tag9 8192 128 'recovery-after-unload' $MinimumHeadroomMiB
  $row.unloadReload += $recovery9
  $row.unloadReload += Unload-Model $tag9
  $reload9 = Invoke-TrackedGenerate 'co-resident-reload-9b' $tag9 8192 128 'reload-after-unload' $MinimumHeadroomMiB
  $row.unloadReload += $reload9
  $row.unloadReload += Unload-Model $tag9
  $row.status = if ($row.blocker) { 'partial' } elseif ($row.concurrency.status -eq 'complete') { 'complete' } else { 'complete-concurrency-limited' }
  return [pscustomobject]$row
}

function Cleanup-KnownModels {
  $knownTags = @($Models | ForEach-Object { $_.tag })
  $remaining = @(Get-ApiPs)
  $actions = [System.Collections.Generic.List[object]]::new()
  foreach ($model in $remaining) {
    $tag = if ($model.name) { [string]$model.name } else { [string]$model.model }
    if ($knownTags -contains $tag) {
      $actions.Add((Unload-Model $tag))
    } else {
      $actions.Add([pscustomobject]@{ tag = $tag; status = 'left-loaded-unexpected-model; not touched' })
    }
  }
  return [pscustomobject]@{ actions = @($actions); apiPsAfter = @(Get-ApiPs); gpuAfter = Get-GpuSample }
}

function Complete-Artifact([string]$Status) {
  $script:Data.status = $Status
  $script:Data.completedUtc = [DateTime]::UtcNow.ToString('o')
  $script:Data.final = Cleanup-KnownModels
  $script:Data.artifacts = [ordered]@{ rawPath = $RawPath; checkpointPath = $CheckpointPath; scriptPath = $PSCommandPath; scriptSha256 = (Get-FileHash -LiteralPath $PSCommandPath -Algorithm SHA256).Hash.ToLowerInvariant() }
  $json = ConvertTo-Json -InputObject $script:Data -Depth 100
  [System.IO.File]::WriteAllText($RawPath, $json, [System.Text.UTF8Encoding]::new($false))
  $hash = (Get-FileHash -LiteralPath $RawPath -Algorithm SHA256).Hash.ToLowerInvariant()
  [System.IO.File]::WriteAllText($HashPath, "$hash  $(Split-Path -Leaf $RawPath)`r`n", [System.Text.UTF8Encoding]::new($false))
  Write-Checkpoint
  Write-Output "FINAL_STATUS=$Status"
  Write-Output "RAW=$RawPath"
  Write-Output "RAW_SHA256=$hash"
  Write-Output "CHECKPOINT=$CheckpointPath"
  Write-Output "SCRIPT_SHA256=$($script:Data.artifacts.scriptSha256)"
}

try {
  $listeners = @(Get-NetTCPConnection -State Listen -LocalPort 11435 -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique)
  if ($listeners.Count -ne 1) { throw "Expected exactly one isolated 11435 listener; found $($listeners.Count)." }
  $script:ServerPid = [int]$listeners[0]
  $serverProc = Get-CimInstance Win32_Process -Filter "ProcessId=$script:ServerPid"
  if ($serverProc.ExecutablePath -ne 'D:\Ollama\ollama.exe' -or $serverProc.CommandLine -notmatch '\bserve\b') { throw "11435 listener is not the expected Ollama serve process: $($serverProc.CommandLine)" }
  $startupText = Get-Content -LiteralPath $ServerLog -Raw
  if (!$startupText.Contains($IsolatedRoot)) { throw 'Startup log does not prove the isolated OLLAMA_MODELS root.' }
  $gcLine = Select-String -LiteralPath $ServerLog -Pattern 'total unused blobs removed:\s*(\d+)' | Select-Object -First 1
  if (!$gcLine -or [int]$gcLine.Matches[0].Groups[1].Value -ne 0) { throw 'Isolated startup did not prove zero unused blobs removed.' }

  $version = Get-ApiJson '/api/version'
  $script:Data.ollamaVersion = $version.version
  $script:Data.server = [ordered]@{ pid = $script:ServerPid; executable = $serverProc.ExecutablePath; commandLine = $serverProc.CommandLine; startupLog = $ServerLog }
  $script:Data.startup = [ordered]@{ gcRemovedBlobs = 0; visibleDeviceOverrideWarning = [bool]($startupText -match 'GGML_VK_VISIBLE_DEVICES=0'); ollamaLlmLibraryVulkan = [bool]($startupText -match 'OLLAMA_LLM_LIBRARY:vulkan'); ollamaNumGpuSet = [bool]($startupText -match 'OLLAMA_NUM_GPU:'); modelRoot = $IsolatedRoot }
  $script:Data.environment = [ordered]@{ temp = $env:TEMP; tmp = $env:TMP; models = $IsolatedRoot; runnerTempAndModelsStayOnD = $true; runnerPowerShellPid = $PID }
  $script:Data.host = [ordered]@{ os = (Get-CimInstance Win32_OperatingSystem).Caption; gpu = Get-GpuSample; ram = Get-HostMemory; volumeD = (Get-Volume -DriveLetter D | Select-Object DriveLetter,FileSystem,HealthStatus,SizeRemaining,Size) }

  $script:Data.manifests = Verify-IsolatedModels
  $initialPs = Get-ApiPs
  if ($initialPs.Count -ne 0) { throw "Refusing to start with preloaded models on isolated 11435: $($initialPs.name -join ', ')" }
  $script:Data.baseline = [ordered]@{ utc = [DateTime]::UtcNow.ToString('o'); gpu = Get-GpuSample; ram = Get-HostMemory; apiPs = $initialPs; processes = Get-ProcessSnapshot }
  Write-Checkpoint

  $profileSet = @(
    [pscustomobject]@{ candidate = 'qwen35_9b_llamacpp'; tag = $Models[0].tag; numCtx = 8192; numPredict = 1024 },
    [pscustomobject]@{ candidate = 'qwen35_9b_llamacpp'; tag = $Models[0].tag; numCtx = 16384; numPredict = 128 },
    [pscustomobject]@{ candidate = 'qwen35_9b_llamacpp'; tag = $Models[0].tag; numCtx = 32768; numPredict = 128 },
    [pscustomobject]@{ candidate = 'qwen35_4b'; tag = $Models[1].tag; numCtx = 4096; numPredict = 128 },
    [pscustomobject]@{ candidate = 'qwen35_4b'; tag = $Models[1].tag; numCtx = 8192; numPredict = 128 }
  )
  foreach ($profile in $profileSet) {
    $row = Run-SingleProfile $profile.candidate $profile.tag $profile.numCtx $profile.numPredict
    if ($row.status -ne 'complete') { throw "Profile incomplete: $($profile.candidate) context $($profile.numCtx)." }
  }

  $script:Data.coResident = Run-CoResident
  Write-Checkpoint
  $script:Data.status = 'complete'
} catch {
  $script:Data.status = 'blocked-or-incomplete'
  $script:Data.blocker = $_.Exception.Message
  Write-Output "BLOCKER=$($script:Data.blocker)"
} finally {
  try {
    Complete-Artifact $script:Data.status
  } catch {
    Write-Output "ARTIFACT_WRITE_ERROR=$($_.Exception.Message)"
    throw
  }
  $script:Http.Dispose()
}
