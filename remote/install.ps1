$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$folder = "C:\Rayro"
New-Item -ItemType Directory -Force -Path $folder | Out-Null
$setup = Join-Path $folder 'RobloxStudioInstaller.exe'
Invoke-WebRequest -UseBasicParsing -Uri 'https://setup.rbxcdn.com/RobloxStudioInstaller.exe' -OutFile $setup -TimeoutSec 60
function Assert-RobloxPublisher([string]$Path) {
    $signature = Get-AuthenticodeSignature $Path
    if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch '(?i)CN="?Roblox Corporation"?(,|$)') {
        throw "Unexpected signature ($($signature.Status)) $($signature.SignerCertificate.Subject)"
    }
}
Assert-RobloxPublisher $setup
Write-Output 'Roblox installer signature confirmed.'
$process = Start-Process -FilePath $setup -PassThru
function Find-StudioPath {
    foreach ($directory in @("$env:LOCALAPPDATA\Roblox\Versions","$env:ProgramFiles\Roblox\Versions")) {
        Get-ChildItem -Path "$directory\*\RobloxStudioBeta.exe" -ErrorAction SilentlyContinue
    }
}
$clock = [Diagnostics.Stopwatch]::StartNew()
$retry = 0
do {
    Start-Sleep -Seconds 4
    $candidate = Find-StudioPath | Sort-Object -Property LastWriteTimeUtc -Descending | Select-Object -First 1
    $running = @(Get-Process -Name RobloxStudioBeta -ErrorAction SilentlyContinue)
    $retry += 1
    if (($retry % 4) -eq 1) {
        Get-Process -Name 'Roblox*' -ErrorAction SilentlyContinue | Select-Object -Property Name,MainWindowTitle | Format-Table -AutoSize
    }
    if ($candidate -and ($running.Count -gt 0 -or $process.HasExited)) { break }
} while ($clock.Elapsed.TotalSeconds -lt 150)
if (-not $candidate) { throw 'Studio installation incomplete' }
Assert-RobloxPublisher $candidate.FullName
Write-Output "Studio signature confirmed. Version $($candidate.VersionInfo.ProductVersion)."
# The installer opens Studio on first install. Close only that blank instance
# so the next start receives the isolated place and the selected mask.
if (-not $process.HasExited) { [void]$process.WaitForExit(20000) }
Start-Sleep -Seconds 3
Get-Process -Name RobloxStudioBeta -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Remove-Item -Path $setup -Force -ErrorAction SilentlyContinue
