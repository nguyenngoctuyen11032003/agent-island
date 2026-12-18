/**
 * Lớp mỏng gọi IPC cho onboarding. Giao diện CHỈ gọi qua `OnbApi` (test thay bằng bản giả).
 * Kênh `onb:*` do agent ui-cfg viết (ONB_CHANNELS); nếu bản chạy chưa nối kênh đó (preload chưa có namespace `onb`)
 * thì mọi lệnh ném `OnbUnavailableError` và giao diện hiện trạng thái lỗi rõ ràng, KHÔNG giả vờ thành công.
 */
import type { PresetDef, PresetId } from "../../core/m7-types";
import { PRESET_IDS } from "../../core/m7-types";

/** Cách gọi xuống main: `ns` là namespace của preload (window.island.<ns>), `channel` là kênh thô ("hooks:install"). */
export interface OnbTransport {
  /** Namespace có sẵn trong preload không (window.island[ns]). */
  has(ns: string): boolean;
  call(ns: string, name: string, ...args: unknown[]): Promise<unknown>;
  raw(channel: string, ...args: unknown[]): Promise<unknown>;
}

export class OnbUnavailableError extends Error {
  constructor(public readonly ns: string) { super(`unavailable:${ns}`); this.name = "OnbUnavailableError"; }
}

type Bridge = { invoke(name: string, ...args: unknown[]): Promise<unknown> };

export function windowTransport(w: { island?: Record<string, unknown> } = (typeof window !== "undefined" ? window : {}) as { island?: Record<string, unknown> }): OnbTransport {
  const bridge = (ns: string): Bridge | undefined => {
    const b = w.island?.[ns] as Bridge | undefined;
    return b && typeof b.invoke === "function" ? b : undefined;
  };
  return {
    has: (ns) => bridge(ns) !== undefined,
    call: (ns, name, ...args) => {
      const b = bridge(ns);
      return b ? b.invoke(name, ...args) : Promise.reject(new OnbUnavailableError(ns));
    },
    raw: (channel, ...args) => {
      const f = w.island?.invoke as ((ch: string, ...a: unknown[]) => Promise<unknown>) | undefined;
      return typeof f === "function" ? f(channel, ...args) : Promise.reject(new OnbUnavailableError("invoke"));
    },
  };
}

// ---------------------------------------------------------------- Kết quả đã chuẩn hóa

export type NotifAccessLevel = "allowed" | "denied" | "unsupported" | "unknown";
export interface NotifAccess { level: NotifAccessLevel; /** Ứng dụng đang bị Windows tắt thông báo (nếu kênh trả về). */ blockedApps: string[] }
/** Kết quả một lần "Thử ngay": `hiddenBy` có mặt khi island ĐANG ẨN mục thử vì hồ sơ ngữ cảnh (Họp, Tập trung, Game, Vắng mặt…): giá trị là tên hồ sơ. */
export interface TryOutcome { hiddenBy?: string }
export interface HookResult { ok: boolean; message: string }
export interface CodexView { found: boolean; installed: boolean; partial: boolean; version: string | null; nodeMissing: boolean }
export interface CodexTest { ok: boolean; failed: string[] }

/** Kết quả kiểu `{ok:false, message}` (hoặc `error`) → ném lỗi; còn lại coi là thành công. */
export function assertOk(r: unknown, fallback: string): void {
  if (r && typeof r === "object" && (r as { ok?: unknown }).ok === false) {
    const o = r as { message?: unknown; error?: unknown };
    throw new Error(typeof o.message === "string" && o.message ? o.message : typeof o.error === "string" && o.error ? o.error : fallback);
  }
}

/** Danh sách preset từ main: chỉ giữ id đã biết, đúng thứ tự chuẩn, mỗi id một lần; mảng sai kiểu → []. */
export function normalizePresets(raw: unknown): PresetDef[] {
  if (!Array.isArray(raw)) return [];
  const byId = new Map<PresetId, PresetDef>();
  for (const x of raw) {
    if (!x || typeof x !== "object") continue;
    const o = x as Partial<PresetDef>;
    if (typeof o.id !== "string" || !PRESET_IDS.includes(o.id as PresetId) || byId.has(o.id as PresetId)) continue;
    const arr = (v: unknown) => (Array.isArray(v) ? v.filter((e): e is string => typeof e === "string") : []);
    byId.set(o.id as PresetId, { id: o.id as PresetId, modules: arr(o.modules), tabs: arr(o.tabs), profiles: arr(o.profiles) });
  }
  return PRESET_IDS.flatMap((id) => { const d = byId.get(id); return d ? [d] : []; });
}

/** Chấp nhận cả dạng của `notif:access` ({status:"Allowed"|"Denied"…}) lẫn dạng của `onb:checkNotifAccess` ({ok}/{status}/{allowed}). */
export function normalizeNotifAccess(raw: unknown): NotifAccess {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const blocked = Array.isArray(o.blockedApps) ? o.blockedApps.filter((e): e is string => typeof e === "string").slice(0, 8)
    : Array.isArray(o.blocked) ? o.blocked.filter((e): e is string => typeof e === "string").slice(0, 8) : [];
  const st = typeof o.status === "string" ? o.status.toLowerCase() : "";
  let level: NotifAccessLevel = "unknown";
  if (st === "allowed" || st === "ok" || o.allowed === true) level = "allowed";
  else if (st === "denied" || o.allowed === false) level = "denied";
  else if (st === "unsupported") level = "unsupported";
  else if (o.ok === true && st === "") level = "allowed";
  else if (o.ok === false && st === "") level = "denied";
  return { level, blockedApps: blocked };
}

export function normalizeCodex(raw: unknown): CodexView {
  const o = (raw && typeof raw === "object" ? raw : {}) as Partial<CodexStatusView>;
  const state = o.hooks?.state;
  return {
    found: o.dirExists === true || typeof o.cliVersion === "string",
    installed: state === "on",
    partial: state === "partial",
    version: typeof o.cliVersion === "string" ? o.cliVersion : null,
    nodeMissing: o.node === false,
  };
}

// ---------------------------------------------------------------- API

export interface OnbApi {
  presets(): Promise<PresetDef[]>;
  applyPreset(ids: readonly PresetId[]): Promise<void>;
  checkNotifAccess(): Promise<NotifAccess>;
  openWindowsNotifSettings(): Promise<void>;
  tryNotification(): Promise<TryOutcome>;
  tryMeeting(): Promise<TryOutcome>;
  tryMusic(): Promise<TryOutcome>;
  /** Chạy hook Claude Code THẬT với một phiên giả (thấy trên island vài giây). Ném lỗi có thông điệp nếu chưa cài/không nhận. */
  tryClaudeHook(): Promise<void>;
  installClaudeHook(): Promise<HookResult>;
  codexStatus(): Promise<CodexView>;
  installCodexHook(): Promise<HookResult>;
  testCodex(): Promise<CodexTest>;
  /** Vá cài đặt cấp cao (language, onboarded, modules, features…). */
  setSettings(patch: Record<string, unknown>): Promise<void>;
}

/** Hình dạng phần của `state:get` mà ta cần: danh sách mục bị arbiter ẩn và tên hồ sơ đang bật. */
interface StateLike { arb?: { hidden?: Array<{ key?: unknown; shown?: unknown }> }; data?: { profile?: { primary?: { name?: unknown } } } }

/** Sau khi gửi mục thử: island có thật sự hiện nó không? (hồ sơ Họp/Game/Vắng mặt… có thể ẩn). Không đọc được trạng thái thì coi như hiện. */
export async function checkTryVisible(t: Pick<OnbTransport, "raw">, key: string, settleMs: number): Promise<TryOutcome> {
  if (settleMs > 0) await new Promise((r) => setTimeout(r, settleMs));
  try {
    const st = (await t.raw("state:get")) as StateLike | undefined;
    const hidden = st?.arb?.hidden?.find((h) => h.key === key && h.shown === false);
    if (!hidden) return {};
    const name = st?.data?.profile?.primary?.name;
    return { hiddenBy: typeof name === "string" && name ? name : "?" };
  } catch { return {}; }
}

export function createOnbApi(t: OnbTransport = windowTransport(), opts: { settleMs?: number } = {}): OnbApi {
  const onb = (name: string, ...args: unknown[]) => t.call("onb", name, ...args);
  const settleMs = opts.settleMs ?? 400;
  return {
    async presets() { return normalizePresets(await onb("presets")); },
    async applyPreset(ids) {
      const r = await onb("applyPreset", [...ids]);
      assertOk(r, "applyPreset");
      // Main chỉ TÍNH bản vá (onb.ts); ghi qua settings:set để có sanitize + validate. Trước đây bước này bị bỏ sót nên preset không bao giờ có hiệu lực.
      const patch = r && typeof r === "object" ? (r as { patch?: unknown }).patch : undefined;
      if (patch && typeof patch === "object" && !Array.isArray(patch) && Object.keys(patch).length > 0) await t.raw("settings:set", patch);
    },
    async checkNotifAccess() {
      // Ưu tiên kênh onb (kèm kiểm ứng dụng bị tắt thông báo); chưa nối thì dùng notif:access sẵn có.
      if (t.has("onb")) return normalizeNotifAccess(await onb("checkNotifAccess"));
      return normalizeNotifAccess(await t.call("notif", "access"));
    },
    async openWindowsNotifSettings() { await t.call("notif", "open-settings"); },
    async tryNotification() { assertOk(await onb("tryNotification"), "tryNotification"); return checkTryVisible(t, "try:notification", settleMs); },
    async tryMeeting() { assertOk(await onb("tryMeeting"), "tryMeeting"); return checkTryVisible(t, "try:meeting", settleMs); },
    async tryMusic() { assertOk(await onb("tryMusic"), "tryMusic"); return checkTryVisible(t, "try:music", settleMs); },
    async tryClaudeHook() { assertOk(await onb("tryClaudeHook"), "tryClaudeHook"); },
    async installClaudeHook() {
      const r = (await t.raw("hooks:install", false)) as Partial<HookResult> | undefined;
      const res = { ok: r?.ok !== false, message: typeof r?.message === "string" ? r.message : "" };
      if (!res.ok) throw new Error(res.message || "hooks:install");
      return res;
    },
    async codexStatus() { return normalizeCodex(await t.call("codex", "status")); },
    async installCodexHook() {
      const r = (await t.call("codex", "hooks-install", false)) as { ok?: boolean; message?: string; nodeMissing?: boolean } | undefined;
      if (r?.ok === false) throw new Error(r.message || "codex:hooks-install");
      return { ok: true, message: r?.nodeMissing ? "nodeMissing" : "" };
    },
    async testCodex() {
      const r = (await t.call("codex", "test")) as { ok?: boolean; steps?: Array<{ id: string; ok: boolean }> } | undefined;
      return { ok: r?.ok === true, failed: (r?.steps ?? []).filter((x) => !x.ok).map((x) => x.id) };
    },
    async setSettings(patch) { await t.raw("settings:set", patch); },
  };
}
