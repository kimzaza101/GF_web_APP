param(
  [string]$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$brand = [System.Drawing.ColorTranslator]::FromHtml('#342A7C')
$trim = [System.Drawing.ColorTranslator]::FromHtml('#F5B4D2')
$white = [System.Drawing.Color]::White
$sourcePath = Join-Path $RepoRoot 'apps/client/src/assets/live2d/model/sparks/icon.png'
$pwaIconDir = Join-Path $RepoRoot 'apps/client/public/icons'
$androidRes = Join-Path $RepoRoot 'apps/client/android/app/src/main/res'

if (-not (Test-Path -LiteralPath $sourcePath)) {
  throw 'The bundled Live2D character icon is missing.'
}

function New-RoundedPath([float]$X, [float]$Y, [float]$Width, [float]$Height, [float]$Radius) {
  $path = [System.Drawing.Drawing2D.GraphicsPath]::new()
  $diameter = [Math]::Min($Radius * 2, [Math]::Min($Width, $Height))
  $path.AddArc($X, $Y, $diameter, $diameter, 180, 90)
  $path.AddArc($X + $Width - $diameter, $Y, $diameter, $diameter, 270, 90)
  $path.AddArc($X + $Width - $diameter, $Y + $Height - $diameter, $diameter, $diameter, 0, 90)
  $path.AddArc($X, $Y + $Height - $diameter, $diameter, $diameter, 90, 90)
  $path.CloseFigure()
  return $path
}

function Write-SecretaryIcon(
  [System.Drawing.Image]$Source,
  [string]$Path,
  [int]$Size,
  [bool]$TransparentBackground = $false,
  [bool]$Round = $false
) {
  $canvas = [System.Drawing.Bitmap]::new(
    $Size,
    $Size,
    [System.Drawing.Imaging.PixelFormat]::Format32bppArgb
  )
  $graphics = [System.Drawing.Graphics]::FromImage($canvas)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $graphics.Clear([System.Drawing.Color]::Transparent)

  if (-not $TransparentBackground) {
    if ($Round) {
      $circle = [System.Drawing.Drawing2D.GraphicsPath]::new()
      $circle.AddEllipse(0, 0, $Size, $Size)
      $graphics.SetClip($circle)
      $graphics.Clear($brand)
      $circle.Dispose()
    } else {
      $graphics.Clear($brand)
    }
  }

  $inset = [int][Math]::Round($Size * 0.12)
  $cardSize = $Size - ($inset * 2)
  $radius = [Math]::Max(1, [int][Math]::Round($Size * 0.19))
  $card = New-RoundedPath $inset $inset $cardSize $cardSize $radius
  $graphics.SetClip($card, [System.Drawing.Drawing2D.CombineMode]::Replace)
  $fill = [System.Drawing.SolidBrush]::new($white)
  $graphics.FillPath($fill, $card)
  $destination = [System.Drawing.Rectangle]::new($inset, $inset, $cardSize, $cardSize)
  $graphics.DrawImage(
    $Source,
    $destination,
    0,
    0,
    $Source.Width,
    $Source.Height,
    [System.Drawing.GraphicsUnit]::Pixel
  )
  $graphics.ResetClip()
  $outline = [System.Drawing.Pen]::new($trim, [Math]::Max(1, $Size * 0.012))
  $graphics.DrawPath($outline, $card)

  $parent = Split-Path -Parent $Path
  if (-not (Test-Path -LiteralPath $parent)) {
    New-Item -ItemType Directory -Path $parent -Force | Out-Null
  }
  $canvas.Save($Path, [System.Drawing.Imaging.ImageFormat]::Png)

  $outline.Dispose()
  $fill.Dispose()
  $card.Dispose()
  $graphics.Dispose()
  $canvas.Dispose()
}

$source = [System.Drawing.Image]::FromFile($sourcePath)
try {
  foreach ($size in @(72, 96, 128, 144, 152, 192, 384, 512)) {
    $target = Join-Path $pwaIconDir "secretary-$size.png"
    Write-SecretaryIcon $source $target $size
  }
  Write-SecretaryIcon $source (Join-Path $pwaIconDir 'apple-touch-icon.png') 180

  $densitySizes = @{
    mdpi = 48
    hdpi = 72
    xhdpi = 96
    xxhdpi = 144
    xxxhdpi = 192
  }
  $foregroundSizes = @{
    mdpi = 108
    hdpi = 162
    xhdpi = 216
    xxhdpi = 324
    xxxhdpi = 432
  }

  foreach ($density in $densitySizes.Keys) {
    $folder = Join-Path $androidRes "mipmap-$density"
    $size = $densitySizes[$density]
    Write-SecretaryIcon $source (Join-Path $folder 'ic_launcher.png') $size
    Write-SecretaryIcon $source (Join-Path $folder 'ic_launcher_round.png') $size $false $true
    Write-SecretaryIcon $source (Join-Path $folder 'ic_launcher_foreground.png') $foregroundSizes[$density] $true
  }
} finally {
  $source.Dispose()
}

Write-Output 'Generated PWA and Android launcher icons from the bundled Live2D character asset.'
