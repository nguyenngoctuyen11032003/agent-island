import type { AudioApp, AudioDevice, AudioState } from "../../core/ent-types";
import { createRecoveryTracker, type RecoveryInfo } from "../../core/recovery-backoff";
import { createRealLauncher, type AudioHelperHandle, type AudioLauncher } from "./helper";

/**
 * Dịch vụ âm thanh (electron-free): bọc helper Core Audio, giữ cache AudioState, kiểm tham số,
 * giảm nhịp sự kiện (≤ 10 lần/giây, bỏ phát khi dữ liệu không đổi) và tự khởi động lại helper khi chết.
 * Helper NẠP LƯỜI: chỉ sinh khi `start()`, dừng hẳn khi `stop()`.
 */

// ---------------------------------------------------------------- thông điệp từ helper

export type AudioMsg =
  | { kind: "ready" }
  | { kind: "list"; master: { volume: number; muted: boolean; peak: number }; apps: AudioApp[]; devices: AudioDevice[] }
  | { kind: "peak"; master: number; apps: Record<string, number> }
  | { kind: "ack"; cmd: string; ok: boolean; error?: string }
  | { kind: "err"; cmd?: string; msg: string };

const MAX_APPS = 128;
const MAX_DEVICES = 32;
/** `master` hoặc id phiên (`exe|băm`) hoặc id thiết bị (`{0.0.0.0000…}.{guid}`); cấm ":" vì là dấu phân tách lệnh. */
const ID_RE = /^[\p{L}\p{N}._\-+@#(){}| ]{1,160}$/u;

/** Trả id nếu hợp lệ, ngược lại null. Không chuẩn hóa/đổi nội dung. */
export function sanitizeId(id: unknown): string | null {
  if (typeof id !== "string") return null;
  if (!ID_RE.test(id) || id.trim() === "") return null;
  return id;
}

const clamp01 = (n: unknown): number => (typeof n === "number" && Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);
const q2 = (n: number): number => Math.round(n * 100) / 100;
const str = (s: unknown, max = 200): string => (typeof s === "string" ? s.slice(0, max) : "");

function parseApp(o: unknown): AudioApp | null {
  if (!o || typeof o !== "object") return null;
  const a = o as Record<string, unknown>;
  const id = sanitizeId(a.id);
  if (!id) return null;
  const pid = typeof a.pid === "number" && Number.isFinite(a.pid) ? Math.max(0, Math.trunc(a.pid)) : 0;
  const exe = str(a.exe, 100);
  return { id, exe, name: str(a.name, 120) || exe, pid, volume: clamp01(a.volume), muted: a.muted === true, peak: q2(clamp01(a.peak)), active: a.active === true };
}

function parseDevice(o: unknown): AudioDevice | null {
  if (!o || typeof o !== "object") return null;
  const d = o as Record<string, unknown>;
  const id = sanitizeId(d.id);
  if (!id) return null;
  const dev: AudioDevice = { id, name: str(d.name, 160) || id, isDefault: d.isDefault === true };
  if (d.bluetooth === true) dev.bluetooth = true;
  // Pin: chỉ nhận số nguyên 0..100; còn lại bỏ (không bịa số).
  if (typeof d.battery === "number" && Number.isInteger(d.battery) && d.battery >= 0 && d.battery <= 100) dev.battery = d.battery;
  return dev;
}

/** Phân tích một dòng của helper; dòng hỏng/không nhận ra trả null (không ném lỗi). */
export function parseAudioLine(line: string): AudioMsg | null {
  const s = line.trim();
  if (!s.startsWith("{")) return null;
  let o: unknown;
  try { o = JSON.parse(s); } catch { return null; }
  if (!o || typeof o !== "object") return null;
  const m = o as Record<string, unknown>;
  switch (m.t) {
    case "ready": return { kind: "ready" };
    case "list": {
      const mm = (m.master && typeof m.master === "object" ? m.master : {}) as Record<string, unknown>;
      const apps = (Array.isArray(m.apps) ? m.apps : []).slice(0, MAX_APPS * 2).map(parseApp).filter((x): x is AudioApp => !!x).slice(0, MAX_APPS);
      const devices = (Array.isArray(m.devices) ? m.devices : []).slice(0, MAX_DEVICES * 2).map(parseDevice).filter((x): x is AudioDevice => !!x).slice(0, MAX_DEVICES);
      return { kind: "list", master: { volume: clamp01(mm.volume), muted: mm.muted === true, peak: q2(clamp01(mm.peak)) }, apps, devices };
    }
    case "peak": {
      const apps: Record<string, number> = {};
      if (m.apps && typeof m.apps === "object") {
        for (const [k, v] of Object.entries(m.apps as Record<string, unknown>).slice(0, MAX_APPS)) {
          if (sanitizeId(k)) apps[k] = q2(clamp01(v));
        }
      }
      return { kind: "peak", master: q2(clamp01(m.master)), apps };
    }
    case "ack": {
      if (typeof m.cmd !== "string") return null;
      const r: AudioMsg = { kind: "ack", cmd: m.cmd.slice(0, 20), ok: m.ok === true };
      if (typeof m.error === "string") r.error = m.error.slice(0, 120);
      return r;
    }
    case "err": return { kind: "err", ...(typeof m.cmd === "string" ? { cmd: m.cmd.slice(0, 80) } : {}), msg: str(m.msg, 300) };
    default: return null;
  }
}

/** Hợp nhất thông điệp vào trạng thái. `list` thay toàn bộ; `peak` chỉ cập nhật mức đỉnh (id lạ bị bỏ, app vắng = 0). */
export function mergeState(prev: AudioState | null, msg: AudioMsg, ctx: { now: number; canSwitchDevice: boolean }): AudioState | null {
  if (msg.kind === "list") {
    return {
      available: true,
      master: msg.master,
      apps: msg.apps,
      devices: msg.devices,
      canSwitchDevice: ctx.canSwitchDevice,
      at: ctx.now,
    };
  }
  if (msg.kind === "peak") {
    if (!prev || !prev.available) return prev;
    return {
      ...prev,
      master: { ...prev.master, peak: msg.master },
      apps: prev.apps.map((a) => ({ ...a, peak: msg.apps[a.id] ?? 0 })),
      at: ctx.now,
    };
  }
  return prev;
}

// ---------------------------------------------------------------- dịch vụ

export interface AudioDeps {
  /** Bộ khởi chạy helper (tiêm giả khi test). Mặc định: powershell.exe thật. */
  launch?: AudioLauncher;
  now?: () => number;
  log?: (msg: string) => void;
  platform?: NodeJS.Platform;
  /** Cài đặt "cho phép đổi thiết bị mặc định" (IPolicyConfig, không chính thức). Mặc định tắt. */
  allowSwitch?: boolean | (() => boolean);
  /** Khoảng cách tối thiểu giữa hai lần phát onChange (ms). Mặc định 100 = ≤ 10 lần/giây. */
  minEmitGapMs?: number;
  /** Độ trễ trước mỗi lần khởi động lại (lùi dần); độ dài = số lần thử tối đa. Mặc định 3 lần. */
  restartDelaysMs?: number[];
  deviceTimeoutMs?: number;
}

/** Trạng thái âm thanh khi helper đang được khôi phục: giữ dữ liệu lần cuối (để giao diện làm mờ thay vì trống) + thông tin thử lại. */
export type AudioStateRecovering = AudioState & { recovering?: RecoveryInfo }; // AudioState (core/ent-types) đã có `recovering`; giữ tên cũ cho nơi dùng

export interface AudioService {
  /** Thông tin khôi phục helper (phase "recovering" = đã chết, đang chờ chạy lại với backoff). */
  recovery(): RecoveryInfo;
  start(): void;
  stop(): void;
  /** Cache mới nhất; null khi chưa chạy/chưa có dữ liệu. */
  state(): AudioState | null;
  /** Yêu cầu helper đọc lại ngay (vd. khi island vừa bung). */
  refresh(): void;
  setVolume(id: string, volume: number): boolean;
  setMute(id: string, muted: boolean): boolean;
  setDevice(id: string): Promise<{ ok: boolean; error?: string }>;
  meter(on: boolean): boolean;
  /** Áp lại cài đặt allowSwitch: nếu đổi và helper đang chạy thì khởi động lại helper với cờ mới. */
  applySettings(): void;
  onChange(cb: (s: AudioState) => void): () => void;
}

const HEALTHY_AFTER_MS = 60_000;

function unavailable(reason: string, now: number): AudioState {
  return { available: false, reason, master: { volume: 0, muted: false, peak: 0 }, apps: [], devices: [], canSwitchDevice: false, at: now };
}
const signature = (s: AudioState): string => JSON.stringify({ ...s, at: 0 });

export function createAudioService(deps: AudioDeps = {}): AudioService {
  const now = deps.now ?? Date.now;
  const log = deps.log ?? (() => {});
  const platform = deps.platform ?? process.platform;
  const gap = deps.minEmitGapMs ?? 100;
  const delays = deps.restartDelaysMs ?? [500, 1500, 4000];
  const devTimeout = deps.deviceTimeoutMs ?? 4000;
  const allowNow = (): boolean => (typeof deps.allowSwitch === "function" ? deps.allowSwitch() : deps.allowSwitch === true);
  let launch = deps.launch;

  let running = false;
  let gaveUp = false;
  let handle: AudioHelperHandle | null = null;
  let launchedAllow = false;
  // Đếm lần chết, lùi dần, "sống đủ lâu thì khỏe lại" và trạng thái "đang khôi phục": lõi thuần src/core/recovery-backoff.ts.
  const tracker = createRecoveryTracker({ backoff: { delaysMs: delays }, maxAttempts: delays.length, healthyAfterMs: HEALTHY_AFTER_MS, now });
  let restartTimer: ReturnType<typeof setTimeout> | null = null;
  let meterWanted = false;
  let cache: AudioState | null = null;
  const listeners = new Set<(s: AudioState) => void>();
  let lastEmitAt = -Infinity;
  let lastSig = "";
  let emitTimer: ReturnType<typeof setTimeout> | null = null;
  const pendingDevice: Array<(r: { ok: boolean; error?: string }) => void> = [];

  function emitNow(): void {
    emitTimer = null;
    if (!cache) return;
    const sig = signature(cache);
    if (sig === lastSig) return; // dữ liệu không đổi: không phát
    lastSig = sig;
    lastEmitAt = now();
    for (const cb of [...listeners]) {
      try { cb(cache); } catch (e) { log(`audio: onChange lỗi: ${String(e)}`); }
    }
  }
  /** Giảm nhịp kiểu đầu-cuối: phát ngay nếu đã đủ khoảng cách, không thì hẹn đúng thời điểm đủ. */
  function scheduleEmit(): void {
    if (emitTimer) return;
    const wait = lastEmitAt + gap - now();
    if (wait <= 0) emitNow();
    else emitTimer = setTimeout(emitNow, wait);
  }
  function setCache(s: AudioState | null): void {
    cache = s;
    if (s) scheduleEmit();
  }

  function failPending(error: string): void {
    for (const r of pendingDevice.splice(0)) r({ ok: false, error });
  }

  function send(line: string): boolean {
    if (!handle) return false;
    try { handle.send(line); return true; } catch (e) { log(`audio: gửi lệnh lỗi: ${String(e)}`); return false; }
  }

  function onMessage(h: AudioHelperHandle, line: string): void {
    if (h !== handle) return; // thế hệ helper cũ
    const msg = parseAudioLine(line);
    if (!msg) { log(`audio: bỏ dòng lạ: ${line.slice(0, 80)}`); return; }
    tracker.ready();
    clearRecovering();
    switch (msg.kind) {
      case "ready": return;
      case "list": setCache(mergeState(cache, msg, { now: now(), canSwitchDevice: launchedAllow })); return;
      case "peak":
        if (!meterWanted) return; // đã tắt đo: bỏ tick muộn
        { const next = mergeState(cache, msg, { now: now(), canSwitchDevice: launchedAllow }); if (next !== cache) setCache(next); }
        return;
      case "ack":
        if (msg.cmd === "device") pendingDevice.shift()?.(msg.ok ? { ok: true } : { ok: false, error: msg.error ?? "failed" });
        else if (!msg.ok) log(`audio: lệnh ${msg.cmd} thất bại: ${msg.error ?? ""}`);
        return;
      case "err": log(`audio: helper báo lỗi (${msg.cmd ?? "?"}): ${msg.msg}`); return;
    }
  }

  /**
   * Helper chết, đang chờ chạy lại: GIỮ dữ liệu lần cuối (không để giao diện trống) và gắn `recovering` (lần thứ mấy, thử lại sau bao lâu).
   * Chưa từng có dữ liệu thì báo `available:false, reason:"recovering"`. Giao diện dùng `recovering` để làm mờ điều khiển + hiện "đang khôi phục".
   */
  function markRecovering(): void {
    const info = tracker.info();
    cache = cache && cache.available
      ? ({ ...cache, at: now(), recovering: info } as AudioStateRecovering)
      : ({ ...unavailable("recovering", now()), recovering: info } as AudioStateRecovering);
    lastSig = ""; // buộc phát
    scheduleEmit();
  }
  /** Helper đã sống lại (có dữ liệu): bỏ cờ `recovering`. */
  function clearRecovering(): void {
    if (!cache || !("recovering" in cache)) return;
    const { recovering: _r, ...rest } = cache as AudioStateRecovering;
    cache = rest.reason === "recovering" ? null : rest;
    lastSig = "";
    if (cache) scheduleEmit();
  }

  function giveUp(): void {
    gaveUp = true;
    handle = null;
    failPending("helper-failed");
    cache = unavailable("helper-failed", now());
    lastSig = ""; // buộc phát
    scheduleEmit();
  }

  function onDeath(h: AudioHelperHandle, code: number | null, stderr: string): void {
    if (h !== handle) return;
    handle = null;
    failPending("helper-exited");
    if (!running) return;
    const d = tracker.died(`thoát (code=${code})`);
    log(`audio: helper thoát (code=${code}) lần ${tracker.info().attempt}${stderr ? `: ${stderr.slice(0, 200)}` : ""}`);
    if (d.action === "give-up") { giveUp(); return; }
    markRecovering();
    restartTimer = setTimeout(() => { restartTimer = null; if (running) spawnHelper(); }, d.delayMs);
  }

  function spawnHelper(): void {
    launchedAllow = allowNow();
    let h: AudioHelperHandle;
    try {
      launch ??= createRealLauncher();
      h = launch({ allowSwitch: launchedAllow });
    } catch (e) {
      log(`audio: không sinh được helper: ${String(e)}`);
      const d = tracker.died(`không sinh được: ${String(e)}`);
      if (d.action === "give-up") { giveUp(); return; }
      markRecovering();
      restartTimer = setTimeout(() => { restartTimer = null; if (running) spawnHelper(); }, d.delayMs);
      return;
    }
    handle = h;
    tracker.launched();
    h.onLine((l) => onMessage(h, l));
    h.onExit((code, err) => onDeath(h, code, err));
    send("list");
    if (meterWanted) send("meter:1");
  }

  function stopHelper(): void {
    if (restartTimer) { clearTimeout(restartTimer); restartTimer = null; }
    const h = handle;
    handle = null; // sau dòng này mọi sự kiện của h bị bỏ qua
    failPending("stopped");
    if (h) { try { h.kill(); } catch { /* đã chết */ } }
  }

  function known(id: string): boolean {
    if (!cache || !cache.available) return false;
    return id === "master" || cache.apps.some((a) => a.id === id);
  }

  return {
    start() {
      if (running) return;
      running = true;
      gaveUp = false;
      if (platform !== "win32") { cache = unavailable("not-windows", now()); lastSig = ""; scheduleEmit(); return; }
      tracker.start();
      spawnHelper();
    },
    stop() {
      running = false;
      gaveUp = false;
      stopHelper();
      if (emitTimer) { clearTimeout(emitTimer); emitTimer = null; }
      meterWanted = false;
      cache = null;
      lastSig = "";
      lastEmitAt = -Infinity;
      tracker.stop();
    },
    state: () => cache,
    recovery: () => tracker.info(),
    refresh() { if (handle) send("list"); },
    setVolume(id, volume) {
      const sid = sanitizeId(id);
      if (!sid || typeof volume !== "number" || !Number.isFinite(volume)) return false;
      if (!handle || !known(sid)) return false;
      const v = Math.min(1, Math.max(0, volume));
      if (!send(`vol:${sid}:${v.toFixed(3)}`)) return false;
      // Cập nhật lạc quan để giao diện mượt; helper sẽ xác nhận bằng `list`.
      if (cache) {
        setCache(sid === "master"
          ? { ...cache, master: { ...cache.master, volume: v } }
          : { ...cache, apps: cache.apps.map((a) => (a.id === sid ? { ...a, volume: v } : a)) });
      }
      return true;
    },
    setMute(id, muted) {
      const sid = sanitizeId(id);
      if (!sid || typeof muted !== "boolean") return false;
      if (!handle || !known(sid)) return false;
      if (!send(`mute:${sid}:${muted ? 1 : 0}`)) return false;
      if (cache) {
        setCache(sid === "master"
          ? { ...cache, master: { ...cache.master, muted } }
          : { ...cache, apps: cache.apps.map((a) => (a.id === sid ? { ...a, muted } : a)) });
      }
      return true;
    },
    setDevice(id) {
      const sid = sanitizeId(id);
      if (!sid || sid === "master") return Promise.resolve({ ok: false, error: "bad-id" });
      // Đổi thiết bị mặc định dùng API không chính thức: chỉ khi người dùng bật VÀ helper được sinh với cờ đó.
      if (!allowNow() || !launchedAllow) return Promise.resolve({ ok: false, error: "switch-disabled" });
      if (!handle) return Promise.resolve({ ok: false, error: "not-running" });
      if (!cache || !cache.devices.some((d) => d.id === sid)) return Promise.resolve({ ok: false, error: "device-not-found" });
      return new Promise((resolve) => {
        let done = false;
        const finish = (r: { ok: boolean; error?: string }): void => { if (done) return; done = true; clearTimeout(t); resolve(r); };
        const t = setTimeout(() => {
          const i = pendingDevice.indexOf(finish);
          if (i >= 0) pendingDevice.splice(i, 1);
          finish({ ok: false, error: "timeout" });
        }, devTimeout);
        pendingDevice.push(finish);
        if (!send(`device:${sid}`)) { const i = pendingDevice.indexOf(finish); if (i >= 0) pendingDevice.splice(i, 1); finish({ ok: false, error: "not-running" }); }
      });
    },
    meter(on) {
      if (typeof on !== "boolean") return false;
      if (!running || gaveUp || platform !== "win32") return false;
      if (meterWanted === on) return true;
      meterWanted = on;
      if (handle) send(on ? "meter:1" : "meter:0");
      if (!on && cache && cache.available) {
        // Tắt đo: đưa mức đỉnh về 0 để giao diện không giữ cột sóng cũ.
        setCache({ ...cache, master: { ...cache.master, peak: 0 }, apps: cache.apps.map((a) => ({ ...a, peak: 0 })) });
      }
      return true;
    },
    applySettings() {
      if (!running || gaveUp || platform !== "win32") return;
      if (allowNow() === launchedAllow) return;
      stopHelper();
      tracker.start();
      spawnHelper();
    },
    onChange(cb) {
      listeners.add(cb);
      return () => { listeners.delete(cb); };
    },
  };
}
