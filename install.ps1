# Installs or updates Alias on Windows, for the current user
# and without administrator rights:
#
#   irm https://raw.githubusercontent.com/FlorianBottermann-Noga/Alias/main/install.ps1 | iex
#
# It fetches the setup of the latest release from GitHub, compares its SHA-256
# checksum with the published one, runs it silently and starts Alias.
# ALIAS_INSTALL_FROM names a folder with the files of a release instead.
# ASCII only: Windows PowerShell 5 reads files without a BOM as ANSI.

& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue' # the progress bar slows Windows PowerShell 5 down a lot
  $releases = 'https://github.com/FlorianBottermann-Noga/Alias/releases'
  $german = (Get-UICulture).TwoLetterISOLanguageName -eq 'de'
  function Select-Text($en, $de) { if ($german) { $de } else { $en } }
  # The entry among the installed apps: of this user, or of all users of the PC.
  # Until 0.37 the app and its setup were called "SlowAutomatics Alias".
  function Get-Alias($hive) {
    $list = [Microsoft.Win32.RegistryKey]::OpenBaseKey($hive, 'Registry64').OpenSubKey('Software\Microsoft\Windows\CurrentVersion\Uninstall')
    if (-not $list) { return }
    foreach ($key in $list.GetSubKeyNames()) {
      try { $app = $list.OpenSubKey($key) } catch { continue }
      if ($app -and "$($app.GetValue('DisplayName'))" -match '^(SlowAutomatics )?Alias \d+\.\d+\.\d+$') {
        return [pscustomobject]@{ Version = "$($app.GetValue('DisplayVersion'))"; Icon = "$($app.GetValue('DisplayIcon'))" }
      }
    }
  }

  $temp = Join-Path ([IO.Path]::GetTempPath()) ('alias-' + [Guid]::NewGuid().ToString('N'))
  try {
    if (-not [Environment]::Is64BitOperatingSystem) {
      throw (Select-Text 'Alias needs a 64-bit Windows.' 'Alias braucht ein Windows mit 64 Bit.')
    }
    # An Alias.exe counts only at the path of this Alias: other programs have one too.
    $programs = @('CurrentUser', 'LocalMachine' | ForEach-Object { Get-Alias $_ } | ForEach-Object { ($_.Icon -replace ',\d+$', '').Trim('"') })
    if (Get-Process -Name 'Alias', 'SlowAutomatics Alias' -ErrorAction SilentlyContinue | Where-Object { $_.Name -ne 'Alias' -or $programs -contains $_.Path }) {
      throw (Select-Text 'Alias is open. Quit it, then run the command again.' 'Alias ist noch offen. Beende Alias und starte den Befehl dann noch einmal.')
    }
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor 3072 # TLS 1.2
    New-Item -ItemType Directory -Path $temp | Out-Null

    function Get-ReleaseFile($path, $name) {
      $target = Join-Path $temp $name
      if ($env:ALIAS_INSTALL_FROM) { Copy-Item -LiteralPath (Join-Path $env:ALIAS_INSTALL_FROM $name) -Destination $target }
      else { Invoke-WebRequest -UseBasicParsing -Uri "$releases/$path/$name" -OutFile $target }
      $target
    }

    # The list of checksums also says which version is the latest.
    $sums = Get-Content -LiteralPath (Get-ReleaseFile 'latest/download' 'SHA256SUMS.txt')
    $entry = $sums | Where-Object { $_ -match '^([0-9a-f]{64})  ((?:SlowAutomatics-)?Alias-Setup-(\d+\.\d+\.\d+)\.exe)$' } | Select-Object -First 1
    if (-not $entry -or $entry -notmatch '^([0-9a-f]{64})  ((?:SlowAutomatics-)?Alias-Setup-(\d+\.\d+\.\d+)\.exe)$') {
      throw (Select-Text 'The latest release has no setup for Windows.' 'Die neueste Version hat kein Windows-Setup.')
    }
    $hash, $name, $version = $Matches[1], $Matches[2], $Matches[3]

    Write-Host (Select-Text "Downloading Alias $version. This can take a few minutes ..." "Alias $version wird geladen. Das kann ein paar Minuten dauern ...")
    $setup = Get-ReleaseFile "download/v$version" $name
    if ((Get-FileHash -LiteralPath $setup -Algorithm SHA256).Hash -ne $hash) {
      throw (Select-Text 'The checksum of the download is wrong. Nothing was installed.' 'Die Checksumme des Downloads stimmt nicht. Es wurde nichts installiert.')
    }

    Write-Host (Select-Text 'The checksum is right. Installing ...' 'Die Checksumme stimmt. Alias wird installiert ...')
    # Installed for all users before: that copy is updated, not a second one
    # put beside it. The setup asks for the administrator rights itself.
    $hive, $arguments = 'CurrentUser', @('/S', '/currentuser')
    if (-not (Get-Alias 'CurrentUser') -and (Get-Alias 'LocalMachine')) {
      $hive, $arguments = 'LocalMachine', @('/S')
      Write-Host (Select-Text 'Alias is installed for all users of this PC. Windows may ask for your permission.' 'Alias ist auf diesem PC in allen Benutzerkonten installiert. Windows fragt vielleicht nach deiner Erlaubnis.')
    }
    $run = Start-Process -FilePath $setup -ArgumentList $arguments -Wait -PassThru
    $installed = Get-Alias $hive
    $exe = if ($installed) { ($installed.Icon -replace ',\d+$', '').Trim('"') }
    if ($run.ExitCode -ne 0 -or -not $exe -or $installed.Version -ne $version -or -not (Test-Path -LiteralPath $exe)) {
      throw (Select-Text "The setup did not finish (code $($run.ExitCode))." "Das Setup wurde nicht fertig (Code $($run.ExitCode)).")
    }

    Start-Process -FilePath $exe
    Write-Host (Select-Text 'Done. Alias is starting. You also find it in the Start menu.' 'Fertig. Alias startet jetzt. Du findest es auch unter Start.') -ForegroundColor Green
  } catch {
    Write-Host $_.Exception.Message -ForegroundColor Red # no "exit": it would close the user's window
  } finally {
    if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction SilentlyContinue }
  }
}
