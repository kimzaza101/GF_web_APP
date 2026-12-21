param([Parameter(Mandatory = $true)][ValidatePattern('^[0-9a-f]{32}$')][string]$RunId)

# This child belongs to the independently prepared recovery kit. It never reads
# the canonical environment, database or protected key. Only metadata is saved.
$ErrorActionPreference = 'Stop'
$controlRoot = $env:GF_W04_CONTROL_ROOT
$kitRoot = $env:GF_W04_KIT_ROOT
$database = $env:GF_W04_DATABASE_TARGET
$databaseKey = $env:GF_W04_DATABASE_KEY_TARGET
$expectedSid = $env:GF_W04_RECOVERY_SID
foreach ($path in @($controlRoot, $kitRoot, $database, $databaseKey)) {
    if (-not $path -or -not [IO.Path]::IsPathRooted($path) -or [IO.Path]::GetPathRoot($path) -ne 'D:\') {
        throw 'Recovery child paths must be explicitly provided absolute D: paths.'
    }
}
$controlRoot = [IO.Path]::GetFullPath($controlRoot)
$kitRoot = [IO.Path]::GetFullPath($kitRoot)
$started = Join-Path $controlRoot ('restore-' + $RunId + '.started.json')
$exitMarker = Join-Path $controlRoot ('restore-' + $RunId + '.exit')
$stderrLog = Join-Path $controlRoot ('restore-' + $RunId + '.stderr.log')
$resultMetadata = Join-Path $controlRoot ('restore-' + $RunId + '.result.json')
$utf8 = New-Object Text.UTF8Encoding($false)
function Write-AtomicRecoveryMarker {
    param([string]$Destination, [string]$Text)
    $temporary = $Destination + '.' + [Guid]::NewGuid().ToString('N') + '.partial'
    $handle = [IO.File]::Open($temporary, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
    try {
        $bytes = $utf8.GetBytes($Text)
        $handle.Write($bytes, 0, $bytes.Length)
        $handle.Flush($true)
    }
    finally { $handle.Dispose() }
    [IO.File]::Move($temporary, $Destination)
}
$exitCode = 1
try {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    if ($identity.User.Value -ne $expectedSid -or $identity.Name -notmatch '\\GFRecoveryW04$') {
        throw 'Recovery child must run as the approved temporary standard profile.'
    }
    $self = Get-Process -Id $PID
    $canonicalAccess = 'not-configured'
    if ($env:GF_W04_CANONICAL_DATA_DIRECTORY) {
        try {
            # Enumerate only to establish access denial; never open canonical files.
            $null = [IO.Directory]::GetFileSystemEntries($env:GF_W04_CANONICAL_DATA_DIRECTORY)
            $canonicalAccess = 'available'
        }
        catch [UnauthorizedAccessException] { $canonicalAccess = 'denied' }
        if ($canonicalAccess -ne 'denied') {
            throw 'Canonical data directory is not verified inaccessible to the recovery profile.'
        }
    }
    $marker = [ordered]@{
        operation = 'portable-recovery-profile-child'
        runId = $RunId
        username = 'GFRecoveryW04'
        sid = $identity.User.Value
        processId = $PID
        processStartedAtUtc = $self.StartTime.ToUniversalTime().ToString('o')
        canonicalDataAccess = $canonicalAccess
        kitRoot = $kitRoot
        originalEnvironmentRead = $false
    }
    Write-AtomicRecoveryMarker -Destination $started -Text ($marker | ConvertTo-Json -Compress)
    $utility = Join-Path $kitRoot 'scripts\local-portable-recovery.mjs'
    $archive = Join-Path $controlRoot 'archive.gfrec'
    $node = Join-Path $kitRoot 'runtime\node.exe'
    $guard = Join-Path $kitRoot 'scripts\recovery-kit-guard.mjs'
    foreach ($path in @($utility, $archive, $node, $guard)) {
        if (-not (Test-Path -LiteralPath $path)) { throw ('Required isolated recovery input is missing: ' + $path) }
    }
    $guardUri = ([uri]$guard).AbsoluteUri
    $arguments = '--import "' + $guardUri + '" "' + $utility + '" restore "' + $archive + '" "' + $database + '" "' + $databaseKey + '"'
    $child = Start-Process -FilePath $node -ArgumentList $arguments -WorkingDirectory $kitRoot -NoNewWindow -Wait -PassThru -RedirectStandardOutput $resultMetadata -RedirectStandardError $stderrLog
    $exitCode = $child.ExitCode
    if ($null -eq $exitCode) { throw 'Recovery utility exit status was not available.' }
    if ($exitCode -eq 0) {
        $metadata = Get-Content -Raw -LiteralPath $resultMetadata | ConvertFrom-Json
        if ($metadata.operation -ne 'portable-recovery-restore' -or $metadata.integrity -ne 'ok') {
            throw 'Recovery utility did not return the expected successful metadata.'
        }
    }
}
catch {
    $safeError = $_.Exception.Message
    if ($env:SUPABASE_SECRET_KEY) { $safeError = $safeError.Replace($env:SUPABASE_SECRET_KEY, '[redacted]') }
    [IO.File]::AppendAllText($stderrLog, $safeError + [Environment]::NewLine, $utf8)
    $exitCode = 1
}
finally {
    Write-AtomicRecoveryMarker -Destination $exitMarker -Text ([string]$exitCode)
    $env:SUPABASE_SECRET_KEY = $null
    $env:REV4_RECOVERY_SECRET_PIPE = $null
}
exit $exitCode
