param(
  [Parameter(Mandatory = $true)]
  [string] $OwnerEmail,
  [string] $OutputDirectory = 'D:\GF_web_APP\.cache\r2-business-export',
  [switch] $ValidateOnly
)

$ErrorActionPreference = 'Stop'
$projectRef = 'urkhlsfhbxuwsdtshpfb'
$workspaceRoot = Split-Path -Parent $PSScriptRoot
$supabaseWorkdir = Join-Path $workspaceRoot 'infra'
$linkedProjectRefPath = Join-Path $supabaseWorkdir 'supabase\.temp\project-ref'
$statusPath = Join-Path $workspaceRoot '.cache\r2-export-tools\visible-export-status.json'
$statusDirectory = Split-Path -Parent $statusPath
$null = New-Item -ItemType Directory -Force -Path $statusDirectory
$tables = @(
  'public.profiles',
  'public.tasks',
  'public.events',
  'public.notes'
)
$encryptor = Join-Path $PSScriptRoot 'encrypt-r2-pgdump.mjs'
$ownerCopyFormatter = Join-Path $PSScriptRoot 'render-r2-owner-copy.mjs'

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
  if ($children.Count -ne 0) {
    Assert-PrivateDirectoryAcl $Path
    return
  }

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

if (-not (Test-Path -LiteralPath $encryptor -PathType Leaf)) {
  throw "Required local file is missing: $encryptor"
}
if (-not (Test-Path -LiteralPath $ownerCopyFormatter -PathType Leaf)) {
  throw "Required local file is missing: $ownerCopyFormatter"
}
if (-not (Test-Path -LiteralPath $linkedProjectRefPath -PathType Leaf) -or
    (Get-Content -LiteralPath $linkedProjectRefPath -Raw).Trim() -ne $projectRef) {
  throw 'The linked Supabase CLI project does not match the reviewed R2 source project.'
}

function Invoke-SupabaseJsonQuery([string] $Sql) {
  $output = & supabase db query --linked --workdir $supabaseWorkdir --output-format json $Sql 2>$null
  if ($LASTEXITCODE -ne 0) {
    throw 'Authenticated Supabase CLI query failed; confirm the CLI session can access this project.'
  }
  $raw = ($output -join "`n")
  $jsonStart = $raw.IndexOf('{')
  if ($jsonStart -lt 0) { throw 'Supabase CLI query returned no JSON result.' }
  try {
    return $raw.Substring($jsonStart) | ConvertFrom-Json -ErrorAction Stop
  } catch {
    throw 'Supabase CLI query returned an invalid JSON result.'
  }
}

function Get-PublicTableNames {
  $result = Invoke-SupabaseJsonQuery 'select table_name from information_schema.tables where table_schema = ''public'' and table_type = ''BASE TABLE'' order by table_name'
  $names = @($result.rows | ForEach-Object { [string]$_.table_name })
  if ($names.Count -lt $tables.Count -or @($names | Where-Object { $_ -notmatch '^[a-z_][a-z0-9_]*$' }).Count -gt 0) {
    throw 'Supabase public-table inventory is incomplete or malformed.'
  }
  foreach ($table in $tables) {
    if ($table -notin @($names | ForEach-Object { "public.$_" })) {
      throw "Required R2 business table is missing: $table"
    }
  }
  return $names
}

function Get-OwnerScopedSnapshot([string] $Email) {
  if ($Email -notmatch '^[^@\s]+@[^@\s]+\.[^@\s]+$') {
    throw 'An Owner Auth email is required to constrain the R2 export.'
  }
  $escapedEmail = $Email.Replace("'", "''")
  $query = @"
with owner_matches as (
  select id from auth.users where lower(email) = lower('$escapedEmail')
), owner as (
  select id from owner_matches order by id limit 1
)
select jsonb_build_object(
  'owner_user_matches', (select count(*) from owner_matches),
  'postgres_major', (current_setting('server_version_num')::integer / 10000),
  'counts', jsonb_build_object(
    'profiles', (select count(*) from public.profiles p join owner o on o.id = p.id),
    'tasks', (select count(*) from public.tasks t join owner o on o.id = t.user_id),
    'events', (select count(*) from public.events e join owner o on o.id = e.user_id),
    'notes', (select count(*) from public.notes n join owner o on o.id = n.user_id)
  ),
  'rows', jsonb_build_object(
    'profiles', coalesce((select jsonb_agg(jsonb_build_object(
      'id', p.id, 'display_name', p.display_name, 'avatar_url', p.avatar_url,
      'timezone', p.timezone, 'locale', p.locale, 'created_at', p.created_at,
      'updated_at', p.updated_at
    ) order by p.id) from public.profiles p join owner o on o.id = p.id), '[]'::jsonb),
    'tasks', coalesce((select jsonb_agg(jsonb_build_object(
      'id', t.id, 'user_id', t.user_id, 'title', t.title, 'description', t.description,
      'status', t.status, 'priority', t.priority, 'due_date', t.due_date, 'due_at', t.due_at,
      'completed_at', t.completed_at, 'version', t.version, 'created_at', t.created_at,
      'updated_at', t.updated_at, 'idempotency_key', t.idempotency_key,
      'idempotency_hash', t.idempotency_hash
    ) order by t.id) from public.tasks t join owner o on o.id = t.user_id), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object(
      'id', e.id, 'user_id', e.user_id, 'title', e.title, 'description', e.description,
      'start_at', e.start_at, 'end_at', e.end_at, 'location', e.location,
      'version', e.version, 'created_at', e.created_at, 'updated_at', e.updated_at
    ) order by e.id) from public.events e join owner o on o.id = e.user_id), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(jsonb_build_object(
      'id', n.id, 'user_id', n.user_id, 'title', n.title, 'content', n.content,
      'version', n.version, 'created_at', n.created_at, 'updated_at', n.updated_at
    ) order by n.id) from public.notes n join owner o on o.id = n.user_id), '[]'::jsonb)
  )
) as snapshot;
"@
  $result = Invoke-SupabaseJsonQuery $query
  if (@($result.rows).Count -ne 1) {
    throw 'Owner-scoped R2 source snapshot query returned an unexpected shape.'
  }
  $snapshot = $result.rows[0].snapshot
  if ($snapshot.owner_user_matches -ne 1) {
    throw 'R2 export stopped: the Owner email did not match exactly one Auth user.'
  }
  if ($snapshot.postgres_major -ne 17) {
    throw 'R2 export stopped: the linked source is not PostgreSQL 17.'
  }
  $counts = @{}
  foreach ($table in @('profiles','tasks','events','notes')) {
    if ([string]$snapshot.counts.$table -notmatch '^\d+$') {
      throw 'Owner-scoped R2 source snapshot returned an invalid count.'
    }
    if (@($snapshot.rows.$table).Count -ne [long]$snapshot.counts.$table) {
      throw "Owner-scoped $table rows do not match the source count."
    }
    $counts[$table] = [long]$snapshot.counts.$table
  }
  if (@($snapshot.rows.profiles).Count -ne 1) {
    throw 'R2 export stopped: the Owner snapshot must contain exactly one profile.'
  }
  $json = $snapshot | ConvertTo-Json -Depth 64 -Compress
  $sha256 = [Security.Cryptography.SHA256]::Create()
  try {
    $fingerprint = [Convert]::ToHexString($sha256.ComputeHash([Text.UTF8Encoding]::new($false).GetBytes($json))).ToLowerInvariant()
  } finally {
    $sha256.Dispose()
  }
  return @{
    snapshot = $snapshot
    json = $json
    fingerprint = $fingerprint
    counts = $counts
  }
}

function Test-BusinessDataDump([string] $Path, [hashtable] $ExpectedCounts, [bool] $RequirePgDumpVersion = $false) {
  $seen = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
  $counts = @{ profiles = 0L; tasks = 0L; events = 0L; notes = 0L }
  $activeTable = $null
  $pgDumpVersion = $null
  $reader = [IO.StreamReader]::new($Path)
  try {
    while (($line = $reader.ReadLine()) -ne $null) {
      if ($activeTable) {
        if ($line -eq '\.') { $activeTable = $null; continue }
        $counts[$activeTable]++
        continue
      }
      if ($line -match '^-- Dumped by pg_dump version (?<version>17\.\d+)$') {
        $pgDumpVersion = "pg_dump (PostgreSQL) $($Matches.version)"
        continue
      }
      $copy = [regex]::Match($line, '^COPY (?:"public"\."(profiles|tasks|events|notes)"|public\.(profiles|tasks|events|notes)) \(.+\) FROM stdin;$')
      if ($copy.Success) {
        $activeTable = if ($copy.Groups[1].Success) { $copy.Groups[1].Value } else { $copy.Groups[2].Value }
        if (-not $seen.Add($activeTable)) { throw "R2 SQL dump repeats $activeTable." }
        continue
      }
      if ($line -match '^COPY\s') { throw 'R2 SQL dump contains a COPY block outside the four reviewed business tables.' }
      if ($line -match '^\s*(?:$|--|SET\b|RESET\b|SELECT pg_catalog\.set_config\b)') { continue }
      throw 'R2 SQL dump contains an unsupported statement.'
    }
  } finally {
    $reader.Dispose()
  }
  if ($activeTable) { throw 'R2 SQL dump ended inside a COPY block.' }
  if ($seen.Count -ne $tables.Count -or @($tables | Where-Object { -not $seen.Contains($_.Substring(7)) }).Count -gt 0) {
    throw 'R2 SQL dump must contain exactly the four reviewed business tables.'
  }
  foreach ($table in @('profiles','tasks','events','notes')) {
    if ($counts[$table] -ne $ExpectedCounts[$table]) { throw "R2 SQL dump row count did not match source count for $table." }
  }
  if ($RequirePgDumpVersion -and -not $pgDumpVersion) { throw 'R2 SQL dump did not identify a supported PostgreSQL 17 pg_dump version.' }
  return @{ pgDumpVersion = $pgDumpVersion; counts = $counts }
}

$OutputDirectory = Assert-DPath $OutputDirectory
$tempRoot = Assert-DPath 'D:\GF_web_APP\.cache\r2-export-tmp'
New-Item -ItemType Directory -Force -Path $OutputDirectory, $tempRoot | Out-Null
Set-PrivateDirectoryAcl $OutputDirectory

$stamp = Get-Date -Format 'yyyyMMddTHHmmss'
$encryptedOutput = Join-Path $OutputDirectory "supabase-business-$stamp+0700.sql.enc"
$exportManifestPath = "$encryptedOutput.manifest.json"
if (Test-Path -LiteralPath $encryptedOutput) {
  throw 'Encrypted output already exists; refusing to overwrite it.'
}
if (Test-Path -LiteralPath $exportManifestPath) {
  throw 'Export manifest already exists; refusing to overwrite it.'
}

$tempDirectory = Join-Path $tempRoot ([Guid]::NewGuid().ToString('N'))
$tempDirectory = Assert-DPath $tempDirectory
$tempRootPrefix = $tempRoot.TrimEnd('\') + '\'
if (-not $tempDirectory.StartsWith($tempRootPrefix, [StringComparison]::OrdinalIgnoreCase)) {
  throw 'Temporary directory escaped its D: export root.'
}
New-Item -ItemType Directory -Path $tempDirectory | Out-Null

try {
  # Restrict the temporary plaintext SQL dump to the current user and SYSTEM.
  Set-PrivateDirectoryAcl $tempDirectory

  Set-ExportStatus 'checking-source'
  $publicTables = Get-PublicTableNames
  $snapshotBefore = Get-OwnerScopedSnapshot $OwnerEmail
  $countsBefore = $snapshotBefore.counts

  $plainDump = Join-Path $tempDirectory 'business-data.sql'
  Set-ExportStatus 'rendering-owner-filtered-copy'
  $previousOutputEncoding = $OutputEncoding
  try {
    $OutputEncoding = [Text.UTF8Encoding]::new($false)
    $formatterOutput = $snapshotBefore.json | & node $ownerCopyFormatter --output $plainDump
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $plainDump -PathType Leaf)) {
      throw 'Owner-filtered COPY rendering failed; the protected plaintext archive will be removed.'
    }
    Assert-PrivateFileAcl $plainDump
  } finally {
    $OutputEncoding = $previousOutputEncoding
  }

  Set-ExportStatus 'validating-owner-filtered-copy'
  $dumpValidation = Test-BusinessDataDump $plainDump $countsBefore
  Set-ExportStatus 'rechecking-owner-snapshot'
  $snapshotAfter = Get-OwnerScopedSnapshot $OwnerEmail
  $countsAfter = $snapshotAfter.counts
  $countsUnchanged = (
    $snapshotBefore.fingerprint -eq $snapshotAfter.fingerprint -and
    $countsBefore.profiles -eq $countsAfter.profiles -and
    $countsBefore.tasks -eq $countsAfter.tasks -and
    $countsBefore.events -eq $countsAfter.events -and
    $countsBefore.notes -eq $countsAfter.notes
  )
  if (-not $countsUnchanged) {
    throw 'Owner-scoped source rows changed during export. The temporary plaintext archive will be removed.'
  }

  if ($ValidateOnly) {
    Remove-Item -LiteralPath $plainDump -Force
    if (Test-Path -LiteralPath $plainDump) {
      throw 'The Owner-only validation plaintext could not be removed.'
    }
    Set-ExportStatus 'owner-snapshot-validation-complete'
    [ordered]@{
      status = 'owner-snapshot-validation-complete'
      source_mode = 'owner-filtered-supabase-cli-query-v1'
      project_ref = $projectRef
      counts = $countsAfter
      owner_auth_user_matches = [int]$snapshotAfter.snapshot.owner_user_matches
      owner_snapshot_sha256 = $snapshotAfter.fingerprint
      postgres_major = [int]$snapshotAfter.snapshot.postgres_major
      rendered_copy_rows_validated = $true
      validation_plaintext_removed = $true
      encrypted_archive_created = $false
      hosted_data_changed = $false
    } | ConvertTo-Json -Depth 5
    return
  }

  Write-Output 'Owner-only Supabase CLI snapshot validated; next enter a new encryption passphrase twice. It is not echoed or saved.'
  Set-ExportStatus 'waiting-for-encryption-passphrase'
  # Keep the child attached to the interactive terminal so its hidden-passphrase
  # prompt is visible. Capturing native stdout in a variable hides the prompt.
  & node $encryptor --input $plainDump --output $encryptedOutput
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $encryptedOutput -PathType Leaf)) {
    throw 'Dump encryption failed; the temporary plaintext archive will be removed.'
  }

  Assert-PrivateFileAcl $encryptedOutput
  Assert-PrivateFileAcl "$encryptedOutput.sha256"
  Set-ExportStatus 'encrypted-file-acl-verified'
  if (Test-Path -LiteralPath $plainDump) {
    Remove-Item -LiteralPath $plainDump -Force
  }
  $plaintextArchiveRemoved = -not (Test-Path -LiteralPath $plainDump)
  if (-not $plaintextArchiveRemoved) {
    throw 'The temporary plaintext archive could not be removed.'
  }

  $hash = (Get-FileHash -LiteralPath $encryptedOutput -Algorithm SHA256).Hash.ToLowerInvariant()
  $size = (Get-Item -LiteralPath $encryptedOutput).Length
  $exportManifest = [pscustomobject]@{
    status = if ($countsUnchanged) { 'encrypted-export-created' } else { 'encrypted-export-created-counts-changed-review-required' }
    project_ref = $projectRef
    exported_at = (Get-Date).ToString('o')
    source_mode = 'owner-filtered-supabase-cli-query-v1'
    postgres_major = [int]$snapshotBefore.snapshot.postgres_major
    pg_dump_version = $null
    connection_mode = 'Supabase CLI linked project using one read-only Owner-filtered Management API query; no database password collected'
    tables = $tables
    snapshot_counts_before_export = $countsBefore
    snapshot_counts_after_export = $countsAfter
    owner_scope_verified = $true
    owner_auth_user_matches = [int]$snapshotAfter.snapshot.owner_user_matches
    owner_snapshot_sha256_before = $snapshotBefore.fingerprint
    owner_snapshot_sha256_after = $snapshotAfter.fingerprint
    counts_unchanged_during_export = $countsUnchanged
    format = 'Owner-filtered Supabase CLI JSON query rendered as PostgreSQL plain SQL COPY, four R2 business tables'
    encryption = 'AES-256-GCM; PBKDF2-HMAC-SHA256 600000 iterations'
    encrypted_path = $encryptedOutput
    encrypted_bytes = $size
    encrypted_sha256 = $hash
    encrypted_output_acl_verified = $true
    plaintext_archive_removed = $plaintextArchiveRemoved
  }
  $manifestJson = $exportManifest | ConvertTo-Json -Depth 5
  Set-Content -LiteralPath $exportManifestPath -Value $manifestJson -Encoding utf8NoBOM
  Assert-PrivateFileAcl $exportManifestPath
  $exportManifest | ConvertTo-Json -Depth 5
  Set-ExportStatus 'complete'
}
catch {
  Set-ExportStatus 'failed'
  throw
}
finally {
  if ((Test-Path -LiteralPath $tempDirectory) -and $tempDirectory.StartsWith($tempRootPrefix, [StringComparison]::OrdinalIgnoreCase)) {
    Remove-Item -LiteralPath $tempDirectory -Recurse -Force
  }
}
