param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('protect', 'verify')]
  [string] $Mode
)

$ErrorActionPreference = 'Stop'
$securityModule = Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\Modules\Microsoft.PowerShell.Security\Microsoft.PowerShell.Security.psd1'
if (-not (Test-Path -LiteralPath $securityModule -PathType Leaf)) {
  throw 'The Windows PowerShell security module is unavailable.'
}
Import-Module -Name $securityModule -ErrorAction Stop

$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$relativeSecretPaths = @(
  '.env',
  '.env.local',
  'apps/api/.env',
  'apps/client/.env',
  'infra/home-ai-gateway/.env'
)
$secretFiles = @()
foreach ($relativePath in $relativeSecretPaths) {
  $candidate = [IO.Path]::GetFullPath((Join-Path $workspace $relativePath))
  if (-not $candidate.StartsWith('D:\', [StringComparison]::OrdinalIgnoreCase) -or
      -not $candidate.StartsWith($workspace.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Secret ACL path escaped the D: workspace.'
  }
  if (Test-Path -LiteralPath $candidate) {
    $item = Get-Item -LiteralPath $candidate -Force
    if ($item.PSIsContainer -or $item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
      throw 'Refusing to change a secret ACL on a directory or reparse point.'
    }
    $secretFiles += $candidate
  }
}

$currentUser = [Security.Principal.WindowsIdentity]::GetCurrent().User
$system = [Security.Principal.SecurityIdentifier]::new('S-1-5-18')
$administrators = [Security.Principal.SecurityIdentifier]::new('S-1-5-32-544')
$allowedSids = @($currentUser.Value, $system.Value, $administrators.Value)

function Assert-PrivateSecretAcl([string] $Path) {
  $acl = Get-Acl -LiteralPath $Path
  if (-not $acl.AreAccessRulesProtected) {
    throw 'A runtime secret file still inherits workspace access rules.'
  }
  $rules = @($acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]))
  if ($rules.Count -ne $allowedSids.Count) {
    throw 'A runtime secret file ACL contains an unexpected number of access rules.'
  }
  $seen = @{}
  foreach ($rule in $rules) {
    $sid = $rule.IdentityReference.Value
    if ($sid -notin $allowedSids -or
        $seen.ContainsKey($sid) -or
        $rule.IsInherited -or
        $rule.AccessControlType -ne [Security.AccessControl.AccessControlType]::Allow -or
        (($rule.FileSystemRights -band [Security.AccessControl.FileSystemRights]::FullControl) -ne [Security.AccessControl.FileSystemRights]::FullControl)) {
      throw 'A runtime secret file ACL is not restricted to the current user, SYSTEM, and Administrators.'
    }
    $seen[$sid] = $true
  }
  if ($allowedSids | Where-Object { -not $seen.ContainsKey($_) }) {
    throw 'A runtime secret file ACL is missing an explicitly allowed principal.'
  }
}

if ($Mode -eq 'protect') {
  $icacls = Join-Path $env:SystemRoot 'System32\icacls.exe'
  foreach ($secretFile in $secretFiles) {
    & $icacls $secretFile '/inheritance:r' | Out-Null
    if ($LASTEXITCODE -ne 0) {
      throw 'Could not disable inherited access on a runtime secret file.'
    }
    & $icacls $secretFile '/grant:r' `
      ("*{0}:F" -f $currentUser.Value) `
      '*S-1-5-18:F' `
      '*S-1-5-32-544:F' | Out-Null
    if ($LASTEXITCODE -ne 0) {
      throw 'Could not apply the restricted runtime secret ACL.'
    }
  }
}

foreach ($secretFile in $secretFiles) {
  Assert-PrivateSecretAcl $secretFile
}

[ordered]@{
  verified = $true
  mode = $Mode
  secret_file_count = $secretFiles.Count
  allowed_principals = @($allowedSids)
} | ConvertTo-Json -Compress | Write-Output
