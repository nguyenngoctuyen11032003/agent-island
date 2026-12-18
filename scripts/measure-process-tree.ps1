param([string]$Repo, [int]$Warm = 20, [int]$Secs = 60, [string]$Out, [string]$Profile = "")
$ErrorActionPreference = 'Stop'
$electron = Join-Path $Repo 'node_modules\electron\dist\electron.exe'
$argsList = @(".")
if ($Profile) {
  # Hồ sơ sạch: dữ liệu và userData riêng (không đụng dữ liệu thật, không tranh khóa single-instance của bản đang chạy).
  New-Item -ItemType Directory -Force $Profile | Out-Null
  $env:AGENT_ISLAND_HOME = Join-Path $Profile "data"
  $argsList += "--user-data-dir=$(Join-Path $Profile "userdata")"
}
$t0 = Get-Date
$p = Start-Process -FilePath $electron -ArgumentList $argsList -WorkingDirectory $Repo -PassThru
function Tree($rootId) {
  $all = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name, WorkingSetSize, KernelModeTime, UserModeTime, CommandLine
  $ids = New-Object System.Collections.Generic.HashSet[int]; [void]$ids.Add($rootId)
  do { $n = $ids.Count; foreach ($x in $all) { if ($ids.Contains([int]$x.ParentProcessId)) { [void]$ids.Add([int]$x.ProcessId) } } } while ($ids.Count -ne $n)
  $all | Where-Object { $ids.Contains([int]$_.ProcessId) }
}
# thời gian từ lúc chạy đến lúc cửa sổ island hiện (MainWindowHandle không dùng được vì skipTaskbar; dùng số tiến trình renderer xuất hiện)
$ready = $null
for ($i = 0; $i -lt 200; $i++) {
  Start-Sleep -Milliseconds 100
  $t = Tree $p.Id
  if (($t | Where-Object { $_.CommandLine -match '--type=renderer' }).Count -ge 1) { $ready = ((Get-Date) - $t0).TotalSeconds; break }
}
Start-Sleep -Seconds $Warm
$samples = @()
$prev = Tree $p.Id; $prevT = Get-Date
$cpuStart = ($prev | Measure-Object -Property KernelModeTime -Sum).Sum + ($prev | Measure-Object -Property UserModeTime -Sum).Sum
$tStart = Get-Date
for ($s = 0; $s -lt ($Secs / 2); $s++) {
  Start-Sleep -Seconds 2
  $t = Tree $p.Id
  $ws = ($t | Measure-Object -Property WorkingSetSize -Sum).Sum / 1MB
  $samples += [pscustomobject]@{ ws = $ws; n = $t.Count }
}
$last = Tree $p.Id
$cpuEnd = ($last | Measure-Object -Property KernelModeTime -Sum).Sum + ($last | Measure-Object -Property UserModeTime -Sum).Sum
$wall = ((Get-Date) - $tStart).TotalSeconds
$cpuPct = (($cpuEnd - $cpuStart) / 1e7) / $wall * 100   # 100ns -> s ; % của MỘT lõi
$procs = $last | ForEach-Object {
  $type = if ($_.CommandLine -match '--type=([a-z-]+)') { $Matches[1] } elseif ($_.Name -match 'electron') { 'main' } else { $_.Name }
  [pscustomobject]@{ name = $_.Name; type = $type; mb = [math]::Round($_.WorkingSetSize / 1MB, 1); pid = $_.ProcessId; script = $(if ($_.CommandLine -match '([A-Za-z0-9._-]+\.ps1)') { $Matches[1] } else { '' }) }
}
$res = [pscustomobject]@{
  readySeconds = $ready; warmSeconds = $Warm; sampleSeconds = $Secs
  wsMeanMB = [math]::Round(($samples | Measure-Object ws -Average).Average, 1)
  wsMaxMB = [math]::Round(($samples | Measure-Object ws -Maximum).Maximum, 1)
  procCount = $last.Count
  cpuPctOfOneCore = [math]::Round($cpuPct, 2)
  procs = $procs
}
$res | ConvertTo-Json -Depth 4 | Set-Content -Encoding utf8 $Out
taskkill /PID $($p.Id) /T /F | Out-Null
Get-Content $Out
