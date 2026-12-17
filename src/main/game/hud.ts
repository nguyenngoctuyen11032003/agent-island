import { execFile } from "node:child_process";
import * as nodeOs from "node:os";
import type { GameHudData } from "../../core/ent-types";
import { spawnLineProcess, superviseLineProcess } from "../profiles/line-process";

/**
 * HUD hiệu năng NHẸ cho chế độ Game (M5). Electron-free. Chạy THEO YÊU CẦU: start() khi island bung, stop() khi thu lại;
 * dừng = không timer, không tiến trình con, không tốn gì.
 *
 * Nguyên tắc cứng: chỉ API công khai của Windows (bộ đếm hiệu năng qua `typeperf`, `nvidia-smi` của hãng, os của Node).
 * Không chèn DLL, không hook, không đọc bộ nhớ game, không ETW vào tiến trình game.
 *
 * Nguồn (mỗi trường chỉ có khi đọc được; không bịa số):
 *  - cpu, ramPct   : module `os` (zero tiến trình con), nguồn "os".
 *  - gpu, gpuTemp, vramPct : `nvidia-smi -lms` thường trú nếu có trong PATH (nguồn "nvidia-smi").
 *  - gpu (không NVIDIA): bộ đếm "GPU Engine\Utilization Percentage" qua typeperf (nguồn "perf-counter"),
 *    tính như Trình quản lý tác vụ: cộng theo từng engine rồi lấy engine cao nhất.
 *  - cpuTemp       : bộ đếm "Thermal Zone Information\High Precision Temperature" (nguồn "perf-counter"); vùng nhiệt ACPI,
 *    không phải lúc nào cũng là lõi CPU. Máy không có bộ đếm này thì bỏ trường.
 *  - fps           : LUÔN thiếu (cần ETW kiểu PresentMon), xem NOTES/ent-game.md.
 */

// ---------------------------------------------------------------- Phân tích đầu ra (thuần, test được)

/** Tách một dòng CSV có ngoặc kép (định dạng "PDH-CSV 4.0" của typeperf). */
export function parseCsvLine(line: string): string[] {
  // Đường nhanh: mọi trường đều có ngoặc kép, không có ngoặc kép lồng hay `","` bên trong (dòng GPU Engine dài hàng trăm cột, 2 s/lần).
  if (line.length >= 2 && line.charCodeAt(0) === 34 && line.charCodeAt(line.length - 1) === 34 && !line.includes('""')) {
    const inner = line.slice(1, -1);
    if (!inner.includes('"') || inner.split('","').join("").indexOf('"') < 0) return inner.split('","');
  }
  const out: string[] = [];
  let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (q) {
      if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; }
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") { out.push(cur); cur = ""; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

export type CounterColumn =
  | { kind: "time" }
  | { kind: "gpuEngine"; engine: string }
  | { kind: "thermal" }
  | { kind: "other" };

/** Tên đường dẫn bộ đếm cần hỏi typeperf. */
export const COUNTER_GPU_ENGINE = "\\GPU Engine(*)\\Utilization Percentage";
export const COUNTER_THERMAL = "\\Thermal Zone Information(*)\\High Precision Temperature";

/** Dòng tiêu đề của typeperf ("(PDH-CSV 4.0)",...); undefined = không phải tiêu đề. */
export function parseTypeperfHeader(line: string): CounterColumn[] | undefined {
  if (!/^"\(PDH-CSV/i.test(line.trim())) return undefined;
  const cols = parseCsvLine(line.trim());
  return cols.map((name, i): CounterColumn => {
    if (i === 0) return { kind: "time" };
    let m = /\\GPU Engine\((.*)\)\\Utilization Percentage$/i.exec(name);
    if (m) {
      // pid_1234_luid_0x00000000_0x000164DA_phys_0_eng_0_engtype_3D → khóa engine "luid|phys|eng" (gộp mọi tiến trình).
      const e = /luid_(0x[0-9a-f]+_0x[0-9a-f]+)_phys_(\d+)_eng_(\d+)/i.exec(m[1] ?? "");
      if (e) return { kind: "gpuEngine", engine: `${e[1]}|${e[2]}|${e[3]}` };
      return { kind: "other" };
    }
    m = /\\Thermal Zone Information\(.*\)\\High Precision Temperature$/i.exec(name);
    if (m) return { kind: "thermal" };
    return { kind: "other" };
  });
}

export interface CounterReading { gpu?: number; cpuTemp?: number }
const num = (s: string | undefined): number | undefined => {
  if (s === undefined) return undefined;
  const t = s.trim();
  if (!t) return undefined;
  const v = Number(t);
  return Number.isFinite(v) ? v : undefined;
};
const clampPct = (v: number): number => Math.max(0, Math.min(100, v));

/** Kelvin×10 → °C; chỉ nhận khoảng hợp lý (loại giá trị giả 0/65535). */
export function thermalToCelsius(tenthsKelvin: number): number | undefined {
  const c = tenthsKelvin / 10 - 273.15;
  return c >= 10 && c <= 125 ? Math.round(c) : undefined;
}

/** Một dòng dữ liệu của typeperf theo tiêu đề đã biết. undefined = không phải dòng dữ liệu. */
export function parseTypeperfRow(cols: CounterColumn[], line: string): CounterReading | undefined {
  const f = parseCsvLine(line.trim());
  if (f.length !== cols.length || !/^\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}/.test(f[0] ?? "")) return undefined;
  const engines = new Map<string, number>();
  let hasEngine = false;
  let temp: number | undefined;
  for (let i = 1; i < cols.length; i++) {
    const c = cols[i]!;
    const v = num(f[i]);
    if (v === undefined) continue;
    if (c.kind === "gpuEngine") { hasEngine = true; engines.set(c.engine, (engines.get(c.engine) ?? 0) + v); }
    else if (c.kind === "thermal") {
      const t = thermalToCelsius(v);
      if (t !== undefined && (temp === undefined || t > temp)) temp = t;
    }
  }
  const r: CounterReading = {};
  if (hasEngine) r.gpu = Math.round(clampPct(Math.max(0, ...engines.values())));
  if (temp !== undefined) r.cpuTemp = temp;
  return r;
}

export interface NvidiaReading { index: number; gpu?: number; gpuTemp?: number; vramPct?: number }
/** `--query-gpu=index,utilization.gpu,temperature.gpu,memory.used,memory.total --format=csv,noheader,nounits`. */
export function parseNvidiaSmiLine(line: string): NvidiaReading | undefined {
  const f = line.split(",").map((s) => s.trim());
  if (f.length < 5) return undefined;
  const idx = num(f[0]);
  if (idx === undefined || !Number.isInteger(idx) || idx < 0) return undefined;
  const r: NvidiaReading = { index: idx };
  const gpu = num(f[1]), temp = num(f[2]), used = num(f[3]), total = num(f[4]);
  if (gpu !== undefined) r.gpu = Math.round(clampPct(gpu));
  if (temp !== undefined && temp > 0 && temp < 150) r.gpuTemp = Math.round(temp);
  if (used !== undefined && total !== undefined && total > 0 && used >= 0) r.vramPct = Math.round(clampPct((used / total) * 100));
  return r;
}

// ---------------------------------------------------------------- Bộ lấy mẫu

export interface CpuTimes { user: number; nice: number; sys: number; idle: number; irq: number }
export interface HudOs {
  cpus(): { times: CpuTimes }[];
  totalmem(): number;
  freemem(): number;
}
export type LineRunner = (file: string, args: string[], onLine: (line: string) => void, onExit: (err: Error) => void) => () => void;

export interface HudOptions {
  /** Chu kỳ lấy mẫu, mặc định 2000 ms (tối thiểu 1000). */
  intervalMs?: number;
  now?: () => number;
  os?: HudOs;
  /** Chạy tiến trình thường trú, trả hàm dừng. Tiêm runner giả để test. */
  runLines?: LineRunner;
  /** Có nvidia-smi dùng được không (chỉ hỏi một lần mỗi phiên chạy). */
  detectNvidia?: () => Promise<boolean>;
  onUpdate?: (d: GameHudData) => void;
  /** typeperf không chạy được liên tiếp bấy nhiêu lần mà chưa có dòng dữ liệu nào thì thôi (mặc định 3). */
  maxCounterFailures?: number;
  /** GPU Engine chỉ liệt kê tiến trình lúc typeperf khởi động: khởi động lại định kỳ để thấy game mới mở. Mặc định 45 s; 0 = tắt. */
  engineRefreshMs?: number;
  backoff?: { initialMs: number; maxMs: number };
}
export interface HudSampler {
  start(): void;
  stop(): void;
  running(): boolean;
  /** Mẫu mới nhất (đã bỏ trường quá cũ); undefined khi chưa có hoặc đã dừng. */
  read(): GameHudData | undefined;
}

const defaultRun: LineRunner = (file, args, onLine, onExit) => spawnLineProcess(file, args, onLine, onExit);
export const detectNvidiaSmi = (): Promise<boolean> => new Promise((res) => {
  try {
    execFile("nvidia-smi", ["--query-gpu=name", "--format=csv,noheader"], { timeout: 5000, windowsHide: true }, (e, out) => res(!e && String(out).trim().length > 0));
  } catch { res(false); }
});

export function createHudSampler(o: HudOptions = {}): HudSampler {
  const interval = Math.max(1000, Math.trunc(o.intervalMs ?? 2000));
  const now = o.now ?? Date.now;
  const os: HudOs = o.os ?? nodeOs;
  const run = o.runLines ?? defaultRun;
  const detect = o.detectNvidia ?? detectNvidiaSmi;
  // typeperf trả dòng dữ liệu muộn một chu kỳ (dòng chỉ kết thúc khi mẫu kế tiếp tới), nên cho hạn rộng.
  const staleMs = interval * 3 + 2000;
  const maxFail = o.maxCounterFailures ?? 3;
  const refreshMs = o.engineRefreshMs ?? 45_000;

  let on = false;
  let token = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  let refreshTimer: ReturnType<typeof setInterval> | undefined;
  let nvidiaKnown: boolean | undefined;
  let prevCpu: { idle: number; total: number } | undefined;
  let last: GameHudData | undefined;
  let nv = new Map<number, NvidiaReading & { at: number }>();
  let ctr: { gpu?: number; cpuTemp?: number; at: number } | undefined;
  let stops: (() => void)[] = [];

  const cpuNow = (): { idle: number; total: number } => {
    let idle = 0, total = 0;
    for (const c of os.cpus()) { const t = c.times; idle += t.idle; total += t.user + t.nice + t.sys + t.idle + t.irq; }
    return { idle, total };
  };

  const assemble = (): GameHudData => {
    const t = now();
    const d: GameHudData = { sources: {}, at: t };
    const put = (k: Exclude<keyof GameHudData, "sources" | "at">, v: number | undefined, src: string) => { if (v !== undefined) { d[k] = v; d.sources[k] = src; } };
    // cpu & ram: os
    const cur = cpuNow();
    if (prevCpu) {
      const dt = cur.total - prevCpu.total, di = cur.idle - prevCpu.idle;
      if (dt > 0) put("cpu", Math.round(clampPct((1 - di / dt) * 100)), "os");
    }
    prevCpu = cur;
    const tm = os.totalmem();
    if (tm > 0) put("ramPct", Math.round(clampPct(((tm - os.freemem()) / tm) * 100)), "os");
    // nvidia-smi: nhiều GPU → lấy tải/nhiệt cao nhất, VRAM theo GPU tải cao nhất
    const fresh = [...nv.values()].filter((r) => t - r.at <= staleMs);
    if (fresh.length) {
      const busiest = fresh.reduce((a, b) => ((b.gpu ?? -1) > (a.gpu ?? -1) ? b : a));
      put("gpu", busiest.gpu, "nvidia-smi");
      const temps = fresh.map((r) => r.gpuTemp).filter((x): x is number => x !== undefined);
      if (temps.length) put("gpuTemp", Math.max(...temps), "nvidia-smi");
      put("vramPct", busiest.vramPct, "nvidia-smi");
    }
    if (ctr && t - ctr.at <= staleMs) {
      if (d.gpu === undefined) put("gpu", ctr.gpu, "perf-counter");
      put("cpuTemp", ctr.cpuTemp, "perf-counter");
    }
    return d;
  };

  const tick = () => {
    if (!on) return;
    const d = assemble();
    last = d;
    try { o.onUpdate?.(d); } catch { /* người nghe hỏng không làm sập vòng lấy mẫu */ }
  };

  const startNvidia = () => {
    const sup = superviseLineProcess({
      backoff: o.backoff,
      start: (onLine, onExit) => run("nvidia-smi", ["--query-gpu=index,utilization.gpu,temperature.gpu,memory.used,memory.total", "--format=csv,noheader,nounits", "-lms", String(interval)], onLine, onExit),
      onLine: (l) => { const r = parseNvidiaSmiLine(l); if (r) nv.set(r.index, { ...r, at: now() }); },
      onDead: () => { nv = new Map(); },
    });
    sup.start();
    stops.push(() => sup.stop());
  };

  const startCounters = (withGpu: boolean) => {
    const paths = [COUNTER_THERMAL, ...(withGpu ? [COUNTER_GPU_ENGINE] : [])];
    let header: CounterColumn[] | undefined;
    let gotData = false, fails = 0, gaveUp = false;
    const sup = superviseLineProcess({
      backoff: o.backoff,
      start: (onLine, onExit) => { header = undefined; gotData = false; return run("typeperf", ["-si", String(Math.max(1, Math.round(interval / 1000))), ...paths], onLine, onExit); },
      onLine: (l) => {
        const h = parseTypeperfHeader(l);
        if (h) { header = h; return; }
        if (!header) return;
        const r = parseTypeperfRow(header, l);
        if (r) { gotData = true; fails = 0; ctr = { ...r, at: now() }; }
      },
      onDead: () => {
        // Ngoại lệ lặp (không có bộ đếm, Windows bản địa hóa tên bộ đếm...): thôi hẳn thay vì khởi động lại mãi.
        if (!gotData && ++fails >= maxFail) { gaveUp = true; sup.stop(); }
        ctr = undefined;
      },
    });
    sup.start();
    stops.push(() => sup.stop());
    if (withGpu && refreshMs > 0) {
      refreshTimer = setInterval(() => { if (on && !gaveUp) { sup.stop(); sup.start(); } }, refreshMs);
      refreshTimer.unref?.();
    }
  };

  return {
    start() {
      if (on) return;
      on = true;
      const my = ++token;
      prevCpu = cpuNow();
      timer = setInterval(tick, interval);
      timer.unref?.();
      void (async () => {
        if (nvidiaKnown === undefined) { try { nvidiaKnown = await detect(); } catch { nvidiaKnown = false; } }
        if (!on || token !== my) return; // đã dừng (hoặc dừng rồi bật lại) trong lúc dò
        if (nvidiaKnown) startNvidia();
        startCounters(!nvidiaKnown);
      })();
    },
    stop() {
      if (!on) return;
      on = false; token++;
      if (timer) clearInterval(timer);
      if (refreshTimer) clearInterval(refreshTimer);
      timer = refreshTimer = undefined;
      for (const s of stops) { try { s(); } catch { /* bỏ qua */ } }
      stops = [];
      nv = new Map(); ctr = undefined; last = undefined; prevCpu = undefined;
    },
    running: () => on,
    read: () => last,
  };
}
