/** Phần THUẦN của trang Riêng tư (không React): định dạng, gom nhóm, so khớp ô xác nhận. Thử được không cần giao diện. */
import type { PrivDataKind } from "../../core/m10-types";
import type { NetConnectionViewX } from "../../core/priv-connections";
import type { PrivDataItemX } from "../../core/priv-data";
import type { KeepKind } from "../../core/priv-sources";
import type { Tp } from "./i18n";

export function formatBytes(n: number, t: Tp): string {
  const b = Number.isFinite(n) && n > 0 ? n : 0;
  if (b < 1024) return `${Math.round(b)} ${t("b")}`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(b < 10 * 1024 ? 1 : 0)} ${t("kb")}`;
  return `${(b / (1024 * 1024)).toFixed(b < 10 * 1024 * 1024 ? 1 : 0)} ${t("mb")}`;
}

/** Chuẩn hóa chữ gõ vào ô xác nhận: bỏ khoảng trắng đầu/cuối, bỏ dấu tiếng Việt (đ → d), viết hoa. "xóa" = "XOA" = "XÓA". */
export function normalizeConfirm(s: string): string {
  return String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[đĐ]/g, "d").trim().toUpperCase();
}
export const confirmMatches = (typed: string, word: string): boolean => {
  const w = normalizeConfirm(word);
  return w !== "" && normalizeConfirm(typed) === w;
};

export type ConnBucket = "on" | "off" | "demand" | "local";
/** Trạng thái hiển thị của một dòng kết nối. Luôn đi kèm chữ + biểu tượng (không chỉ màu). */
export function connBucket(c: NetConnectionViewX): ConnBucket {
  if (c.onDemand) return "demand";
  if (c.local) return c.enabled ? "local" : "off";
  return c.enabled ? "on" : "off";
}
export const BUCKET_ICON: Record<ConnBucket, string> = { on: "check", off: "pause", demand: "play", local: "shield" };
export const BUCKET_TONE: Record<ConnBucket, "accent" | "neutral"> = { on: "accent", off: "neutral", demand: "neutral", local: "neutral" };
export const BUCKET_KEY: Record<ConnBucket, "stOn" | "stOff" | "stDemand" | "stLocal"> = { on: "stOn", off: "stOff", demand: "stDemand", local: "stLocal" };

/** Dòng mà máy chủ do người dùng nhập (chưa có thì không có tên cố định để hiện). */
const HOSTS_YOURS = new Set(["conn_la_obs", "conn_la_ha", "conn_la_jira", "conn_cal_caldav"]);
const HOSTS_PENDING = new Set(["conn_cal_ical"]);
export function hostsText(c: NetConnectionViewX, t: Tp): string {
  if (c.hosts.length) return c.hosts.join(", ");
  if (HOSTS_YOURS.has(c.label)) return t("hostsYours");
  if (HOSTS_PENDING.has(c.label)) return t("hostsPending");
  return t("hostsNone");
}
export const DIRECTION_KEY = { out: "dirOut", "in-lan": "dirLan", "in-loopback": "dirLoop" } as const;

/** Mục kiểm kê/xem trước theo hành động. Mục không có `action` coi là sẽ bị xóa. */
export function splitByAction(items: readonly PrivDataItemX[]): { del: PrivDataItemX[]; keep: PrivDataItemX[]; elsewhere: PrivDataItemX[] } {
  const del: PrivDataItemX[] = [], keep: PrivDataItemX[] = [], elsewhere: PrivDataItemX[] = [];
  for (const it of items) (it.action === "keep" ? keep : it.action === "elsewhere" ? elsewhere : del).push(it);
  return { del, keep, elsewhere };
}
export const totalBytes = (xs: readonly PrivDataItemX[]): number => xs.reduce((a, x) => a + (Number.isFinite(x.bytes) ? x.bytes : 0), 0);

export const KIND_KEYS: Record<PrivDataKind, string> = {
  settings: "kind_settings", inbox: "kind_inbox", calendar: "kind_calendar", notes: "kind_notes", clipboard: "kind_clipboard", tasks: "kind_tasks", focus: "kind_focus",
  shelf: "kind_shelf", plugins: "kind_plugins", secrets: "kind_secrets", logs: "kind_logs", profile: "kind_profile", other: "kind_other",
};
export const kindKey = (k: unknown): string => (typeof k === "string" && k in KIND_KEYS ? KIND_KEYS[k as PrivDataKind] : "kind_other");
/** `note` từ lõi (keep_hook, symlink, ext_*) → khóa chuỗi; lạ thì bỏ. */
export const noteKey = (n: unknown): string | null => (typeof n === "string" && /^(?:keep_hook|symlink|ext_[a-z_]+)$/.test(n) ? `note_${n}` : null);

/** Khóa chuỗi "lưu bao lâu". */
export function keepKey(kind: KeepKind, hasMax: boolean): string {
  switch (kind) {
    case "session": return "keep_session";
    case "days": return hasMax ? "keep_days_max" : "keep_days";
    case "minutes": return hasMax ? "keep_minutes_max" : "keep_minutes";
    case "until-delete": return "keep_until";
    case "none": return "keep_none";
    case "window": return "keep_window";
  }
}

/** Mã lỗi xuất → khóa chuỗi (lạ → exportErr_other). */
export const EXPORT_ERR = new Set(["bad_path", "not_absolute", "dotdot", "not_a_directory", "dest_inside_data", "mkdir_failed", "write_failed", "exists", "busy", "bad_arg"]);
export const exportErrKey = (e: unknown): string => {
  const c = typeof e === "string" ? e.replace(/-/g, "_") : "";
  return EXPORT_ERR.has(c) ? `exportErr_${c}` : "exportErr_other";
};
export const wipeErrKey = (e: unknown): string => (e === "confirm-required" ? "wipeErr_confirm_required" : e === "busy" ? "wipeErr_busy" : "wipeErr_other");

/** Tên trang cài đặt → khóa chuỗi (trang lạ → null, giao diện ẩn nút). */
export const PAGE_IDS = ["updates", "calendar", "tools", "peeks", "assistant", "live", "agents", "advanced", "voice", "general", "notify", "inbox", "profiles", "privacy", "smart", "cu"] as const;
export const pageKey = (p: unknown): string | null => ((PAGE_IDS as readonly string[]).includes(p as string) ? `page_${p as string}` : null);
