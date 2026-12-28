# Targeted checks for the installer player-window launch fix and the old player-only folder.
$ErrorActionPreference = 'Stop'
$repo = Resolve-Path (Join-Path $PSScriptRoot '../..')
$forms = Get-Content (Join-Path $repo 'src/WavWiz.Player/Forms.cs') -Raw
$iss = Get-Content (Join-Path $repo 'installer/WavWiz.iss') -Raw
$fail = 0
function Check([bool]$ok, [string]$name) {
  if ($ok) { Write-Host "PASS $name" } else { Write-Host "FAIL $name"; $script:fail++ }
}
Check ($forms -notmatch 'OpenInBrowser\(_url\); Close\(\);') 'embedded-view failure no longer opens the browser and closes the window'
Check ($forms -match 'RecoverEmbeddedViewAsync') 'failed embedded view retries inside the player window'
Check ($forms -match 'player window could not start its embedded view') 'the swallowed startup error is now written to player.log'
Check ($forms -match 'Open in my browser') 'the window still offers an explicit Open in my browser link'
Check ($forms -match 'wavwiz-browser:') 'the error-page browser link is still there'
$tray = Get-Content (Join-Path $repo 'src/WavWiz.Player/TrayMenuForm.cs') -Raw
Check ($tray -match 'Open in my web browser') 'tray Open in my web browser stays'
Check ($iss -match 'OldPremiumFolderHasFiles') 'installer looks for the old WavWizPremium folder'
Check ($iss -match "\{autopf\}\\WavWizPremium") 'old Premium folder path is checked'
Check ($iss -match "Dir := ExpandConstant\('\{autopf\}\\WavWiz'\);") 'missing previous-install record is restored to WavWiz, not WavWizPremium'
Check ($iss -notmatch "Inno Setup: App Path', .*WavWizPremium") 'previous-install record is not pointed at WavWizPremium'
Check ($iss -match "WizardSelectComponents\('!server'\)") 'player-only upgrade can uncheck Server'
if ($fail -gt 0) { exit 1 }
Write-Host "All targeted checks passed"
