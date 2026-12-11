#requires -Version 5.1
[CmdletBinding()]
param(
    [ValidateSet("preview", "stable")]
    [string]$Channel = "preview",
    [string]$Version,
    [string]$Agents = "codex,claude",
    [switch]$All,
    [switch]$ForceRuntime,
    [switch]$NoStart,
    [ValidateRange(0, 120)]
    [int]$Wait = 30,
    [string]$Browser
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
$repository = "QWKiks/openweb"
$nodeDist = "https://nodejs.org/dist/latest-v24.x"
$headers = @{
    "Accept" = "application/vnd.github+json"
    "User-Agent" = "OpenWeb-bootstrap"
}

if ($Version -and $Version.StartsWith("v")) { $Version = $Version.Substring(1) }
if ($Version -and $Version -notmatch '^\d+\.\d+\.\d+(-(alpha|beta|rc)\.\d+)?$') {
    throw "Invalid release version: $Version"
}
if ($Channel -eq "stable" -and $Version -match '-') {
    throw "A prerelease version requires -Channel preview"
}

$homeDir = $env:USERPROFILE
if (-not $homeDir) { throw "USERPROFILE is not set." }
if ($env:OPENWEB_HOME) {
    $stateDir = $env:OPENWEB_HOME
} else {
    $legacy = Join-Path $homeDir ".config/openweb"
    if ((Test-Path (Join-Path $legacy "token")) -or (Test-Path (Join-Path $legacy "install.json")) -or (Test-Path (Join-Path $legacy "extensions.json"))) {
        $stateDir = $legacy
    } elseif ($env:APPDATA) {
        $stateDir = Join-Path $env:APPDATA "OpenWeb"
    } else {
        $stateDir = Join-Path $homeDir "AppData/Roaming/OpenWeb"
    }
}
$stateDir = [IO.Path]::GetFullPath($stateDir)
New-Item -ItemType Directory -Force -Path $stateDir | Out-Null
$env:OPENWEB_HOME = $stateDir

$tempRoot = if ($env:TEMP) { $env:TEMP } else { [IO.Path]::GetTempPath() }
$tempDir = Join-Path $tempRoot ("openweb-bootstrap-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $tempDir | Out-Null

function Get-RemoteFile {
    param([string]$Uri, [string]$Destination)
    Invoke-WebRequest -UseBasicParsing -Uri $Uri -Headers $headers -OutFile $Destination -TimeoutSec 120
}

function Invoke-Checked {
    param([string]$Executable, [string[]]$Arguments)
    & $Executable @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "Command failed with exit code ${LASTEXITCODE}: $Executable $($Arguments -join ' ')"
    }
}

try {
    # Windows PowerShell 5.1 may otherwise offer TLS 1.0 to older endpoints.
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

    if (-not $Version) {
        if ($Channel -eq "stable") {
            $release = Invoke-RestMethod -Uri "https://api.github.com/repos/$repository/releases/latest" -Headers $headers
        } else {
            $releases = Invoke-RestMethod -Uri "https://api.github.com/repos/$repository/releases?per_page=100" -Headers $headers
            $release = $releases | Where-Object { $_.prerelease -and -not $_.draft } | Select-Object -First 1
        }
        if (-not $release) { throw "No GitHub $Channel release was found for $repository." }
        $tag = [string]$release.tag_name
    } else {
        $tag = "v$Version"
    }
    if ($tag -notmatch '^v\d+\.\d+\.\d+(-(alpha|beta|rc)\.\d+)?$') {
        throw "Could not resolve a valid GitHub $Channel release. Use -Version X.Y.Z to select one explicitly."
    }
    $Version = $tag.Substring(1)
    $artifact = "openweb-$Version.tgz"
    $releaseUrl = "https://github.com/$repository/releases/download/$tag"

    $nodeCommand = Get-Command node.exe -ErrorAction SilentlyContinue
    $npmCommand = Get-Command npm.cmd -ErrorAction SilentlyContinue
    $nodePath = $null
    if (-not $ForceRuntime -and $nodeCommand -and $npmCommand) {
        $systemVersion = (& $nodeCommand.Source --version 2>$null | Out-String).Trim()
        $nodeExit = $LASTEXITCODE
        if ($nodeExit -eq 0 -and $systemVersion -match '^v(?<major>\d+)\.(?<minor>\d+)\.') {
            $major = [int]$Matches.major
            $minor = [int]$Matches.minor
            if (($major -gt 22 -or ($major -eq 22 -and $minor -ge 13))) {
                & $npmCommand.Source --version *> $null
                if ($LASTEXITCODE -eq 0) {
                    $nodePath = $nodeCommand.Source
                    Write-Host "Using system Node.js $systemVersion."
                }
            }
        }
    }

    if (-not $nodePath) {
        if (-not [Environment]::Is64BitOperatingSystem) {
            throw "A compatible Node.js runtime was not found. The bootstrap runtime supports Windows x64 and arm64; install Node.js >=22.13 and rerun."
        }
        $architecture = $env:PROCESSOR_ARCHITEW6432
        if (-not $architecture) { $architecture = $env:PROCESSOR_ARCHITECTURE }
        switch -Regex ($architecture) {
            '^ARM64$' { $nodePlatform = "win-arm64"; break }
            '^(AMD64|x64)$' { $nodePlatform = "win-x64"; break }
            default { throw "Windows architecture '$architecture' is not supported by the bootstrap. Install Node.js >=22.13 and rerun." }
        }
        Write-Host "No compatible Node.js/npm pair found. Downloading a private Node 24 runtime for this user."
        $checksumsPath = Join-Path $tempDir "node-SHASUMS256.txt"
        Get-RemoteFile "$nodeDist/SHASUMS256.txt" $checksumsPath
        $archivePattern = "^node-v24\.\d+\.\d+-$nodePlatform\.zip$"
        $archiveNames = @(
            Get-Content $checksumsPath | ForEach-Object {
                $parts = $_ -split '\s+'
                if ($parts.Length -ge 2 -and $parts[1] -match $archivePattern) { $parts[1] }
            }
        )
        if ($archiveNames.Count -ne 1) { throw "Could not find a unique Node 24 archive for $nodePlatform." }
        $nodeArchive = $archiveNames[0]
        $nodeRoot = [IO.Path]::GetFileNameWithoutExtension($nodeArchive)
        $nodeVersionMatch = [regex]::Match($nodeRoot, '^node-(v24\.\d+\.\d+)-')
        if (-not $nodeVersionMatch.Success) { throw "Node archive has an unexpected name: $nodeArchive" }
        $nodeVersion = $nodeVersionMatch.Groups[1].Value
        $runtimeRoot = Join-Path (Join-Path $stateDir "runtime") $nodeRoot
        New-Item -ItemType Directory -Force -Path (Split-Path $runtimeRoot -Parent) | Out-Null
        $nodePath = Join-Path $runtimeRoot "node.exe"

        if (Test-Path $runtimeRoot) {
            $managedVersion = (& $nodePath --version 2>$null | Out-String).Trim()
            if ($LASTEXITCODE -ne 0 -or $managedVersion -ne $nodeVersion -or -not (Test-Path (Join-Path $runtimeRoot "npm.cmd"))) {
                throw "Existing managed Node runtime is incomplete: $runtimeRoot. Remove that installer-created folder and retry."
            }
        } else {
            $checksumEntries = @(
                Get-Content $checksumsPath | ForEach-Object {
                    $parts = $_ -split '\s+'
                    if ($parts.Length -ge 2 -and $parts[1] -eq $nodeArchive) { $parts[0] }
                }
            )
            if ($checksumEntries.Count -ne 1) { throw "The official Node checksum file has no unique entry for $nodeArchive." }
            $archivePath = Join-Path $tempDir $nodeArchive
            Get-RemoteFile "$nodeDist/$nodeArchive" $archivePath
            $actualHash = (Get-FileHash -Path $archivePath -Algorithm SHA256).Hash.ToLowerInvariant()
            if ($actualHash -ne $checksumEntries[0].ToLowerInvariant()) { throw "Node archive SHA-256 does not match the official checksum." }
            Expand-Archive -LiteralPath $archivePath -DestinationPath $tempDir
            $extractedRoot = Join-Path $tempDir $nodeRoot
            if (-not (Test-Path (Join-Path $extractedRoot "node.exe"))) { throw "Node archive has an unexpected layout." }
            Move-Item -LiteralPath $extractedRoot -Destination $runtimeRoot
            if ((& $nodePath --version).Trim() -ne $nodeVersion) { throw "Managed Node runtime failed its version check." }
        }
        $env:PATH = "$runtimeRoot;$env:PATH"
        $npmPath = Join-Path $runtimeRoot "npm.cmd"
        if (-not (Test-Path $npmPath)) { throw "The managed Node archive does not include npm.cmd." }
    } else {
        $npmPath = $npmCommand.Source
    }

    $sumsPath = Join-Path $tempDir "SHA256SUMS"
    $tarballPath = Join-Path $tempDir $artifact
    Write-Host "Downloading OpenWeb $Version from GitHub."
    Get-RemoteFile "$releaseUrl/SHA256SUMS" $sumsPath
    Get-RemoteFile "$releaseUrl/$artifact" $tarballPath
    $artifactHashes = @(
        Get-Content $sumsPath | ForEach-Object {
            $parts = $_ -split '\s+'
            if ($parts.Length -ge 2 -and $parts[1] -eq $artifact) { $parts[0] }
        }
    )
    if ($artifactHashes.Count -ne 1) { throw "The release checksum file has no unique entry for $artifact." }
    $actualArtifactHash = (Get-FileHash -Path $tarballPath -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($actualArtifactHash -ne $artifactHashes[0].ToLowerInvariant()) { throw "OpenWeb tarball SHA-256 does not match the release checksums." }

    $packagePrefix = Join-Path $tempDir "package"
    New-Item -ItemType Directory -Path $packagePrefix | Out-Null
    $env:npm_config_cache = Join-Path $tempDir "npm-cache"
    Invoke-Checked -Executable $npmPath -Arguments @("install", "--prefix", $packagePrefix, "--offline", "--ignore-scripts", "--omit=dev", "--no-audit", "--no-fund", $tarballPath)

    $cliPath = Join-Path $packagePrefix "node_modules/openweb/cli.js"
    if (-not (Test-Path $cliPath)) { throw "OpenWeb package tarball is missing cli.js." }
    $versionOutput = (& $nodePath $cliPath --version | Out-String).Trim()
    if ($LASTEXITCODE -ne 0 -or $versionOutput -ne "OpenWeb $Version") { throw "Installed OpenWeb CLI version does not match the selected release." }

    $setupArgs = @("setup", "--channel", $Channel, "--reinstall")
    if ($NoStart) { $setupArgs += "--no-start" }
    $setupArgs += @("--wait", [string]$Wait)
    if ($Browser) { $setupArgs += @("--browser", $Browser) }
    if ($All) { $setupArgs += "--all" } else { $setupArgs += @("--agents", $Agents) }
    Write-Host "Installing OpenWeb $Version and configuring the AI client(s)."
    $cliArgs = @($cliPath) + $setupArgs
    Invoke-Checked -Executable $nodePath -Arguments $cliArgs
} finally {
    Remove-Item -LiteralPath $tempDir -Recurse -Force -ErrorAction SilentlyContinue
}
