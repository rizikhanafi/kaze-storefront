#Requires -Version 5.1
<#
.SYNOPSIS
    Run wp-cli against the Local by Flywheel site "eshop".

.DESCRIPTION
    Local ships its own PHP and wp-cli, and its PHP is configured with
    mysqli.default_port pointing at the site's MySQL port. The system PHP
    (XAMPP) cannot reach the database, so we always drive wp-cli with Local's
    PHP binary plus the generated php.ini from Local's run directory.

.EXAMPLE
    .\scripts\wp.ps1 plugin list

.EXAMPLE
    .\scripts\wp.ps1 wc product list --user=1 --fields=id,name,status
#>
[CmdletBinding()]
param(
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]] $WpArgs
)

$ErrorActionPreference = 'Stop'

$SitePath = 'D:\Local Sites\eshop\app\public'
$PhpExe   = 'D:\Program Files\LocalWP\LocalData\lightning-services\php-8.2.29+0\bin\win64\php.exe'
$PhpIni   = 'C:\Users\Honeypop\AppData\Roaming\Local\run\3jWJvKrtW\conf\php'
$WpPhar   = 'D:\Program Files\LocalWP\resources\extraResources\bin\wp-cli\wp-cli.phar'
$WpConfig = 'D:\Program Files\LocalWP\resources\extraResources\bin\wp-cli\config.yaml'

foreach ($required in @($SitePath, $PhpExe, $WpPhar)) {
    if (-not (Test-Path -LiteralPath $required)) {
        throw "Not found: $required. Is the Local site 'eshop' installed and running?"
    }
}

$env:PHPRC = $PhpIni
$env:WP_CLI_CONFIG_PATH = $WpConfig
$env:WP_CLI_DISABLE_AUTO_CHECK_UPDATE = '1'

# Local's php.ini enables php_imagick.dll which is not shipped on Windows.
# The warning is noise on every invocation, so hide it.
$env:PHP_INI_SCAN_DIR = ''

& $PhpExe -d "extension=php_imagick.dll" $WpPhar --path=$SitePath @WpArgs 2>&1 |
    Where-Object { $_ -notmatch 'php_imagick\.dll' -and $_ -notmatch '^Warning: PHP Startup' }

exit $LASTEXITCODE
