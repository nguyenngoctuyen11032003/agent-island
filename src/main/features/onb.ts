import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Activity } from "../../core/activity";
import { applyPresets, cleanPresetIds, PRESETS } from "../../core/presets";
import { AUTOSTART_ARGS, canRegisterAutostart, readLoginState, type LoginItemApi } from "../autostart";
import type { FeatureContext } from "../ipc-registry";
import type { MainModule, ModuleContext } from "../modules/host";

/**
 * Feature "onb" (M7, Prompt 16.2): preset theo nhóm người dùng, "Thử ngay" (thông báo, họp, nhạc) và kiểm tra Windows có tắt thông báo không.
 * Kênh (ONB_CHANNELS): presets · applyPreset(ids[]) · tryNotification · tryMeeting · tryMusic · checkNotifAccess · env.
 * `env` (thẻ "Kết nối nhanh"): chỉ ĐỌC trạng thái hệ thống (tự khởi động có đăng ký được không và đang bật không; có thư mục ~/.claude không).
 *
 * - `applyPreset` KHÔNG tự ghi: trả `{ patch }` để renderer gửi qua `settings:set` (có sanitize + validate).
 * - `try*` đẩy MỘT hoạt động giả (nhãn "Thử"/"Test", tự hết hạn sau TRY_TTL_MS) vào island qua module nhẹ `onb-try` (đăng ký lúc register,
 *   KHÔNG cần sửa modules/index.ts). Không ghi hộp thư, lịch hay nguồn dữ liệu thật; không phát tiếng; không mạng.
 * - `checkNotifAccess` đọc registry MỘT lần bằng `reg query` (không tiến trình thường trú). Không chắc thì "unknown".
 * Không nhận đường dẫn từ renderer.
 */
export const TRY_TTL_MS = 8000;
export const TRY_MODULE_ID = "onb-try";
const RATE_MS = 400;

// ---------------------------------------------------------------- Hoạt động giả (thuần, có test)

export type TryKind = "notification" | "meeting" | "music";

/** Dựng hoạt động giả. `key` ổn định theo loại: gọi lại thì thay thế, không chồng. */
export function trialActivity(kind: TryKind, lang: "vi" | "en", now: number): Omit<Activity, "moduleId"> {
  const en = lang === "en";
  const base = { persistent: false, createdAt: now, expiresAt: now + TRY_TTL_MS, data: { trial: true } };
  switch (kind) {
    case "notification":
      return { ...base, key: "try:notification", priority: 3, breakThrough: true, class: "normal",
        summary: { icon: "bell", text: en ? "Test: sample notification" : "Thử: thông báo mẫu", sub: en ? "This is only a test" : "Đây chỉ là thông báo thử", tone: "info" } };
    case "meeting":
      return { ...base, key: "try:meeting", priority: 3, breakThrough: true, class: "meeting-soon",
        summary: { icon: "calendar", text: en ? "Test: sample meeting" : "Thử: cuộc họp mẫu", sub: en ? "Demo only, not on your calendar" : "Chỉ để thử, không có trong lịch", tone: "info", countdownTo: now + TRY_TTL_MS } };
    case "music":
      return { ...base, key: "try:music", priority: 2, class: "normal",
        summary: { icon: "music", text: en ? "Test: sample song" : "Thử: bài hát mẫu", sub: en ? "Sample artist" : "Nghệ sĩ mẫu", tone: "info" } };
  }
}

/** Module nhẹ giữ ModuleContext để feature phát hoạt động thử. Không đọc dữ liệu thật, không timer thường trú. */
export function createTrialModule() {
  let ctx: ModuleContext | undefined;
  const timers = new Map<string, NodeJS.Timeout>();
  const last = new Map<string, number>();
  const clearAll = () => { for (const t of timers.values()) clearTimeout(t); timers.clear(); last.clear(); };
  const mod: MainModule = {
    id: TRY_MODULE_ID,
    requiredPermissions: [],
    start(c) { ctx = c; },
    stop() { clearAll(); ctx = undefined; },
  };
  return {
    mod,
    ready: () => ctx !== undefined,
    /** Phát một hoạt động thử; trả hạn dùng, hoặc undefined nếu module chưa chạy. */
    emit(kind: TryKind, lang: "vi" | "en", now: number = Date.now()): { expiresAt: number } | undefined {
      if (!ctx) return undefined;
      const a = trialActivity(kind, lang, now);
      const prev = last.get(a.key);
      if (prev !== undefined && now - prev < RATE_MS) return { expiresAt: a.expiresAt ?? now + TRY_TTL_MS };
      last.set(a.key, now);
      ctx.emit(a);
      const old = timers.get(a.key);
      if (old) clearTimeout(old);
      const c = ctx;
      const t = setTimeout(() => { timers.delete(a.key); c.remove(a.key); }, TRY_TTL_MS + 250);
      t.unref?.();
      timers.set(a.key, t);
      return { expiresAt: a.expiresAt ?? now + TRY_TTL_MS };
    },
  };
}

// ---------------------------------------------------------------- Quyền thông báo của Windows

export type NotifAccess = { state: "on" | "off" | "unknown"; reason?: "toasts-disabled" };

/** Giá trị REG_DWORD của `name` trong đầu ra `reg query`; undefined nếu không có. */
export function parseRegDword(out: string, name: string): number | undefined {
  const m = new RegExp(`^\\s*${name}\\s+REG_DWORD\\s+0x([0-9a-fA-F]+)`, "m").exec(out);
  return m ? parseInt(m[1]!, 16) : undefined;
}

/** Quyết định từ các giá trị đọc được: có khóa nào = 0 thì Windows đang TẮT thông báo; có giá trị và không khóa nào = 0 thì BẬT; không có gì thì không rõ. */
export function decideNotifAccess(values: ReadonlyArray<number | undefined>): NotifAccess {
  const known = values.filter((v): v is number => typeof v === "number");
  if (known.some((v) => v === 0)) return { state: "off", reason: "toasts-disabled" };
  return known.length ? { state: "on" } : { state: "unknown" };
}

const REG_TARGETS: ReadonlyArray<{ key: string; value: string }> = [
  { key: "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\PushNotifications", value: "ToastEnabled" },
  { key: "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings", value: "NOC_GLOBAL_SETTING_TOASTS_ENABLED" },
];

const regQuery = (key: string, value: string) =>
  new Promise<string>((res) => execFile("reg.exe", ["query", key, "/v", value], { timeout: 4000, windowsHide: true, maxBuffer: 1 << 16 }, (_e, out) => res(out ?? "")));

export async function checkNotifAccess(platform: NodeJS.Platform = process.platform, query = regQuery): Promise<NotifAccess> {
  if (platform !== "win32") return { state: "unknown" };
  try {
    const outs = await Promise.all(REG_TARGETS.map((t) => query(t.key, t.value)));
    return decideNotifAccess(outs.map((o, i) => parseRegDword(o, REG_TARGETS[i]!.value)));
  } catch { return { state: "unknown" }; }
}

// ---------------------------------------------------------------- Môi trường cho "Kết nối nhanh"

export interface OnbEnv {
  windows: boolean;
  /** canRegister: bản NSIS đã cài. on: mục đăng nhập đang bật thật. blocked: có mục nhưng người dùng đã tắt trong Windows › Ứng dụng khởi động. */
  autostart: { canRegister: boolean; on: boolean; blocked: boolean };
  /** Có thư mục ~/.claude (dấu hiệu đã dùng Claude Code, kể cả khi lệnh `claude` không nằm trong PATH). */
  claudeDir: boolean;
}

/** Đọc trạng thái từ hệ thống; mọi nguồn lỗi → giá trị an toàn (không ném). Tách khỏi Electron để test bằng đối tượng giả. */
export function readOnbEnv(i: { platform: NodeJS.Platform; isPackaged: boolean; env: NodeJS.ProcessEnv; app?: LoginItemApi; execPath?: string; claudeDirExists?: boolean }): OnbEnv {
  const canRegister = canRegisterAutostart({ isPackaged: i.isPackaged, env: i.env, platform: i.platform });
  let on = false, blocked = false;
  if (canRegister && i.app) {
    try {
      const st = readLoginState(i.app, { ...(i.execPath ? { path: i.execPath } : {}), args: [...AUTOSTART_ARGS] });
      on = st.registered && st.enabled;
      blocked = st.registered && !st.enabled;
    } catch { /* không đọc được: coi là chưa bật */ }
  }
  return { windows: i.platform === "win32", autostart: { canRegister, on, blocked }, claudeDir: i.claudeDirExists ?? existsSync(join(homedir(), ".claude")) };
}

// ---------------------------------------------------------------- Đăng ký kênh

export function register(f: FeatureContext): void {
  const trial = createTrialModule();
  try { f.host.register(trial.mod); void f.host.startModule(TRY_MODULE_ID); } catch (e) { f.log(`không đăng ký được module thử: ${(e as Error).message}`); }
  const lang = () => (f.settings().language === "en" ? "en" : "vi");
  const tryIt = async (kind: TryKind) => {
    if (!trial.ready()) { try { await f.host.startModule(TRY_MODULE_ID); } catch { /* bỏ qua */ } }
    const r = trial.emit(kind, lang());
    return r ? { ok: true as const, expiresAt: r.expiresAt } : { ok: false as const, error: "unavailable" };
  };

  f.handle("onb:presets", () => PRESETS.map((p) => ({ id: p.id, modules: [...p.modules], tabs: [...p.tabs], profiles: [...p.profiles] })));

  /** Trả bản vá (renderer gửi settings:set). Chỉ ẨN tab ngoài preset khi người dùng chưa từng sắp/ẩn tab (lần chạy đầu). */
  f.handle("onb:applyPreset", (_e, ids: unknown) => {
    const clean = cleanPresetIds(ids);
    if (!clean.length) return { ok: false as const, ids: [] as string[], patch: {} };
    const s = f.settings();
    const untouched = (s.tabOrder?.length ?? 0) === 0 && (s.hiddenTabs?.length ?? 0) === 0;
    const patch = applyPresets(s as never, clean, { hideOthers: untouched });
    return { ok: true as const, ids: clean, patch };
  });

  f.handle("onb:tryNotification", () => tryIt("notification"));
  f.handle("onb:tryMeeting", () => tryIt("meeting"));
  f.handle("onb:tryMusic", () => tryIt("music"));
  f.handle("onb:checkNotifAccess", () => checkNotifAccess());
  f.handle("onb:env", () => {
    const { app } = require("electron") as typeof import("electron");
    return readOnbEnv({ platform: process.platform, isPackaged: app.isPackaged, env: process.env, app, execPath: process.execPath });
  });
}
