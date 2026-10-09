param(
  [string]$BaseUrl = 'http://127.0.0.1:3002',
  [string]$OllamaUrl = 'http://127.0.0.1:11434',
  [string]$OutputDirectory = 'D:\GF_web_APP\docs\evidence\D05'
)

$ErrorActionPreference = 'Stop'
$token = $env:D05_GATEWAY_TOKEN
if ([string]::IsNullOrWhiteSpace($token)) {
  throw 'Set D05_GATEWAY_TOKEN in this PowerShell process. The token is never written to the artifact.'
}

function Invoke-GatewayJson {
  param([string]$Path, [hashtable]$Payload)

  $json = $Payload | ConvertTo-Json -Depth 20 -Compress
  $response = Invoke-WebRequest -SkipHttpErrorCheck `
    -Uri ($BaseUrl.TrimEnd('/') + $Path) `
    -Method Post `
    -Headers @{ Authorization = "Bearer $token" } `
    -ContentType 'application/json; charset=utf-8' `
    -Body ([Text.Encoding]::UTF8.GetBytes($json)) `
    -TimeoutSec 180

  $body = $null
  try { $body = $response.Content | ConvertFrom-Json -Depth 20 } catch { }
  return [ordered]@{
    path = $Path
    http_status = [int]$response.StatusCode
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

$personaPrompt = 'เหนื่อยกับงานวันนี้มากเลย ช่วยให้กำลังใจหน่อยได้ไหมครับ'
$persona = Invoke-GatewayJson '/v1/persona/speak' @{
  user_message = $personaPrompt
  temperature = 0.2
}
$assistant = $persona.body.assistant
if ($persona.http_status -ne 200) { $issues.Add("persona HTTP $($persona.http_status)") }
if ($persona.body.model_used -ne 'qwen3.5:9b') { $issues.Add("persona used model '$($persona.body.model_used)', expected qwen3.5:9b") }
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
if ($plan.body.model_used -ne 'qwen3.5:9b') { $issues.Add("agenda planner used model '$($plan.body.model_used)', expected qwen3.5:9b") }
if (-not $plan.body.requires_tool_execution -or $calls.Count -ne 1) {
  $issues.Add("agenda planner returned $($calls.Count) tool calls; expected exactly one")
} elseif ($calls[0].function.name -ne 'get_today_agenda' -or @($calls[0].function.arguments.PSObject.Properties).Count -ne 0) {
  $issues.Add('agenda planner returned a different tool or non-empty arguments')
}
$scenarios.Add([ordered]@{ name = 'p08_agenda_tool_selection'; request = @{ message = $planPrompt; domains = @('tasks', 'calendar'); tools = @($todayTool) }; result = $plan })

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
if ([string]::IsNullOrWhiteSpace($summaryText)) { $issues.Add('agenda summary returned no assistant text') }
else {
  foreach ($title in @('ส่งรายงานยอดขาย', 'ประชุมทีม')) {
    if (-not $summaryText.Contains($title)) { $issues.Add("agenda summary omitted fixture item '$title'") }
  }
  if (Has-Cjk $summaryText) { $issues.Add('agenda summary mixed CJK characters into Thai output') }
  if (-not $summaryText.Contains('15:00') -or -not $summaryText.Contains('16:00')) { $issues.Add('agenda summary did not preserve the exact 15:00-16:00 event time') }
  if ($summaryText -match 'สำคัญ|ด่วน|เร่ง|ก่อนเวลาอันกำหนด|priority') { $issues.Add('agenda summary inferred an absent priority or deadline') }
}
$scenarios.Add([ordered]@{ name = 'synthetic_agenda_result_summarization'; evidence_limit = 'Synthetic result injected; executor and business store were not invoked.'; request = @{ message = $summaryPrompt; tool_results = @($agendaResult); temperature = 0.1 }; result = $summary })

$ollamaPs = $null
try {
  $ps = Invoke-RestMethod -Uri ($OllamaUrl.TrimEnd('/') + '/api/ps') -TimeoutSec 5
  $ollamaPs = @($ps.models | ForEach-Object { [ordered]@{ name = $_.name; digest = $_.digest; size_vram = $_.size_vram; context_length = $_.context_length } })
} catch {
  $issues.Add('Ollama /api/ps was unavailable at artifact capture')
}

New-Item -ItemType Directory -Force -Path $OutputDirectory | Out-Null
$stamp = Get-Date -Format 'yyyyMMddTHHmmssfff'
$artifactPath = Join-Path $OutputDirectory "gateway-qualification-$stamp.json"
$artifact = [ordered]@{
  run_at = $runAt
  gateway = $BaseUrl
  ollama = $OllamaUrl
  expected_model = 'qwen3.5:9b'
  persona_think = $false
  scenarios = @($scenarios)
  ollama_ps = $ollamaPs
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
  model = ($ollamaPs | Where-Object { $_.name -eq 'qwen3.5:9b' } | Select-Object -First 1).digest
} | Format-List

if ($issues.Count -gt 0) { exit 1 }
