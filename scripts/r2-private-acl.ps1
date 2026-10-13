param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('protect-directory', 'verify-directory', 'verify-file')]
  [string] $Mode,
  [Parameter(Mandatory = $true)]
  [string] $Path
)

$ErrorActionPreference = 'Stop'
$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$resolved = [IO.Path]::GetFullPath($Path)
$separator = [IO.Path]::DirectorySeparatorChar
$allowedRoots = @(
  (Join-Path $workspace '.cache\r2-export-tmp'),
  (Join-Path $workspace '.cache\r2-import-tmp'),
  (Join-Path $workspace '.cache\r2-business-export')
) | ForEach-Object { [IO.Path]::GetFullPath($_).TrimEnd('\') + '\' }
if (-not $resolved.StartsWith('D:\', [StringComparison]::OrdinalIgnoreCase) -or
    -not ($allowedRoots | Where-Object { $resolved.StartsWith($_, [StringComparison]::OrdinalIgnoreCase) })) {
  throw 'R2 ACL operation path must stay under an approved D: workspace directory.'
}

function Assert-PrivateRules($Acl, [bool] $ExpectInherited) {
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $allowedSids = @($identity.User.Value, 'S-1-5-18')
  $rules = @($Acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]))
  if ($rules.Count -ne 2) { throw 'R2 path ACL has an unexpected number of access rules.' }
  foreach ($rule in $rules) {
    if ($rule.IdentityReference.Value -notin $allowedSids -or
        $rule.AccessControlType -ne [Security.AccessControl.AccessControlType]::Allow -or
        $rule.IsInherited -ne $ExpectInherited -or
        (($rule.FileSystemRights -band [Security.AccessControl.FileSystemRights]::FullControl) -ne [Security.AccessControl.FileSystemRights]::FullControl)) {
      throw 'R2 path ACL is not restricted to the current user and SYSTEM.'
    }
  }
}

function Assert-PrivateDirectory([string] $Target) {
  $acl = Get-Acl -LiteralPath $Target
  if ($acl.AreAccessRulesProtected) {
    Assert-PrivateRules $acl $false
    return
  }
  $parent = [IO.Path]::GetDirectoryName($Target)
  if (-not $parent -or $parent -eq $Target -or
      -not (Test-Path -LiteralPath $parent -PathType Container)) {
    throw 'R2 inherited directory ACL has no verifiable protected parent.'
  }
  Assert-PrivateDirectory $parent
  Assert-PrivateRules $acl $true
}

function Assert-PrivateFile([string] $Target) {
  $parent = [IO.Path]::GetDirectoryName($Target)
  if (-not $parent -or -not (Test-Path -LiteralPath $parent -PathType Container)) {
    throw 'R2 protected file has no verifiable parent directory.'
  }
  Assert-PrivateDirectory $parent
  $acl = Get-Acl -LiteralPath $Target
  Assert-PrivateRules $acl $true
}

if ($Mode -eq 'protect-directory') {
  if (-not (Test-Path -LiteralPath $resolved -PathType Container)) {
    throw 'R2 temporary directory must already exist.'
  }
  if (@(Get-ChildItem -LiteralPath $resolved -Force).Count -ne 0) {
    throw 'Refusing to replace ACLs on a non-empty R2 temporary directory.'
  }
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $icacls = Join-Path $env:SystemRoot 'System32\icacls.exe'
  & $icacls $resolved '/inheritance:r' '/grant:r' `
    ("*{0}:(OI)(CI)F" -f $identity.User.Value) '*S-1-5-18:(OI)(CI)F' | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Could not restrict the R2 temporary directory ACL.' }
  Assert-PrivateDirectory $resolved
} elseif ($Mode -eq 'verify-directory') {
  if (-not (Test-Path -LiteralPath $resolved -PathType Container)) {
    throw 'R2 temporary directory is missing.'
  }
  Assert-PrivateDirectory $resolved
} else {
  if (-not (Test-Path -LiteralPath $resolved -PathType Leaf)) {
    throw 'R2 protected file is missing.'
  }
  Assert-PrivateFile $resolved
}

Write-Output '{"verified":true}'
