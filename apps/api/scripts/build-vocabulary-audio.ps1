$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$projectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\..'))
$contentPath = Join-Path $projectRoot 'apps\api\src\seed\data\openVocabDecks.json'
$audioFolder = [System.IO.Path]::GetFullPath((Join-Path $projectRoot 'apps\web\public\audio\vocabulary'))
if (-not $audioFolder.StartsWith($projectRoot + '\', [System.StringComparison]::OrdinalIgnoreCase)) { throw 'Audio output must remain in the project.' }
$library = Get-Content -LiteralPath $contentPath -Raw -Encoding UTF8 | ConvertFrom-Json
New-Item -ItemType Directory -Path $audioFolder -Force | Out-Null
$synthesizer = New-Object System.Speech.Synthesis.SpeechSynthesizer
$synthesizer.SelectVoice('Microsoft Zira Desktop')
$fallbackWords = @()
try {
  foreach ($card in $library.cards) {
    if ($card.term -notmatch '^[a-z-]+$') { throw ('Invalid audio filename: ' + $card.term) }
    $outputPath = Join-Path $audioFolder ($card.term + '.wav')
    $synthesizer.SetOutputToWaveFile($outputPath)
    $term = [System.Security.SecurityElement]::Escape($card.term)
    $phonemes = [System.Security.SecurityElement]::Escape(($card.ipa.Trim('/') -replace '\.', ''))
    try {
      $ssml = '<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="en-US"><phoneme alphabet="ipa" ph="' + $phonemes + '">' + $term + '</phoneme></speak>'
      $synthesizer.SpeakSsml($ssml)
    } catch {
      $fallbackWords += $card.term
      $synthesizer.SetOutputToNull()
      $synthesizer.SetOutputToWaveFile($outputPath)
      $synthesizer.Speak($card.term)
    }
    $synthesizer.SetOutputToNull()
    if ((Get-Item -LiteralPath $outputPath).Length -le 44) { throw ('Empty vocabulary audio: ' + $card.term) }
    $card | Add-Member -NotePropertyName audioUrl -NotePropertyValue ('/audio/vocabulary/' + $card.term + '.wav') -Force
  }
  $utf8 = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($contentPath, (($library | ConvertTo-Json -Depth 20) + [Environment]::NewLine), $utf8)
} finally { $synthesizer.Dispose() }
Write-Output ('Generated ' + $library.cards.Count + ' vocabulary recordings. Plain-text fallback: ' + ($fallbackWords -join ', '))
