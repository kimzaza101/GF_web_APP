param(
  [string] $OutputDirectory = 'D:\GF_web_APP\.cache\r2-business-export',
  [string] $PgBinDirectory = 'D:\GF_web_APP\.cache\r2-export-tools\pgsql\bin'
)

$ErrorActionPreference = 'Stop'
$projectHost = 'aws-0-ap-southeast-1.pooler.supabase.com'
$projectRef = 'urkhlsfhbxuwsdtshpfb'
$projectUser = "postgres.$projectRef"
$workspaceRoot = Split-Path -Parent $PSScriptRoot
$statusPath = Join-Path $workspaceRoot '.cache\r2-export-tools\visible-export-status.json'
$statusDirectory = Split-Path -Parent $statusPath
$null = New-Item -ItemType Directory -Force -Path $statusDirectory
$tables = @(
  'public.profiles',
  'public.tasks',
  'public.events',
  'public.notes'
)
$pgDump = Join-Path $PgBinDirectory 'pg_dump.exe'
$pgRestore = Join-Path $PgBinDirectory 'pg_restore.exe'
$psql = Join-Path $PgBinDirectory 'psql.exe'
$encryptor = Join-Path $PSScriptRoot 'encrypt-r2-pgdump.mjs'

function Set-ExportStatus([string] $Stage) {
  [ordered]@{
    stage = $Stage
    updated_at = (Get-Date).ToString('o')
    process_id = $PID
  } | ConvertTo-Json -Compress | Set-Content -LiteralPath $statusPath -Encoding utf8
}

Set-ExportStatus 'export-script-start'

function Assert-DPath([string] $Path) {
  $resolved = [IO.Path]::GetFullPath($Path)
  if (-not $resolved.StartsWith('D:\', [StringComparison]::OrdinalIgnoreCase)) {
    throw 'R2 dump input/output paths must remain on D:.'
  }
  return $resolved
}

function Set-PrivateDirectoryAcl([string] $Path) {
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $children = @(Get-ChildItem -LiteralPath $Path -Force -ErrorAction Stop)
  if ($children.Count -ne 0) { throw 'Refusing to replace ACLs on a non-empty export directory.' }

  $icacls = Join-Path $env:SystemRoot 'System32\icacls.exe'
  $arguments = @(
    $Path,
    '/inheritance:r',
    '/grant:r',
    ("*{0}:(OI)(CI)F" -f $identity.User.Value),
    '*S-1-5-18:(OI)(CI)F'
  )
  $null = & $icacls @arguments 2>$null
  if ($LASTEXITCODE -ne 0) { throw 'Could not set a restricted D: export-directory ACL.' }
  Assert-PrivateDirectoryAcl $Path
}

function Assert-PrivateDirectoryAcl([string] $Path) {
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $allowedSids = @($identity.User.Value, 'S-1-5-18')
  $acl = Get-Acl -LiteralPath $Path
  if (-not $acl.AreAccessRulesProtected) { throw 'Export directory still inherits access rules.' }
  $rules = @($acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]))
  if ($rules.Count -ne 2) { throw 'Export directory ACL contains an unexpected number of access rules.' }
  foreach ($rule in $rules) {
    if ($rule.IdentityReference.Value -notin $allowedSids -or
        $rule.AccessControlType -ne [Security.AccessControl.AccessControlType]::Allow -or
        (($rule.FileSystemRights -band [Security.AccessControl.FileSystemRights]::FullControl) -ne [Security.AccessControl.FileSystemRights]::FullControl)) {
      throw 'Export directory ACL is not restricted to the current user and SYSTEM.'
    }
  }
}

function Assert-PrivateFileAcl([string] $Path) {
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $allowedSids = @($identity.User.Value, 'S-1-5-18')
  $acl = Get-Acl -LiteralPath $Path
  $rules = @($acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]))
  if ($rules.Count -ne 2) { throw 'Encrypted export ACL contains an unexpected number of access rules.' }
  foreach ($rule in $rules) {
    if ($rule.IdentityReference.Value -notin $allowedSids -or
        $rule.AccessControlType -ne [Security.AccessControl.AccessControlType]::Allow -or
        (($rule.FileSystemRights -band [Security.AccessControl.FileSystemRights]::FullControl) -ne [Security.AccessControl.FileSystemRights]::FullControl)) {
      throw 'Encrypted export ACL is not restricted to the current user and SYSTEM.'
    }
  }
}

foreach ($required in @($pgDump, $pgRestore, $psql, $encryptor)) {
  if (-not (Test-Path -LiteralPath $required -PathType Leaf)) {
    throw "Required local file is missing: $required"
  }
}

$OutputDirectory = Assert-DPath $OutputDirectory
$tempRoot = Assert-DPath 'D:\GF_web_APP\.cache\r2-export-tmp'
New-Item -ItemType Directory -Force -Path $OutputDirectory, $tempRoot | Out-Null
Set-PrivateDirectoryAcl $OutputDirectory

$stamp = Get-Date -Format 'yyyyMMddTHHmmss'
$encryptedOutput = Join-Path $OutputDirectory "supabase-business-$stamp+0700.pgdump.enc"
if (Test-Path -LiteralPath $encryptedOutput) {
  throw 'Encrypted output already exists; refusing to overwrite it.'
}

$tempDirectory = Join-Path $tempRoot ([Guid]::NewGuid().ToString('N'))
$tempDirectory = Assert-DPath $tempDirectory
$tempRootPrefix = $tempRoot.TrimEnd('\') + '\'
if (-not $tempDirectory.StartsWith($tempRootPrefix, [StringComparison]::OrdinalIgnoreCase)) {
  throw 'Temporary directory escaped its D: export root.'
}
New-Item -ItemType Directory -Path $tempDirectory | Out-Null

$databasePassword = $null
$databasePasswordBstr = [IntPtr]::Zero
try {
  # Restrict the temporary plaintext custom archive to the current user and SYSTEM.
  Set-PrivateDirectoryAcl $tempDirectory

  Set-ExportStatus 'waiting-for-db-password'
  $securePassword = Read-Host "Supabase DB password for $projectRef (hidden input)" -AsSecureString
  if ($securePassword.Length -lt 1) { throw 'Database password was empty.' }
  $databasePasswordBstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
  $databasePassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($databasePasswordBstr)
  $securePassword.Dispose()
  Set-ExportStatus 'db-password-entered'

  $env:PGPASSWORD = $databasePassword
  $env:PGHOST = $projectHost
  $env:PGPORT = '5432'
  $env:PGUSER = $projectUser
  $env:PGDATABASE = 'postgres'
  $env:PGSSLMODE = 'require'
  $env:PGCONNECT_TIMEOUT = '15'
  $env:PGAPPNAME = 'gf-web-app-r2-business-export'

  function Get-BusinessTableCounts {
    $query = 'select (select count(*) from public.profiles), (select count(*) from public.tasks), (select count(*) from public.events), (select count(*) from public.notes);'
    $raw = & $psql -X -A -t -F '|' --no-password --command $query 2>$null
    if ($LASTEXITCODE -ne 0) { throw 'Read-only source count query failed.' }
    $fields = (($raw -join '').Trim() -split '\|')
    if ($fields.Count -ne 4 -or @($fields | Where-Object { $_ -notmatch '^\d+$' }).Count -gt 0) {
      throw 'Read-only source count query returned an unexpected shape.'
    }
    return @{
      profiles = [long]$fields[0]
      tasks = [long]$fields[1]
      events = [long]$fields[2]
      notes = [long]$fields[3]
    }
  }

  Set-ExportStatus 'checking-source'
  $countsBefore = Get-BusinessTableCounts

  $plainDump = Join-Path $tempDirectory 'business-data.custom.dump'
  $tocPath = Join-Path $tempDirectory 'toc.txt'
  $dumpArgs = @('--no-password', '--format=custom', '--data-only', '--no-owner', '--no-acl', '--file', $plainDump)
  foreach ($table in $tables) { $dumpArgs += @('--table', $table) }
  Set-ExportStatus 'dumping'
  $null = & $pgDump @dumpArgs 2>$null
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $plainDump -PathType Leaf)) {
    throw "pg_dump failed (exit $LASTEXITCODE). Check that the existing database password and direct-connection access are valid; no credential was written to this script or shown in output."
  }

  Set-ExportStatus 'validating-archive'
  $tocOutput = & $pgRestore --list $plainDump 2>$null
  if ($LASTEXITCODE -ne 0 -or -not $tocOutput) {
    throw 'pg_restore could not validate the temporary custom-format archive.'
  }
  $tocOutput | Set-Content -LiteralPath $tocPath -Encoding utf8
  Set-ExportStatus 'rechecking-source-counts'
  $countsAfter = Get-BusinessTableCounts

  Write-Output 'pg_dump archive structure validated; next enter a new passphrase twice. The passphrase is not echoed or saved.'
  Set-ExportStatus 'waiting-for-encryption-passphrase'
  $encryptOutput = & node $encryptor --input $plainDump --output $encryptedOutput
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $encryptedOutput -PathType Leaf)) {
    throw 'Dump encryption failed; the temporary plaintext archive will be removed.'
  }

  Assert-PrivateFileAcl $encryptedOutput
  Assert-PrivateFileAcl "$encryptedOutput.sha256"
  Set-ExportStatus 'encrypted-file-acl-verified'

  $hash = (Get-FileHash -LiteralPath $encryptedOutput -Algorithm SHA256).Hash.ToLowerInvariant()
  $size = (Get-Item -LiteralPath $encryptedOutput).Length
  $countsUnchanged = (
    $countsBefore.profiles -eq $countsAfter.profiles -and
    $countsBefore.tasks -eq $countsAfter.tasks -and
    $countsBefore.events -eq $countsAfter.events -and
    $countsBefore.notes -eq $countsAfter.notes
  )
  [pscustomobject]@{
    status = if ($countsUnchanged) { 'encrypted-export-created' } else { 'encrypted-export-created-counts-changed-review-required' }
    project_ref = $projectRef
    postgres_major = 17
    pg_dump_version = ((& $pgDump --version) -join '').Trim()
    connection_mode = 'Supavisor shared session pooler over IPv4, TLS required'
    tables = $tables
    snapshot_counts_before_export = $countsBefore
    snapshot_counts_after_export = $countsAfter
    counts_unchanged_during_export = $countsUnchanged
    format = 'PostgreSQL custom, data-only, four R2 business tables'
    encryption = 'AES-256-GCM; PBKDF2-HMAC-SHA256 600000 iterations'
    encrypted_path = $encryptedOutput
    encrypted_bytes = $size
    encrypted_sha256 = $hash
    encrypted_output_acl_verified = $true
    plaintext_archive_removed = $true
  } | ConvertTo-Json -Depth 5
  Set-ExportStatus 'complete'
}
catch {
  Set-ExportStatus 'failed'
  throw
}
finally {
  foreach ($name in @('PGPASSWORD','PGHOST','PGPORT','PGUSER','PGDATABASE','PGSSLMODE','PGCONNECT_TIMEOUT','PGAPPNAME')) {
    Remove-Item -LiteralPath "Env:$name" -ErrorAction SilentlyContinue
  }
  $databasePassword = $null
  if ($databasePasswordBstr -ne [IntPtr]::Zero) {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($databasePasswordBstr)
  }
  if ((Test-Path -LiteralPath $tempDirectory) -and $tempDirectory.StartsWith($tempRootPrefix, [StringComparison]::OrdinalIgnoreCase)) {
    Remove-Item -LiteralPath $tempDirectory -Recurse -Force
  }
}
