param([switch]$PreflightOnly)

throw 'W04 data recovery was skipped by the Owner on 2026-10-14. Do not enter secrets; continue W05.'

function ConvertTo-RecoverySecretBytes {
    param([Parameter(Mandatory = $true)][Security.SecureString]$SecureValue)
    $pointer = [IntPtr]::Zero
    $plainText = $null
    $normalized = $null
    try {
        $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($SecureValue)
        $plainText = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
        $normalized = $plainText.Normalize([Text.NormalizationForm]::FormC)
        return ,([Text.Encoding]::UTF8.GetBytes($normalized))
    }
    finally {
        if ($pointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
        $plainText = $null
        $normalized = $null
    }
}

function Get-ApprovedRecoveryServiceSecret {
    param([scriptblock]$KeyReader)
    $rawReply = $null
    $keys = $null
    $plainSecret = $null
    try {
        if ($KeyReader) {
            $rawReply = & $KeyReader
        }
        else {
            $cli = Get-Command supabase -ErrorAction Stop
            $rawReply = & $cli.Source projects api-keys --project-ref urkhlsfhbxuwsdtshpfb --reveal --output json --log-level none 2>&1
            if ($LASTEXITCODE -ne 0) { return $null }
        }
        $keys = ($rawReply | Out-String) | ConvertFrom-Json
        $candidates = @($keys | Where-Object { ($_.name -eq 'service_role' -or $_.type -eq 'secret') -and $_.disabled -ne $true })
        foreach ($candidate in $candidates) {
            foreach ($field in @('api_key', 'value', 'key')) {
                if ($candidate.$field -and ([string]$candidate.$field).Length -ge 20 -and ([string]$candidate.$field) -notmatch '\*' -and ([string]$candidate.$field) -notmatch '^sb_publishable_') {
                    $plainSecret = [string]$candidate.$field
                    return (ConvertTo-SecureString -String $plainSecret -AsPlainText -Force)
                }
            }
        }
        return $null
    }
    catch { return $null } # Never print a CLI reply that may contain credentials.
    finally { $rawReply = $null; $keys = $null; $plainSecret = $null }
}

function Read-RecoveryExitMarker {
    param([string]$Path, [string]$RunId)
    if (-not (Test-Path -LiteralPath $Path)) { return $null }
    $code = 0
    $text = (Get-Content -Raw -LiteralPath $Path).Trim()
    if (-not [int]::TryParse($text, [ref]$code)) {
        throw ('Invalid recovery child exit marker; Run ID: ' + $RunId)
    }
    return $code
}

function Get-RecoveryChildLiveness {
    param([string]$Path, [string]$RunId, [string]$ExpectedSid)
    if (-not (Test-Path -LiteralPath $Path)) { return 'not-observed' }
    try {
        $marker = Get-Content -Raw -LiteralPath $Path | ConvertFrom-Json
        if ($marker.runId -ne $RunId -or $marker.sid -ne $ExpectedSid) { return 'unverified' }
        try { $child = Get-Process -Id ([int]$marker.processId) -ErrorAction Stop }
        catch {
            if ($_.FullyQualifiedErrorId -match 'NoProcessFoundForGivenId') { return 'not-running' }
            return 'unverified'
        }
        if ($child.StartTime.ToUniversalTime().ToString('o') -ne $marker.processStartedAtUtc) { return 'not-running' }
        $cimChild = Get-CimInstance Win32_Process -Filter ('ProcessId = ' + $child.Id)
        if (-not $cimChild) { return 'not-running' }
        $identity = Invoke-CimMethod -InputObject $cimChild -MethodName GetOwnerSid
        if ($identity.ReturnValue -ne 0 -or $identity.Sid -ne $ExpectedSid) { return 'unverified' }
        return 'verified-running'
    }
    catch { return 'unverified' }
}

$ErrorActionPreference = 'Stop'
$projectRoot = 'D:\GF_web_APP'
$kitRoot = 'D:\GF_Recovery_Kit\w04-20261014-r2'
$stage = Join-Path $projectRoot '.cache\repo-audit-20261014\w04-recovery-profile-restore'
$archive = Join-Path $stage 'archive.gfrec'
$database = Join-Path $stage 'restored.sqlcipher'
$databaseKey = Join-Path $stage 'restored-key.dpapi'
$grantKey = Join-Path $kitRoot '.local-data\w04-profile-restore\rev4-run-grant-keyring.dpapi'
$launcher = Join-Path $kitRoot 'scripts\run-portable-recovery-child.ps1'
$utility = Join-Path $kitRoot 'scripts\local-portable-recovery.mjs'
$kitManifest = Join-Path $kitRoot 'recovery-kit-manifest.json'
$runas = Join-Path $env:SystemRoot 'System32\runas.exe'
$node = Join-Path $kitRoot 'runtime\node.exe'
$windowsPowerShell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$urlValue = 'https://urkhlsfhbxuwsdtshpfb.supabase.co'
$kitVerifier = Join-Path $kitRoot 'scripts\recovery-kit-verify.mjs'

foreach ($path in @($archive, $launcher, $utility, $kitManifest, $kitVerifier, $runas, $node, $windowsPowerShell)) {
    if (-not (Test-Path -LiteralPath $path)) { throw "Required recovery input is missing: $path" }
}
$kitVerificationText = & $node $kitVerifier $kitRoot | Out-String
if ($LASTEXITCODE -ne 0) { throw 'Recovery kit verification failed before secret input.' }
$null = $kitVerificationText | ConvertFrom-Json
Write-Host 'Independent recovery kit inventory verified.'
foreach ($path in @($database, $databaseKey, $grantKey)) {
    if (Test-Path -LiteralPath $path) { throw "Refusing to overwrite recovery output: $path" }
}
foreach ($sidecar in @($database + '-wal', $database + '-shm', $database + '-journal')) {
    if (Test-Path -LiteralPath $sidecar) { throw ('Refusing pre-existing recovery database sidecar: ' + $sidecar) }
}

$account = Get-LocalUser -Name 'GFRecoveryW04' -ErrorAction Stop
if (-not $account.Enabled) { throw 'GFRecoveryW04 is disabled.' }
if ($account.AccountExpires -and $account.AccountExpires -le (Get-Date)) { throw 'GFRecoveryW04 has expired.' }
$administrators = Get-LocalGroupMember -Group 'Administrators' -ErrorAction Stop
if ($administrators | Where-Object { $_.SID -eq $account.SID }) {
    throw 'GFRecoveryW04 must remain a standard user.'
}
$profile = Get-CimInstance Win32_UserProfile | Where-Object { $_.SID -eq $account.SID.Value } | Select-Object -First 1
if (-not $profile -or -not $profile.LocalPath) { throw 'GFRecoveryW04 Windows profile is not available.' }

$archiveInfo = Get-Item -LiteralPath $archive
$archiveHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $archive).Hash.ToLowerInvariant()
if ($archiveInfo.Length -ne 406358 -or $archiveHash -ne 'b4cdcd015c59b6ba1d774ca6b2297e2108136eb6565853eba3a87d7a5538c792') {
    throw 'Staged recovery archive does not match the Owner-verified encrypted archive metadata.'
}

# The immutable kit permits recovery-profile reads. Writable runtime paths have
# separate protected ACLs, so the recovery principal cannot change its modules.
$kitAcl = Get-Acl -LiteralPath $kitRoot
$kitAcl.SetAccessRuleProtection($true, $false)
foreach ($rule in @($kitAcl.Access)) { $kitAcl.RemoveAccessRuleAll($rule) }
foreach ($sidValue in @('S-1-5-18', 'S-1-5-32-544', [Security.Principal.WindowsIdentity]::GetCurrent().User.Value)) {
    $sid = New-Object Security.Principal.SecurityIdentifier($sidValue)
    $rule = New-Object Security.AccessControl.FileSystemAccessRule($sid, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
    $kitAcl.AddAccessRule($rule)
}
$kitAcl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($account.SID, 'ReadAndExecute', 'ContainerInherit,ObjectInherit', 'None', 'Allow')))
Set-Acl -LiteralPath $kitRoot -AclObject $kitAcl

# Writable kit runtime paths are distinct from its immutable, hashed modules.
foreach ($runtimePath in @((Join-Path $kitRoot '.cache'), (Join-Path $kitRoot '.local-data'), (Split-Path -Parent $grantKey))) {
    $resolvedRuntimePath = [IO.Path]::GetFullPath($runtimePath)
    if (-not $resolvedRuntimePath.StartsWith($kitRoot + '\', [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Recovery runtime ACL target escaped the independent kit.'
    }
    if (-not (Test-Path -LiteralPath $resolvedRuntimePath)) { $null = New-Item -ItemType Directory -Path $resolvedRuntimePath }
    $acl = Get-Acl -LiteralPath $resolvedRuntimePath
    $acl.SetAccessRuleProtection($true, $false)
    foreach ($rule in @($acl.Access)) { $acl.RemoveAccessRuleAll($rule) }
    $runtimeSids = @('S-1-5-18', 'S-1-5-32-544', [Security.Principal.WindowsIdentity]::GetCurrent().User.Value, $account.SID.Value) | Sort-Object -Unique
    foreach ($sidValue in $runtimeSids) {
        $sid = New-Object Security.Principal.SecurityIdentifier($sidValue)
        $rule = New-Object Security.AccessControl.FileSystemAccessRule($sid, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
        $acl.AddAccessRule($rule)
    }
    Set-Acl -LiteralPath $resolvedRuntimePath -AclObject $acl
    $verifiedAcl = Get-Acl -LiteralPath $resolvedRuntimePath
    $verifiedSids = @($verifiedAcl.Access | ForEach-Object { $_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value } | Sort-Object)
    if (-not $verifiedAcl.AreAccessRulesProtected -or ($verifiedSids -join ',') -ne ($runtimeSids -join ',')) {
        throw ('Recovery runtime ACL verification failed: ' + $resolvedRuntimePath)
    }
}
if ($PreflightOnly) {
    [ordered]@{
        operation = 'portable-recovery-profile-preflight'
        archiveBytes = $archiveInfo.Length
        archiveSha256 = $archiveHash
        kitRoot = $kitRoot
        kitVerified = $true
        kitManifestSha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $kitManifest).Hash.ToLowerInvariant()
        recoveryAccountEnabled = $account.Enabled
        recoveryAccountStandardUser = $true
        recoveryAccountExpires = $account.AccountExpires.ToUniversalTime().ToString('o')
        runtimeAclProtected = $true
        restoreOutputsAbsent = $true
        secretsRequested = $false
        hostedCallsMade = $false
        restorePublished = $false
    } | ConvertTo-Json -Depth 4
    return
}

$priorTemp = $env:TEMP
$priorTmp = $env:TMP
$priorNpmCache = $env:npm_config_cache
try {
    $env:TEMP = Join-Path $stage 'temp'
    $env:TMP = $env:TEMP
    $env:npm_config_cache = Join-Path $projectRoot '.cache\npm'
    $secureKey = Get-ApprovedRecoveryServiceSecret
}
finally {
    $env:TEMP = $priorTemp
    $env:TMP = $priorTmp
    $env:npm_config_cache = $priorNpmCache
}
if ($secureKey) { Write-Host 'Approved gf-web-app server key loaded privately through the authenticated Supabase CLI; no key was printed or saved.' }
else { $secureKey = Read-Host 'Enter the gf-web-app service-role API key (hidden; never paste it in chat)' -AsSecureString }
$firstRecoverySecret = $null
$secondRecoverySecret = $null
$recoverySecretBytes = $null
$confirmationBytes = $null
$pipe = $null
$secretPointer = [IntPtr]::Zero
$serviceSecret = $null
$savedEnvironment = @{}
$environmentIsolated = $false
$computerName = $env:COMPUTERNAME
$runId = [Guid]::NewGuid().ToString('N')
$started = Join-Path $stage ('restore-' + $runId + '.started.json')
$exitMarker = Join-Path $stage ('restore-' + $runId + '.exit')
$stderrLog = Join-Path $stage ('restore-' + $runId + '.stderr.log')
$resultMetadata = Join-Path $stage ('restore-' + $runId + '.result.json')
try {
    if ($secureKey.Length -lt 20) { throw 'Service-role secret input is too short.' }
    $secretPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey)
    $serviceSecret = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($secretPointer)
    if ([string]::IsNullOrWhiteSpace($serviceSecret) -or $serviceSecret.StartsWith('sb_publishable_')) {
        throw 'A server service-role secret key is required.'
    }

    $firstRecoverySecret = Read-Host 'Enter the recovery secret (hidden; 20-1024 UTF-8 bytes)' -AsSecureString
    $recoverySecretBytes = [byte[]](ConvertTo-RecoverySecretBytes $firstRecoverySecret)
    if ($recoverySecretBytes.Length -lt 20 -or $recoverySecretBytes.Length -gt 1024) {
        throw 'Recovery secret must be 20 to 1024 UTF-8 bytes.'
    }
    $secondRecoverySecret = Read-Host 'Re-enter the recovery secret (hidden)' -AsSecureString
    $confirmationBytes = [byte[]](ConvertTo-RecoverySecretBytes $secondRecoverySecret)
    $secretsMatch = $recoverySecretBytes.Length -eq $confirmationBytes.Length
    if ($secretsMatch) {
        $difference = 0
        for ($index = 0; $index -lt $recoverySecretBytes.Length; $index++) {
            $difference = $difference -bor ($recoverySecretBytes[$index] -bxor $confirmationBytes[$index])
        }
        $secretsMatch = $difference -eq 0
    }
    if (-not $secretsMatch) { throw 'Recovery secret entries do not match.' }
    if ($secondRecoverySecret) { $secondRecoverySecret.Dispose(); $secondRecoverySecret = $null }
    if ($firstRecoverySecret) { $firstRecoverySecret.Dispose(); $firstRecoverySecret = $null }

    Get-ChildItem Env: | ForEach-Object { $savedEnvironment[$_.Name] = $_.Value }
    $environmentIsolated = $true
    Get-ChildItem Env: | Remove-Item
    $windows = [Environment]::GetFolderPath('Windows')
    $profileRoot = [System.IO.Path]::GetFullPath($profile.LocalPath)
    $drive, $relativeProfile = $profileRoot.Substring(0, 2), $profileRoot.Substring(2)
    $tempPath = Join-Path $stage 'temp'
    if (-not (Test-Path -LiteralPath $tempPath)) { New-Item -ItemType Directory -Path $tempPath | Out-Null }
    $env:SystemRoot = $windows
    $env:WINDIR = $windows
    $env:PATH = "$windows\System32;" + (Split-Path -Parent $windowsPowerShell) + ';' + (Join-Path $kitRoot 'runtime')
    $env:PATHEXT = '.COM;.EXE;.BAT;.CMD'
    $env:COMSPEC = "$windows\System32\cmd.exe"
    $env:PROCESSOR_ARCHITECTURE = 'AMD64'
    $env:OS = 'Windows_NT'
    $env:USERNAME = 'GFRecoveryW04'
    $env:USERDOMAIN = $computerName
    $env:COMPUTERNAME = $computerName
    $env:USERPROFILE = $profileRoot
    $env:HOMEDRIVE = $drive
    $env:HOMEPATH = $relativeProfile
    $env:APPDATA = Join-Path $profileRoot 'AppData\Roaming'
    $env:LOCALAPPDATA = Join-Path $profileRoot 'AppData\Local'
    $env:TEMP = $tempPath
    $env:TMP = $tempPath
    $env:SUPABASE_URL = $urlValue
    $env:SUPABASE_SECRET_KEY = $serviceSecret
    $pipeName = 'gf-recovery-' + $runId
    $pipePath = '\\.\pipe\' + $pipeName
    $env:REV4_RECOVERY_SECRET_PIPE = $pipePath
    $env:REV4_GRANT_KEY_STORE_PATH = $grantKey
    $env:GF_W04_KIT_ROOT = $kitRoot
    $env:GF_W04_CONTROL_ROOT = $stage
    $env:GF_W04_DATABASE_TARGET = $database
    $env:GF_W04_DATABASE_KEY_TARGET = $databaseKey
    $env:GF_W04_RECOVERY_SID = $account.SID.Value
    $env:GF_W04_CANONICAL_DATA_DIRECTORY = Join-Path $projectRoot '.local-data'

    $pipeSecurity = New-Object System.IO.Pipes.PipeSecurity
    $pipeSecurity.SetAccessRuleProtection($true, $false)
    $pipeRights = [System.IO.Pipes.PipeAccessRights]::ReadWrite
    $allowAccess = [System.Security.AccessControl.AccessControlType]::Allow
    $ownerSid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
    foreach ($allowedSid in @($ownerSid, $account.SID)) {
        $pipeSecurity.AddAccessRule([System.IO.Pipes.PipeAccessRule]::new($allowedSid, $pipeRights, $allowAccess))
    }
    $pipe = [System.IO.Pipes.NamedPipeServerStream]::new(
        $pipeName,
        [System.IO.Pipes.PipeDirection]::Out,
        1,
        [System.IO.Pipes.PipeTransmissionMode]::Byte,
        [System.IO.Pipes.PipeOptions]::Asynchronous,
        4096,
        4096,
        $pipeSecurity
    )
    $actualPipeSids = @($pipe.GetAccessControl().Access | ForEach-Object {
        $_.IdentityReference.Translate([System.Security.Principal.SecurityIdentifier]).Value
    } | Sort-Object)
    $expectedPipeSids = @($ownerSid.Value, $account.SID.Value) | Sort-Object
    if ($actualPipeSids.Count -ne 2 -or ($actualPipeSids -join ',') -ne ($expectedPipeSids -join ',')) {
        throw 'Recovery secret pipe ACL does not match the Owner and temporary recovery profile.'
    }
    $pipeConnection = $pipe.WaitForConnectionAsync()

    $qualifiedAccount = $computerName + '\GFRecoveryW04'
    $profileCommand = $windowsPowerShell + ' -NoProfile -ExecutionPolicy RemoteSigned -File ' + $launcher + ' -RunId ' + $runId
    $argumentLine = '/profile /env /user:' + $qualifiedAccount + ' "' + $profileCommand + '"'
    $process = Start-Process -FilePath $runas -ArgumentList $argumentLine -NoNewWindow -PassThru
    $connectDeadline = [DateTime]::UtcNow.AddMinutes(5)
    while (-not $pipeConnection.IsCompleted -and [DateTime]::UtcNow -lt $connectDeadline) {
        $earlyExit = Read-RecoveryExitMarker -Path $exitMarker -RunId $runId
        if ($null -ne $earlyExit) {
            throw ('Recovery child exited before receiving the recovery secret, code ' + $earlyExit + '; Run ID: ' + $runId + '; stderr log: ' + $stderrLog)
        }
        $process.Refresh()
        if ($process.HasExited) {
            $process.WaitForExit()
            if ($null -ne $process.ExitCode -and $process.ExitCode -ne 0) {
                throw ('runas.exe exited with code ' + $process.ExitCode + '; Run ID: ' + $runId)
            }
        }
        Start-Sleep -Milliseconds 200
    }
    if (-not $pipeConnection.IsCompleted) {
        $liveness = Get-RecoveryChildLiveness -Path $started -RunId $runId -ExpectedSid $account.SID.Value
        throw ('Recovery secret delivery not observed; child status: ' + $liveness + '; Run ID: ' + $runId + '; stderr log: ' + $stderrLog)
    }
    $pipeConnection.GetAwaiter().GetResult() | Out-Null
    $lengthBytes = [BitConverter]::GetBytes([int]$recoverySecretBytes.Length)
    try {
        $pipe.Write($lengthBytes, 0, $lengthBytes.Length)
        $pipe.Write($recoverySecretBytes, 0, $recoverySecretBytes.Length)
        $pipe.Flush()
    }
    finally {
        [Array]::Clear($lengthBytes, 0, $lengthBytes.Length)
        $pipe.Dispose()
        $pipe = $null
        [Array]::Clear($recoverySecretBytes, 0, $recoverySecretBytes.Length)
        [Array]::Clear($confirmationBytes, 0, $confirmationBytes.Length)
        $recoverySecretBytes = $null
        $confirmationBytes = $null
    }
    $deadline = [DateTime]::UtcNow.AddMinutes(5)
    while (-not (Test-Path -LiteralPath $exitMarker) -and [DateTime]::UtcNow -lt $deadline) {
        Start-Sleep -Seconds 1
    }
    if (-not (Test-Path -LiteralPath $exitMarker)) {
        $liveness = Get-RecoveryChildLiveness -Path $started -RunId $runId -ExpectedSid $account.SID.Value
        throw ('Recovery completion not observed; child status: ' + $liveness + '; Run ID: ' + $runId + '; stderr log: ' + $stderrLog)
    }
    $childExit = Read-RecoveryExitMarker -Path $exitMarker -RunId $runId
    if ($childExit -ne 0) { throw ('Portable recovery restore exited with code ' + $childExit + '; Run ID: ' + $runId + '; stderr log: ' + $stderrLog) }
    if (-not (Test-Path -LiteralPath $resultMetadata)) { throw ('Recovery result metadata is missing; Run ID: ' + $runId) }
    $metadataText = Get-Content -Raw -LiteralPath $resultMetadata
    $metadata = $metadataText | ConvertFrom-Json
    if ($metadata.operation -ne 'portable-recovery-restore' -or $metadata.integrity -ne 'ok') {
        throw ('Recovery result metadata is not the expected successful restore result; Run ID: ' + $runId)
    }
    Write-Output $metadataText
    Write-Output ('Restore child exited 0; Run ID: ' + $runId + '; metadata file: ' + $resultMetadata + '. Do not send any secret.')
}
finally {
    if ($pipe) { $pipe.Dispose() }
    if ($recoverySecretBytes) { [Array]::Clear($recoverySecretBytes, 0, $recoverySecretBytes.Length) }
    if ($confirmationBytes) { [Array]::Clear($confirmationBytes, 0, $confirmationBytes.Length) }
    if ($firstRecoverySecret) { $firstRecoverySecret.Dispose() }
    if ($secondRecoverySecret) { $secondRecoverySecret.Dispose() }
    if ($secretPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($secretPointer) }
    if ($secureKey) { $secureKey.Dispose() }
    $serviceSecret = $null
    if ($environmentIsolated) {
        Get-ChildItem Env: | Remove-Item -ErrorAction SilentlyContinue
        foreach ($name in $savedEnvironment.Keys) {
            [Environment]::SetEnvironmentVariable($name, $savedEnvironment[$name], 'Process')
        }
    }
}
