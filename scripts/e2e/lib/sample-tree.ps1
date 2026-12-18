# Lấy MỘT mẫu số đo của cây tiến trình có gốc là -RootPid (dùng cho scripts/soak.mjs). In JSON một dòng ra stdout.
# Mỗi tiến trình: bộ nhớ (WorkingSet, PrivateBytes = commit, WorkingSetPrivate = RAM riêng), số handle, thời gian CPU (đơn vị 100 ns).
# Chỉ ĐỌC; không đụng tiến trình nào. Cùng cách duyệt cây như scripts/measure-process-tree.ps1.
param([Parameter(Mandatory = $true)][int]$RootPid)
$ErrorActionPreference = 'Stop'
$all = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name, WorkingSetSize, PrivatePageCount, HandleCount, KernelModeTime, UserModeTime, CommandLine
$ids = New-Object System.Collections.Generic.HashSet[int]; [void]$ids.Add($RootPid)
do { $n = $ids.Count; foreach ($x in $all) { if ($ids.Contains([int]$x.ParentProcessId)) { [void]$ids.Add([int]$x.ProcessId) } } } while ($ids.Count -ne $n)
$tree = $all | Where-Object { $ids.Contains([int]$_.ProcessId) }
# RAM riêng (private working set) theo bộ đếm hiệu năng thô; thiếu thì để 0 (tiến trình vừa chết/chưa có bộ đếm).
$priv = @{}
try {
  $flt = ($tree | ForEach-Object { "IDProcess=$($_.ProcessId)" }) -join ' OR '
  if ($flt) { Get-CimInstance Win32_PerfRawData_PerfProc_Process -Filter $flt | ForEach-Object { $priv[[int]$_.IDProcess] = [double]$_.WorkingSetPrivate } }
} catch { }
$procs = @($tree | ForEach-Object {
  $cl = if ($_.CommandLine) { $_.CommandLine } else { '' }
  $type = if ($cl -match '--type=([a-z-]+)') { $Matches[1] } elseif ($_.Name -match 'electron|Agent Island') { 'main' } else { $_.Name }
  [pscustomobject]@{
    pid = [int]$_.ProcessId; ppid = [int]$_.ParentProcessId; name = $_.Name; type = $type
    ws = [double]$_.WorkingSetSize; priv = [double]$_.PrivatePageCount; wsPriv = [double]($priv[[int]$_.ProcessId])
    handles = [int]$_.HandleCount; cpu = [double]($_.KernelModeTime + $_.UserModeTime)
  }
})
[pscustomobject]@{ t = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); procs = $procs } | ConvertTo-Json -Depth 4 -Compress
