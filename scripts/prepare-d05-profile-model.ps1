param(
  [Parameter(Mandatory = $true)]
  [string]$SourceModelRoot,
  [ValidateSet('persona', 'router')][string]$Role = 'persona'
)

$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$targetRoot = Join-Path $repoRoot '.cache\d05-isolated-models'
$sourceRoot = (Resolve-Path -LiteralPath $SourceModelRoot).Path
$targetVolume = [IO.Path]::GetPathRoot($targetRoot)
$sourceVolume = [IO.Path]::GetPathRoot($sourceRoot)
if ($sourceVolume -ne $targetVolume) {
  throw 'The source model root and isolated destination must both be on D:.'
}
if ($sourceRoot.TrimEnd('\') -eq $targetRoot.TrimEnd('\')) {
  throw 'The source root cannot be the D05 isolated model root.'
}

$modelName = if ($Role -eq 'router') { 'library\qwen3' } else { 'scb10x\llama3.1-typhoon2-8b-instruct' }
$modelTag = if ($Role -eq 'router') { '1.7b' } else { 'latest' }
$modelId = if ($Role -eq 'router') { 'qwen3:1.7b' } else { 'scb10x/llama3.1-typhoon2-8b-instruct' }
$manifestPairs = @(
  @{
    Source = Join-Path $sourceRoot "manifests\registry.ollama.ai\$modelName\$modelTag"
    Target = Join-Path $targetRoot "manifests\registry.ollama.ai\$modelName\$modelTag"
  },
  @{
    Source = Join-Path $sourceRoot "manifests-v2\ollama.com\$modelName\$modelTag"
    Target = Join-Path $targetRoot "manifests-v2\ollama.com\$modelName\$modelTag"
  }
)

$manifests = foreach ($pair in $manifestPairs) {
  if (!(Test-Path -LiteralPath $pair.Source -PathType Leaf)) {
    throw "Required source manifest is missing: $($pair.Source)"
  }
  $manifestBytes = [IO.File]::ReadAllBytes($pair.Source)
  $manifestJson = [Text.Encoding]::UTF8.GetString($manifestBytes) | ConvertFrom-Json
  [pscustomobject]@{
    Pair = $pair
    Bytes = $manifestBytes
    Json = $manifestJson
    Sha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $pair.Source).Hash.ToLowerInvariant()
  }
}

$blobReferences = @{}
foreach ($manifest in $manifests) {
  foreach ($layer in @($manifest.Json.config) + @($manifest.Json.layers)) {
    $hash = ([string]$layer.digest -replace '^sha256:', '')
    if ($hash -notmatch '^[0-9a-f]{64}$') {
      throw 'A source manifest contains an invalid blob digest.'
    }
    $sourceBlob = Join-Path (Join-Path $sourceRoot 'blobs') "sha256-$hash"
    if (!(Test-Path -LiteralPath $sourceBlob -PathType Leaf)) {
      throw "A referenced source model blob is missing: $hash"
    }
    $sourceLength = (Get-Item -LiteralPath $sourceBlob).Length
    if ($sourceLength -ne [int64]$layer.size) {
      throw "A referenced source model blob has the wrong size: $hash"
    }
    $blobReferences[$hash] = [pscustomobject]@{
      Source = $sourceBlob
      Size = $sourceLength
    }
  }
}

$missingBytes = [int64]0
foreach ($hash in $blobReferences.Keys) {
  $isolatedBlob = Join-Path (Join-Path $targetRoot 'blobs') "sha256-$hash"
  if (Test-Path -LiteralPath $isolatedBlob -PathType Leaf) {
    if ((Get-Item -LiteralPath $isolatedBlob).Length -ne $blobReferences[$hash].Size) {
      throw "An existing isolated blob has the wrong size: $hash"
    }
  } else {
    $missingBytes += $blobReferences[$hash].Size
  }
}
$driveLetter = [IO.Path]::GetPathRoot($targetRoot).TrimEnd(':\')
$freeBytes = (Get-Volume -DriveLetter $driveLetter).SizeRemaining
if ($freeBytes -lt ($missingBytes + 8GB)) {
  throw 'D: does not have enough free space for the model copy and the 8 GiB reserve.'
}

New-Item -ItemType Directory -Force -Path (Join-Path $targetRoot 'blobs') | Out-Null
foreach ($hash in $blobReferences.Keys) {
  $reference = $blobReferences[$hash]
  $targetBlob = Join-Path (Join-Path $targetRoot 'blobs') "sha256-$hash"
  if (!(Test-Path -LiteralPath $targetBlob -PathType Leaf)) {
    $sourceHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $reference.Source).Hash.ToLowerInvariant()
    if ($sourceHash -ne $hash) {
      throw "A source blob failed SHA-256 verification: $hash"
    }
    $partialBlob = "$targetBlob.partial.$PID"
    Copy-Item -LiteralPath $reference.Source -Destination $partialBlob
    $copiedHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $partialBlob).Hash.ToLowerInvariant()
    if ($copiedHash -ne $hash) {
      Remove-Item -LiteralPath $partialBlob -Force
      throw "A copied model blob failed SHA-256 verification: $hash"
    }
    Move-Item -LiteralPath $partialBlob -Destination $targetBlob
  }
  $isolatedHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $targetBlob).Hash.ToLowerInvariant()
  if ($isolatedHash -ne $hash) {
    throw "An isolated model blob failed final SHA-256 verification: $hash"
  }
}

foreach ($manifest in $manifests) {
  $targetPath = $manifest.Pair.Target
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $targetPath) | Out-Null
  if (Test-Path -LiteralPath $targetPath -PathType Leaf) {
    $existingHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $targetPath).Hash.ToLowerInvariant()
    if ($existingHash -ne $manifest.Sha256) {
      throw "An existing isolated $modelId manifest has a different digest."
    }
    continue
  }
  $partialManifest = "$targetPath.partial.$PID"
  [IO.File]::WriteAllBytes($partialManifest, $manifest.Bytes)
  Move-Item -LiteralPath $partialManifest -Destination $targetPath
}

[pscustomobject]@{
  result = 'copied_and_hash_verified'
  model = $modelId
  model_blob_sha256 = (@($manifests[0].Json.layers | Where-Object { $_.mediaType -eq 'application/vnd.ollama.image.model' })[0].digest -replace '^sha256:', '')
  blob_count = $blobReferences.Count
  copied_bytes = $missingBytes
  legacy_manifest_sha256 = $manifests[0].Sha256
  v2_manifest_sha256 = $manifests[1].Sha256
  isolated_root = $targetRoot
  d_free_gib_after = [math]::Round((Get-Volume -DriveLetter $driveLetter).SizeRemaining / 1GB, 2)
} | ConvertTo-Json -Compress
