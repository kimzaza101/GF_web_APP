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
$target = [IO.Path]::GetFullPath((Join-Path $workspace '.local-data'))
if (-not $target.StartsWith('D:\', [StringComparison]::OrdinalIgnoreCase) -or
    -not (Test-Path -LiteralPath $target -PathType Container)) {
  throw 'The local data ACL target must be the existing D: workspace .local-data directory.'
}

$entries = @(Get-ChildItem -LiteralPath $target -Force -Recurse -ErrorAction Stop)
if ($entries | Where-Object { $_.Attributes -band [IO.FileAttributes]::ReparsePoint }) {
  throw 'Refusing to change local data ACLs because a reparse point exists under the target.'
}

$currentUser = [Security.Principal.WindowsIdentity]::GetCurrent().User
$system = [Security.Principal.SecurityIdentifier]::new('S-1-5-18')
$administrators = [Security.Principal.SecurityIdentifier]::new('S-1-5-32-544')
$allowedSids = @($currentUser.Value, $system.Value, $administrators.Value)

function Assert-RestrictedAcl([string] $Path, [bool] $IsRoot) {
  $acl = Get-Acl -LiteralPath $Path
  if ($IsRoot -and -not $acl.AreAccessRulesProtected) {
    throw 'The local data root still inherits access rules.'
  }
  if (-not $IsRoot -and $acl.AreAccessRulesProtected) {
    throw 'A local data child has a protected ACL instead of inheriting the restricted root ACL.'
  }

  $rules = @($acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]))
  if ($rules.Count -ne $allowedSids.Count) {
    throw 'The local data ACL contains an unexpected number of access rules.'
  }
  $seen = @{}
  foreach ($rule in $rules) {
    $sid = $rule.IdentityReference.Value
    if ($sid -notin $allowedSids -or
        $seen.ContainsKey($sid) -or
        $rule.AccessControlType -ne [Security.AccessControl.AccessControlType]::Allow -or
        (($rule.FileSystemRights -band [Security.AccessControl.FileSystemRights]::FullControl) -ne [Security.AccessControl.FileSystemRights]::FullControl) -or
        (-not $IsRoot -and -not $rule.IsInherited)) {
      throw 'The local data ACL is not restricted to the current user, SYSTEM, and Administrators.'
    }
    $seen[$sid] = $true
  }
  if ($allowedSids | Where-Object { -not $seen.ContainsKey($_) }) {
    throw 'The local data ACL is missing an explicitly allowed principal.'
  }
}

if ($Mode -eq 'protect') {
  $icacls = Join-Path $env:SystemRoot 'System32\icacls.exe'
  & $icacls $target '/inheritance:r' | Out-Null
  if ($LASTEXITCODE -ne 0) {
    throw 'Could not disable inherited access on the local data root.'
  }
  & $icacls $target '/grant:r' `
    ("*{0}:(OI)(CI)F" -f $currentUser.Value) `
    '*S-1-5-18:(OI)(CI)F' `
    '*S-1-5-32-544:(OI)(CI)F' | Out-Null
  if ($LASTEXITCODE -ne 0) {
    throw 'Could not apply the restricted local data ACL.'
  }
}

Assert-RestrictedAcl $target $true
foreach ($entry in $entries) {
  Assert-RestrictedAcl $entry.FullName $false
}

[ordered]@{
  verified = $true
  mode = $Mode
  object_count = $entries.Count + 1
  allowed_principals = @($allowedSids)
} | ConvertTo-Json -Compress | Write-Output
