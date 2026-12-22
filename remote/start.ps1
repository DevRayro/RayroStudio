$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$base = 'C:\Rayro'
$studio = Get-ChildItem -Path "$env:ProgramFiles\Roblox\Versions\*\RobloxStudioBeta.exe","$env:LOCALAPPDATA\Roblox\Versions\*\RobloxStudioBeta.exe" -ErrorAction SilentlyContinue |
    Sort-Object -Property LastWriteTimeUtc -Descending | Select-Object -First 1
if (-not $studio) { throw 'Studio missing' }
$signature = Get-AuthenticodeSignature $studio.FullName
if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch '(?i)CN="?Roblox Corporation"?(,|$)') {
    throw 'Studio publisher validation failed'
}
$cfg = (Get-Content "$base\session.json" -Raw -Encoding UTF8) | ConvertFrom-Json
Remove-Item "$base\session.json" -Force
# These settings apply only in the temporary sandbox. Keep Windows sign-in
# prompts, profile sync and password storage out of the disposable browser.
$browser = "$([Environment]::GetFolderPath('ProgramFilesX86'))\Microsoft\Edge\Application\msedge.exe"
$keyboard = "$env:WINDIR\System32\osk.exe"
foreach ($file in @($browser, $keyboard)) {
    $sig = Get-AuthenticodeSignature $file
    if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch 'O=Microsoft Corporation(,|$)') {
        throw 'Microsoft publisher validation failed'
    }
}
$policy = 'HKCU:\Software\Policies\Microsoft\Edge'
New-Item $policy -Force | Out-Null
foreach ($property in @('HideFirstRunExperience','SyncDisabled','InPrivateModeAvailability')) {
    $number = if ($property -eq 'InPrivateModeAvailability') { 2 } else { 1 }
    New-ItemProperty $policy -Name $property -Value $number -PropertyType DWord -Force | Out-Null
}
foreach ($property in @('BrowserSignin','PasswordManagerEnabled','AutofillCreditCardEnabled','AutofillAddressEnabled')) {
    New-ItemProperty $policy -Name $property -Value 0 -PropertyType DWord -Force | Out-Null
}
$plugins = Join-Path $env:LOCALAPPDATA 'Roblox\Plugins'
New-Item -Path $plugins -ItemType Directory -Force | Out-Null
Copy-Item -Path "$base\Rayro.lua" -Destination $plugins -Force
# A file verified by Roblox is also available for Studio's Insert from File.
for ($n = 1; $n -le $cfg.names.Count; $n++) {
    $filename = if ($n -eq 1) { 'Masque.rbxm' } else { 'Masque-{0:D2}.rbxm' -f $n }
    Copy-Item -LiteralPath "$base\$filename" -Destination ([Environment]::GetFolderPath('MyDocuments')) -Force
}
$source = Get-Content "$base\StudioView.cs" -Raw -Encoding UTF8
Add-Type -TypeDefinition $source -ReferencedAssemblies 'System.dll','System.Net.Http.dll','System.Windows.Forms.dll','System.Drawing.dll','System.Web.Extensions.dll','System.Core.dll'
$view = [StudioView]::new($studio.FullName, $browser, $keyboard, $cfg.session, [string[]]$cfg.names, [string[]]$cfg.descriptions, [int]$cfg.seconds)
Write-Output 'Studio view ready'
$view.Run()
