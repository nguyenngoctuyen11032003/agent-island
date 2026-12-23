/**
 * Island thông minh — cài đặt (thuần, không import electron). Lưu ở settings.features.smart.
 * Ẩn khỏi ảnh chụp/quay mặc định TẮT (người dùng tự bật): tắt "Ẩn island khỏi ảnh chụp" thì island phải có trong ảnh. Mặc định: orb khi chơi game,
 * orb khi trợ lý đang trao đổi mà bỏ ghim. Công tắc tổng tắt → không timer, không tiến trình phụ.
 */
export type SmartOverrideMode = "auto" | "normal" | "orb" | "hidden";
/** Cách phản ứng khi phát hiện chụp/quay: protect = vẫn hiện cho bạn, vắng trong ảnh (setContentProtection); hide = ẩn hẳn. */
export type SmartCaptureAction = "protect" | "hide";

export interface SmartAppOverride { app: string; mode: Exclude<SmartOverrideMode, "auto"> }

export interface SmartSettings {
  /** Công tắc tổng. */
  enabled: boolean;
  hideOnCapture: boolean;
  /** Nhận biết phím Print Screen / Win+Shift+S / Win+Alt+PrtSc / Win+Alt+R (một tiến trình nghe phím nhẹ, không ghi lại phím). */
  captureKeys: boolean;
  captureAction: SmartCaptureAction;
  orbOnGame: boolean;
  orbOnAssistantUnpinned: boolean;
  /** Ghi đè theo ứng dụng tiền cảnh (tên tiến trình chữ thường, không .exe). */
  overrides: SmartAppOverride[];
}

export const DEFAULT_SMART_SETTINGS: SmartSettings = {
  enabled: true,
  hideOnCapture: false,
  captureKeys: true,
  captureAction: "protect",
  orbOnGame: true,
  orbOnAssistantUnpinned: true,
  overrides: [],
};

export const MAX_OVERRIDES = 100;
export const OVERRIDE_MODES: readonly SmartOverrideMode[] = ["auto", "normal", "orb", "hidden"];
const APP_RE = /^[a-z0-9][a-z0-9 ._&+()#-]{0,63}$/;

/** Chuẩn hóa tên ứng dụng (chữ thường, bỏ .exe, bỏ đường dẫn). "" nếu không hợp lệ. */
export function normalizeSmartApp(v: unknown): string {
  if (typeof v !== "string") return "";
  const base = v.trim().replace(/\\/g, "/").split("/").pop() ?? "";
  const s = base.toLowerCase().replace(/\.exe$/, "").trim();
  return APP_RE.test(s) ? s : "";
}

/** Danh sách ghi đè sạch: bỏ mục sai, trùng (giữ mục cuối), cắt còn MAX_OVERRIDES. */
export function sanitizeOverrides(v: unknown, fallback: SmartAppOverride[] = []): SmartAppOverride[] {
  if (!Array.isArray(v)) return fallback;
  const map = new Map<string, SmartAppOverride["mode"]>();
  for (const it of v) {
    if (!it || typeof it !== "object") continue;
    const r = it as Record<string, unknown>;
    const app = normalizeSmartApp(r.app);
    const mode = r.mode;
    if (!app || (mode !== "normal" && mode !== "orb" && mode !== "hidden")) continue;
    map.delete(app);
    map.set(app, mode);
    if (map.size > MAX_OVERRIDES) map.delete(map.keys().next().value as string);
  }
  return [...map].map(([app, mode]) => ({ app, mode }));
}

/** Áp một lệnh ghi đè ("auto" = xóa mục). Trả danh sách mới, hoặc null nếu tham số sai. */
export function applyOverride(list: readonly SmartAppOverride[], app: unknown, mode: unknown): SmartAppOverride[] | null {
  const name = normalizeSmartApp(app);
  if (!name || typeof mode !== "string" || !(OVERRIDE_MODES as readonly string[]).includes(mode)) return null;
  const rest = list.filter((o) => o.app !== name);
  if (mode === "auto") return rest;
  return sanitizeOverrides([...rest, { app: name, mode }], []);
}

export function overrideFor(list: readonly SmartAppOverride[], exe: string): SmartAppOverride["mode"] | null {
  const n = normalizeSmartApp(exe);
  if (!n) return null;
  return list.find((o) => o.app === n)?.mode ?? null;
}
