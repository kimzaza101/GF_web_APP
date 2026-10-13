param(
  [switch]$Replace,
  [string]$SystemBaseUrl = "http://127.0.0.1:3001",
  [string]$HostedSupabaseUrl,
  [string]$SupabasePublishableKey,
  [string]$WorkerEmail,
  [securestring]$WorkerPasswordSecure
)

$ErrorActionPreference = "Stop"
$workspaceRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot "..")).Path
$workerDataDirectory = [IO.Path]::GetFullPath(
  (Join-Path (Join-Path $workspaceRoot "infra") "home-ai-worker.local-user")
)
$settingsPath = Join-Path $workerDataDirectory "relay-worker.dpapi"
$publicConfigPath = Join-Path $workerDataDirectory "relay-pc-public.json"
$nodeKeyScript = Join-Path (Join-Path (Join-Path $workspaceRoot "infra") "home-ai-worker\src") "generate-relay-keypair.mjs"

$systemUrl = $null
if (-not [Uri]::TryCreate($SystemBaseUrl, [UriKind]::Absolute, [ref]$systemUrl) -or
    $systemUrl.Scheme -ne "http" -or $systemUrl.Host -ne "127.0.0.1" -or
    $systemUrl.UserInfo -or $systemUrl.AbsolutePath -ne "/" -or
    $systemUrl.Query -or $systemUrl.Fragment) {
  throw "System API URL must be loopback HTTP at 127.0.0.1 with no path or credentials."
}

if ((Test-Path -LiteralPath $settingsPath) -and -not $Replace) {
  throw "Relay worker settings already exist. Pass -Replace only when rotating the relay PC key."
}
if (-not (Get-Command node.exe -ErrorAction SilentlyContinue)) {
  throw "Node.js is required to create the relay HPKE key."
}

$hasInlineCredentials = @($HostedSupabaseUrl, $SupabasePublishableKey, $WorkerEmail, $WorkerPasswordSecure).Where({ $_ }).Count -eq 4
if ((@($HostedSupabaseUrl, $SupabasePublishableKey, $WorkerEmail, $WorkerPasswordSecure).Where({ $_ }).Count -gt 0) -and -not $hasInlineCredentials) {
  throw "Provide all protected worker credential parameters, or leave them all blank for interactive setup."
}

$supabaseUrl = if ($hasInlineCredentials) {
  $HostedSupabaseUrl.Trim().TrimEnd("/")
} else {
  (Read-Host "Hosted Supabase project URL").Trim().TrimEnd("/")
}
$parsedUrl = $null
if (-not [Uri]::TryCreate($supabaseUrl, [UriKind]::Absolute, [ref]$parsedUrl) -or $parsedUrl.Scheme -ne "https") {
  throw "Supabase project URL must use HTTPS."
}
$publishableKey = if ($hasInlineCredentials) {
  $SupabasePublishableKey.Trim()
} else {
  (Read-Host "Supabase publishable key").Trim()
}
if (-not $publishableKey.StartsWith("sb_publishable_", [StringComparison]::Ordinal)) {
  throw "Use the project's sb_publishable_ key."
}
$workerEmail = if ($hasInlineCredentials) {
  $WorkerEmail.Trim()
} else {
  (Read-Host "Dedicated relay-worker Auth email").Trim()
}
if ($workerEmail -notmatch '^[^\s@]{1,128}@[^\s@]{1,255}$') {
  throw "Worker email is invalid."
}
$passwordSecure = if ($hasInlineCredentials) {
  $WorkerPasswordSecure
} else {
  Read-Host "Dedicated relay-worker Auth password" -AsSecureString
}
if ($passwordSecure.Length -lt 12 -or $passwordSecure.Length -gt 1024) {
  $passwordSecure.Dispose()
  throw "Worker password must be between 12 and 1024 characters."
}

$identity = [Security.Principal.WindowsIdentity]::GetCurrent().Name
New-Item -ItemType Directory -Path $workerDataDirectory -Force | Out-Null
$directoryItem = Get-Item -LiteralPath $workerDataDirectory -Force
if ($directoryItem.Attributes -band [IO.FileAttributes]::ReparsePoint) {
  $passwordSecure.Dispose()
  throw "Relay worker settings directory cannot be a reparse point."
}
& icacls.exe $workerDataDirectory /inheritance:r /grant:r "${identity}:(OI)(CI)F" "SYSTEM:(OI)(CI)F" | Out-Null
if ($LASTEXITCODE -ne 0) {
  $passwordSecure.Dispose()
  throw "Could not restrict the relay worker settings directory ACL before writing credentials."
}

$passwordPointer = [IntPtr]::Zero
$workerPassword = $null
$plainJson = $null
$secureJson = $null
try {
  $passwordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($passwordSecure)
  $workerPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordPointer)

  $keyPairOutput = & node.exe $nodeKeyScript
  if ($LASTEXITCODE -ne 0) {
    throw "Relay HPKE key generation failed."
  }
  $keyPair = ($keyPairOutput -join "`n") | ConvertFrom-Json
  if (
    $keyPair.publicKey -notmatch '^[A-Za-z0-9_-]{43}$' -or
    $keyPair.privateKey -notmatch '^[A-Za-z0-9_-]{43}$'
  ) {
    throw "Relay HPKE key generation returned an invalid key pair."
  }

  $pcDeviceId = [Guid]::NewGuid().ToString()
  $pcKeyId = "pc-$([Guid]::NewGuid().ToString('N'))"
  $settings = [ordered]@{
    version = 1
    supabaseUrl = $parsedUrl.GetLeftPart([UriPartial]::Authority)
    supabasePublishableKey = $publishableKey
    workerEmail = $workerEmail
    workerPassword = $workerPassword
    systemBaseUrl = $systemUrl.GetLeftPart([UriPartial]::Authority)
    relayPcDeviceId = $pcDeviceId
    relayPcKeyId = $pcKeyId
    relayPcPublicKey = $keyPair.publicKey
    relayPcPrivateKey = $keyPair.privateKey
  }
  $plainJson = $settings | ConvertTo-Json -Compress
  $secureJson = ConvertTo-SecureString -String $plainJson -AsPlainText -Force
  $encrypted = ConvertFrom-SecureString -SecureString $secureJson

  Set-Content -LiteralPath $settingsPath -Value $encrypted -Encoding ascii -NoNewline
  $publicConfig = [ordered]@{
    version = 1
    deviceId = $pcDeviceId
    keyId = $pcKeyId
    publicKey = $keyPair.publicKey
  }
  $publicJson = $publicConfig | ConvertTo-Json -Compress
  Set-Content -LiteralPath $publicConfigPath -Value $publicJson -Encoding utf8

  & icacls.exe $settingsPath /inheritance:r /grant:r "${identity}:F" "SYSTEM:F" | Out-Null
  if ($LASTEXITCODE -ne 0) {
    throw "Could not restrict the encrypted relay settings ACL."
  }
  & icacls.exe $publicConfigPath /inheritance:r /grant:r "${identity}:F" "SYSTEM:F" | Out-Null
  if ($LASTEXITCODE -ne 0) {
    throw "Could not restrict the public relay settings ACL."
  }

  Write-Output "Relay worker settings were DPAPI-protected for the current Windows user."
  Write-Output "Public PC relay key details: $publicConfigPath"
}
finally {
  if ($passwordPointer -ne [IntPtr]::Zero) {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPointer)
  }
  $passwordSecure.Dispose()
  if ($null -ne $secureJson) { $secureJson.Dispose() }
  $workerPassword = $null
  $plainJson = $null
  $keyPair = $null
  $settings = $null
  $publicJson = $null
}
