import { fragmentOf } from "../settings-fragments";
import controlsFragment from "../settings-fragments/controls";
import { createWindowsControlsAdapter } from "../../platform/windows-controls";
import { audioUnavailable } from "./controls-win/audio";
import { bluetoothUnavailable } from "./controls-win/bluetooth";
import { createMockAdapter } from "./controls-win/mock";
import type { CommandResult, ControlsAdapter, ControlsCommand, ControlsState, UnavailableReason } from "./controls-win/types";
import { wifiUnavailable } from "./controls-win/wifi";
import type { MainModule } from "./host";

/**
 * Module nền "controls" (Agent E): Điều khiển nhanh Wi-Fi / Bluetooth / âm thanh.
 * Chỉ đọc hệ thống khi renderer đang mở tab (lease gia hạn bằng controls:watch); hết lease thì dừng hẳn.
 * Lỗi của từng phần nằm trong trạng thái phần đó, không ném ra ngoài → không làm module tự tắt vì một card Wi-Fi hỏng.
 */

export interface ServiceOptions {
  /** Chu kỳ đọc âm thanh (≤ 1 s theo yêu cầu). */
  audioMs?: number;
  /** Chu kỳ đọc Wi-Fi + Bluetooth. */
  radiosMs?: number;
  /** Lease: renderer phải gọi watch(true) lại trước khi hết, nếu không poll dừng. */
  leaseMs?: number;
  /** Khoảng cách tối thiểu giữa hai lần yêu cầu Windows quét Wi-Fi. */
  scanEveryMs?: number;
  wifiScan?: () => boolean;
}

export interface ControlsService {
  watch(on: boolean): void;
  state(): ControlsState;
  command(raw: unknown): Promise<CommandResult>;
  stop(): void;
}

const MAX_ID = 512;
// eslint-disable-next-line no-control-regex
const CTRL = /[\u0000-\u001f\u007f]/;
const okStr = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= MAX_ID && !CTRL.test(v);
const level = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? Math.min(100, Math.max(0, Math.round(v))) : null);

/** Kiểm tra lệnh từ renderer (dữ liệu chưa tin cậy). Trả lệnh sạch (chỉ trường đã biết) hoặc null. */
export function validateCommand(raw: unknown): ControlsCommand | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  switch (r.type) {
    case "radio": return (r.kind === "wifi" || r.kind === "bluetooth") && typeof r.on === "boolean" ? { type: "radio", kind: r.kind, on: r.on } : null;
    case "wifi-connect": return okStr(r.profile) ? { type: "wifi-connect", profile: r.profile } : null;
    case "wifi-disconnect": return { type: "wifi-disconnect" };
    case "volume": { const l = level(r.level); return l === null ? null : { type: "volume", level: l }; }
    case "mute": return typeof r.muted === "boolean" ? { type: "mute", muted: r.muted } : null;
    case "output": return okStr(r.id) ? { type: "output", id: r.id } : null;
    case "app-volume": { const l = level(r.level); return okStr(r.key) && l !== null ? { type: "app-volume", key: r.key, level: l } : null; }
    case "app-mute": return okStr(r.key) && typeof r.muted === "boolean" ? { type: "app-mute", key: r.key, muted: r.muted } : null;
    default: return null;
  }
}

export function offState(reason: UnavailableReason, at = Date.now()): ControlsState {
  return { wifi: wifiUnavailable(reason), bluetooth: bluetoothUnavailable(reason), audio: audioUnavailable(reason), at };
}

export function createControlsService(adapter: ControlsAdapter, emit: (s: ControlsState) => void, opts: ServiceOptions = {}): ControlsService {
  const audioMs = opts.audioMs ?? 1000, radiosMs = opts.radiosMs ?? 5000, leaseMs = opts.leaseMs ?? 6000, scanEveryMs = opts.scanEveryMs ?? 30_000;
  let cur: ControlsState = {
    wifi: { status: "loading", radio: "unknown", networks: [], current: null },
    bluetooth: { status: "loading", radio: "unknown", devices: [] },
    audio: { status: "loading", master: null, outputs: [], apps: [] },
    at: Date.now(),
  };
  let lastSent = "";
  let leaseUntil = 0, radiosAt = 0, scanAt = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  let stopped = false;
  const busy = { audio: false, wifi: false, bluetooth: false };

  const publish = () => {
    const { at: _at, ...rest } = cur;
    const key = JSON.stringify(rest);
    if (key === lastSent) return;
    lastSent = key;
    try { emit(cur); } catch { /* cửa sổ đã đóng */ }
  };
  async function read<K extends "audio" | "wifi" | "bluetooth">(k: K, force = false) {
    if (busy[k] && !force) return;
    busy[k] = true;
    try {
      const now = Date.now();
      const scan = k === "wifi" && !!opts.wifiScan?.() && now - scanAt >= scanEveryMs;
      if (scan) scanAt = now;
      const v = k === "audio" ? await adapter.readAudio() : k === "wifi" ? await adapter.readWifi(scan) : await adapter.readBluetooth();
      if (stopped) return;
      cur = { ...cur, [k]: v, at: Date.now() };
      publish();
    } finally { busy[k] = false; }
  }
  const readRadios = () => { radiosAt = Date.now(); void read("wifi"); void read("bluetooth"); };
  const stopLoop = () => { if (timer) clearInterval(timer); timer = undefined; };
  const tick = () => {
    const now = Date.now();
    if (now > leaseUntil) return stopLoop();
    void read("audio");
    if (now - radiosAt >= radiosMs) readRadios();
  };

  return {
    watch(on) {
      if (stopped) return;
      if (!on) { leaseUntil = 0; stopLoop(); return; }
      leaseUntil = Date.now() + leaseMs;
      if (timer) return;
      timer = setInterval(tick, audioMs);
      void read("audio");
      readRadios();
    },
    state: () => cur,
    async command(raw) {
      const cmd = validateCommand(raw);
      if (!cmd) return { ok: false, reason: "invalid" };
      if (stopped) return { ok: false, reason: "module-off" };
      const r = await adapter.run(cmd);
      // Đọc lại phần bị ảnh hưởng (kể cả khi lỗi, để renderer hoàn tác về giá trị thật).
      const part = cmd.type === "radio" ? (cmd.kind === "wifi" ? "wifi" : "bluetooth") : cmd.type.startsWith("wifi") ? "wifi" : "audio";
      await read(part, true);
      return r;
    },
    stop() { stopped = true; stopLoop(); adapter.stop(); },
  };
}

// ---- Module nền ----

let service: ControlsService | null = null;
let emitter: (s: ControlsState) => void = () => {};

/** features/controls.ts gắn kênh phát `controls:state` (thứ tự đăng ký IPC / bật module không quan trọng). */
export function setControlsEmitter(fn: (s: ControlsState) => void): void { emitter = fn; }
/** null khi module đang tắt. */
export function controlsService(): ControlsService | null { return service; }

function unsupportedAdapter(): ControlsAdapter {
  return {
    readAudio: async () => audioUnavailable("not-windows"),
    readWifi: async () => wifiUnavailable("not-windows"),
    readBluetooth: async () => bluetoothUnavailable("not-windows"),
    run: async () => ({ ok: false, reason: "not-windows" }),
    stop() {},
  };
}

export function createControlsAdapter(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): ControlsAdapter {
  if (env.AGENT_ISLAND_MOCK_CONTROLS === "1") return createMockAdapter({ latencyMs: 150 });
  return platform === "win32" ? createWindowsControlsAdapter() : unsupportedAdapter();
}

export const mainModule: MainModule | null = {
  id: "controls",
  requiredPermissions: ["Đọc/đổi Wi-Fi, Bluetooth, âm thanh qua API Windows (không cần quyền admin). Webcam chỉ khi mở tab Mirror."],
  start(ctx) {
    service?.stop();
    service = createControlsService(createControlsAdapter(), (s) => emitter(s), { wifiScan: () => fragmentOf(ctx.settings(), controlsFragment).wifiScan });
  },
  stop() { service?.stop(); service = null; },
};
