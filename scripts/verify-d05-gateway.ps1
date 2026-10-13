param(
  [string]$BaseUrl = 'http://127.0.0.1:3102',
  [string]$OllamaUrl = 'http://127.0.0.1:11435',
  [string]$OutputDirectory = 'D:\GF_web_APP\docs\evidence\D05',
  [ValidateRange(128, 131072)][int]$ExpectedContext = 8192
)

$ErrorActionPreference = 'Stop'
$token = $env:D05_GATEWAY_TOKEN
if ([string]::IsNullOrWhiteSpace($token)) {
  throw 'Set D05_GATEWAY_TOKEN in this PowerShell process. The token is never written to the artifact.'
}
$baseUri = [Uri]$BaseUrl
$ollamaUri = [Uri]$OllamaUrl
if ($baseUri.DnsSafeHost -ne '127.0.0.1') {
  throw 'D05 Gateway qualification is restricted to a loopback Gateway.'
}
if ($ollamaUri.DnsSafeHost -ne '127.0.0.1' -or $ollamaUri.Port -ne 11435) {
  throw 'D05 Gateway qualification is restricted to isolated Ollama at 127.0.0.1:11435.'
}

function Get-GpuSnapshot {
  $values = & nvidia-smi --query-gpu=memory.used,memory.total --format=csv,noheader,nounits 2>$null
  if ($LASTEXITCODE -ne 0) { throw 'Could not read GPU memory for D05 reserve checks.' }
  $parts = @($values -split ',' | ForEach-Object { [double]$_.Trim() })
  if ($parts.Count -lt 2) { throw 'nvidia-smi returned an invalid GPU memory snapshot.' }
  return [ordered]@{
    used_mib = $parts[0]
    total_mib = $parts[1]
    free_mib = $parts[1] - $parts[0]
  }
}

function Get-OllamaModels {
  $result = Invoke-RestMethod -Uri ($OllamaUrl.TrimEnd('/') + '/api/ps') -TimeoutSec 5
  return @($result.models)
}

function Clear-IsolatedModels {
  foreach ($model in (Get-OllamaModels)) {
    $payload = @{ model = $model.name; prompt = ''; stream = $false; keep_alive = 0 } |
      ConvertTo-Json -Compress
    $null = Invoke-RestMethod -Uri ($OllamaUrl.TrimEnd('/') + '/api/generate') `
      -Method Post -ContentType 'application/json' -Body $payload -TimeoutSec 60
  }
  $deadline = (Get-Date).AddSeconds(30)
  do {
    $remaining = @(Get-OllamaModels)
    if ($remaining.Count -eq 0) { return @() }
    Start-Sleep -Milliseconds 500
  } while ((Get-Date) -lt $deadline)
  throw 'Isolated D05 Ollama did not unload all qualification models.'
}

function Invoke-GatewayJson {
  param([string]$Path, [hashtable]$Payload)

  $json = $Payload | ConvertTo-Json -Depth 20 -Compress
  $watch = [Diagnostics.Stopwatch]::StartNew()
  $response = Invoke-WebRequest -SkipHttpErrorCheck -MaximumRedirection 0 `
    -Uri ($BaseUrl.TrimEnd('/') + $Path) `
    -Method Post `
    -Headers @{ Authorization = "Bearer $token" } `
    -ContentType 'application/json; charset=utf-8' `
    -Body ([Text.Encoding]::UTF8.GetBytes($json)) `
    -TimeoutSec 180
  $watch.Stop()

  $body = $null
  try { $body = $response.Content | ConvertFrom-Json -Depth 20 } catch { }
  $gpuAfter = Get-GpuSnapshot
  if ($gpuAfter.free_mib -lt 2048) {
    throw "D05 loaded-model reserve fell below 2048 MiB after $Path."
  }
  $hostFreeBytes = [int64](Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory * 1024
  if ($hostFreeBytes -lt 3.5GB) {
    throw "D05 loaded-model reserve fell below 3.5 GiB host RAM after $Path."
  }
  $modelsAfter = @(Get-OllamaModels | ForEach-Object {
      [ordered]@{ name = $_.name; digest = $_.digest; size_vram = $_.size_vram; context_length = $_.context_length }
    })
  if ($modelsAfter.Count -gt 1) {
    throw "D05 sequential profile loaded $($modelsAfter.Count) models at once; refusing co-residency."
  }
  $wrongContext = @($modelsAfter | Where-Object { $_.context_length -ne $ExpectedContext })
  if ($wrongContext.Count -gt 0) {
    throw "D05 profile requested $ExpectedContext tokens but Ollama reports $($wrongContext[0].context_length); refusing to qualify a different context."
  }
  return [ordered]@{
    path = $Path
    http_status = [int]$response.StatusCode
    elapsed_ms = $watch.ElapsedMilliseconds
    gpu_after = $gpuAfter
    host_free_bytes_after = $hostFreeBytes
    ollama_ps_after = $modelsAfter
    body = $body
    error_body = if ($null -eq $body) { $response.Content } else { $null }
  }
}

function Has-Cjk {
  param([string]$Text)
  return $Text -match '[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]'
}

$runAt = [DateTimeOffset]::Now.ToString('o')
$issues = [System.Collections.Generic.List[string]]::new()
$scenarios = [System.Collections.Generic.List[object]]::new()
$initialOllamaModels = @(Get-OllamaModels)
if ($initialOllamaModels.Count -gt 0) {
  throw 'D05 isolated Ollama must be empty before qualification; refusing to unload pre-existing models.'
}
$gpuBaselineSamples = @()
for ($sample = 0; $sample -lt 5; $sample++) {
  $gpuBaselineSamples += Get-GpuSnapshot
  if ($sample -lt 4) { Start-Sleep -Seconds 3 }
}
$gpuBaseline = $gpuBaselineSamples | Sort-Object used_mib -Descending | Select-Object -First 1
$hostFreeBaselineBytes = [int64](Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory * 1024
if ($gpuBaseline.free_mib -lt 4096 -or $hostFreeBaselineBytes -lt 8GB) {
  throw "D05 Gateway profile stopped before inference: requires 4096 MiB free GPU and 8 GiB host RAM; observed $($gpuBaseline.free_mib) MiB and $([math]::Round($hostFreeBaselineBytes / 1GB, 2)) GiB."
}

$personaPrompt = 'เหนื่อยกับงานวันนี้มากเลย ช่วยให้กำลังใจหน่อยได้ไหมครับ'
$persona = Invoke-GatewayJson '/v1/persona/speak' @{
  user_message = $personaPrompt
  temperature = 0.2
}
$assistant = $persona.body.assistant
if ($persona.http_status -ne 200) { $issues.Add("persona HTTP $($persona.http_status)") }
if ($persona.body.model_used -ne 'scb10x/llama3.1-typhoon2-8b-instruct') { $issues.Add("persona used model '$($persona.body.model_used)', expected scb10x/llama3.1-typhoon2-8b-instruct") }
if (-not $assistant -or [string]::IsNullOrWhiteSpace($assistant.text)) { $issues.Add('persona returned no assistant text') }
elseif ($assistant.text.Trim() -eq $personaPrompt) { $issues.Add('persona echoed the user prompt') }
elseif (Has-Cjk $assistant.text) { $issues.Add('persona mixed CJK characters into Thai output') }
if ($assistant -and $assistant.text -match 'ทำงาน.*เสร็จ|เสร็จ.*ทุกเรื่อง|พรุ่งนี้.*แน่นอน|สำเร็จแล้ว') { $issues.Add('persona inferred an unreported accomplishment or future outcome') }
if ($assistant -and $assistant.intent -notin @('encourage', 'comfort')) { $issues.Add("persona intent was '$($assistant.intent)', expected encourage/comfort") }
$scenarios.Add([ordered]@{ name = 'thai_encouragement'; request = @{ user_message = $personaPrompt; temperature = 0.2 }; result = $persona })

$todayTool = @{
  type = 'function'
  function = @{
    name = 'get_today_agenda'
    description = 'Read the authenticated user tasks due today and events overlapping today using profile timezone. Read-only; no arguments.'
    parameters = @{ type = 'object'; properties = @{}; required = @() }
  }
}
$planPrompt = 'วันนี้มีอะไรต้องทำบ้าง'
$plan = Invoke-GatewayJson '/v1/planner/plan' @{
  message = $planPrompt
  domains = @('tasks', 'calendar')
  tools = @($todayTool)
}
$calls = @($plan.body.tool_calls)
if ($plan.http_status -ne 200) { $issues.Add("agenda planner HTTP $($plan.http_status)") }
if ($plan.body.model_used -ne 'qwen3.5:4b') { $issues.Add("agenda planner used model '$($plan.body.model_used)', expected qwen3.5:4b") }
if (-not $plan.body.requires_tool_execution -or $calls.Count -ne 1) {
  $issues.Add("agenda planner returned $($calls.Count) tool calls; expected exactly one")
} elseif ($calls[0].function.name -ne 'get_today_agenda' -or @($calls[0].function.arguments.PSObject.Properties).Count -ne 0) {
  $issues.Add('agenda planner returned a different tool or non-empty arguments')
}
$scenarios.Add([ordered]@{ name = 'p08_agenda_tool_selection'; request = @{ message = $planPrompt; domains = @('tasks', 'calendar'); tools = @($todayTool) }; result = $plan })

$deepPrompt = 'วันนี้มีอะไรต้องทำบ้าง'
$deep = Invoke-GatewayJson '/v1/deep-planner/plan' @{
  message = $deepPrompt
  context = @{}
  tools = @($todayTool)
}
$deepCalls = @($deep.body.tool_calls)
if ($deep.http_status -ne 200) { $issues.Add("deep planner HTTP $($deep.http_status)") }
if ($deep.body.model_used -ne 'qwen3.5:9b') { $issues.Add("deep planner used model '$($deep.body.model_used)', expected qwen3.5:9b") }
if (-not $deep.body.requires_tool_execution -or $deepCalls.Count -ne 1) {
  $issues.Add("deep agenda planner returned $($deepCalls.Count) tool calls; expected exactly one")
} elseif ($deepCalls[0].function.name -ne 'get_today_agenda' -or @($deepCalls[0].function.arguments.PSObject.Properties).Count -ne 0) {
  $issues.Add('deep agenda planner returned a different tool or non-empty arguments')
}
$scenarios.Add([ordered]@{ name = 'p08_deep_agenda_tool_selection'; request = @{ message = $deepPrompt; context = @{}; tools = @($todayTool) }; result = $deep })

# This result is an injected synthetic fixture. It tests persona summarization only; no executor or business store is invoked.
$agendaResult = @{
  tool = 'get_today_agenda'
  status = 'success'
  result = @{
    date = '2026-10-09'
    timezone = 'Asia/Bangkok'
    tasks = @(@{ title = 'ส่งรายงานยอดขาย'; status = 'todo'; due_date = '2026-10-09' })
    events = @(@{ title = 'ประชุมทีม'; start_at = '2026-10-09T15:00:00+07:00'; end_at = '2026-10-09T16:00:00+07:00' })
  }
}
$summaryPrompt = 'วันนี้มีอะไรต้องทำบ้าง'
$summary = Invoke-GatewayJson '/v1/assistant/chat' @{
  message = $summaryPrompt
  tool_results = @($agendaResult)
  temperature = 0.1
}
$summaryText = [string]$summary.body.assistant.text
if ($summary.http_status -ne 200) { $issues.Add("agenda summary HTTP $($summary.http_status)") }
if ($summary.body.assistant.model_used -and $summary.body.assistant.model_used -ne 'scb10x/llama3.1-typhoon2-8b-instruct') { $issues.Add("agenda summary used model '$($summary.body.assistant.model_used)', expected scb10x/llama3.1-typhoon2-8b-instruct") }
if ([string]::IsNullOrWhiteSpace($summaryText)) { $issues.Add('agenda summary returned no assistant text') }
else {
  if ($summaryText -notmatch '(?:ส่ง.{0,20}รายงานยอดขาย|รายงานยอดขาย.{0,20}ส่ง)') {
    $issues.Add('agenda summary omitted the task title meaning from fixture item ส่งรายงานยอดขาย')
  }
  if (-not $summaryText.Contains('ประชุมทีม')) {
    $issues.Add("agenda summary omitted fixture event title 'ประชุมทีม'")
  }
  if (Has-Cjk $summaryText) { $issues.Add('agenda summary mixed CJK characters into Thai output') }
  if (-not $summaryText.Contains('15:00') -or -not $summaryText.Contains('16:00')) { $issues.Add('agenda summary did not preserve the exact 15:00-16:00 event time') }
  if ($summaryText -match 'สำคัญ|ด่วน|เร่ง|ก่อนเวลาอันกำหนด|priority') { $issues.Add('agenda summary inferred an absent priority or deadline') }
}
$scenarios.Add([ordered]@{ name = 'synthetic_agenda_result_summarization'; evidence_limit = 'Synthetic result injected; executor and business store were not invoked.'; request = @{ message = $summaryPrompt; tool_results = @($agendaResult); temperature = 0.1 }; result = $summary })

$ollamaPsBeforeCleanup = @()
try {
  $ollamaPsBeforeCleanup = @(Get-OllamaModels | ForEach-Object { [ordered]@{ name = $_.name; digest = $_.digest; size_vram = $_.size_vram; context_length = $_.context_length } })
} catch {
  $issues.Add('Ollama /api/ps was unavailable at artifact capture')
}
$null = Clear-IsolatedModels
$ollamaPsAfterCleanup = @(Get-OllamaModels)
if ($ollamaPsAfterCleanup.Count -gt 0) { $issues.Add('isolated Ollama retained a loaded model after cleanup') }

New-Item -ItemType Directory -Force -Path $OutputDirectory | Out-Null
$stamp = Get-Date -Format 'yyyyMMddTHHmmssfff'
$artifactPath = Join-Path $OutputDirectory "gateway-qualification-$stamp.json"
$artifact = [ordered]@{
  run_at = $runAt
  gateway = $BaseUrl
  ollama = $OllamaUrl
  expected_profile = [ordered]@{
    persona = 'scb10x/llama3.1-typhoon2-8b-instruct'
    planner = 'qwen3.5:4b'
    deep_planner = 'qwen3.5:9b'
    num_ctx = $ExpectedContext
  }
  persona_think = $false
  gpu_baseline_samples = @($gpuBaselineSamples)
  gpu_baseline_worst_case = $gpuBaseline
  host_free_baseline_bytes = $hostFreeBaselineBytes
  reserve_policy = @{ min_start_free_gpu_mib = 4096; min_loaded_free_gpu_mib = 2048; min_start_free_host_bytes = 8GB }
  scenarios = @($scenarios)
  ollama_ps_before_cleanup = $ollamaPsBeforeCleanup
  ollama_ps_after_cleanup = $ollamaPsAfterCleanup
  issues = @($issues)
  status = if ($issues.Count -eq 0) { 'passed' } else { 'failed' }
}
$serialized = $artifact | ConvertTo-Json -Depth 24
$utf8 = [Text.UTF8Encoding]::new($false)
try { [IO.File]::WriteAllText($artifactPath, $serialized, $utf8) }
catch { throw "Could not create unique evidence file '$artifactPath': $($_.Exception.Message)" }
$hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $artifactPath).Hash.ToLowerInvariant()
[IO.File]::WriteAllText("$artifactPath.sha256", "$hash  $([IO.Path]::GetFileName($artifactPath))`n", $utf8)

[pscustomobject]@{
  status = $artifact.status
  issues = ($artifact.issues -join '; ')
  artifact = $artifactPath
  sha256 = $hash
  modelDigests = @($scenarios | ForEach-Object { $_.result.ollama_ps_after })
} | Format-List

if ($issues.Count -gt 0) { exit 1 }
