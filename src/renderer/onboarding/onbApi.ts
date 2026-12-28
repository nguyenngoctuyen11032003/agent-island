/**
 * Lớp mỏng gọi IPC cho onboarding. Giao diện CHỈ gọi qua `OnbApi` (test thay bằng bản giả).
 * Kênh `onb:*` do agent ui-cfg viết (ONB_CHANNELS); nếu bản chạy chưa nối kênh đó (preload chưa có namespace `onb`)
 * thì mọi lệnh ném `OnbUnavailableError` và giao diện hiện trạng thái lỗi rõ ràng, KHÔNG giả vờ thành công.
 */
import type { PresetDef, PresetId } from "../../core/m7-types";
import { PRESET_IDS } from "../../core/m7-types";
import type { PresetPatch } from "../../core/presets";
import type { MicPermission } from "./connectItems";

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
    // Hook gọi `node` mà không có Node.js thì chưa dùng được: chưa tính là đã kết nối.
    installed: state === "on" && o.needsNode !== true,
    partial: state === "partial",
    version: typeof o.cliVersion === "string" ? o.cliVersion : null,
    nodeMissing: o.node === false && o.psHook !== true && o.psAvailable !== true,
  };
}

/** Kiểm quyền + thiết bị micro (đọc, không thu âm). */
export interface MicProbe { devices: number | null; permission: MicPermission }
export type MicTestResult = { ok: true } | { ok: false; reason: "denied" | "noDevice" | "busy" | "unknown" };

/** DOMException.name của getUserMedia → lý do để hiện cách khắc phục. */
export function micFailReason(name: string | undefined): Extract<MicTestResult, { ok: false }>["reason"] {
  if (name === "NotAllowedError" || name === "SecurityError") return "denied";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "noDevice";
  if (name === "NotReadableError" || name === "AbortError") return "busy";
  return "unknown";
}

/** Phần navigator mà thăm dò mic dùng (thay bản giả khi test). */
export interface MediaLike {
  mediaDevices?: { enumerateDevices(): Promise<Array<{ kind: string }>>; getUserMedia(c: { audio: boolean }): Promise<{ getTracks(): Array<{ stop(): void }> }> };
  permissions?: { query(d: { name: string }): Promise<{ state: string }> };
}

export async function probeMic(nav: MediaLike | undefined = typeof navigator !== "undefined" ? (navigator as unknown as MediaLike) : undefined): Promise<MicProbe> {
  let devices: number | null = null;
  let permission: MicPermission = "unknown";
  try { if (nav?.mediaDevices) devices = (await nav.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audioinput").length; } catch { /* không đọc được */ }
  try {
    const st = (await nav?.permissions?.query({ name: "microphone" }))?.state;
    if (st === "granted" || st === "denied" || st === "prompt") permission = st;
  } catch { /* trình duyệt không hỗ trợ truy vấn quyền micro */ }
  return { devices, permission };
}

/** Mở micro rồi đóng ngay (không thu, không lưu) để xác nhận Windows và app cho phép. */
export async function openMicOnce(nav: MediaLike | undefined = typeof navigator !== "undefined" ? (navigator as unknown as MediaLike) : undefined): Promise<MicTestResult> {
  if (!nav?.mediaDevices?.getUserMedia) return { ok: false, reason: "unknown" };
  try {
    const stream = await nav.mediaDevices.getUserMedia({ audio: true });
    for (const t of stream.getTracks()) t.stop();
    return { ok: true };
  } catch (e) { return { ok: false, reason: micFailReason((e as { name?: string })?.name) }; }
}

/** Dữ liệu thô main trả về cho `onb:env`; chuẩn hóa thành giá trị an toàn khi sai dạng. */
export interface RawOnbEnv { windows: boolean; autostart: { canRegister: boolean; on: boolean; blocked: boolean }; claudeDir: boolean }
export function normalizeOnbEnv(raw: unknown): RawOnbEnv {
  const o = (raw && typeof raw === "object" ? raw : {}) as Partial<RawOnbEnv>;
  const a = (o.autostart && typeof o.autostart === "object" ? o.autostart : {}) as Partial<RawOnbEnv["autostart"]>;
  return { windows: o.windows === true, autostart: { canRegister: a.canRegister === true, on: a.on === true, blocked: a.blocked === true }, claudeDir: o.claudeDir === true };
}

/** `assistant:cli-status` → có lệnh `claude` không. */
export function normalizeClaudeCli(raw: unknown): boolean | null {
  const o = raw as { found?: unknown } | null | undefined;
  return o && typeof o.found === "boolean" ? o.found : null;
}

/** Số tài khoản/lịch từ `calendar:state` (null nếu không đọc được). */
export function countCalendars(raw: unknown): number | null {
  const o = raw as { calendars?: unknown; accounts?: unknown } | null | undefined;
  if (!o || typeof o !== "object") return null;
  const n = (v: unknown) => (Array.isArray(v) ? v.length : 0);
  return n(o.calendars) + n(o.accounts);
}

/** Số nguồn thư từ `inbox:health` (null nếu không đọc được). */
export function countInboxSources(raw: unknown): number | null { return Array.isArray(raw) ? raw.length : null; }

// ---------------------------------------------------------------- API

export interface OnbApi {
  presets(): Promise<PresetDef[]>;
  /**
   * Áp các nhóm đã chọn. Gọi lại với lựa chọn khác thì gỡ phần của lần trước rồi mới áp (danh sách rỗng = chỉ gỡ).
   * `agents: false` (trả lời "không dùng agent"): nhóm Lập trình không được tự bật phần Agent.
   */
  applyPreset(ids: readonly PresetId[], opts?: { agents?: boolean }): Promise<void>;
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
  /** Đọc trạng thái hệ thống cho thẻ "Kết nối nhanh" (chỉ đọc; từng nguồn lỗi thì giá trị "chưa rõ"). */
  connectSnapshot(): Promise<ConnectSnapshot>;
  probeMic(): Promise<MicProbe>;
  testMic(): Promise<MicTestResult>;
  /** Vá cài đặt cấp cao (language, onboarded, modules, features…). */
  setSettings(patch: Record<string, unknown>): Promise<void>;
}

export interface ConnectSnapshot {
  env: RawOnbEnv | null;
  claudeCli: boolean | null;
  codex: CodexView | null;
  mic: MicProbe;
  calendarCount: number | null;
  inboxSources: number | null;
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

/** Bỏ phần Agent mà nhóm Lập trình định THÊM (module agents/codex, nút Agent ghim). Thứ người dùng vốn đã bật không nằm trong bản vá nên giữ nguyên. */
function withoutAgents(patch: PresetPatch, undo: PresetPatch): PresetPatch {
  const out: PresetPatch = { ...patch };
  if (patch.modules) {
    const { agents: _a, codex: _c, ...rest } = patch.modules;
    if (Object.keys(rest).length) out.modules = rest; else delete out.modules;
  }
  if (patch.pinnedTabs && !undo.pinnedTabs?.includes("agents")) out.pinnedTabs = patch.pinnedTabs.filter((x) => x !== "agents");
  return out;
}

export function createOnbApi(t: OnbTransport = windowTransport(), opts: { settleMs?: number } = {}): OnbApi {
  const onb = (name: string, ...args: unknown[]) => t.call("onb", name, ...args);
  const settleMs = opts.settleMs ?? 400;
  /** Bản vá ngược của lần áp nhóm gần nhất trong màn làm quen này. */
  let undo: PresetPatch | null = null;
  return {
    async presets() { return normalizePresets(await onb("presets")); },
    async applyPreset(ids, { agents } = {}) {
      if (undo) { if (Object.keys(undo).length > 0) await t.raw("settings:set", undo); undo = null; }
      if (ids.length === 0) return;
      const r = await onb("applyPreset", [...ids]);
      assertOk(r, "applyPreset");
      // Main chỉ TÍNH bản vá (onb.ts); ghi qua settings:set để có sanitize + validate. Trước đây bước này bị bỏ sót nên preset không bao giờ có hiệu lực.
      const res = (r && typeof r === "object" ? r : {}) as { patch?: unknown; undo?: unknown };
      const isPatch = (v: unknown): v is PresetPatch => !!v && typeof v === "object" && !Array.isArray(v);
      if (!isPatch(res.patch)) return;
      const back = isPatch(res.undo) ? res.undo : {};
      const patch = agents === false ? withoutAgents(res.patch, back) : res.patch;
      if (Object.keys(patch).length === 0) return;
      await t.raw("settings:set", patch);
      undo = back;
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
    async connectSnapshot() {
      const ok = async <T>(p: () => Promise<T>): Promise<T | null> => { try { return await p(); } catch { return null; } };
      const [env, cli, codex, mic, cal, inbox] = await Promise.all([
        ok(async () => normalizeOnbEnv(await onb("env"))),
        ok(async () => normalizeClaudeCli(await t.raw("assistant:cli-status"))),
        ok(() => this.codexStatus()),
        probeMic(),
        ok(async () => countCalendars(await t.call("calendar", "state"))),
        ok(async () => countInboxSources(await t.call("inbox", "health"))),
      ]);
      return { env, claudeCli: cli, codex, mic, calendarCount: cal, inboxSources: inbox };
    },
    probeMic: () => probeMic(),
    testMic: () => openMicOnce(),
    async setSettings(patch) {
      await t.raw("settings:set", patch);
      // Người dùng tự bật/tắt sau đó thì lựa chọn ấy thắng: đổi nhóm không được hoàn tác nó.
      const mods = patch.modules;
      if (undo?.modules && mods && typeof mods === "object") undo = { ...undo, modules: Object.fromEntries(Object.entries(undo.modules).filter(([m]) => !(m in mods))) };
    },
  };
}
