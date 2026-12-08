#Requires -Version 5.1
<#
.SYNOPSIS
    Restores public/assets/images from the WordPress media library.

.DESCRIPTION
    Recovery script for a bug in an earlier, now removed, media importer.

    media_handle_sideload() MOVES the file it is handed, so passing real paths in
    public/assets/images destroyed the repo's originals. WordPress kept the
    full-size uploads, and WordPress renames colliding filenames (name.jpg
    becomes name-1.jpg), so the original is recovered from <slug>-1.jpg.

    Copies, never moves. Verifies every file is a real JPEG before writing.
#>
[CmdletBinding()]
param(
    [switch] $WhatIf
)

$ErrorActionPreference = 'Stop'

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$Uploads     = 'D:\Local Sites\eshop\app\public\wp-content\uploads\2026\12'
$ImagesRoot  = Join-Path $ProjectRoot 'public\assets\images'

# catalog filename (without extension) -> destination relative to public/assets/images
$map = [ordered]@{
    'hero'            = 'editorial\hero.jpg'
    'rack'            = 'editorial\rack.jpg'
    'rack-warm'       = 'editorial\rack-warm.jpg'
    'denim'           = 'editorial\denim.jpg'
    'studio'          = 'editorial\studio.jpg'
    'model-black'     = 'editorial\model-black.jpg'
    'model-white'     = 'editorial\model-white.jpg'
    'hoodie'          = 'editorial\hoodie.jpg'
    'suit'            = 'editorial\suit.jpg'
    'tee-yahweh'      = 'products\tee-yahweh.jpg'
    'tee-koinonia'    = 'products\tee-koinonia.jpg'
    'tee-cat'         = 'products\tee-cat.jpg'
    'tee-green'       = 'products\tee-green.jpg'
    'tee-heritage'    = 'products\tee-heritage.jpg'
    'tee-vneck'       = 'products\tee-vneck.jpg'
    'tee-signal'      = 'products\tee-signal.jpg'
    'hoodie-everyday' = 'products\hoodie-everyday.jpg'
    'hoodie-cloud'    = 'products\hoodie-cloud.jpg'
    'cap-studio'      = 'products\cap-studio.jpg'
    'denim-tapered'   = 'products\denim-tapered.jpg'
    'jogger-utility'  = 'products\jogger-utility.jpg'
    'jacket-moto'     = 'products\jacket-moto.jpg'
    'sneaker-court'   = 'products\sneaker-court.jpg'
    'suit-tailored'   = 'products\suit-tailored.jpg'
    'shirt-oxford'    = 'products\shirt-oxford.jpg'
    'denim-shorts'    = 'products\denim-shorts.jpg'
    'tee-white-basic' = 'products\tee-white-basic.jpg'
}

if (-not (Test-Path -LiteralPath $Uploads)) {
    throw "Uploads directory not found: $Uploads"
}

$restored = 0
$skipped  = 0
$missing  = @()

foreach ($name in $map.Keys) {
    $source = Join-Path $Uploads "$name-1.jpg"
    if (-not (Test-Path -LiteralPath $source)) {
        # A filename may have collided more than once (name-2, name-3, ...) when
        # the seed ran repeatedly, so take the highest-numbered full-size copy.
        $candidate = Get-ChildItem -LiteralPath $Uploads -File -Filter "$name-*.jpg" -ErrorAction SilentlyContinue |
            Where-Object { $_.Name -notmatch '\d+x\d+\.jpg$' } |
            Sort-Object { [int]([regex]::Match($_.BaseName, '-(\d+)$').Groups[1].Value) } -Descending |
            Select-Object -First 1
        if ($candidate) { $source = $candidate.FullName }
    }
    if (-not (Test-Path -LiteralPath $source)) {
        # Fall back to the un-renamed original if no collision ever happened.
        $source = Join-Path $Uploads "$name.jpg"
    }

    $destination = Join-Path $ImagesRoot $map[$name]

    if (-not (Test-Path -LiteralPath $source)) {
        $missing += $name
        continue
    }

    if (Test-Path -LiteralPath $destination) {
        $skipped++
        continue
    }

    # Guard against restoring a thumbnail or a truncated file.
    $bytes = Get-Content -LiteralPath $source -Encoding Byte -TotalCount 3
    if (-not ($bytes[0] -eq 0xFF -and $bytes[1] -eq 0xD8 -and $bytes[2] -eq 0xFF)) {
        Write-Warning "Not a JPEG, skipping: $source"
        continue
    }

    $parent = Split-Path -Parent $destination
    if (-not (Test-Path -LiteralPath $parent)) {
        New-Item -ItemType Directory -Force -Path $parent | Out-Null
    }

    if ($WhatIf) {
        Write-Host "would restore $($map[$name])"
    } else {
        Copy-Item -LiteralPath $source -Destination $destination -Force
        Write-Host "restored $($map[$name]) ($((Get-Item $destination).Length) bytes)"
    }
    $restored++
}

Write-Host ''
Write-Host "restored: $restored  already present: $skipped  missing: $($missing.Count)"
if ($missing.Count) {
    Write-Host "MISSING SOURCES: $($missing -join ', ')" -ForegroundColor Yellow
    exit 1
}
