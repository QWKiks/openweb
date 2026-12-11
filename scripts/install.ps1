# Source-checkout wrapper. Install Node.js >=22.13 and run npm ci first.
$ErrorActionPreference = "Stop"
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    throw "OpenWeb: install Node.js LTS >=22.13 with npm, then run npm ci in the checkout."
}
$OpenWebCli = Join-Path $PSScriptRoot "../cli.js"
& node $OpenWebCli setup @args
exit $LASTEXITCODE
