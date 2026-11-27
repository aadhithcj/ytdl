[CmdletBinding()]
param(
  [switch]$RemoveTools
)

$ErrorActionPreference = "Stop"
$HostName = "com.sidecar.ytdl"
$ManifestPath = Join-Path $env:LOCALAPPDATA "SIDECAR\com.sidecar.ytdl.json"
$RegistryPath = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$HostName"

if (Test-Path $RegistryPath) {
  Remove-Item -Path $RegistryPath -Recurse -Force
  Write-Host "Removed the Chrome native-messaging registration."
}

if (Test-Path $ManifestPath) {
  Remove-Item -Path $ManifestPath -Force
  Write-Host "Removed the companion manifest."
}

if ($RemoveTools) {
  $BinDir = Join-Path $PSScriptRoot "bin"
  if (Test-Path $BinDir) {
    Remove-Item -Path $BinDir -Recurse -Force
    Write-Host "Removed downloaded tools."
  }
}

Write-Host "SIDECAR companion uninstalled."
