# Used by .github/workflows/install.yml on a clean Windows: the install command
# as a user runs it, then once more over the installation, then the removal.
# Without ALIAS_INSTALL_FROM everything comes from the published release.
$ErrorActionPreference = 'Stop'
$command = if ($env:ALIAS_INSTALL_FROM) { Get-Content -Raw install.ps1 } else { Invoke-RestMethod 'https://raw.githubusercontent.com/FlorianBottermann-Noga/Alias/main/install.ps1' }
$name = 'Alias'

function Get-Installed($hive = 'HKCU') {
  Get-ItemProperty "${hive}:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*" -ErrorAction SilentlyContinue |
    Where-Object { $_.PSObject.Properties['DisplayName'] -and $_.DisplayName -like "$name*" }
}
function Wait-Window {
  foreach ($i in 1..60) {
    $window = Get-Process -Name $name -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 }
    if ($window) { return $window | Select-Object -First 1 }
    Start-Sleep -Seconds 1
  }
  throw 'No window of Alias after 60 seconds.'
}

foreach ($round in 'first installation', 'installed again') {
  Invoke-Expression $command
  $window = Wait-Window
  Start-Sleep -Seconds 8
  if ($window.HasExited) { throw 'Alias quit by itself.' }
  $running = @(Get-Process -Name $name).Count
  if ($running -lt 3) { throw "Only $running processes: the pages do not run." }
  $entry = @(Get-Installed)
  if ($entry.Count -ne 1) { throw "$($entry.Count) entries among the installed apps." }
  if ($entry[0].DisplayName -ne "$name $($entry[0].DisplayVersion)") { throw "Among the installed apps it is called '$($entry[0].DisplayName)'." }
  "${round}: '$($window.MainWindowTitle)', $running processes, $($entry[0].DisplayName), $($entry[0].DisplayIcon)"
  if ($round -eq 'first installation') {
    Add-Type -AssemblyName System.Windows.Forms, System.Drawing
    $area = [Windows.Forms.Screen]::PrimaryScreen.Bounds
    $picture = New-Object Drawing.Bitmap $area.Width, $area.Height
    [Drawing.Graphics]::FromImage($picture).CopyFromScreen($area.Location, [Drawing.Point]::Empty, $area.Size)
    $picture.Save((Join-Path (Get-Location) 'started.png'))
    # Installing over a running Alias must be refused, not done.
    $said = Invoke-Expression $command 6>&1 | Out-String
    if ($said -notmatch 'Alias is open|noch offen') { throw "Running Alias not noticed: $said" }
  }
  Get-Process -Name $name | Stop-Process -Force
  Start-Sleep -Seconds 3
}

$exe = ((Get-Installed).DisplayIcon -replace ',\d+$', '').Trim('"')
if (-not $env:ALIAS_INSTALL_FROM) {
  node scripts/ci-asks.js accept $exe
  if ($LASTEXITCODE) { throw 'The settings could not be prepared.' }
  Start-Process -FilePath $exe
  Wait-Window | Out-Null
  node scripts/ci-asks.js wait
  if ($LASTEXITCODE) { throw 'Alias did not ask for updates.' }
  Get-Process -Name $name | Stop-Process -Force
  Start-Sleep -Seconds 3
}
function Remove-Alias($exe, $scope) {
  $uninstaller = Get-ChildItem (Split-Path $exe) -Filter 'Uninstall*.exe' | Select-Object -First 1
  Start-Process -FilePath $uninstaller.FullName -ArgumentList '/S', $scope -Wait
  foreach ($i in 1..30) { if (-not (Test-Path $exe)) { break }; Start-Sleep -Seconds 1 }
  if ((Test-Path $exe) -or (Get-Installed) -or (Get-Installed 'HKLM')) { throw 'Alias is still installed.' }
  'removed again'
}
Remove-Alias $exe '/currentuser'

# Installed for all users with the setup: the command updates that copy and
# puts no second one beside it.
if ($env:ALIAS_INSTALL_FROM) {
  $setup = Get-ChildItem $env:ALIAS_INSTALL_FROM -Filter 'Alias-Setup-*.exe' | Select-Object -First 1
  Start-Process -FilePath $setup.FullName -ArgumentList '/S', '/allusers' -Wait
  $before = @(Get-Installed 'HKLM')
  if ($before.Count -ne 1) { throw 'The setup did not install for all users.' }
  $exe = ($before[0].DisplayIcon -replace ',\d+$', '').Trim('"')
  $written = (Get-Item $exe).CreationTimeUtc
  Start-Sleep -Seconds 2
  Invoke-Expression $command
  Wait-Window | Out-Null
  Get-Process -Name $name | Stop-Process -Force
  Start-Sleep -Seconds 3
  if (@(Get-Installed 'HKLM').Count -ne 1 -or (Get-Installed)) { throw 'A second copy was installed beside the one for all users.' }
  if ((Get-Item $exe).CreationTimeUtc -eq $written) { throw 'The copy for all users was not updated.' }
  "for all users: $exe"
  Remove-Alias $exe '/allusers'
}
