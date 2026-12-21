param(
  [Parameter(Mandatory = $true)]
  [ValidateSet("InitOrVerify", "BuildSignedRelease")]
  [string]$Mode,
  [string]$BuildLogPath = "D:\GF_web_APP\docs\evidence\W08\w08-e154-signed-release-apk-build-20261017.log"
)

$ErrorActionPreference = "Stop"
$workspaceRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$androidUserDir = [IO.Path]::GetFullPath((Join-Path $workspaceRoot ".local-data\android-user"))
if (-not $androidUserDir.StartsWith("D:\", [StringComparison]::OrdinalIgnoreCase)) {
  throw "Android release keystore directory must reside on D:."
}
New-Item -ItemType Directory -Force -Path $androidUserDir | Out-Null

$keystorePath = [IO.Path]::GetFullPath((Join-Path $androidUserDir "android-release.keystore"))
$dpapiPath = [IO.Path]::GetFullPath((Join-Path $androidUserDir "android-release-keystore.dpapi.json"))
$keyAlias = "gf-web-app-secretary-release"
$javaHome = "C:\Program Files\Java\jdk-21.0.10"
$keytool = Join-Path $javaHome "bin\keytool.exe"
$androidSdk = "E:\AndroidSDK"
$apksigner = Join-Path $androidSdk "build-tools\36.0.0\apksigner.bat"

$keystorePresent = Test-Path -LiteralPath $keystorePath
$dpapiPresent = Test-Path -LiteralPath $dpapiPath
if ($keystorePresent -ne $dpapiPresent) {
  throw "Release signing files are incomplete. Existing files were preserved; restore the missing keystore or DPAPI file before retrying."
}
if (($keystorePresent -and -not (Test-Path -LiteralPath $keystorePath -PathType Leaf)) -or
    ($dpapiPresent -and -not (Test-Path -LiteralPath $dpapiPath -PathType Leaf))) {
  throw "Release signing paths must identify files. Existing paths were preserved."
}

if (-not (Test-Path -LiteralPath $keytool -PathType Leaf)) {
  throw "keytool.exe was not found at $keytool"
}

function ConvertFrom-DpapiString([string]$Encrypted) {
  $secure = ConvertTo-SecureString -String $Encrypted
  $bstr = [IntPtr]::Zero
  try {
    $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
  } finally {
    if ($bstr -ne [IntPtr]::Zero) {
      [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    }
    if ($null -ne $secure) {
      $secure.Dispose()
    }
  }
}

if (-not $keystorePresent) {
  $bytes = [byte[]]::new(32)
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  try {
    $rng.GetBytes($bytes)
  } finally {
    $rng.Dispose()
  }
  $secret = [Convert]::ToBase64String($bytes).TrimEnd("=").Replace("+", "-").Replace("/", "_")
  try {
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
      $null = & $keytool -genkeypair `
        -keystore $keystorePath `
        -storetype PKCS12 `
        -storepass $secret `
        -keypass $secret `
        -alias $keyAlias `
        -keyalg RSA `
        -keysize 4096 `
        -validity 10000 `
        -dname "CN=AI Personal Secretary, OU=Mobile, O=GFWebApp, L=Bangkok, ST=Bangkok, C=TH" 2>&1
    } finally {
      $ErrorActionPreference = $prevEap
    }
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $keystorePath -PathType Leaf)) {
      throw "keytool failed to generate the release keystore."
    }
    $secureSecret = ConvertTo-SecureString -String $secret -AsPlainText -Force
    try {
      $dpapiSecret = ConvertFrom-SecureString -SecureString $secureSecret
    } finally {
      $secureSecret.Dispose()
    }
    $dpapiPayload = [ordered]@{
      version            = 1
      keystorePath       = ".local-data/android-user/android-release.keystore"
      keyAlias           = $keyAlias
      storePasswordDpapi = $dpapiSecret
      keyPasswordDpapi   = $dpapiSecret
      createdAt          = (Get-Date).ToUniversalTime().ToString("o")
    } | ConvertTo-Json -Depth 4
    [IO.File]::WriteAllText($dpapiPath, $dpapiPayload)
  } finally {
    $secret = $null
    [Array]::Clear($bytes, 0, $bytes.Length)
  }
}

$dpapiDoc = Get-Content -LiteralPath $dpapiPath -Raw | ConvertFrom-Json
$storePass = ConvertFrom-DpapiString $dpapiDoc.storePasswordDpapi
$keyPass = ConvertFrom-DpapiString $dpapiDoc.keyPasswordDpapi
$certSha256 = $null

try {
  $prevEap = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try {
    $listOut = & $keytool -list -v -keystore $keystorePath -storepass $storePass -alias $dpapiDoc.keyAlias 2>&1
  } finally {
    $ErrorActionPreference = $prevEap
  }
  if ($LASTEXITCODE -ne 0) {
    throw "keytool failed to verify the release keystore."
  }
  foreach ($line in $listOut) {
    if ($line -match "SHA256:\s*([0-9A-Fa-f:]{95})") {
      $certSha256 = ($Matches[1] -replace ":", "").ToLowerInvariant()
      break
    }
  }
  if (-not $certSha256) {
    throw "Could not extract SHA-256 certificate fingerprint from keystore."
  }

  $keystoreHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $keystorePath).Hash.ToLowerInvariant()
  $dpapiHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $dpapiPath).Hash.ToLowerInvariant()

  if ($Mode -eq "InitOrVerify") {
    [ordered]@{
      verified                    = $true
      mode                        = $Mode
      keystorePath                = ".local-data/android-user/android-release.keystore"
      keystoreSha256              = $keystoreHash
      dpapiConfigPath             = ".local-data/android-user/android-release-keystore.dpapi.json"
      dpapiConfigSha256           = $dpapiHash
      keyAlias                    = $dpapiDoc.keyAlias
      certificateSha256Fingerprint = $certSha256
    } | ConvertTo-Json -Compress | Write-Output
    return
  }

  # Mode == BuildSignedRelease
  $clientSrcConfig = Join-Path $workspaceRoot "apps\client\src\assets\runtime-config.json"
  $androidPublicDir = Join-Path $workspaceRoot "apps\client\android\app\src\main\assets\public"
  $androidProdConfig = Join-Path $androidPublicDir "assets\runtime-config.json"
  $savedLocalConfigBytes = if (Test-Path -LiteralPath $clientSrcConfig) { [IO.File]::ReadAllBytes($clientSrcConfig) } else { $null }
  $prodConfigJson = Get-Content -LiteralPath $androidProdConfig -Raw | ConvertFrom-Json

  $cordovaJsPath = Join-Path $androidPublicDir "cordova.js"
  $cordovaPluginsPath = Join-Path $androidPublicDir "cordova_plugins.js"
  $cordovaJsBytes = if (Test-Path -LiteralPath $cordovaJsPath) { [IO.File]::ReadAllBytes($cordovaJsPath) } else { $null }
  $cordovaPluginsBytes = if (Test-Path -LiteralPath $cordovaPluginsPath) { [IO.File]::ReadAllBytes($cordovaPluginsPath) } else { $null }

  $envNamesToRestore = @(
    "VERCEL", "API_BASE_URL", "SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY",
    "AUTH_REDIRECT_URL", "NATIVE_AUTH_REDIRECT_URL", "SYSTEM_DATA_BACKEND",
    "SYSTEM_MEMORY_ENABLED", "SYSTEM_FILE_STORAGE_ENABLED",
    "SYSTEM_DOCUMENT_RAG_ENABLED", "SYSTEM_AUDIO_ENABLED",
    "REMOTE_RELAY_ENABLED", "PUBLIC_SIGNUP_ENABLED",
    "ANDROID_RELEASE_STORE_FILE", "ANDROID_RELEASE_STORE_PASSWORD",
    "ANDROID_RELEASE_KEY_ALIAS", "ANDROID_RELEASE_KEY_PASSWORD",
    "ANDROID_HOME", "ANDROID_SDK_ROOT", "JAVA_HOME", "GRADLE_USER_HOME",
    "TEMP", "TMP"
  )
  $prevEnv = @{}
  foreach ($k in $envNamesToRestore) {
    $prevEnv[$k] = [Environment]::GetEnvironmentVariable($k, "Process")
  }

  try {
    $env:VERCEL = "1"
    $env:API_BASE_URL = $prodConfigJson.apiBaseUrl
    $env:SUPABASE_URL = $prodConfigJson.supabaseUrl
    $env:SUPABASE_PUBLISHABLE_KEY = $prodConfigJson.supabasePublishableKey
    $env:AUTH_REDIRECT_URL = $prodConfigJson.webAuthRedirectUrl
    $env:NATIVE_AUTH_REDIRECT_URL = $prodConfigJson.nativeAuthRedirectUrl
    $env:SYSTEM_DATA_BACKEND = $prodConfigJson.systemDataBackend
    $env:SYSTEM_MEMORY_ENABLED = $prodConfigJson.systemMemoryEnabled.ToString().ToLowerInvariant()
    $env:SYSTEM_FILE_STORAGE_ENABLED = $prodConfigJson.systemFileStorageEnabled.ToString().ToLowerInvariant()
    $env:SYSTEM_DOCUMENT_RAG_ENABLED = $prodConfigJson.systemDocumentRagEnabled.ToString().ToLowerInvariant()
    $env:SYSTEM_AUDIO_ENABLED = $prodConfigJson.systemAudioEnabled.ToString().ToLowerInvariant()
    $env:REMOTE_RELAY_ENABLED = $prodConfigJson.remoteRelayEnabled.ToString().ToLowerInvariant()
    $env:PUBLIC_SIGNUP_ENABLED = $prodConfigJson.publicSignupEnabled.ToString().ToLowerInvariant()
    $env:TEMP = Join-Path $workspaceRoot ".cache\gradle-temp"
    $env:TMP = Join-Path $workspaceRoot ".cache\gradle-temp"
    New-Item -ItemType Directory -Force -Path $env:TEMP | Out-Null

    Push-Location $workspaceRoot
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
      & npm.cmd run build:client 2>&1 | Out-File -FilePath $BuildLogPath -Encoding utf8
      $buildClientExit = $LASTEXITCODE
    } finally {
      $ErrorActionPreference = $prevEap
      Pop-Location
    }
    if ($buildClientExit -ne 0) {
      throw "Production client build failed before Android APK assembly."
    }

    $distBrowser = Join-Path $workspaceRoot "apps\client\dist\client\browser"
    Get-ChildItem -LiteralPath $androidPublicDir -Force | Remove-Item -Recurse -Force
    Copy-Item -Path (Join-Path $distBrowser "*") -Destination $androidPublicDir -Recurse -Force
    if ($null -ne $cordovaJsBytes) {
      [IO.File]::WriteAllBytes($cordovaJsPath, $cordovaJsBytes)
    }
    if ($null -ne $cordovaPluginsBytes) {
      [IO.File]::WriteAllBytes($cordovaPluginsPath, $cordovaPluginsBytes)
    }

    $env:ANDROID_RELEASE_STORE_FILE = $keystorePath
    $env:ANDROID_RELEASE_STORE_PASSWORD = $storePass
    $env:ANDROID_RELEASE_KEY_ALIAS = $dpapiDoc.keyAlias
    $env:ANDROID_RELEASE_KEY_PASSWORD = $keyPass
    $env:ANDROID_HOME = $androidSdk
    $env:ANDROID_SDK_ROOT = $androidSdk
    $env:JAVA_HOME = $javaHome
    $env:GRADLE_USER_HOME = Join-Path $workspaceRoot ".cache\gradle-home"
    New-Item -ItemType Directory -Force -Path $env:GRADLE_USER_HOME | Out-Null

    $androidDir = Join-Path $workspaceRoot "apps\client\android"
    Push-Location $androidDir
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
      & .\gradlew.bat --no-daemon assembleRelease 2>&1 | Out-File -FilePath $BuildLogPath -Append -Encoding utf8
      $gradleExit = $LASTEXITCODE
    } finally {
      $ErrorActionPreference = $prevEap
      Pop-Location
    }
    if ($gradleExit -ne 0) {
      throw "gradlew assembleRelease failed."
    }

    $apkPath = Join-Path $androidDir "app\build\outputs\apk\release\app-release.apk"
    if (-not (Test-Path -LiteralPath $apkPath -PathType Leaf)) {
      throw "Signed release APK was not produced at $apkPath"
    }

    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
      $verifyOut = & $apksigner verify --print-certs -v $apkPath 2>&1
      $verifyExit = $LASTEXITCODE
    } finally {
      $ErrorActionPreference = $prevEap
    }
    if ($verifyExit -ne 0) {
      throw "apksigner verification failed on $apkPath"
    }
    $verifyOut | Out-File -FilePath $BuildLogPath -Append -Encoding utf8

    $apkCertSha256 = $null
    foreach ($line in $verifyOut) {
      if ($line -match "certificate SHA-256 digest:\s*([0-9a-fA-F]{64})") {
        $apkCertSha256 = $Matches[1].ToLowerInvariant()
        break
      }
    }
    if ($apkCertSha256 -ne $certSha256) {
      throw "Signed APK certificate digest ($apkCertSha256) did not match keystore digest ($certSha256)."
    }

    $apkItem = Get-Item -LiteralPath $apkPath
    $apkHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $apkPath).Hash.ToLowerInvariant()
    $mainBundle = Get-ChildItem -LiteralPath $androidPublicDir -Filter "main-*.js" | Select-Object -First 1
    $mainBundleHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $mainBundle.FullName).Hash.ToLowerInvariant()
    $rcHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $androidProdConfig).Hash.ToLowerInvariant()

    [ordered]@{
      verified                    = $true
      mode                        = $Mode
      apkPath                     = "apps/client/android/app/build/outputs/apk/release/app-release.apk"
      apkBytes                    = $apkItem.Length
      apkSha256                   = $apkHash
      keystorePath                = ".local-data/android-user/android-release.keystore"
      keystoreSha256              = $keystoreHash
      dpapiConfigPath             = ".local-data/android-user/android-release-keystore.dpapi.json"
      dpapiConfigSha256           = $dpapiHash
      keyAlias                    = $dpapiDoc.keyAlias
      certificateSha256Fingerprint = $certSha256
      apkCertificateSha256        = $apkCertSha256
      packagedMainBundle          = $mainBundle.Name
      packagedMainBundleBytes     = $mainBundle.Length
      packagedMainBundleSha256    = $mainBundleHash
      packagedRuntimeConfigSha256 = $rcHash
      buildLogPath                = $BuildLogPath
    } | ConvertTo-Json -Compress | Write-Output
  } finally {
    if ($null -ne $savedLocalConfigBytes) {
      [IO.File]::WriteAllBytes($clientSrcConfig, $savedLocalConfigBytes)
    }
    foreach ($k in $envNamesToRestore) {
      [Environment]::SetEnvironmentVariable($k, $prevEnv[$k], "Process")
    }
  }
} finally {
  $storePass = $null
  $keyPass = $null
}
