param(
  [string]$ProductionOrigin = "https://gf-web-app-secretary.vercel.app"
)

$ErrorActionPreference = "Stop"
$workspaceRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot "..")).Path
$projectRef = "urkhlsfhbxuwsdtshpfb"
$projectUrl = "https://$projectRef.supabase.co"
$workerEmail = "gf-web-pc-relay+$projectRef@example.com"
$workerSettings = [IO.Path]::GetFullPath((Join-Path $workspaceRoot "infra\home-ai-worker.local-user\relay-worker.dpapi"))
$workerPublicPath = [IO.Path]::GetFullPath((Join-Path $workspaceRoot "infra\home-ai-worker.local-user\relay-pc-public.json"))
$vercelCli = Join-Path $workspaceRoot ".cache\npm-vercel\_npx\67eb4586ca667318\node_modules\vercel\dist\index.js"
$workerSetup = Join-Path $PSScriptRoot "initialize-relay-worker.ps1"

function ConvertFrom-Base64Url([string]$value) {
  $padded = $value.Replace('-', '+').Replace('_', '/')
  $padded += '=' * ((4 - ($padded.Length % 4)) % 4)
  return [Convert]::FromBase64String($padded)
}

function Invoke-VercelEnvAdd([string]$name, [string]$value, [bool]$sensitive) {
  if ($name -notmatch '^[A-Z][A-Z0-9_]{0,127}$' -or [string]::IsNullOrWhiteSpace($value) -or $value.Contains("`n") -or $value.Contains("`r")) {
    throw "Refusing to set an invalid Vercel environment variable."
  }

  $startInfo = [Diagnostics.ProcessStartInfo]::new((Get-Command node.exe).Source)
  $startInfo.UseShellExecute = $false
  $startInfo.CreateNoWindow = $true
  $startInfo.WorkingDirectory = $workspaceRoot
  $startInfo.RedirectStandardInput = $true
  $startInfo.RedirectStandardOutput = $true
  $startInfo.RedirectStandardError = $true
  foreach ($argument in @($vercelCli, "env", "add", $name, "production", "--yes", "--non-interactive", "--force")) {
    [void]$startInfo.ArgumentList.Add($argument)
  }
  if ($sensitive) {
    [void]$startInfo.ArgumentList.Add("--sensitive")
  } else {
    [void]$startInfo.ArgumentList.Add("--no-sensitive")
  }

  $process = [Diagnostics.Process]::new()
  $process.StartInfo = $startInfo
  if (-not $process.Start()) { throw "Vercel environment setup could not start." }
  $stdoutTask = $process.StandardOutput.ReadToEndAsync()
  $stderrTask = $process.StandardError.ReadToEndAsync()
  $process.StandardInput.WriteLine($value)
  $process.StandardInput.Close()
  $process.WaitForExit()
  $stdout = $stdoutTask.GetAwaiter().GetResult()
  $stderr = $stderrTask.GetAwaiter().GetResult()
  if ($process.ExitCode -ne 0 -or ($sensitive -and ($stdout.Contains($value) -or $stderr.Contains($value)))) {
    throw "Vercel could not safely set production environment variable $name (exit $($process.ExitCode))."
  }
  Write-Output "Set Vercel production variable: $name"
  $stdout = $null
  $stderr = $null
  $process.Dispose()
}

if (-not (Test-Path -LiteralPath $vercelCli -PathType Leaf)) {
  throw "The authenticated, pinned Vercel CLI is not installed in D:."
}
if (-not (Test-Path -LiteralPath $workerSetup -PathType Leaf)) {
  throw "Relay worker setup script is missing."
}
$originUri = $null
if (-not [Uri]::TryCreate($ProductionOrigin, [UriKind]::Absolute, [ref]$originUri) -or $originUri.Scheme -ne "https" -or $originUri.AbsolutePath -ne "/" -or $originUri.Query -or $originUri.Fragment) {
  throw "Production origin must be a plain HTTPS origin."
}

$settingsExists = Test-Path -LiteralPath $workerSettings -PathType Leaf
$publicConfigExists = Test-Path -LiteralPath $workerPublicPath -PathType Leaf
if ($settingsExists -xor $publicConfigExists) {
  throw "Only one relay worker configuration file exists; preserve it and resolve the key-pair state before provisioning."
}

$keyOutput = @(& supabase projects api-keys --project-ref $projectRef --reveal --output-format json 2>$null)
if ($LASTEXITCODE -ne 0) { throw "The authenticated Supabase CLI could not retrieve project API keys." }
try { $keyResult = ($keyOutput -join "`n") | ConvertFrom-Json -ErrorAction Stop } catch { throw "Supabase API-key response was not valid JSON." }
$keyRows = @($keyResult.keys)
$publishableKey = [string](@($keyRows | Where-Object { $_.prefix -like "sb_publishable_*" -and $_.name -eq "default" } | Select-Object -First 1).api_key)
$serviceRoleKey = [string](@($keyRows | Where-Object { $_.name -eq "service_role" } | Select-Object -First 1).api_key)
if (-not $publishableKey.StartsWith("sb_publishable_", [StringComparison]::Ordinal) -or -not $serviceRoleKey.StartsWith("eyJ", [StringComparison]::Ordinal)) {
  throw "A usable Supabase publishable key and legacy service-role JWT are required."
}
$jwtParts = $serviceRoleKey.Split('.')
if ($jwtParts.Count -ne 3) { throw "The privileged Supabase key is not a JWT." }
try { $serviceClaims = [Text.Encoding]::UTF8.GetString((ConvertFrom-Base64Url $jwtParts[1])) | ConvertFrom-Json -ErrorAction Stop } catch { throw "The privileged Supabase JWT could not be validated." }
if ($serviceClaims.role -ne "service_role") { throw "The Supabase privileged JWT lacks the service_role claim." }

$signupSettings = $null
try {
  $signupSettings = Invoke-RestMethod -Method Get -Uri "$projectUrl/auth/v1/settings" -Headers @{ apikey = $publishableKey } -TimeoutSec 20
} catch { throw "Hosted Supabase Auth settings could not be read; no worker or hosting changes were made." }
if ($signupSettings.disable_signup -ne $true -or $signupSettings.external.email -ne $true) {
  throw "Hosted Auth must keep email login enabled and public signup disabled."
}

$publicConfig = $null
$workerId = $null
$workerPassword = $null
$passwordSecure = $null
$passwordBstr = [IntPtr]::Zero
try {
  if ($settingsExists) {
    $publicConfig = Get-Content -LiteralPath $workerPublicPath -Raw | ConvertFrom-Json -ErrorAction Stop
  } else {
    $adminHeaders = @{
      apikey = $serviceRoleKey
      Authorization = "Bearer $serviceRoleKey"
    }
    $workerList = Invoke-RestMethod -Method Get -Uri "$projectUrl/auth/v1/admin/users?page=1&per_page=1000" -Headers $adminHeaders -TimeoutSec 30
    $matches = @($workerList.users | Where-Object { $_.email -eq $workerEmail })
    if ($matches.Count -gt 1) { throw "More than one Auth entry matches the reserved PC worker identity." }

    $workerPassword = [Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(48)).TrimEnd('=').Replace('+', '-').Replace('/', '_')
    $workerPayload = @{
      email = $workerEmail
      password = $workerPassword
      email_confirm = $true
      app_metadata = @{
        ai_relay_worker = $true
        gf_web_app_relay_worker = $true
      }
      user_metadata = @{ display_name = "GF Web PC Relay Worker" }
    }
    $workerBody = $workerPayload | ConvertTo-Json -Depth 5 -Compress
    if ($matches.Count -eq 0) {
      try {
        $created = Invoke-RestMethod -Method Post -Uri "$projectUrl/auth/v1/admin/users" -Headers $adminHeaders -ContentType "application/json" -Body $workerBody -TimeoutSec 30
        $workerId = [string]$created.id
      } catch {
        throw "A dedicated relay Auth account could not be provisioned. Public signups remain disabled."
      }
    } else {
      $existing = $matches[0]
      if ($existing.app_metadata.ai_relay_worker -ne $true -or $existing.app_metadata.gf_web_app_relay_worker -ne $true) {
        throw "The reserved relay worker address is already owned by an unrelated Auth account; refusing to change it."
      }
      $workerId = [string]$existing.id
      try {
        $null = Invoke-RestMethod -Method Put -Uri "$projectUrl/auth/v1/admin/users/$workerId" -Headers $adminHeaders -ContentType "application/json" -Body $workerBody -TimeoutSec 30
      } catch {
        throw "The dedicated relay Auth credential could not be refreshed."
      }
    }
    if ($workerId -notmatch '^[0-9a-f-]{36}$') { throw "Supabase did not return a valid relay worker identity." }

    $passwordSecure = ConvertTo-SecureString -String $workerPassword -AsPlainText -Force
    . $workerSetup -SystemBaseUrl "http://127.0.0.1:3001" -HostedSupabaseUrl $projectUrl -SupabasePublishableKey $publishableKey -WorkerEmail $workerEmail -WorkerPasswordSecure $passwordSecure
    $publicConfig = Get-Content -LiteralPath $workerPublicPath -Raw | ConvertFrom-Json -ErrorAction Stop
    $passwordSecure = $null
    $workerPassword = $null
    $workerBody = $null
    $workerPayload = $null
    $workerList = $null
    $matches = $null
  }

  $requiredPcKeyFields = @(
    @{ name = "PC_RELAY_DEVICE_ID"; property = "deviceId" },
    @{ name = "PC_RELAY_KEY_ID"; property = "keyId" },
    @{ name = "PC_RELAY_PUBLIC_KEY"; property = "publicKey" }
  )
  foreach ($field in $requiredPcKeyFields) {
    $fieldProperty = $publicConfig.PSObject.Properties[$field.property]
    if ($null -eq $fieldProperty -or [string]::IsNullOrWhiteSpace([string]$fieldProperty.Value)) {
      throw "Protected relay PC public configuration is missing $($field.name)."
    }
  }

  $variables = [ordered]@{
    API_BASE_URL = $originUri.GetLeftPart([UriPartial]::Authority)
    SUPABASE_URL = $projectUrl
    SUPABASE_PUBLISHABLE_KEY = $publishableKey
    AUTH_REDIRECT_URL = "$($originUri.GetLeftPart([UriPartial]::Authority))/auth/callback"
    NATIVE_AUTH_REDIRECT_URL = "app.gfweb.secretary://auth/callback"
    SYSTEM_DATA_BACKEND = "local"
    SYSTEM_MEMORY_ENABLED = "false"
    SYSTEM_FILE_STORAGE_ENABLED = "false"
    SYSTEM_AUDIO_ENABLED = "false"
    REMOTE_RELAY_ENABLED = "true"
    PUBLIC_SIGNUP_ENABLED = "false"
    SUPABASE_SERVICE_ROLE_KEY = $serviceRoleKey
    RELAY_ALLOWED_ORIGINS = $originUri.GetLeftPart([UriPartial]::Authority)
    PC_RELAY_DEVICE_ID = [string]$publicConfig.deviceId
    PC_RELAY_KEY_ID = [string]$publicConfig.keyId
    PC_RELAY_PUBLIC_KEY = [string]$publicConfig.publicKey
  }
  foreach ($entry in $variables.GetEnumerator()) {
    $isSensitive = $entry.Key -eq "SUPABASE_SERVICE_ROLE_KEY"
    Invoke-VercelEnvAdd -name $entry.Key -value ([string]$entry.Value) -sensitive $isSensitive
  }
  Write-Output "Dedicated relay worker Auth and DPAPI identity are configured."
  Write-Output "Supabase owner identities present before this setup were not changed."
  Write-Output "Public signup remains disabled; no deployment was created by this script."
}
finally {
  if ($passwordBstr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordBstr) }
  if ($null -ne $passwordSecure) { $passwordSecure.Dispose() }
  if ($null -ne $keyOutput) { $keyOutput = $null }
  if ($null -ne $keyResult) { $keyResult = $null }
  if ($null -ne $keyRows) { $keyRows = $null }
  if ($null -ne $publishableKey) { $publishableKey = $null }
  if ($null -ne $serviceRoleKey) { $serviceRoleKey = $null }
  if ($null -ne $workerPassword) { $workerPassword = $null }
  if ($null -ne $workerBody) { $workerBody = $null }
  if ($null -ne $workerPayload) { $workerPayload = $null }
  if ($null -ne $workerList) { $workerList = $null }
  if ($null -ne $matches) { $matches = $null }
  if ($null -ne $adminHeaders) { $adminHeaders = $null }
  if ($null -ne $serviceClaims) { $serviceClaims = $null }
}
