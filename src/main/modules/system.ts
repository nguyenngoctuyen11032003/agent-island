import { cpus, freemem, totalmem } from "node:os";
import { statfsSync } from "node:fs";
import { app, powerMonitor } from "electron";
import type { MainModule, ModuleContext, ModuleHost } from "./host";
import { ctx as appCtx } from "../app/context";
import { runPs, writeScript } from "./ps";
import { isPowerSaving, isSystemPaused, onSystemPause } from "../power";
import { alertReasons, culpritText, systemPermissionNote } from "../../core/system-alert-text";
import { batteryIntervalMs, systemTickMs } from "../../core/poll-pace";

/**
 * Hiệu năng máy. CPU/RAM/ổ đĩa bằng Node thuần; pin bằng WMI (PowerShell) 5 phút/lần; tiến trình ngốn CPU chỉ truy vấn khi cần
 * (đang bung hoặc khi cảnh báo). Nhiệt độ: Windows KHÔNG đọc được ổn định nếu không có driver/quyền admin => "không khả dụng";
 * macOS dùng powerMonitor.getCurrentThermalState().
 */
const TOP = String.raw`
param([string]$Pids)
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$agent = @{}; foreach($x in $Pids.Split(',')){ if($x){ $agent[[int]$x]=1 } }
# Cha phải được tạo trước con: PID của cha đã thoát có thể bị Windows cấp lại cho tiến trình khác (vd. agent).
$par = @{}; $ct = @{}; $exe = @{}; Get-CimInstance Win32_Process | % { $par[[int]$_.ProcessId]=[int]$_.ParentProcessId; $ct[[int]$_.ProcessId]=$_.CreationDate; $exe[[int]$_.ProcessId]=$_.ExecutablePath }
$cores=[Environment]::ProcessorCount
$rows = Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | ? { $_.Name -notmatch '^(_Total|Idle)$' } | sort PercentProcessorTime -Descending | select -First 10
$out = foreach($r in $rows){ $id=[int]$r.IDProcess; $cur=$id; $g=0; $isAgent=$false
  while($cur -gt 0 -and $g -lt 15){ if($agent.ContainsKey($cur)){ $isAgent=$true; break }; $nx=$par[$cur]; if(-not $nx -or -not $ct.ContainsKey($nx) -or ($ct[$cur] -and $ct[$nx] -gt $ct[$cur])){ break }; $cur=$nx; $g++ }
  $nm=($r.Name -replace '#\d+$',''); $path=$exe[$id]; $title=''
  if(-not $path){ $c=Join-Path $env:WINDIR ("System32\" + $nm + ".exe"); if(Test-Path $c){ $path=$c } }
  if($path){ try { $title=[Diagnostics.FileVersionInfo]::GetVersionInfo($path).FileDescription } catch {} }
  if($title -match '\.exe$'){ $title='' }
  if($nm -eq 'System'){ $title='NT Kernel & System' }
  @{ name=($r.Name -replace '#\d+$',''); pid=$id; cpu=[int]($r.PercentProcessorTime); ramMb=[int]($r.WorkingSetPrivate/1MB); agent=$isAgent; path=$path; title=$title } }
@{cores=$cores; top=@($out)} | ConvertTo-Json -Compress -Depth 4
`;
const BATT = `
$b = Get-CimInstance Win32_Battery | select -First 1
if($b){ @{pct=[int]$b.EstimatedChargeRemaining; charging=($b.BatteryStatus -in 2,6,7,8,9); mins=[int]$b.EstimatedRunTime} | ConvertTo-Json -Compress } else { '{}' }
`;

export interface TopProc { name: string; pid: number; cpu: number; ramMb: number; agent: boolean; path?: string; title?: string; icon?: string; count?: number }

/** Icon thật của ứng dụng (lấy từ file .exe như Task Manager), lưu đệm theo đường dẫn. */
const iconCache = new Map<string, string>();
async function exeIcon(path?: string): Promise<string | undefined> {
  if (!path) return undefined;
  const hit = iconCache.get(path); if (hit !== undefined) return hit || undefined;
  try { const img = await app.getFileIcon(path, { size: "normal" }); const url = img.isEmpty() ? "" : img.toDataURL(); iconCache.set(path, url); return url || undefined; }
  catch { iconCache.set(path, ""); return undefined; }
}
export interface SystemState {
  cpu: number; ramUsedPct: number; ramUsedGb: number; ramTotalGb: number;
  diskFreeGb?: number; diskTotalGb?: number;
  battery?: { pct: number; charging: boolean; mins: number };
  thermal: string; top: TopProc[]; at: number;
  /** Quá tải kéo dài (đã lọc nhiễu): dùng để hiện thẻ cảnh báo, không nhấp nháy theo đỉnh tức thời. */
  hot: boolean;
}

const langNow = (): "vi" | "en" => (appCtx.settings?.language === "en" ? "en" : "vi");

/** Tab Hệ thống đang mở (renderer báo): chỉ khi đó mới truy vấn tiến trình ngốn CPU (PowerShell + WMI). */
let topWatched = false;
export function setSystemWatch(on: boolean): void { topWatched = on; }

export function createSystem(host: ModuleHost, getAgentPids: () => number[]): MainModule {
  let timer: NodeJS.Timeout | undefined;
  let battTimer: NodeJS.Timeout | undefined;
  let offPause: (() => void) | undefined;
  let offPower: (() => void) | undefined;
  let alive = false;
  let prev = cpus();
  let cpuHighSince = 0;
  let lastAlert = 0;
  const cpuHist: number[] = [];
  let state: SystemState | undefined;
  let topScript = "", battScript = "";
  let topBusy = false;
  let topAt = 0;

  const cpuNow = () => {
    const cur = cpus();
    let idle = 0, total = 0;
    cur.forEach((c, i) => {
      const p = prev[i]; if (!p) return;
      for (const k of Object.keys(c.times) as Array<keyof typeof c.times>) total += c.times[k] - p.times[k];
      idle += c.times.idle - p.times.idle;
    });
    prev = cur;
    return total > 0 ? Math.round((1 - idle / total) * 100) : 0;
  };

  async function refreshTop(): Promise<TopProc[]> {
    if (topBusy || process.platform !== "win32") return state?.top ?? [];
    topBusy = true;
    topAt = Date.now();
    try {
      const j = JSON.parse(await runPs(topScript, [getAgentPids().join(",")], 20000)) as { cores: number; top: Array<TopProc> };
      // PercentProcessorTime tính trên 1 lõi: chia cho số lõi logic để ra % toàn máy.
      const cores = Math.max(1, j.cores || cpus().length || 1);
      // Gộp các tiến trình cùng ứng dụng (như Task Manager: "Electron (5)"), lấy 4 ứng dụng nặng nhất.
      const groups = new Map<string, TopProc>();
      for (const t of j.top) {
        const k = (t.path || t.name).toLowerCase();
        const g = groups.get(k);
        if (g) { g.cpu += t.cpu; g.ramMb += t.ramMb; g.agent ||= t.agent; g.count = (g.count ?? 1) + 1; }
        else groups.set(k, { ...t, title: t.title?.trim() || undefined, count: 1 });
      }
      const top = [...groups.values()].sort((a, b) => b.cpu - a.cpu).slice(0, 4);
      return Promise.all(top.map(async (t) => ({ ...t, cpu: Math.round(t.cpu / cores), icon: await exeIcon(t.path), path: undefined })));
    } catch { return []; } finally { topBusy = false; }
  }

  return {
    id: "system",
    get requiredPermissions() { return [systemPermissionNote(langNow())]; },
    start(ctx: ModuleContext) {
      if (process.platform === "win32") { topScript = writeScript("top.ps1", TOP); battScript = writeScript("battery.ps1", BATT); }
      let battery: SystemState["battery"];
      // Một lần đọc hỏng (PowerShell quá giờ lúc máy bận, JSON rỗng) chỉ giữ số cũ, không làm dừng cả module.
      const readBattery = async () => {
        if (process.platform !== "win32") return;
        try {
          const j = JSON.parse(await runPs(battScript, [], 10000)) as { pct?: number; charging?: boolean; mins?: number };
          battery = j.pct === undefined ? undefined : { pct: j.pct, charging: !!j.charging, mins: j.mins ?? 0 };
        } catch (e) { ctx.log(`không đọc được pin: ${(e as Error).message.slice(0, 120)}`); }
      };
      // Pin (một lần chạy PowerShell): 5 phút/lần (tiết kiệm pin 15 phút), dừng khi khóa/ngủ.
      const battSchedule = () => {
        if (battTimer) clearTimeout(battTimer);
        battTimer = undefined;
        if (!alive || isSystemPaused()) return;
        battTimer = setTimeout(async () => { await readBattery(); battSchedule(); }, batteryIntervalMs(isPowerSaving()));
      };
      alive = true;
      void readBattery(); battSchedule();

      const tick = host.guard("system", async () => {
        const now = Date.now();
        const raw = cpuNow();
        cpuHist.push(raw); if (cpuHist.length > 3) cpuHist.shift();
        const cpu = Math.round(cpuHist.reduce((a, b) => a + b, 0) / cpuHist.length);
        const tm = totalmem(), fm = freemem();
        let disk: Pick<SystemState, "diskFreeGb" | "diskTotalGb"> = {};
        try { const s = statfsSync(process.platform === "win32" ? "C:\\" : "/"); disk = { diskFreeGb: +(s.bavail * s.bsize / 1e9).toFixed(0), diskTotalGb: +(s.blocks * s.bsize / 1e9).toFixed(0) }; } catch { /* bỏ qua */ }
        let thermal = "unavailable"; // mã; renderer tự dịch
        try { if (process.platform === "darwin") thermal = powerMonitor.getCurrentThermalState(); } catch { /* bỏ qua */ }
        const s = ctx.settings();
        const ramPct = Math.round((1 - fm / tm) * 100);
        state = { cpu, ramUsedPct: ramPct, ramUsedGb: +((tm - fm) / 1e9).toFixed(1), ramTotalGb: +(tm / 1e9).toFixed(1), ...disk, battery, thermal, top: topWatched && ctx.isExpanded() && now - topAt >= 5000 ? await refreshTop() : state?.top ?? [], at: now, hot: false };
        ctx.setData(state);

        // Cảnh báo (mức 4), có làm nguội: không lặp quá 1 lần / 10 phút, tắt 1 giờ được.
        if (cpu >= s.cpuThreshold) cpuHighSince ||= now; else cpuHighSince = 0;
        const snoozed = now < s.systemAlertSnoozeUntil;
        state.hot = (!!cpuHighSince && now - cpuHighSince >= 30_000) || ramPct >= s.ramThreshold || (!!battery && !battery.charging && battery.pct < 15);
        ctx.setData(state);
        const lang: "vi" | "en" = s.language === "en" ? "en" : "vi";
        const reasons = alertReasons({ cpu, cpuSustained: !!cpuHighSince && now - cpuHighSince >= 30_000, ramPct, ramThreshold: s.ramThreshold, battery, thermal }, lang);
        if (reasons.length && !snoozed && now - lastAlert > 600_000) {
          lastAlert = now;
          const top = await refreshTop();
          state = { ...state, top };
          ctx.setData(state);
          const t = top[0];
          const culprit = t ? culpritText(t, lang) : undefined;
          ctx.emit({ key: "alert", priority: 4, persistent: false, expiresAt: now + 20_000, summary: { icon: "warn", text: reasons.join(" · "), sub: culprit, tone: "danger" }, data: { reasons, top } });
          // "done": tôn trọng DND ("waiting" luôn kêu kể cả khi DND).
          ctx.chime("done");
        }
      });
      // Nhịp kiểm tra rẻ 2 s (chỉ so thời gian, không spawn) để bắt kịp lúc island bung; việc nặng chạy theo systemTickMs:
      // 2 s khi bung, ≥12 s khi thu gọn (36 s tiết kiệm pin), dừng khi khóa/ngủ.
      let lastRun = 0;
      const schedule = () => {
        if (timer) clearTimeout(timer);
        timer = undefined;
        if (!alive) return;
        const ms = systemTickMs({ expanded: ctx.isExpanded(), saving: isPowerSaving(), paused: isSystemPaused() });
        if (ms === null) return;
        timer = setTimeout(async () => {
          const due = systemTickMs({ expanded: ctx.isExpanded(), saving: isPowerSaving(), paused: isSystemPaused() });
          if (due !== null && Date.now() - lastRun >= due - 100) { lastRun = Date.now(); await tick(); }
          schedule();
        }, Math.min(ms, 2000));
      };
      offPause = onSystemPause((p) => { cpuHighSince = 0; cpuHist.length = 0; if (!p) { void tick(); void readBattery(); } schedule(); battSchedule(); });
      // Cắm/rút sạc: đọc lại ngay, không để tab Hệ thống và cảnh báo "pin yếu" dùng trạng thái sạc cũ tới 5 phút.
      const onPower = () => { void readBattery().then(() => { if (alive) tick(); }); };
      powerMonitor.on("on-ac", onPower); powerMonitor.on("on-battery", onPower);
      offPower = () => { powerMonitor.removeListener("on-ac", onPower); powerMonitor.removeListener("on-battery", onPower); };
      lastRun = Date.now(); void tick(); schedule();
    },
    stop() { alive = false; offPower?.(); offPower = undefined; offPause?.(); offPause = undefined; if (timer) clearTimeout(timer); if (battTimer) clearTimeout(battTimer); timer = battTimer = undefined; state = undefined; },
  };
}
