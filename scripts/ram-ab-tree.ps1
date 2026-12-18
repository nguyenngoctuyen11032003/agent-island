# Một mẫu cây tiến trình gốc -RootPid cho scripts/ram-ab.mjs: bộ nhớ (commit, working set, working set riêng) + tên script/loại. Chỉ ĐỌC.
param([Parameter(Mandatory = $true)][int]$RootPid)
$ErrorActionPreference = 'Stop'
$all = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name, WorkingSetSize, PrivatePageCount, CommandLine
$ids = New-Object System.Collections.Generic.HashSet[int]; [void]$ids.Add($RootPid)
do { $n = $ids.Count; foreach ($x in $all) { if ($ids.Contains([int]$x.ParentProcessId)) { [void]$ids.Add([int]$x.ProcessId) } } } while ($ids.Count -ne $n)
$tree = $all | Where-Object { $ids.Contains([int]$_.ProcessId) }
$priv = @{}
try {
  $flt = ($tree | ForEach-Object { "IDProcess=$($_.ProcessId)" }) -join ' OR '
  if ($flt) { Get-CimInstance Win32_PerfRawData_PerfProc_Process -Filter $flt | ForEach-Object { $priv[[int]$_.IDProcess] = [double]$_.WorkingSetPrivate } }
} catch { }
$procs = @($tree | ForEach-Object {
  $cl = if ($_.CommandLine) { $_.CommandLine } else { '' }
  $type = if ($cl -match '--type=([a-z-]+)') { $Matches[1] } elseif ($_.Name -match 'electron|Agent Island') { 'main' } else { $_.Name }
  $script = if ($cl -match '([A-Za-z0-9._-]+\.ps1)') { $Matches[1] } elseif ($_.Name -match 'powershell|pwsh') { 'inline' } else { '' }
  [pscustomobject]@{ pid = [int]$_.ProcessId; name = $_.Name; type = $type; script = $script; ws = [double]$_.WorkingSetSize; priv = [double]$_.PrivatePageCount; wsPriv = [double]($priv[[int]$_.ProcessId]) }
})
[pscustomobject]@{ procs = $procs } | ConvertTo-Json -Depth 4 -Compress
