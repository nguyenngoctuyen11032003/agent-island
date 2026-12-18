/**
 * Tóm tắt từng NGUỒN DỮ LIỆU: đọc gì, lưu ở đâu, lưu bao lâu (Prompt 14.5). THUẦN. Số liệu (ngày, phút, số mục) lấy từ cài đặt
 * `retention*`/`ttl*`/`keepDays`… của các mảnh cài đặt; câu chữ vi+en nằm ở renderer/priv/i18n.ts (khóa `src_<id>_r|w`, `keep_*`).
 * `tests/priv/sources.test.ts` bắt buộc: mọi mảnh cài đặt có `dataNotice` đều được một nguồn nhận hoặc bị loại có lý do, nên mảnh mới
 * không thể bỏ sót khỏi trang Riêng tư.
 */
import type { ConnSettingsSnapshot } from "./priv-connections";

export const DATA_SOURCE_IDS = [
  "notif", "inbox", "calendar", "clip", "tasks", "notes", "focus", "shelf", "lyrics", "agents", "assistant", "phone", "la", "launcher", "profiles", "smart", "cu", "work", "otp",
] as const;
export type DataSourceId = (typeof DATA_SOURCE_IDS)[number];

/** Giữ bao lâu: session = tới khi tắt app; days/minutes = có hạn; until-delete = tới khi bạn xóa; none = không giữ gì; window = cửa sổ lịch + chu kỳ làm mới. */
export type KeepKind = "session" | "days" | "minutes" | "until-delete" | "none" | "window";
export interface DataSourceView {
  id: DataSourceId;
  enabled: boolean;
  /** Mặc định của bản cài mới: bật hay tắt (để trang nói thật: nguồn nào bật sẵn). */
  defaultOn: boolean;
  /** Biến thể câu "lưu ở đâu": ram | disk (mã hóa) | copy | path…; không có = một câu duy nhất. */
  variant?: string;
  keep: { kind: KeepKind; n?: number; max?: number };
  settingsPage: string;
}

/** Mảnh cài đặt có `dataNotice` mà KHÔNG phải một nguồn dữ liệu riêng (đã nằm trong nguồn khác hoặc không đọc/lưu gì), kèm lý do. */
export const NS_NOT_A_SOURCE: Readonly<Record<string, string>> = {
  codex: "gộp vào nguồn agents (chỉ đọc số giới hạn dùng)",
  controls: "đọc trạng thái máy khi tab mở, không lưu",
  ent: "đọc phiên phát/âm lượng/tải CPU, không lưu nội dung",
  peeks: "đọc trạng thái pin/phím khóa, không lưu",
  quick: "chỉ chạy khi bạn bấm, ảnh lưu vào thư mục bạn chọn",
  startup: "chỉ dấu vết lần chạy (thời điểm, phiên bản, thoát êm hay không) trong ~/.agent-island/run-state.json, không nội dung",
  ui: "chỉ lựa chọn hiển thị",
  updates: "xem mục kết nối: cập nhật",
};

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const num = (v: unknown, d: number): number => (typeof v === "number" && Number.isFinite(v) ? v : d);
const flag = (v: unknown, d: boolean): boolean => (typeof v === "boolean" ? v : d);

export function describeSources(snap: ConnSettingsSnapshot): DataSourceView[] {
  const m = rec(snap?.modules), f = rec(snap?.features);
  const mod = (id: string, d: boolean): boolean => (typeof m[id] === "boolean" ? (m[id] as boolean) : d);
  const inbox = rec(f.inbox), cal = rec(f.calendar), clip = rec(f.clip), tasks = rec(f.tasks), notes = rec(f.notes), focus = rec(f.focus), shelf = rec(f.shelf);
  const cu = rec(f.cu), media = rec(f.media), agents = rec(f.agents), phone = rec(f.pairing), la = rec(f.la), lnc = rec(f.lnc), prof = rec(f.profiles), priv = rec(f.priv), smart = rec(f.smart), work = rec(f.work);
  const dlog = rec(agents.decisionLog);
  const persistInbox = flag(inbox.persist, false), persistClip = flag(clip.persist, false);
  const shelfCopy = shelf.mode === "copy";
  const cleanMin = num(shelf.autoCleanMinutes, 240);
  const logOn = flag(dlog.enabled, true);

  return [
    { id: "notif", enabled: mod("notifications", false), defaultOn: false, keep: { kind: "session" }, settingsPage: "notify" },
    { id: "inbox", enabled: mod("inbox", true), defaultOn: true, variant: persistInbox ? "disk" : "ram", keep: persistInbox ? { kind: "days", n: num(inbox.retentionDaysMessages, 7), max: num(inbox.maxItems, 20000) } : { kind: "session" }, settingsPage: "inbox" },
    { id: "calendar", enabled: mod("calendar", false), defaultOn: false, keep: { kind: "window", n: num(cal.refreshMin, 15) }, settingsPage: "calendar" },
    { id: "clip", enabled: flag(clip.enabled, false), defaultOn: false, variant: persistClip ? "disk" : "ram", keep: { kind: "minutes", n: num(clip.ttlMinutes, 1440), max: num(clip.maxItems, 50) }, settingsPage: "tools" },
    { id: "tasks", enabled: flag(tasks.enabled, true), defaultOn: true, keep: { kind: "until-delete" }, settingsPage: "tools" },
    { id: "notes", enabled: flag(notes.enabled, true), defaultOn: true, keep: { kind: "until-delete" }, settingsPage: "tools" },
    { id: "focus", enabled: flag(focus.enabled, true), defaultOn: true, keep: { kind: "until-delete" }, settingsPage: "tools" },
    { id: "shelf", enabled: flag(shelf.enabled, true), defaultOn: true, variant: shelfCopy ? "copy" : "path", keep: shelfCopy && cleanMin > 0 ? { kind: "minutes", n: cleanMin } : { kind: "until-delete" }, settingsPage: "general" },
    { id: "lyrics", enabled: mod("lyrics", false) && flag(media.lyricsConsent, false), defaultOn: false, keep: { kind: "days", n: num(media.lyricsCacheDays, 30) }, settingsPage: "peeks" },
    { id: "agents", enabled: mod("agents", false), defaultOn: false, variant: logOn ? "log" : "nolog", keep: logOn ? { kind: "days", n: num(dlog.keepDays, 30) } : { kind: "session" }, settingsPage: "agents" },
    { id: "assistant", enabled: mod("assistant", true), defaultOn: true, keep: { kind: "until-delete" }, settingsPage: "assistant" },
    { id: "phone", enabled: flag(phone.enabled, false), defaultOn: false, keep: { kind: "days", n: num(phone.logKeepDays, 30) }, settingsPage: "agents" },
    { id: "la", enabled: flag(la.enabled, false) && mod("liveactivity", true), defaultOn: false, keep: { kind: "until-delete" }, settingsPage: "live" },
    { id: "launcher", enabled: flag(lnc.enabled, true), defaultOn: true, variant: flag(lnc.frecency, true) ? "history" : "nohistory", keep: flag(lnc.frecency, true) ? { kind: "until-delete" } : { kind: "none" }, settingsPage: "tools" },
    { id: "profiles", enabled: flag(prof.enabled, true), defaultOn: true, keep: { kind: "session" }, settingsPage: "profiles" },
    { id: "smart", enabled: flag(smart.enabled, true), defaultOn: true, keep: { kind: "session" }, settingsPage: "smart" },
    { id: "cu", enabled: flag(cu.enabled, false), defaultOn: false, keep: { kind: "until-delete" }, settingsPage: "cu" },
    { id: "work", enabled: flag(work.enabled, false), defaultOn: false, keep: { kind: "session" }, settingsPage: "assistant" },
    { id: "otp", enabled: true, defaultOn: true, keep: { kind: "minutes", n: num(priv.otpTtlMin, 5) }, settingsPage: "privacy" },
  ];
}
