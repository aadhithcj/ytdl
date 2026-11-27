[CmdletBinding()]
param(
  [switch]$SkipTools
)

$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$NativeDir = $PSScriptRoot
$ProjectDir = Split-Path -Parent $NativeDir
$BinDir = Join-Path $NativeDir "bin"
$HostCmd = Join-Path $NativeDir "host.cmd"
$ManifestDir = Join-Path $env:LOCALAPPDATA "SIDECAR"
$ManifestPath = Join-Path $ManifestDir "com.sidecar.ytdl.json"
$HostName = "com.sidecar.ytdl"
$ExtensionId = "olgigcmhlgapmmabanacjhmlfimahpen"

Write-Host ""
Write-Host "SIDECAR / LOCAL COMPANION SETUP" -ForegroundColor Yellow
Write-Host "Project: $ProjectDir"
Write-Host ""

$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  throw "Node.js is required. Install it from https://nodejs.org and run this script again."
}

New-Item -ItemType Directory -Force -Path $BinDir | Out-Null
New-Item -ItemType Directory -Force -Path $ManifestDir | Out-Null

$HostCmdBody = "@echo off`r`n`"$($node.Source)`" `"%~dp0host.js`" %*`r`n"
[System.IO.File]::WriteAllText($HostCmd, $HostCmdBody, [System.Text.UTF8Encoding]::new($false))

if (-not $SkipTools) {
  $YtDlp = Join-Path $BinDir "yt-dlp.exe"
  if (-not (Test-Path $YtDlp)) {
    Write-Host "Downloading yt-dlp..." -ForegroundColor Yellow
    Invoke-WebRequest -UseBasicParsing -Uri "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe" -OutFile $YtDlp
  } else {
    Write-Host "yt-dlp already present." -ForegroundColor DarkGray
  }

  $Ffmpeg = Join-Path $BinDir "ffmpeg.exe"
  $Ffprobe = Join-Path $BinDir "ffprobe.exe"
  if (-not (Test-Path $Ffmpeg) -or -not (Test-Path $Ffprobe)) {
    Write-Host "Downloading ffmpeg (this is the large download)..." -ForegroundColor Yellow
    $ZipPath = Join-Path $env:TEMP "sidecar-ffmpeg.zip"
    $ExtractDir = Join-Path $env:TEMP "sidecar-ffmpeg"

    $urls = @(
      "https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip",
      "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip"
    )

    $downloaded = $false
    foreach ($url in $urls) {
      try {
        Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $ZipPath
        $downloaded = $true
        break
      } catch {
        Write-Host "That mirror failed; trying the next one." -ForegroundColor DarkGray
      }
    }
    if (-not $downloaded) {
      throw "Could not download ffmpeg. Install ffmpeg manually into $BinDir or rerun with -SkipTools."
    }

    if (Test-Path $ExtractDir) { Remove-Item -Recurse -Force $ExtractDir }
    Expand-Archive -Path $ZipPath -DestinationPath $ExtractDir -Force

    $ffmpegFile = Get-ChildItem -Path $ExtractDir -Recurse -Filter "ffmpeg.exe" | Select-Object -First 1
    $ffprobeFile = Get-ChildItem -Path $ExtractDir -Recurse -Filter "ffprobe.exe" | Select-Object -First 1
    if (-not $ffmpegFile) { throw "ffmpeg.exe was not found in the downloaded archive." }

    Copy-Item $ffmpegFile.FullName $Ffmpeg -Force
    if ($ffprobeFile) { Copy-Item $ffprobeFile.FullName $Ffprobe -Force }

    Remove-Item -Force $ZipPath -ErrorAction SilentlyContinue
    Remove-Item -Recurse -Force $ExtractDir -ErrorAction SilentlyContinue
  } else {
    Write-Host "ffmpeg already present." -ForegroundColor DarkGray
  }
} else {
  Write-Host "Skipping tool downloads." -ForegroundColor DarkGray
}

$manifest = [ordered]@{
  name = $HostName
  description = "SIDECAR local download companion"
  path = $HostCmd
  type = "stdio"
  allowed_origins = @("chrome-extension://$ExtensionId/")
}

$manifestJson = $manifest | ConvertTo-Json -Depth 4
[System.IO.File]::WriteAllText($ManifestPath, $manifestJson, [System.Text.UTF8Encoding]::new($false))

$registryPath = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$HostName"
New-Item -Path $registryPath -Force | Out-Null
Set-Item -Path $registryPath -Value $ManifestPath

Write-Host ""
Write-Host "Companion registered for Chrome." -ForegroundColor Green
Write-Host "Manifest: $ManifestPath"
Write-Host ""
Write-Host "Next:" -ForegroundColor Yellow
Write-Host "  1. Open chrome://extensions"
Write-Host "  2. Enable Developer mode"
Write-Host "  3. Load unpacked -> select:"
Write-Host "     $ProjectDir\extension"
Write-Host "  4. Open a YouTube watch page and click SIDECAR."
Write-Host ""
