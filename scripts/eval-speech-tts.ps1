# Speaks made-up test sentences with the voices that come with Windows, for
# npm run eval:speech (scripts/eval-speech.js). Reads a JSON list of
# { voice, kind, text, file } and writes one WAV per entry; with -List it
# only prints the installed voices as JSON. Nothing leaves the PC.
#   kind "onecore": Windows.Media.SpeechSynthesis (Microsoft Katja, Stefan, …)
#   kind "sapi":    System.Speech (Microsoft Hedda Desktop, Zira Desktop, …)
param([string]$Jobs = '', [switch]$List)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[void][Windows.Media.SpeechSynthesis.SpeechSynthesizer, Windows.Media.SpeechSynthesis, ContentType = WindowsRuntime]
[void][Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType = WindowsRuntime]

$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
} | Select-Object -First 1

function Wait-Async($operation, [Type]$type) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($operation))
  [void]$task.Wait(-1)
  return $task.Result
}

if ($List) {
  $voices = @()
  foreach ($v in [Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices) {
    $voices += [pscustomobject]@{ kind = 'onecore'; name = $v.DisplayName; language = $v.Language }
  }
  $sapi = New-Object System.Speech.Synthesis.SpeechSynthesizer
  foreach ($v in $sapi.GetInstalledVoices()) {
    if ($v.Enabled) { $voices += [pscustomobject]@{ kind = 'sapi'; name = $v.VoiceInfo.Name; language = $v.VoiceInfo.Culture.Name } }
  }
  $sapi.Dispose()
  ConvertTo-Json -InputObject @($voices) -Compress
  return
}

$entries = Get-Content -Raw -Encoding UTF8 -Path $Jobs | ConvertFrom-Json
$onecore = New-Object Windows.Media.SpeechSynthesis.SpeechSynthesizer
$sapi = New-Object System.Speech.Synthesis.SpeechSynthesizer
foreach ($job in $entries) {
  if ($job.kind -eq 'onecore') {
    $onecore.Voice = [Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices | Where-Object { $_.DisplayName -eq $job.voice } | Select-Object -First 1
    $stream = Wait-Async ($onecore.SynthesizeTextToStreamAsync($job.text)) ([Windows.Media.SpeechSynthesis.SpeechSynthesisStream])
    $reader = New-Object Windows.Storage.Streams.DataReader($stream.GetInputStreamAt(0))
    $size = [uint32]$stream.Size
    [void](Wait-Async ($reader.LoadAsync($size)) ([uint32]))
    $bytes = New-Object byte[] $size
    $reader.ReadBytes($bytes)
    [IO.File]::WriteAllBytes($job.file, $bytes)
    $reader.Dispose()
    $stream.Dispose()
  } else {
    $sapi.SelectVoice($job.voice)
    $sapi.SetOutputToWaveFile($job.file)
    $sapi.Speak($job.text)
    $sapi.SetOutputToNull()
  }
}
$sapi.Dispose()
'ok'
