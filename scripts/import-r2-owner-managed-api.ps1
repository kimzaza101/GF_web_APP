param(
  [Parameter(Mandatory = $true)]
  [string] $OwnerEmail,
  [string] $KeyFile = 'D:\GF_web_APP\.local-data\pc-system\local_secretary.key.dpapi'
)

$ErrorActionPreference = 'Stop'
$projectRoot = 'D:\GF_web_APP'
$expectedProjectRef = 'urkhlsfhbxuwsdtshpfb'
$supabaseWorkdir = Join-Path $projectRoot 'infra'
$linkedProjectRefPath = Join-Path $supabaseWorkdir 'supabase\.temp\project-ref'
$importer = Join-Path $projectRoot 'scripts\import-r2-owner-sqlcipher.mjs'
$importRoot = Join-Path $projectRoot '.local-data\r2-imports'

if ($OwnerEmail -notmatch '^[^@\s]+@[^@\s]+\.[^@\s]+$') {
  throw 'An Owner Auth email is required for the filtered R2 query.'
}
$KeyFile = [IO.Path]::GetFullPath($KeyFile)
if (-not $KeyFile.StartsWith('D:\', [StringComparison]::OrdinalIgnoreCase) -or
    -not (Test-Path -LiteralPath $KeyFile -PathType Leaf)) {
  throw 'The DPAPI-protected local database key must be a regular file on D:.'
}
if (-not (Test-Path -LiteralPath $importer -PathType Leaf)) {
  throw 'The Owner-scoped SQLCipher importer is missing.'
}
if (-not (Test-Path -LiteralPath $linkedProjectRefPath -PathType Leaf) -or
    -not [String]::Equals((Get-Content -LiteralPath $linkedProjectRefPath -Raw).Trim(), $expectedProjectRef, [StringComparison]::Ordinal)) {
  throw 'The Supabase CLI link does not match the reviewed project.'
}
$keyItem = Get-Item -LiteralPath $KeyFile -Force
if (($keyItem.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
  throw 'The DPAPI key path may not be a reparse point.'
}

$escapedEmail = $OwnerEmail.Replace("'", "''")
$query = @"
with owner_matches as (
  select id from auth.users where lower(email) = lower('$escapedEmail')
), owner as (
  select id from owner_matches order by id limit 1
)
select jsonb_build_object(
  'owner_user_matches', (select count(*) from owner_matches),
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

# Capture the one-statement result in memory. Never forward Supabase row output to the console.
$cliOutput = & supabase db query --linked --workdir $supabaseWorkdir --output-format json --output json $query 2>$null
if ($LASTEXITCODE -ne 0) {
  throw 'Authenticated Supabase Owner-scoped query failed; no local import was started.'
}
$raw = ($cliOutput -join "`n")
$jsonStart = $raw.IndexOf('{')
if ($jsonStart -lt 0) {
  throw 'Supabase CLI returned no JSON for the Owner-scoped snapshot.'
}
try {
  $queryResult = $raw.Substring($jsonStart) | ConvertFrom-Json -ErrorAction Stop
} catch {
  throw 'Supabase CLI returned invalid JSON for the Owner-scoped snapshot.'
}
if (@($queryResult.rows).Count -ne 1 -or -not $queryResult.rows[0].snapshot) {
  throw 'Supabase returned an unexpected Owner-scoped snapshot shape.'
}
$snapshot = $queryResult.rows[0].snapshot
if ($snapshot.owner_user_matches -ne 1 -or @($snapshot.rows.profiles).Count -ne 1) {
  throw 'The Owner-scoped source did not identify exactly one Auth user and profile.'
}
foreach ($table in @('profiles','tasks','events','notes')) {
  if ([long]$snapshot.counts.$table -ne @($snapshot.rows.$table).Count) {
    throw "The Owner-scoped $table count did not match its filtered rows."
  }
}

$snapshotJson = $snapshot | ConvertTo-Json -Depth 64 -Compress
$utf8 = [Text.UTF8Encoding]::new($false)
if ($utf8.GetByteCount($snapshotJson) -gt 64MB) {
  throw 'The Owner-scoped snapshot exceeds the 64 MiB transfer limit.'
}
$stamp = Get-Date -Format 'yyyyMMddTHHmmssfff'
$targetDatabase = Join-Path $importRoot "owner-managed-api-$stamp-$([Guid]::NewGuid().ToString('N')).db"
$previousOutputEncoding = $OutputEncoding
try {
  $OutputEncoding = $utf8
  $snapshotJson | & node $importer --target-db $targetDatabase --key-file $KeyFile
  if ($LASTEXITCODE -ne 0) {
    throw 'The Owner-scoped SQLCipher staging import failed; no canonical database was changed.'
  }
} finally {
  $OutputEncoding = $previousOutputEncoding
}
