#Requires -Version 5.1
<#
.SYNOPSIS
    Connects the Kaze storefront to a Local by Flywheel WordPress site.

.DESCRIPTION
    One command to take a bare WordPress + WooCommerce install on Local to a
    wired Kaze storefront:

      1. checks the site answers over HTTPS
      2. installs the auth mu-plugin and JWT Auth
      3. creates a WooCommerce REST API key (read/write)
      4. writes .env with WP_URL, the keys, and local dev settings
      5. verifies the frontend can read the live store

    Safe to re-run. Existing keys are replaced and the mu-plugin is recopied, so
    nothing is duplicated.

    This does NOT create products. The catalog seeder was removed from this
    repository, so populate WooCommerce yourself (wp-admin, or your own import
    script) before expecting a live catalog. With no credentials at all the
    storefront falls back to the demo catalog in `src/lib/catalog.ts`.

.EXAMPLE
    .\scripts\setup-local.ps1
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$WpScript    = Join-Path $PSScriptRoot 'wp.ps1'
$SiteUrl     = 'https://eshop.local'
$SiteName    = 'Kaze'

function Write-Step([string] $Message) {
    Write-Host ''
    Write-Host "==> $Message" -ForegroundColor Cyan
}

function Write-Ok([string] $Message) {
    Write-Host "    $Message" -ForegroundColor Green
}

# --------------------------------------------------------------------------
# 1. WordPress reachable?
# --------------------------------------------------------------------------
Write-Step "Checking $SiteUrl"

try {
    $response = Invoke-WebRequest -Uri "$SiteUrl/wp-json" -UseBasicParsing -TimeoutSec 20
} catch {
    throw "Cannot reach $SiteUrl. Start the site in Local by Flywheel first. ($($_.Exception.Message))"
}

$siteInfo = $response.Content | ConvertFrom-Json
Write-Ok "WordPress $($siteInfo.namespaces.Count) namespaces, site name '$($siteInfo.name)'"

if (-not ($siteInfo.namespaces -contains 'wc/v3')) {
    throw "WooCommerce REST API (wc/v3) is not registered. Activate the WooCommerce plugin."
}
Write-Ok 'WooCommerce REST API is available'

# --------------------------------------------------------------------------
# 2. Branding
# --------------------------------------------------------------------------
Write-Step 'Setting site title and tagline'

& $WpScript option update blogname $SiteName | Out-Null
& $WpScript option update blogdescription 'Quiet wardrobe staples, made to be worn out.' | Out-Null
Write-Ok "Site title set to '$SiteName'"

# Product reviews publish immediately when moderation is off. WordPress also
# holds first-time commenters by default, which would silently hide every new
# review. Disable that requirement for this local store so a customer sees
# their review appear; `wp_allow_comment()` in the mu-plugin still honours
# moderation if an admin turns it on later.
& $WpScript option update comment_whitelist 0 | Out-Null
Write-Ok 'First-time reviews will publish without moderation'

# --------------------------------------------------------------------------
# 3. Auth + checkout mu-plugin
# --------------------------------------------------------------------------
Write-Step 'Installing the Kaze auth mu-plugin'

# Sign up, sign in and headless checkout depend on this plugin: it registers the
# /kaze/v1/register and /kaze/v1/payment-methods routes and exposes the Store API
# nonce to the browser. Without it, checkout fails at the first cart request.
$muSource = Join-Path $ProjectRoot 'wordpress\mu-plugins\kaze-auth.php'
if (-not (Test-Path -LiteralPath $muSource)) {
    throw "Missing $muSource"
}

# Ask WordPress where it actually lives rather than assuming the Local path.
$contentDir = (& $WpScript eval "echo WP_CONTENT_DIR;" 2>$null | Out-String).Trim()
if (-not $contentDir -or -not (Test-Path -LiteralPath $contentDir)) {
    throw "Could not resolve WP_CONTENT_DIR from WordPress."
}

$muDir = Join-Path $contentDir 'mu-plugins'
if (-not (Test-Path -LiteralPath $muDir)) {
    New-Item -ItemType Directory -Force -Path $muDir | Out-Null
}
Copy-Item -LiteralPath $muSource -Destination (Join-Path $muDir 'kaze-auth.php') -Force
Write-Ok "Copied to $muDir"

# JWT Auth signs the storefront in. Both the secret and CORS support are needed:
# without a secret the plugin refuses to mint tokens.
if (-not (& $WpScript plugin is-installed jwt-auth 2>$null)) {
    & $WpScript plugin install jwt-auth --activate | Out-Null
}
& $WpScript plugin activate jwt-auth 2>$null | Out-Null

$hasSecret = (& $WpScript config get JWT_AUTH_SECRET_KEY 2>$null | Out-String).Trim()
if (-not $hasSecret -or $hasSecret -eq 'null') {
    $bytes = New-Object byte[] 48
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $secret = -join ($bytes | ForEach-Object { $_.ToString('x2') })
    & $WpScript config set JWT_AUTH_SECRET_KEY $secret --raw | Out-Null
    Write-Ok 'Generated JWT_AUTH_SECRET_KEY'
} else {
    Write-Ok 'JWT_AUTH_SECRET_KEY already set'
}
& $WpScript config set JWT_AUTH_CORS_ENABLE true --raw | Out-Null
Write-Ok 'JWT auth ready'

# --------------------------------------------------------------------------
# 4. REST API key
# --------------------------------------------------------------------------
Write-Step 'Creating WooCommerce REST API key'

$keyFile = Join-Path $ProjectRoot '.wc-key.json'
if (Test-Path -LiteralPath $keyFile) { Remove-Item -LiteralPath $keyFile -Force }

& $WpScript eval-file (Join-Path $PSScriptRoot 'create-wc-key.php') | Out-Null

if (-not (Test-Path -LiteralPath $keyFile)) {
    throw "The API key file was not created at $keyFile"
}
$key = Get-Content -LiteralPath $keyFile -Raw | ConvertFrom-Json
Write-Ok "Key #$($key.key_id) ($($key.permissions))"

# --------------------------------------------------------------------------
# 5. .env
# --------------------------------------------------------------------------
Write-Step 'Writing .env'

$envPath = Join-Path $ProjectRoot '.env'
if (Test-Path -LiteralPath $envPath) {
    $backup = "$envPath.bak"
    Copy-Item -LiteralPath $envPath -Destination $backup -Force
    Write-Ok "Previous .env backed up to .env.bak"
}

$envLines = @(
    "# Local WordPress on Local by Flywheel (site: eshop)."
    '# Generated by scripts/setup-local.ps1. Contains secrets, do not commit.'
    "WP_URL=$SiteUrl"
    ''
    '# Same value, exposed to the browser bundle for sign in and checkout.'
    '# Astro only inlines PUBLIC_ prefixed variables into client code.'
    "PUBLIC_WP_URL=$SiteUrl"
    "WC_CONSUMER_KEY=$($key.consumer_key)"
    "WC_CONSUMER_SECRET=$($key.consumer_secret)"
    'WC_CURRENCY=USD'
    ''
    '# Kaze dev server URL, used for canonical and OG tags.'
    'SITE_URL=http://localhost:4321'
    ''
    '# Local serves HTTPS with a self-signed certificate Node does not trust.'
    '# Never enable this against a public host.'
    'WP_INSECURE_TLS=true'
)
Set-Content -LiteralPath $envPath -Value $envLines -Encoding utf8
Write-Ok '.env written'

# --------------------------------------------------------------------------
# 6. Verify
# --------------------------------------------------------------------------
Write-Step 'Verifying the live store'

$auth = [Convert]::ToBase64String(
    [Text.Encoding]::ASCII.GetBytes("$($key.consumer_key):$($key.consumer_secret)")
)
$headers = @{ Authorization = "Basic $auth" }

$products = Invoke-RestMethod -Uri "$SiteUrl/wp-json/wc/v3/products?per_page=100" -Headers $headers
$categories = Invoke-RestMethod -Uri "$SiteUrl/wp-json/wc/v3/products/categories?per_page=100" -Headers $headers

Write-Ok "$($products.Count) products, $($categories.Count) categories readable over the API"

Write-Host ''
Write-Host 'Done. Next:' -ForegroundColor Green
Write-Host '  npm run dev      # http://localhost:4321'
Write-Host '  npm run build    # static build with live WooCommerce data'
Write-Host ''
Write-Host "WooCommerce admin: $SiteUrl/wp-admin" -ForegroundColor DarkGray
