param(
  [Parameter(Mandatory = $true)]
  [ValidateSet("Read")]
  [string]$Mode
)

$ErrorActionPreference = "Stop"
$workspaceRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot "..")).Path
$workerDataDirectory = [IO.Path]::GetFullPath(
  (Join-Path (Join-Path $workspaceRoot "infra") "home-ai-worker.local-user")
)
$settingsPath = [IO.Path]::GetFullPath(
  (Join-Path $workerDataDirectory "relay-worker.dpapi")
)
$allowedPrefix = $workerDataDirectory.TrimEnd([IO.Path]::DirectorySeparatorChar) + [IO.Path]::DirectorySeparatorChar
if (-not $settingsPath.StartsWith($allowedPrefix, [StringComparison]::OrdinalIgnoreCase)) {
  throw "Protected relay worker settings escaped their local directory."
}
if (-not (Test-Path -LiteralPath $settingsPath -PathType Leaf)) {
  throw "Protected relay worker settings are missing."
}

$encrypted = Get-Content -LiteralPath $settingsPath -Raw
$secureValue = ConvertTo-SecureString -String $encrypted
$pointer = [IntPtr]::Zero
try {
  $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureValue)
  $plainText = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
  [Console]::Out.Write($plainText)
}
finally {
  if ($pointer -ne [IntPtr]::Zero) {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
  }
  if ($null -ne $secureValue) {
    $secureValue.Dispose()
  }
  $plainText = $null
  $encrypted = $null
}
