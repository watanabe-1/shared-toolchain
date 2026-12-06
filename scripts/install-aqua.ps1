# Install the pinned aqua release on native Windows, verifying its SHA-256.
$ErrorActionPreference = 'Stop'
$toolchainDir = Split-Path -Parent $PSScriptRoot
$aquaVersion = (Get-Content -LiteralPath (Join-Path $toolchainDir '.aqua-version') -Raw).Trim()
if ($aquaVersion -notmatch '^v\d+\.\d+\.\d+$') { throw 'Invalid .aqua-version' }
$architecture = [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString().ToLowerInvariant()
switch ($architecture) {
    'x64' { $aquaArch = 'amd64' }
    'arm64' { $aquaArch = 'arm64' }
    default { throw "Unsupported architecture: $architecture" }
}
$aquaRoot = if ($env:AQUA_ROOT_DIR) { $env:AQUA_ROOT_DIR } else { Join-Path $env:LOCALAPPDATA 'aquaproj-aqua' }
$downloadDir = Join-Path ([System.IO.Path]::GetTempPath()) ([System.Guid]::NewGuid().ToString())
New-Item -ItemType Directory -Path $downloadDir | Out-Null
try {
    $asset = "aqua_windows_$aquaArch.zip"
    $baseUrl = "https://github.com/aquaproj/aqua/releases/download/$aquaVersion"
    $archive = Join-Path $downloadDir $asset
    Invoke-WebRequest -UseBasicParsing -Uri "$baseUrl/$asset" -OutFile $archive
    $checksumFile = Join-Path $downloadDir 'checksums.txt'
    Invoke-WebRequest -UseBasicParsing -Uri "$baseUrl/aqua_$($aquaVersion.Substring(1))_checksums.txt" -OutFile $checksumFile
    $checksums = Get-Content -LiteralPath $checksumFile -Raw
    $entry = @($checksums -split "`n" | Where-Object { $_.Trim() -match ('^[a-fA-F0-9]{64}\s+\*?' + [regex]::Escape($asset) + '$') })
    if ($entry.Count -ne 1) { throw 'Missing or ambiguous aqua checksum' }
    $expected = ($entry[0].Trim() -split '\s+')[0]
    if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $expected) { throw 'aqua checksum mismatch' }
    $expanded = Join-Path $downloadDir 'expanded'
    Expand-Archive -LiteralPath $archive -DestinationPath $expanded
    $binDir = Join-Path $aquaRoot 'bin'
    New-Item -ItemType Directory -Force -Path $binDir | Out-Null
    Copy-Item -LiteralPath (Join-Path $expanded 'aqua.exe') -Destination (Join-Path $binDir 'aqua.exe') -Force
    & (Join-Path $binDir 'aqua.exe') --version
    if ($LASTEXITCODE -ne 0) { throw 'aqua could not start' }
    Write-Output "Add to PATH: $binDir"
} finally {
    # The target is the unique temporary directory created above.
    $resolvedDownloadDir = [System.IO.Path]::GetFullPath($downloadDir)
    $resolvedTempRoot = [System.IO.Path]::GetFullPath([System.IO.Path]::GetTempPath()).TrimEnd('\') + '\'
    if (-not $resolvedDownloadDir.StartsWith($resolvedTempRoot, [System.StringComparison]::OrdinalIgnoreCase)) { throw 'Unexpected temporary directory' }
    Remove-Item -LiteralPath $resolvedDownloadDir -Recurse -Force
}
