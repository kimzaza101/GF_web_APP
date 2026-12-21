param([int]$Port = 8095, [switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$studioRoot = $PSScriptRoot
$projectRoot = (Resolve-Path (Join-Path $studioRoot '../..')).Path
$ttsRoot = Join-Path $projectRoot 'infra/tts-service'
$pythonPath = 'D:\AML\sm120-windows\Scripts\python.exe'
if (-not (Test-Path -LiteralPath $pythonPath)) { throw 'Python for F5 was not found on D:' }
$logRoot = Join-Path $projectRoot '.cache/voice-studio'
New-Item -ItemType Directory -Force -Path $logRoot | Out-Null
$env:TEMP = $logRoot
$env:TMP = $logRoot
$env:PYTHONIOENCODING = 'utf-8'
$env:VOICE_STUDIO_DATA = Join-Path $projectRoot '.local-data/voice-studio'
$env:HF_HUB_OFFLINE = '1'
$env:TRANSFORMERS_OFFLINE = '1'
# Dedicated warm engine: never take over ARIA supervisor ports or credentials.
Add-Type -AssemblyName System.Security
$studioData = $env:VOICE_STUDIO_DATA
New-Item -ItemType Directory -Force -Path $studioData | Out-Null
$credentialPath = Join-Path $studioData 'warm-token.dpapi'
if (-not (Test-Path -LiteralPath $credentialPath)) {
    $randomBytes = New-Object byte[] 32
    $randomProvider = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $randomProvider.GetBytes($randomBytes) } finally { $randomProvider.Dispose() }
    $protectedBytes = [Security.Cryptography.ProtectedData]::Protect($randomBytes, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)
    [IO.File]::WriteAllBytes($credentialPath, $protectedBytes)
}
$plainBytes = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($credentialPath), $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)
$env:F5_WARM_TOKEN = [Convert]::ToBase64String($plainBytes)
function Test-StudioListener([int]$ServicePort) {
    return [bool](Get-NetTCPConnection -State Listen -LocalPort $ServicePort -ErrorAction SilentlyContinue)
}
function Start-StudioProcess([string]$Name, [string[]]$ProcessArgs, [string]$WorkingPath, [string]$Executable = $pythonPath) {
    $process = Start-Process -FilePath $Executable -ArgumentList $ProcessArgs -WorkingDirectory $WorkingPath -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $logRoot "$Name.out.log") -RedirectStandardError (Join-Path $logRoot "$Name.err.log")
    Write-Host "$Name started (PID $($process.Id))"
}
if (-not (Test-StudioListener 8094)) {
    $env:F5_WARM_PORT = '8094'
    Start-StudioProcess 'f5' @('scripts/f5_service.py') $ttsRoot
}
if (-not (Test-StudioListener $Port)) {
    Start-StudioProcess 'studio' @('-m', 'uvicorn', 'server:app', '--host', '127.0.0.1', '--port', "$Port", '--no-access-log') $studioRoot
}
$studioUrl = "http://127.0.0.1:$Port"
$studioReady = $false
for ($attempt = 0; $attempt -lt 20; $attempt++) {
    try {
        $response = Invoke-RestMethod "$studioUrl/api/status" -TimeoutSec 3
        if ($response.service -ne 'aria-voice-studio') { throw 'Port occupied by another application.' }
        $studioReady = $true
        break
    } catch { Start-Sleep -Milliseconds 400 }
}
if (-not $studioReady) { throw "Voice Studio did not start. Check $logRoot" }
Write-Host "Voice Studio: $studioUrl"
if (-not $NoBrowser) { Start-Process $studioUrl }
