import { execFile } from "node:child_process";
import { writeScript as defaultWriteScript } from "../modules/ps";
import { spawnLineProcess, superviseLineProcess, type SpawnFn } from "./line-process";

/**
 * Tín hiệu hệ thống: không thao tác (idle), khóa máy, pin. Chủ yếu là GIAO DIỆN CẮM để người tích hợp dùng nguồn Electron
 * (powerMonitor.getSystemIdleTime / powerMonitor "lock-screen" "unlock-screen"); vùng này electron-free nên chỉ kèm cài đặt dự phòng
 * qua PowerShell (GetLastInputInfo trong một probe C# nhỏ thường trú; pin qua Win32_Battery).
 */

export interface Battery { percent: number; charging: boolean }

/** Số giây không thao tác; null = không đọc được. Cắm vd `{ read: () => powerMonitor.getSystemIdleTime() }`. */
export interface IdleSource { read(): number | null | Promise<number | null> }
/** Máy đang khóa. Cắm từ powerMonitor "lock-screen"/"unlock-screen". */
export interface LockSource { isLocked(): boolean }
/** Pin; null = máy không có pin / không đọc được. */
export interface BatterySource { read(): Battery | null | Promise<Battery | null> }

const clampSec = (n: unknown): number | null => (typeof n === "number" && Number.isFinite(n) && n >= 0 ? Math.floor(n) : null);

export async function readIdleSeconds(src: IdleSource | undefined): Promise<number | null> {
  if (!src) return null;
  try { return clampSec(await src.read()); } catch { return null; }
}
export function readLocked(src: LockSource | undefined): boolean {
  try { return src?.isLocked() === true; } catch { return false; }
}
export async function readBattery(src: BatterySource | undefined): Promise<Battery | null> {
  if (!src) return null;
  try {
    const b = await src.read();
    if (!b || typeof b.percent !== "number" || !Number.isFinite(b.percent)) return null;
    return { percent: Math.max(0, Math.min(100, Math.round(b.percent))), charging: b.charging === true };
  } catch { return null; }
}

// ---------------------------------------------------------------- Pin qua Win32_Battery

/** BatteryStatus: 1 xả; 2 có nguồn AC; 3 đầy; 4 thấp; 5 cực thấp; 6..9 đang sạc; 10 không rõ; 11 sạc một phần. */
const CHARGING_STATUS = new Set([2, 3, 6, 7, 8, 9, 11]);

/** Đầu ra `ConvertTo-Json -Compress` của {EstimatedChargeRemaining, BatteryStatus} (một đối tượng hoặc mảng; rỗng = không có pin). */
export function parseBatteryJson(out: string): Battery | null {
  const t = out.trim();
  if (!t) return null;
  let j: unknown;
  try { j = JSON.parse(t); } catch { return null; }
  const items = (Array.isArray(j) ? j : [j]).filter((x): x is Record<string, unknown> => !!x && typeof x === "object");
  const pcts: number[] = [];
  let charging = false;
  for (const it of items) {
    const p = it["EstimatedChargeRemaining"], s = it["BatteryStatus"];
    if (typeof p === "number" && Number.isFinite(p)) pcts.push(Math.max(0, Math.min(100, p)));
    if (typeof s === "number" && CHARGING_STATUS.has(s)) charging = true;
  }
  if (pcts.length === 0) return null;
  return { percent: Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length), charging };
}

/** Nguồn pin dự phòng: một lệnh PowerShell ngắn mỗi lần đọc (đắt: gọi thưa, ≥ 60 s/lần). */
export function powershellBatterySource(run?: (cmd: string) => Promise<string>): BatterySource {
  const exec = run ?? ((cmd: string) => new Promise<string>((res) => {
    execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", cmd], { timeout: 10_000, windowsHide: true }, (_e, out) => res(out ?? ""));
  }));
  return { read: async () => parseBatteryJson(await exec("Get-CimInstance Win32_Battery | Select-Object EstimatedChargeRemaining,BatteryStatus | ConvertTo-Json -Compress")) };
}

// ---------------------------------------------------------------- Idle qua GetLastInputInfo

const IDLE_PROBE = String.raw`
param([int]$IntervalMs = 2000)
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Threading;
public static class AiIdle {
  [StructLayout(LayoutKind.Sequential)] struct LII { public uint cbSize; public uint dwTime; }
  [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LII p);
  static volatile bool closed;
  public static void Run(int interval) {
    var t = new Thread(() => { try { while (Console.In.ReadLine() != null) {} } catch {} closed = true; }); t.IsBackground = true; t.Start();
    while (!closed) {
      var i = new LII(); i.cbSize = (uint)Marshal.SizeOf(typeof(LII));
      string line = "{\"idle\":null}";
      if (GetLastInputInfo(ref i)) { uint ms = unchecked((uint)Environment.TickCount - i.dwTime); line = "{\"idle\":" + (ms / 1000) + "}"; }
      try { Console.Out.WriteLine(line); Console.Out.Flush(); } catch { return; }
      Thread.Sleep(interval);
    }
  }
}
'@
[AiIdle]::Run($IntervalMs)
`;

/** Một dòng của probe idle → giây (null = không đọc được; undefined = dòng hỏng). */
export function parseIdleLine(line: string): number | null | undefined {
  let j: unknown;
  try { j = JSON.parse(line); } catch { return undefined; }
  if (!j || typeof j !== "object" || !("idle" in j)) return undefined;
  return clampSec((j as { idle: unknown }).idle);
}

export interface ProbeIdleSource extends IdleSource { start(): void; stop(): void }
export interface ProbeIdleOptions {
  intervalMs?: number;
  /** Ghi script (tiêm để test). */
  writeScript?: (name: string, body: string) => string;
  spawnFn?: SpawnFn;
  /** Lấy mẫu cũ hơn ngần này ms thì coi như không đọc được (mặc định 3 × chu kỳ + 2 s). */
  staleMs?: number;
  now?: () => number;
  backoff?: { initialMs: number; maxMs: number };
}
/** IdleSource dự phòng không cần Electron: một tiến trình PowerShell thường trú, mỗi 2 s một dòng. start()/stop() quản vòng đời. */
export function createProbeIdleSource(o: ProbeIdleOptions = {}): ProbeIdleSource {
  const interval = Math.max(500, Math.min(30_000, Math.trunc(o.intervalMs ?? 2000)));
  const stale = o.staleMs ?? interval * 3 + 2000;
  const now = o.now ?? Date.now;
  let last: { v: number | null; at: number } | undefined;
  const sup = superviseLineProcess({
    backoff: o.backoff,
    start: (onLine, onExit) => {
      const script = (o.writeScript ?? defaultWriteScript)("profile-idle.ps1", IDLE_PROBE);
      return spawnLineProcess("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, "-IntervalMs", String(interval)], onLine, onExit, o.spawnFn);
    },
    onLine: (l) => { const v = parseIdleLine(l); if (v !== undefined) last = { v, at: now() }; },
    onDead: () => { last = undefined; },
  });
  return {
    start: () => sup.start(),
    stop: () => { sup.stop(); last = undefined; },
    read: () => (last && now() - last.at <= stale ? last.v : null),
  };
}
