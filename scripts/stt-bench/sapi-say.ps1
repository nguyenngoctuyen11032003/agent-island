# Tổng hợp giọng Anh bằng Windows SAPI (System.Speech, có sẵn trong Windows — không tải gì). Nhận tệp JSON: [{ "file": "...", "text": "...", "voice": "Microsoft David Desktop", "rate": 0 }]
param([Parameter(Mandatory = $true)][string]$Jobs)
Add-Type -AssemblyName System.Speech
$list = Get-Content -Raw -Encoding UTF8 $Jobs | ConvertFrom-Json
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
foreach ($j in $list) {
  $s.SelectVoice($j.voice)
  $s.Rate = [int]$j.rate
  $s.SetOutputToWaveFile($j.file, $fmt)
  $s.Speak($j.text)
  $s.SetOutputToNull()
}
$s.Dispose()
