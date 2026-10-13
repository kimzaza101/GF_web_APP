param(
  [string]$SourceModelRoot = 'D:\OllamaModels'
)

$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$targetRoot = [IO.Path]::GetFullPath((Join-Path $repoRoot '.cache\d05-isolated-models'))
$sourceRoot = (Resolve-Path -LiteralPath $SourceModelRoot).Path
$expectedTarget = [IO.Path]::GetFullPath((Join-Path $repoRoot '.cache\d05-isolated-models'))

if ($targetRoot -ne $expectedTarget -or
    [IO.Path]::GetPathRoot($sourceRoot) -ne 'D:\' -or
    [IO.Path]::GetPathRoot($targetRoot) -ne 'D:\' -or
    $sourceRoot.TrimEnd('\') -eq $targetRoot.TrimEnd('\')) {
  throw 'D05 model source/destination path guard failed.'
}

$tag = 'library\embeddinggemma\latest'
$manifestPairs = @(
  @{
    Source = Join-Path $sourceRoot "manifests\registry.ollama.ai\$tag"
    Target = Join-Path $targetRoot "manifests\registry.ollama.ai\$tag"
  }
)
$v2Source = Join-Path $sourceRoot "manifests-v2\ollama.com\$tag"
if (Test-Path -LiteralPath $v2Source -PathType Leaf) {
  $manifestPairs += @{
    Source = $v2Source
    Target = Join-Path $targetRoot "manifests-v2\ollama.com\$tag"
  }
}

$manifests = foreach ($pair in $manifestPairs) {
  if (!(Test-Path -LiteralPath $pair.Source -PathType Leaf)) {
    throw "Required source manifest is missing: $($pair.Source)"
  }
  $bytes = [IO.File]::ReadAllBytes($pair.Source)
  $json = [Text.Encoding]::UTF8.GetString($bytes) | ConvertFrom-Json
  [pscustomobject]@{
    Pair = $pair
    Bytes = $bytes
    Json = $json
    Sha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $pair.Source).Hash.ToLowerInvariant()
  }
}

$blobReferences = @{}
function Add-VerifiedDescriptor {
  param(
    [Parameter(Mandatory)][object]$Descriptor,
    [Parameter(Mandatory)][hashtable]$References
  )

  if (!$Descriptor.digest) { return }
  $hash = ([string]$Descriptor.digest -replace '^sha256:', '')
  if ($hash -notmatch '^[0-9a-f]{64}$') {
    throw 'A source manifest contains an invalid blob digest.'
  }
  if ($References.ContainsKey($hash)) {
    if ($Descriptor.size -and $References[$hash].Size -ne [int64]$Descriptor.size) {
      throw "A source manifest declares conflicting sizes for blob $hash."
    }
    return
  }

  $sourceBlob = Join-Path (Join-Path $sourceRoot 'blobs') "sha256-$hash"
  if (!(Test-Path -LiteralPath $sourceBlob -PathType Leaf)) {
    throw "A referenced source model blob is missing: $hash"
  }
  $size = (Get-Item -LiteralPath $sourceBlob).Length
  if ($null -ne $Descriptor.size -and $size -ne [int64]$Descriptor.size) {
    throw "A referenced source model blob has the wrong size: $hash"
  }
  if ((Get-FileHash -Algorithm SHA256 -LiteralPath $sourceBlob).Hash.ToLowerInvariant() -ne $hash) {
    throw "A referenced source model blob failed SHA-256 verification: $hash"
  }
  $References[$hash] = [pscustomobject]@{
    Source = $sourceBlob
    Size = $size
    MediaType = [string]$Descriptor.mediaType
  }

  if ([string]$Descriptor.mediaType -match 'json') {
    try {
      $blobJson = [IO.File]::ReadAllText($sourceBlob, [Text.Encoding]::UTF8) | ConvertFrom-Json -ErrorAction Stop
    } catch {
      throw "A source JSON descriptor blob is invalid: $hash"
    }
    foreach ($propertyName in @('config', 'layers', 'manifests')) {
      foreach ($childDescriptor in @($blobJson.$propertyName)) {
        if ($null -ne $childDescriptor) {
          Add-VerifiedDescriptor -Descriptor $childDescriptor -References $References
        }
      }
    }
  }
}

foreach ($manifest in $manifests) {
  foreach ($propertyName in @('config', 'layers', 'manifests')) {
    foreach ($descriptor in @($manifest.Json.$propertyName)) {
      if ($null -ne $descriptor) {
        Add-VerifiedDescriptor -Descriptor $descriptor -References $blobReferences
      }
    }
  }
}

$missingBytes = [int64]0
foreach ($hash in $blobReferences.Keys) {
  $targetBlob = Join-Path (Join-Path $targetRoot 'blobs') "sha256-$hash"
  if (Test-Path -LiteralPath $targetBlob -PathType Leaf) {
    if ((Get-Item -LiteralPath $targetBlob).Length -ne $blobReferences[$hash].Size -or
        (Get-FileHash -Algorithm SHA256 -LiteralPath $targetBlob).Hash.ToLowerInvariant() -ne $hash) {
      throw "An existing isolated blob failed verification: $hash"
    }
  } else {
    $missingBytes += $blobReferences[$hash].Size
  }
}

$driveLetter = [IO.Path]::GetPathRoot($targetRoot).Substring(0, 1)
$targetVolume = Get-Volume -DriveLetter $driveLetter -ErrorAction Stop
$freeBytes = [int64]$targetVolume.SizeRemaining
if ($null -eq $targetVolume -or $freeBytes -le 0) {
  throw 'Could not read available space on the isolated model drive.'
}
if ($freeBytes -lt ($missingBytes + 8GB)) {
  throw 'D: does not have enough space for the model copy and the required 8 GiB reserve.'
}

New-Item -ItemType Directory -Force -Path (Join-Path $targetRoot 'blobs') | Out-Null
foreach ($hash in $blobReferences.Keys) {
  $targetBlob = Join-Path (Join-Path $targetRoot 'blobs') "sha256-$hash"
  if (!(Test-Path -LiteralPath $targetBlob -PathType Leaf)) {
    $partialBlob = "$targetBlob.partial.$PID"
    Copy-Item -LiteralPath $blobReferences[$hash].Source -Destination $partialBlob
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $partialBlob).Hash.ToLowerInvariant() -ne $hash) {
      throw "A copied model blob failed SHA-256 verification: $hash"
    }
    Move-Item -LiteralPath $partialBlob -Destination $targetBlob
  }
  if ((Get-FileHash -Algorithm SHA256 -LiteralPath $targetBlob).Hash.ToLowerInvariant() -ne $hash) {
    throw "An isolated model blob failed final verification: $hash"
  }
}

foreach ($manifest in $manifests) {
  $targetManifest = $manifest.Pair.Target
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $targetManifest) | Out-Null
  if (Test-Path -LiteralPath $targetManifest -PathType Leaf) {
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $targetManifest).Hash.ToLowerInvariant() -ne $manifest.Sha256) {
      throw 'An existing isolated EmbeddingGemma manifest has a different digest.'
    }
  } else {
    $partialManifest = "$targetManifest.partial.$PID"
    [IO.File]::WriteAllBytes($partialManifest, $manifest.Bytes)
    Move-Item -LiteralPath $partialManifest -Destination $targetManifest
  }
  if ((Get-FileHash -Algorithm SHA256 -LiteralPath $targetManifest).Hash.ToLowerInvariant() -ne $manifest.Sha256) {
    throw 'An isolated EmbeddingGemma manifest failed final verification.'
  }
}

[pscustomobject]@{
  result = 'copied_and_hash_verified'
  model = 'embeddinggemma:latest'
  model_blob_sha256 = @(
    $blobReferences.GetEnumerator() |
      Where-Object { $_.Value.MediaType -match 'image.model' } |
      ForEach-Object { $_.Key } |
      Sort-Object -Unique
  )
  blob_count = $blobReferences.Count
  copied_bytes = $missingBytes
  manifests = @($manifests | ForEach-Object {
      [pscustomobject]@{
        path = $_.Pair.Target
        sha256 = $_.Sha256
      }
    })
  isolated_root = $targetRoot
  d_free_gib_after = [math]::Round((Get-Volume -DriveLetter $driveLetter -ErrorAction Stop).SizeRemaining / 1GB, 2)
} | ConvertTo-Json -Depth 5 -Compress
