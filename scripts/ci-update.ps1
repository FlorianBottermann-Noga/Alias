# A real update on a clean Windows (.github/workflows/update-test.yml): the old
# version is installed with install.ps1, finds the new one by itself, checks
# the signatures, downloads it and installs it.
#   quit     when Alias is closed; afterwards the new version finds nothing newer
#   restart  at once, with a click on the offer in the sidebar
#   refuse   a changed manifest and a changed setup are never installed
param([Parameter(Mandatory)][ValidateSet('quit', 'restart', 'refuse')][string]$Scenario, [string]$Old, [string]$New)
$ErrorActionPreference = 'Stop'
$name = 'Alias', 'SlowAutomatics Alias' # now, and until 0.37
$work = Join-Path $env:RUNNER_TEMP 'update-work'
$pictures = Join-Path (Get-Location) 'pictures'
$updates = Join-Path $env:APPDATA 'ArtifactDock\updates'
New-Item -ItemType Directory -Force $work, $pictures | Out-Null
Add-Type -AssemblyName System.Windows.Forms, System.Drawing, UIAutomationClient, UIAutomationTypes

function Say($text) { Write-Host ('{0:HH:mm:ss}  {1}' -f (Get-Date), $text) }
function Get-Installed {
  @(Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue |
    Where-Object { $_.PSObject.Properties['DisplayName'] -and $_.DisplayName -match '^(SlowAutomatics )?Alias \d' })
}
function Get-Exe { (@(Get-Installed)[0].DisplayIcon -replace ',\d+$', '').Trim('"') }
function Wait-For($what, $seconds, [scriptblock]$test) {
  $end = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $end) { $r = & $test; if ($r) { return $r }; Start-Sleep -Milliseconds 400 }
  Save-Picture 'failed'
  if (Test-Path "$work\requests.log") { Get-Content "$work\requests.log" | Write-Host }
  Get-ChildItem $updates -ErrorAction SilentlyContinue | ForEach-Object { Write-Host "updates: $($_.Name) $($_.Length)" }
  throw "After $seconds seconds still not: $what"
}
function Get-Window { Get-Process -Name $name -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1 }
function Save-Picture($label) {
  $area = [Windows.Forms.Screen]::PrimaryScreen.Bounds
  $picture = New-Object Drawing.Bitmap $area.Width, $area.Height
  [Drawing.Graphics]::FromImage($picture).CopyFromScreen($area.Location, [Drawing.Point]::Empty, $area.Size)
  $picture.Save((Join-Path $pictures "$Scenario-$label.png"))
}
function Start-Alias { Start-Process -FilePath (Get-Exe); Wait-For 'a window of Alias' 60 { Get-Window } | Out-Null; Say 'Alias runs' }
function Close-Alias {
  [void](Get-Window).CloseMainWindow() # as with the X in the corner
  Wait-For 'Alias has quit' 40 { -not (Get-Process -Name $name -ErrorAction SilentlyContinue) } | Out-Null
  Say 'Alias closed'
}
function Get-Requests($pattern) { @(Get-Content "$work\requests.log" -ErrorAction SilentlyContinue | Where-Object { $_ -match $pattern }).Count }
function Get-Fingerprint { node scripts/ci-update.js fingerprint }
function Assert-Version($version) {
  $entries = @(Get-Installed)
  if ($entries.Count -ne 1) { throw "$($entries.Count) entries among the installed apps" }
  $file = (Get-Item (Get-Exe)).VersionInfo.ProductVersion
  if ($entries[0].DisplayVersion -ne $version -or $file -notlike "$version*") { throw "Installed: $($entries[0].DisplayVersion), program file: $file, expected: $version" }
  Say "installed: $version (list of apps and program file)"
}
# Shortcuts: one in the Start menu, and one on the desktop unless the user had
# deleted it. A button pinned to the taskbar still starts Alias.
$desktop = [Environment]::GetFolderPath('Desktop')
$startMenu = [Environment]::GetFolderPath('Programs')
$pinned = Join-Path $env:APPDATA 'Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\SlowAutomatics Alias.lnk'
$shell = New-Object -ComObject WScript.Shell
function Set-Shortcuts {
  if ($Scenario -eq 'quit') { Get-ChildItem $desktop -Filter '*Alias.lnk' | Remove-Item; Say 'the shortcut on the desktop is deleted' }
  New-Item -ItemType Directory -Force (Split-Path $pinned) | Out-Null
  $link = $shell.CreateShortcut($pinned)
  $link.TargetPath = Get-Exe
  $link.Save()
}
function Assert-Shortcuts {
  $found = @(Get-ChildItem $startMenu, $desktop -Recurse -Filter '*Alias.lnk')
  $expected = @("$startMenu\Alias.lnk")
  if ($Scenario -ne 'quit') { $expected += "$desktop\Alias.lnk" }
  if (Compare-Object @($found.FullName) $expected) { throw "Shortcuts: $($found.FullName -join ', '), expected: $($expected -join ', ')" }
  foreach ($file in $expected + $pinned) {
    $target = $shell.CreateShortcut($file).TargetPath
    if ($target -ne (Get-Exe)) { throw "$file starts '$target', not '$(Get-Exe)'." }
  }
  if (@(Get-ChildItem (Split-Path (Get-Exe)) -Filter '*Alias.exe').Count -ne 2) { throw 'The folder does not hold exactly the program and its uninstaller.' }
  Say "called $(@(Get-Installed)[0].DisplayName), program $(Get-Exe), shortcuts: $($expected -join ', ')"
}
function Wait-Installed($version) {
  Wait-For "version $version installed" 180 {
    $e = @(Get-Installed)
    $e.Count -eq 1 -and $e[0].DisplayVersion -eq $version -and (Test-Path (Get-Exe)) -and -not (Get-Process -Name '*Alias-Setup*' -ErrorAction SilentlyContinue)
  } | Out-Null
}
function Set-Mode($mode) { Set-Content -Path "$work\mode" -Value $mode -Encoding ascii; Say "server: $mode" }

# The feed's name leads to this machine, and its certificate is trusted here.
Add-Content -Path "$env:SystemRoot\System32\drivers\etc\hosts" -Value "`r`n127.0.0.1 alias-update.test"
certutil -f -addstore Root test-keys\tls\ca.crt | Out-Null
if ($LASTEXITCODE) { throw 'certificate' }
Set-Mode 'good'
$server = Start-Process node -ArgumentList 'scripts/ci-update.js', 'serve', 'new', 'test-keys/tls', "`"$work`"" -WindowStyle Hidden -PassThru
try {
Wait-For 'the server' 20 { Test-Path "$work\ready" } | Out-Null

$env:ALIAS_INSTALL_FROM = Join-Path (Get-Location) 'old'
Invoke-Expression (Get-Content -Raw install.ps1)
Wait-For 'a window of Alias' 60 { Get-Window } | Out-Null
Start-Sleep -Seconds 6
Assert-Version $Old
Close-Alias
Set-Shortcuts
node scripts/ci-update.js prepare
$before = Get-Fingerprint
Say "before: $before"

if ($Scenario -eq 'refuse') {
  Set-Mode 'forged'
  Start-Alias
  Wait-For 'the changed manifest was fetched' 240 { Get-Requests '^forged alias-update\.json 200' } | Out-Null
  Start-Sleep -Seconds 10
  if (Get-Requests '\.exe') { throw 'A setup was fetched although the manifest was changed.' }
  if (Get-ChildItem $updates -ErrorAction SilentlyContinue) { throw 'Something was kept from a changed manifest.' }
  Close-Alias
  Say 'changed manifest: refused, nothing downloaded'
  Set-Mode 'tampered'
  Start-Alias
  Wait-For 'the changed setup was fetched' 300 { Get-Requests '^tampered .*\.exe 200' } | Out-Null
  Start-Sleep -Seconds 15
  $kept = Get-ChildItem $updates -ErrorAction SilentlyContinue
  if ($kept) { throw "Kept from a changed setup: $($kept.Name)" }
  Save-Picture 'tampered'
  Close-Alias
  Start-Sleep -Seconds 20
  if (Get-Process -Name '*Alias-Setup*' -ErrorAction SilentlyContinue) { throw 'The changed setup was started.' }
  Assert-Version $Old
  Say 'changed setup: deleted, never started'
} else {
  Start-Alias
  $running = (Get-Window).Id
  if ($Scenario -eq 'quit') {
    Wait-For 'the update is ready' 300 { Test-Path "$updates\pending.json" } | Out-Null
    Start-Sleep -Milliseconds 1500
    Save-Picture 'ready'
    Get-ChildItem $updates | ForEach-Object { Say "downloaded and checked: $($_.Name) ($($_.Length) bytes)" }
    Assert-Version $Old
    Close-Alias
    Wait-Installed $New
    if (Get-Process -Name $name -ErrorAction SilentlyContinue) { throw 'Alias started by itself after it was closed.' }
    Assert-Version $New
    Start-Alias
  } else {
    # Until 0.39 the button was in a notice and called "Restart now".
    $named = "Install update $New", 'Restart now' | ForEach-Object { New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::NameProperty), $_ }
    $name1 = New-Object Windows.Automation.OrCondition $named
    $button = Wait-For 'the button that installs the update' 300 {
      $w = Get-Window
      if ($w) { [Windows.Automation.AutomationElement]::FromHandle($w.MainWindowHandle).FindFirst([Windows.Automation.TreeScope]::Descendants, $name1) }
    }
    Save-Picture 'button'
    $button.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
    Say "clicked '$($button.Current.Name)'"
    Wait-Installed $New
    Wait-For 'the new version opened by itself' 90 { $w = Get-Window; $w -and $w.Id -ne $running } | Out-Null
    Assert-Version $New
  }
  Assert-Shortcuts
  Start-Sleep -Seconds 8
  Save-Picture 'after'
  $running = @(Get-Process -Name $name -ErrorAction SilentlyContinue).Count
  if ($running -lt 3) { throw "Only $running processes: the pages do not run." }
  # The setup that restarted Alias still runs for a moment; Alias tries again after 30 seconds.
  Wait-For 'the setup file is deleted' 60 { -not (Get-ChildItem $updates -ErrorAction SilentlyContinue) } | Out-Null
  Say 'setup file deleted'
  Close-Alias
  $after = Get-Fingerprint
  Say "after:  $after"
  if ($after -ne $before) { throw 'Tabs, terms or key changed.' }
  if ($Scenario -eq 'quit') {
    # No loop: the new version asks once more and finds nothing newer.
    node scripts/ci-update.js prepare
    $asked = Get-Requests '^good alias-update\.json 200'
    $fetched = Get-Requests '\.exe'
    Start-Alias
    Wait-For 'the new version asked for updates' 240 { (Get-Requests '^good alias-update\.json 200') -gt $asked } | Out-Null
    Start-Sleep -Seconds 10
    if ((Get-Requests '\.exe') -ne $fetched -or (Get-ChildItem $updates -ErrorAction SilentlyContinue)) { throw 'The new version downloads itself again.' }
    Close-Alias
    Start-Sleep -Seconds 5
    Assert-Version $New
    Say 'the new version finds nothing newer'
  }
}
Get-Content "$work\requests.log" | Group-Object | ForEach-Object { Say "$($_.Count) x $($_.Name)" }
Say "$Scenario ok"
} finally {
  Get-Process -Name $name -ErrorAction SilentlyContinue | Stop-Process -Force
  Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
}
exit 0
