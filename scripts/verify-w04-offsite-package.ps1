param([string]$DownloadPath = 'D:\GF_Recovery_Downloads\gf-secretary-recovery-package-20261014-r2.zip')

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.IO.Compression
$download = [IO.Path]::GetFullPath($DownloadPath)
if (-not $download.StartsWith('D:\GF_Recovery_Downloads\', [StringComparison]::OrdinalIgnoreCase) -and $download -ne 'D:\GF_web_APP\gf-secretary-recovery-package-20261014-r2.zip') {
    throw 'Fresh download verification accepts the isolated download directory or the exact Owner-provided D: download path.'
}
$info = Get-Item -LiteralPath $download
$hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $download).Hash.ToLowerInvariant()
if ($info.Length -ne 40577761 -or $hash -ne 'b916c25986e23bd8e529755e14aa6553ae6b35c297ecfee876857283089b4301') {
    throw 'Downloaded recovery package differs from the prepared package.'
}
$zip = [IO.Compression.ZipFile]::OpenRead($download)
try {
    $archive = $zip.GetEntry('archive/gf-secretary-recovery-20261013T1700+0700.gfrec')
    $manifest = $zip.GetEntry('kit/recovery-kit-manifest.json')
    if (-not $archive -or -not $manifest -or $zip.Entries.Count -ne 2811) { throw 'Downloaded package inventory is incomplete.' }
    $sha = [Security.Cryptography.SHA256]::Create()
    $entryStream = $archive.Open()
    try { $archiveHash = [BitConverter]::ToString($sha.ComputeHash($entryStream)).Replace('-', '').ToLowerInvariant() }
    finally { $entryStream.Dispose(); $sha.Dispose() }
    $sha = [Security.Cryptography.SHA256]::Create()
    $entryStream = $manifest.Open()
    try { $manifestHash = [BitConverter]::ToString($sha.ComputeHash($entryStream)).Replace('-', '').ToLowerInvariant() }
    finally { $entryStream.Dispose(); $sha.Dispose() }
    if ($archive.Length -ne 406358 -or $archiveHash -ne 'b4cdcd015c59b6ba1d774ca6b2297e2108136eb6565853eba3a87d7a5538c792' -or $manifestHash -ne '77ae4b02cdae1722c120ac7c7edd2f996271cf34a1024a9de8e74caed353c166') {
        throw 'Downloaded package archive or kit provenance differs from the approved artifacts.'
    }
    [ordered]@{
        operation = 'w04-downloaded-recovery-package-verification'
        downloadPath = $download
        packageBytes = $info.Length
        packageSha256 = $hash
        archiveBytes = $archive.Length
        archiveSha256 = $archiveHash
        kitManifestSha256 = $manifestHash
        entryCount = $zip.Entries.Count
        packageMatchesPreparedArtifact = $true
        archiveDecrypted = $false
        secretUsed = $false
        providerOriginRequiresOwnerFreshDownloadAttestation = $true
    } | ConvertTo-Json -Depth 4
}
finally { $zip.Dispose() }
