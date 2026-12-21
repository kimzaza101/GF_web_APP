param(
  [string]$PythonPath,
  [switch]$SaveSample,
  [switch]$RunGatewaySystemIntegration,
  [int]$ModelReadyTimeoutSeconds = 180,
  [ValidatePattern('^e\d{2,3}$')]
  [string]$EvidenceLabel = "e84"
)

$ErrorActionPreference = "Stop"

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$evidenceDate = Get-Date -Format "yyyyMMdd'T'HHmmss"
$w08EvidenceRoot = Join-Path $repoRoot "docs\evidence\W08"
$gatewaySystemEvidenceStem = "w08-$EvidenceLabel-live-f5-gateway-system-$evidenceDate"
$gatewaySystemEvidencePath = Join-Path $w08EvidenceRoot "$gatewaySystemEvidenceStem.json"
$gatewaySystemLogPath = Join-Path $w08EvidenceRoot "$gatewaySystemEvidenceStem.log"
$gatewaySystemIntegration = $null
$environmentNames = @(
  "HF_HUB_OFFLINE", "TRANSFORMERS_OFFLINE", "HF_HOME", "TORCH_HOME",
  "F5_TEMP_ROOT", "F5_WARM_TOKEN", "TTS_AUTH_TOKEN", "TTS_REFERENCE_AUDIO",
  "TTS_REFERENCE_TEXT", "TTS_CACHE_ENABLED", "TTS_HOST", "TTS_PORT",
  "F5_WARM_PORT", "TEMP", "TMP", "LOCAL_AUDIO_ENABLED",
  "LOCAL_TTS_BASE_URL", "LOCAL_TTS_AUTH_TOKEN", "REV4_W08_LIVE_AUDIO_E2E",
  "W08_LIVE_AUDIO_EVIDENCE_PATH", "W08_F5_MODEL_REVISION", "W08_F5_MODEL_SHA256"
)
$previousEnvironment = @{}
foreach ($name in $environmentNames) {
  $previousEnvironment[$name] = [Environment]::GetEnvironmentVariable($name, "Process")
}
$ttsRoot = Join-Path $repoRoot "infra\tts-service"
if ([string]::IsNullOrWhiteSpace($PythonPath)) {
  $launcherPath = Join-Path $ttsRoot "run_web.bat"
  if (Test-Path -LiteralPath $launcherPath -PathType Leaf) {
    foreach ($line in [System.IO.File]::ReadLines($launcherPath)) {
      if ($line -match '^\s*set\s+SM120_PYTHON=(.+?)\s*$') {
        $PythonPath = $Matches[1].Trim().Trim('"')
        break
      }
    }
  }
  if ([string]::IsNullOrWhiteSpace($PythonPath)) {
    throw "Pass -PythonPath or define SM120_PYTHON in the local TTS launcher."
  }
  $PythonPath = $PythonPath.Replace('%SCRIPT_DIR%', ($ttsRoot.TrimEnd('\') + '\'))
  if (-not [System.IO.Path]::IsPathRooted($PythonPath)) {
    $PythonPath = Join-Path $ttsRoot $PythonPath
  }
  $PythonPath = [System.IO.Path]::GetFullPath($PythonPath)
}
$ttsVenv = Join-Path $ttsRoot ".venv\Scripts\uvicorn.exe"
$hfHome = "D:\AML\model-cache\huggingface"
$torchHome = "D:\AML\model-cache\torch"
$modelCache = Join-Path $hfHome "hub\models--VIZINTZOR--F5-TTS-THAI"
$expectedF5Revision = "af023c707f4208e5fc1fce59c1fd1501cfc3fc22"
$expectedF5ModelSha256 = "304db1ac0ff1d0a92f3cc14951ee053e52e25ae13abfdb5dc339cdb9b3bebc62"
$tempRoot = Join-Path $repoRoot ".cache\tmp"
$f5TempRoot = Join-Path $repoRoot ".cache\f5-tts-tmp"
$tag = [guid]::NewGuid().ToString("N")
$warmStdout = Join-Path $tempRoot "f5-warm-$tag.out.log"
$warmStderr = Join-Path $tempRoot "f5-warm-$tag.err.log"
$apiStdout = Join-Path $tempRoot "tts-api-$tag.out.log"
$apiStderr = Join-Path $tempRoot "tts-api-$tag.err.log"
$audioPath = Join-Path $tempRoot "tts-audio-$tag.wav"
$evidenceAudioPath = Join-Path $repoRoot "docs\evidence\REV4\system\p12-tts-live-sample-20261011.wav"
$warmProcess = $null
$apiProcess = $null
$failureType = $null
$failureStage = "preflight"
$smokeStartedAt = Get-Date
$warmHealthSnapshot = $null
$warmPollAttempts = 0
$warmProbeErrorType = $null
$warmProcessObservedExit = $false
$warmProcessObservedExitCode = $null

New-Item -ItemType Directory -Force -Path $tempRoot, $f5TempRoot | Out-Null

try {
  if (-not (Test-Path -LiteralPath $PythonPath -PathType Leaf)) {
    throw "F5 Python runtime is unavailable."
  }
  if (-not (Test-Path -LiteralPath $ttsVenv -PathType Leaf)) {
    throw "TTS API virtual environment is unavailable."
  }
  if (-not (Test-Path -LiteralPath $modelCache -PathType Container)) {
    throw "Offline F5 model cache is unavailable."
  }
  $modelRefPath = Join-Path $modelCache "refs\main"
  if (-not (Test-Path -LiteralPath $modelRefPath -PathType Leaf)) {
    throw "Offline F5 cache has no main revision reference."
  }
  $modelRevision = ([System.IO.File]::ReadAllText($modelRefPath)).Trim()
  if ($modelRevision -ne $expectedF5Revision) {
    throw "Offline F5 cache is not on the smoke-qualified model revision."
  }
  $modelSnapshot = Join-Path $modelCache ("snapshots\" + $modelRevision)
  $checkpointPath = Join-Path $modelSnapshot "model_1000000.pt"
  $vocabPath = Join-Path $modelSnapshot "vocab.txt"
  if (
    -not (Test-Path -LiteralPath $checkpointPath -PathType Leaf) -or
    (Get-Item -LiteralPath $checkpointPath).Length -lt 1GB -or
    -not (Test-Path -LiteralPath $vocabPath -PathType Leaf)
  ) {
    throw "Offline F5 cache is missing its checkpoint or vocabulary."
  }
  $checkpointHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $checkpointPath).Hash.ToLowerInvariant()
  if ($checkpointHash -ne $expectedF5ModelSha256) {
    throw "Offline F5 checkpoint SHA-256 does not match the qualified model file."
  }

  $listeners = Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
    Where-Object { $_.LocalPort -in @(8090, 8092) }
  if ($listeners) {
    throw "A TTS smoke-test port is already in use; no service was started."
  }

  $os = Get-CimInstance Win32_OperatingSystem
  $availableRamGiB = [math]::Round($os.FreePhysicalMemory / 1MB, 2)
  if ($availableRamGiB -lt 5) {
    throw "Available RAM is below the 5 GiB F5 smoke floor."
  }

  $gpuTool = Get-Command nvidia-smi.exe -ErrorAction Stop
  $freeVramMiBText = & $gpuTool.Source --query-gpu=memory.free --format=csv,noheader,nounits |
    Select-Object -First 1
  $freeVramMiB = [int]($freeVramMiBText -replace "[^0-9]", "")
  if ($freeVramMiB -lt 8192) {
    throw "Free GPU memory is below the 8192 MiB F5 smoke floor."
  }

  $token = [guid]::NewGuid().ToString("N") + [guid]::NewGuid().ToString("N")
  $env:HF_HUB_OFFLINE = "1"
  $env:TRANSFORMERS_OFFLINE = "1"
  $env:HF_HOME = $hfHome
  $env:TORCH_HOME = $torchHome
  $env:F5_TEMP_ROOT = $f5TempRoot
  $env:F5_WARM_TOKEN = $token
  $env:TTS_AUTH_TOKEN = $token
  $env:TTS_REFERENCE_AUDIO = "voice_0001.wav"
  $env:TTS_REFERENCE_TEXT = ""
  $env:TTS_CACHE_ENABLED = "false"
  $env:TTS_HOST = "127.0.0.1"
  $env:TTS_PORT = "8090"
  $env:F5_WARM_PORT = "8092"
  $env:TEMP = $tempRoot
  $env:TMP = $tempRoot

  $failureStage = "start-f5-service"
  $warmProcess = Start-Process `
    -FilePath $PythonPath `
    -ArgumentList @("scripts/f5_service.py") `
    -WorkingDirectory $ttsRoot `
    -PassThru `
    -WindowStyle Hidden `
    -RedirectStandardOutput $warmStdout `
    -RedirectStandardError $warmStderr

  $failureStage = "wait-f5-health"
  $warmReady = $false
  $warmReadinessTimer = [System.Diagnostics.Stopwatch]::StartNew()
  do {
    $warmPollAttempts++
    $warmProcess.Refresh()
    if ($warmProcess.HasExited) {
      $warmProcessObservedExit = $true
      $warmProcessObservedExitCode = $warmProcess.ExitCode
      throw "F5 warm service exited before becoming ready."
    }
    try {
      $warmHealth = Invoke-RestMethod `
        -Uri "http://127.0.0.1:8092/health" `
        -TimeoutSec 2
      $warmHealthSnapshot = [ordered]@{
        status = $warmHealth.status
        device = $warmHealth.device
        modelLoaded = [bool]$warmHealth.model_loaded
      }
      if (
        $warmHealth.status -eq "ready" -and
        $warmHealth.device -eq "cuda" -and
        $warmHealth.model_loaded -is [bool]
      ) {
        $warmReady = $true
        break
      }
    }
    catch {
      $warmProbeErrorType = $_.Exception.GetType().Name
      Start-Sleep -Seconds 2
    }
  } while ($warmReadinessTimer.Elapsed.TotalSeconds -lt $ModelReadyTimeoutSeconds)

  if (-not $warmReady) {
    throw "F5 warm service did not become ready before the configured timeout."
  }

  $failureStage = "start-tts-api"
  $apiProcess = Start-Process `
    -FilePath $ttsVenv `
    -ArgumentList @(
      "app.main:app",
      "--host",
      "127.0.0.1",
      "--port",
      "8090",
      "--no-access-log"
    ) `
    -WorkingDirectory $ttsRoot `
    -PassThru `
    -WindowStyle Hidden `
    -RedirectStandardOutput $apiStdout `
    -RedirectStandardError $apiStderr

  $failureStage = "wait-tts-api-health"
  $apiReady = $false
  $deadline = (Get-Date).AddSeconds(30)
  do {
    $apiProcess.Refresh()
    if ($apiProcess.HasExited) {
      throw "TTS API exited before its health check passed."
    }
    try {
      $apiHealth = Invoke-RestMethod `
        -Uri "http://127.0.0.1:8090/health" `
        -TimeoutSec 2
      if (
        $apiHealth.status -eq "ok" -and
        $apiHealth.engines.f5_thai.available -eq $true
      ) {
        $apiReady = $true
        break
      }
    }
    catch {
      Start-Sleep -Milliseconds 500
    }
  } while ((Get-Date) -lt $deadline)

  if (-not $apiReady) {
    throw "TTS API did not report the live F5 engine as ready."
  }

  $failureStage = "synthesize"
  $requestId = "live-$tag"
  $body = @{
    text            = "สวัสดีค่ะ นี่คือการทดสอบระบบเสียง"
    voice_id        = "secretary_main"
    preferred_engine = "f5_thai"
    speed           = 1.0
    request_id       = $requestId
  } | ConvertTo-Json -Compress
  $headers = @{ Authorization = "Bearer $token" }
  $synthesis = Invoke-RestMethod `
    -Uri "http://127.0.0.1:8090/v1/tts" `
    -Method Post `
    -Headers $headers `
    -ContentType "application/json; charset=utf-8" `
    -Body ([System.Text.Encoding]::UTF8.GetBytes($body)) `
    -TimeoutSec 240

  if (
    $synthesis.request_id -ne $requestId -or
    $synthesis.engine -ne "f5_thai" -or
    $synthesis.duration_ms -le 0 -or
    $synthesis.fallback_used
  ) {
    throw "TTS API did not return a completed F5 synthesis response."
  }

  $failureStage = "verify-model-loaded"
  $warmHealth = Invoke-RestMethod `
    -Uri "http://127.0.0.1:8092/health" `
    -TimeoutSec 2
  $warmHealthSnapshot = [ordered]@{
    status = $warmHealth.status
    device = $warmHealth.device
    modelLoaded = [bool]$warmHealth.model_loaded
  }
  if ($warmHealth.model_loaded -ne $true) {
    throw "F5 warm service completed speech without reporting its model as loaded."
  }

  $failureStage = "download-audio"
  $audioUri = [uri]::new([uri]"http://127.0.0.1:8090", $synthesis.audio_url)
  Invoke-WebRequest `
    -Uri $audioUri `
    -Headers $headers `
    -OutFile $audioPath `
    -TimeoutSec 20 | Out-Null

  $failureStage = "validate-wav"
  $audio = [System.IO.File]::ReadAllBytes($audioPath)
  if (
    $audio.Length -lt 44 -or
    [System.Text.Encoding]::ASCII.GetString($audio, 0, 4) -ne "RIFF" -or
    [System.Text.Encoding]::ASCII.GetString($audio, 8, 4) -ne "WAVE"
  ) {
    throw "Retrieved audio is not a valid WAV response."
  }

  $riffSize = [BitConverter]::ToUInt32($audio, 4)
  if ($riffSize + 8 -ne $audio.Length) {
    throw "WAV RIFF length does not match the retrieved payload."
  }

  $format = $null
  $dataRanges = @()
  $chunkOffset = 12
  while ($chunkOffset + 8 -le $audio.Length) {
    $chunkId = [System.Text.Encoding]::ASCII.GetString($audio, $chunkOffset, 4)
    $chunkSize = [int][BitConverter]::ToUInt32($audio, $chunkOffset + 4)
    $chunkStart = $chunkOffset + 8
    if ($chunkSize -lt 0 -or $chunkStart + $chunkSize -gt $audio.Length) {
      throw "WAV contains a truncated chunk."
    }

    if ($chunkId -eq "fmt ") {
      if ($chunkSize -lt 16 -or $null -ne $format) {
        throw "WAV format chunk is malformed or duplicated."
      }
      $format = [ordered]@{
        audio_format = [BitConverter]::ToUInt16($audio, $chunkStart)
        channels     = [BitConverter]::ToUInt16($audio, $chunkStart + 2)
        sample_rate  = [BitConverter]::ToUInt32($audio, $chunkStart + 4)
        bits         = [BitConverter]::ToUInt16($audio, $chunkStart + 14)
      }
    } elseif ($chunkId -eq "data") {
      if ($chunkSize -le 0 -or $chunkSize % 2 -ne 0) {
        throw "WAV PCM data chunk is empty or has an incomplete 16-bit sample."
      }
      $dataRanges += [pscustomobject]@{ Start = $chunkStart; End = $chunkStart + $chunkSize }
    }

    $chunkOffset = $chunkStart + $chunkSize + ($chunkSize % 2)
  }

  if (
    $chunkOffset -ne $audio.Length -or
    $null -eq $format -or
    $format.audio_format -ne 1 -or
    $format.channels -ne 1 -or
    $format.sample_rate -ne 24000 -or
    $format.bits -ne 16 -or
    $dataRanges.Count -eq 0
  ) {
    throw "WAV is not the expected mono 24 kHz 16-bit PCM format."
  }

  $sampleCount = 0
  $nonSilentSamples = 0
  $peakAmplitude = 0
  foreach ($range in $dataRanges) {
    for ($sampleOffset = $range.Start; $sampleOffset -lt $range.End; $sampleOffset += 2) {
      $sample = [int][BitConverter]::ToInt16($audio, $sampleOffset)
      $sampleCount++
      if ($sample -ne 0) { $nonSilentSamples++ }
      $magnitude = [Math]::Abs($sample)
      if ($magnitude -gt $peakAmplitude) { $peakAmplitude = $magnitude }
    }
  }
  if ($sampleCount -eq 0 -or $nonSilentSamples -eq 0 -or $peakAmplitude -eq 0) {
    throw "F5 returned a silent PCM stream."
  }

  if ($SaveSample) {
    if (Test-Path -LiteralPath $evidenceAudioPath) {
      throw "The dated TTS sample already exists; refusing to overwrite it."
    }
    Copy-Item -LiteralPath $audioPath -Destination $evidenceAudioPath -ErrorAction Stop
    if (-not (Test-Path -LiteralPath $evidenceAudioPath -PathType Leaf)) {
      throw "The validated TTS sample could not be preserved in the evidence directory."
    }
  }

  if ($RunGatewaySystemIntegration) {
    $failureStage = "gateway-system-audio-integration"
    New-Item -ItemType Directory -Force -Path $w08EvidenceRoot | Out-Null
    if (Test-Path -LiteralPath $gatewaySystemEvidencePath) {
      throw "Today's W08 live integration evidence already exists; refusing to overwrite it."
    }
    if (Test-Path -LiteralPath $gatewaySystemLogPath) {
      throw "Today's W08 live integration log already exists; refusing to overwrite it."
    }
    $env:LOCAL_AUDIO_ENABLED = "true"
    $env:LOCAL_TTS_BASE_URL = "http://127.0.0.1:8090"
    $env:LOCAL_TTS_AUTH_TOKEN = $token
    $env:REV4_W08_LIVE_AUDIO_E2E = "true"
    $env:W08_LIVE_AUDIO_EVIDENCE_PATH = $gatewaySystemEvidencePath
    $env:W08_F5_MODEL_REVISION = $modelRevision
    $env:W08_F5_MODEL_SHA256 = $checkpointHash
    $integrationOutput = @(& node --test scripts/rev4-p08-gateway-system.e2e.test.mjs 2>&1)
    $integrationExitCode = $LASTEXITCODE
    [System.IO.File]::WriteAllLines(
      $gatewaySystemLogPath,
      [string[]]@($integrationOutput | ForEach-Object { [string]$_ }),
      [System.Text.UTF8Encoding]::new($false)
    )
    if ($integrationExitCode -ne 0) {
      throw "The live F5 Gateway/System audio integration failed; inspect the secret-free W08 log."
    }
    if (-not (Test-Path -LiteralPath $gatewaySystemEvidencePath -PathType Leaf)) {
      throw "The W08 live integration did not write its evidence manifest."
    }
    $gatewaySystemIntegration = [ordered]@{
      status = "passed"
      evidence = $gatewaySystemEvidencePath.Substring($repoRoot.TrimEnd('\').Length + 1).Replace("\", "/")
      evidence_sha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $gatewaySystemEvidencePath).Hash.ToLowerInvariant()
      log = $gatewaySystemLogPath.Substring($repoRoot.TrimEnd('\').Length + 1).Replace("\", "/")
      log_sha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $gatewaySystemLogPath).Hash.ToLowerInvariant()
    }
  }

  $failureStage = "complete"
  $summary = [ordered]@{
    status             = "passed"
    engine             = $synthesis.engine
    fallback_used      = $synthesis.fallback_used
    duration_ms        = $synthesis.duration_ms
    audio_bytes        = $audio.Length
    channels           = $format.channels
    sample_rate        = $format.sample_rate
    bits_per_sample    = $format.bits
    pcm_sample_count   = $sampleCount
    non_silent_samples = $nonSilentSamples
    sample_saved       = [bool]$SaveSample
    peak_amplitude     = $peakAmplitude
    available_ram_gib  = $availableRamGiB
    free_vram_mib      = $freeVramMiB
    network_mode       = "offline; loopback only"
    gateway_system_audio_integration = $gatewaySystemIntegration
  }
  Write-Output ($summary | ConvertTo-Json -Compress)
}
catch {
  $failureType = $_.Exception.GetType().Name
  $serviceErrorType = $null
  $serviceExitCode = $null
  if ($warmProcess -and $warmProcess.HasExited) {
    $serviceExitCode = $warmProcess.ExitCode
  } elseif ($apiProcess -and $apiProcess.HasExited) {
    $serviceExitCode = $apiProcess.ExitCode
  }
  if ($null -eq $serviceExitCode -and $warmProcessObservedExitCode -ne $null) {
    $serviceExitCode = $warmProcessObservedExitCode
  }
  foreach ($logPath in @($warmStderr, $warmStdout, $apiStderr, $apiStdout)) {
    if (-not (Test-Path -LiteralPath $logPath -PathType Leaf)) { continue }
    $lines = @(Get-Content -LiteralPath $logPath -Tail 200 -ErrorAction SilentlyContinue)
    for ($lineIndex = $lines.Length - 1; $lineIndex -ge 0; $lineIndex--) {
      if ($lines[$lineIndex] -match '^\s*(?:[A-Za-z0-9_.]+\.)*(?<type>ModuleNotFoundError|ImportError|FileNotFoundError|PermissionError|MemoryError|RuntimeError|ValueError|OSError|AssertionError|KeyError|TypeError|AttributeError)\s*:') {
        $serviceErrorType = $Matches['type']
        break
      }
    }
    if ($serviceErrorType) { break }
  }
  Write-Output (([ordered]@{
        status = "failed"
        stage = $failureStage
        error_type = $failureType
        service_error_type = $serviceErrorType
        service_exit_code = $serviceExitCode
        elapsed_seconds = [math]::Round(((Get-Date) - $smokeStartedAt).TotalSeconds, 2)
        timeout_seconds = $ModelReadyTimeoutSeconds
        last_warm_health = $warmHealthSnapshot
        warm_poll_attempts = $warmPollAttempts
        last_probe_error_type = $warmProbeErrorType
        warm_process_exited = if ($warmProcess) { $warmProcess.HasExited } else { $null }
        warm_process_observed_exit = $warmProcessObservedExit
      } | ConvertTo-Json -Compress))
}
finally {
  try {
    if (Test-Path -LiteralPath $audioPath) {
      [System.IO.File]::Delete($audioPath)
    }
    foreach ($process in @($apiProcess, $warmProcess)) {
      if ($process) {
        $process.Refresh()
        if (-not $process.HasExited) {
          Stop-Process -Id $process.Id
          $process.WaitForExit(10000) | Out-Null
        }
      }
    }
    foreach ($logPath in @($warmStdout, $warmStderr, $apiStdout, $apiStderr)) {
      for ($attempt = 0; $attempt -lt 20 -and (Test-Path -LiteralPath $logPath); $attempt++) {
        try {
          [System.IO.File]::Delete($logPath)
        }
        catch {
          Start-Sleep -Milliseconds 250
        }
      }
      if (Test-Path -LiteralPath $logPath) {
        throw "A temporary TTS service log remained locked after shutdown."
      }
    }
  }
  finally {
    foreach ($name in $environmentNames) {
      [Environment]::SetEnvironmentVariable($name, $previousEnvironment[$name], "Process")
    }
  }
}

if ($failureType) {
  exit 1
}
