$ErrorActionPreference = "Stop"
$securityModule = Join-Path $env:WINDIR "System32\WindowsPowerShell\v1.0\Modules\Microsoft.PowerShell.Security\Microsoft.PowerShell.Security.psd1"
if (-not (Test-Path -LiteralPath $securityModule -PathType Leaf)) {
  throw "The Windows PowerShell security module is unavailable."
}
Import-Module -Name $securityModule -ErrorAction Stop

$workspaceRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot "..")).Path
$backupRoot = [System.IO.Path]::GetFullPath(
  (Join-Path $workspaceRoot ".local-data\pc-system\backups")
)
$tempRoot = [System.IO.Path]::GetFullPath(
  (Join-Path $workspaceRoot ".cache\pc-db-backup-temp")
)
$expectedBackupRoot = [System.IO.Path]::GetFullPath(
  (Join-Path $workspaceRoot ".local-data\pc-system\backups")
)
$workspaceVolume = [System.IO.Path]::GetPathRoot($workspaceRoot)
if (
  -not [System.IO.Path]::IsPathRooted($backupRoot) -or
  [System.IO.Path]::GetPathRoot($backupRoot) -ne $workspaceVolume -or
  $backupRoot -ne $expectedBackupRoot
) {
  throw "The local database backup destination failed its D: path check."
}

New-Item -ItemType Directory -Path $backupRoot -Force | Out-Null
New-Item -ItemType Directory -Path $tempRoot -Force | Out-Null
$expectedSids = @(
  [Security.Principal.WindowsIdentity]::GetCurrent().User.Value,
  "S-1-5-18",
  "S-1-5-32-544"
)
$directoryAcl = Get-Acl -LiteralPath $backupRoot
$directoryRules = @(
  $directoryAcl.GetAccessRules(
    $true,
    $true,
    [Security.Principal.SecurityIdentifier]
  )
)
if (
  $directoryRules.Count -ne $expectedSids.Count -or
  ($directoryRules | Where-Object {
      $_.IdentityReference.Value -notin $expectedSids -or
      $_.AccessControlType -ne [Security.AccessControl.AccessControlType]::Allow -or
      ($_.FileSystemRights -band [Security.AccessControl.FileSystemRights]::FullControl) -ne [Security.AccessControl.FileSystemRights]::FullControl
    }).Count -ne 0
) {
  throw "The encrypted backup directory does not have the required private ACL."
}

$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$backupPath = Join-Path $backupRoot "local-secretary-$timestamp.dpapi"

Push-Location $workspaceRoot
try {
  & npm.cmd run local:db:backup -- backup $backupPath $tempRoot
  if ($LASTEXITCODE -ne 0) {
    throw "The encrypted local database backup command failed."
  }
} finally {
  Pop-Location
}

$icacls = Join-Path $env:SystemRoot "System32\icacls.exe"
& $icacls $backupPath "/reset" | Out-Null
if ($LASTEXITCODE -ne 0) {
  throw "Could not inherit the restricted D: backup-directory ACL."
}

$retentionCutoff = (Get-Date).AddDays(-7)
$backupRootResolved = [System.IO.Path]::GetFullPath($backupRoot).TrimEnd("\")
$backupFiles = @(
  Get-ChildItem -LiteralPath $backupRoot -File -Filter "local-secretary-*.dpapi" |
    Sort-Object LastWriteTime -Descending
)
for ($index = 0; $index -lt $backupFiles.Count; $index++) {
  $candidate = $backupFiles[$index]
  if ($candidate.LastWriteTime -lt $retentionCutoff -or $index -ge 7) {
    $candidatePath = [System.IO.Path]::GetFullPath($candidate.FullName)
    $candidateParent = [System.IO.Path]::GetDirectoryName($candidatePath).TrimEnd("\")
    if (
      $candidateParent -ne $backupRootResolved -or
      $candidate.Name -notmatch '^local-secretary-\d{8}-\d{6}\.dpapi$' -or
      ($candidate.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0
    ) {
      throw "Refusing to remove an unexpected database backup path."
    }
    Remove-Item -LiteralPath $candidatePath -Force
  }
}

Write-Output "Encrypted local database backup completed; seven daily snapshots retained."
