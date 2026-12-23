/**
 * Bộ mặc định theo nhóm người dùng (Prompt 16.2, 12.5). Hàm thuần: không I/O, không Electron.
 * Mỗi preset CHỈ bật vài mục để giao diện sạch; mọi thứ khác vẫn nằm trong Cài đặt.
 * Preset không bao giờ đụng bí mật, tài khoản, sự đồng ý (consent) hay đường dẫn: chỉ module, tab trên dock và hồ sơ ngữ cảnh.
 */
import { CONTEXT_TABS, PINNABLE_TABS } from "./dock-smart";
import { PRESET_IDS, type PresetDef, type PresetId } from "./m7-types";

export { PRESET_IDS };
export type { PresetDef, PresetId };

/**
 * Tab có nút riêng trên dock (src/renderer/dock-tabs.ts CORE_DOCK + tab tính năng src/renderer/tabs/*.ts, trừ tab đã gộp).
 * "today" là nút Lịch (chứa Hôm nay + Lịch), "inbox" chứa Hộp thư + Thông báo. Test đối chiếu với nguồn thật.
 */
export const KNOWN_TABS: readonly string[] = [
  "assistant", "agents", "timer", "notes", "clip", "shelf", "system",
  "today", "controls", "inbox", "lyrics", "quick",
];

/** Id module cài đặt (DEFAULTS.modules trong src/main/settings.ts). Test đối chiếu với nguồn thật. */
export const KNOWN_MODULES: readonly string[] = [
  "agents", "media", "calls", "system", "pomodoro", "notes", "clipboard", "assistant",
  "calendar", "controls", "peeks", "notifications", "lyrics", "updater", "codex", "inbox", "profile",
];

/** Hồ sơ ngữ cảnh dựng sẵn (BUILTIN_PRIMARY + BUILTIN_OVERLAYS trong profile-types.ts). */
export const KNOWN_PROFILES: readonly string[] = ["normal", "meeting", "focus", "presenting", "movie", "game", "sleep", "away", "low-battery", "private-share"];

/**
 * Mỗi nhóm = bộ tab chuyên biệt của lĩnh vực đó; chọn nhiều nhóm thì hợp (union). Tab ngữ cảnh (CONTEXT_TABS: agent, clip, kệ, hộp thư,
 * lời bài hát) vẫn tự hiện khi có dữ liệu dù không thuộc nhóm nào. Bộ lõi 4 nút (Trợ lý, Hẹn giờ, Ghi chú, Hệ thống)
 * là mặc định cho mọi người nên các nhóm chỉ giữ phần liên quan.
 */
export const PRESETS: readonly PresetDef[] = [
  // Lập trình: phiên agent, trợ lý, đồng hồ tập trung, ghi chú, tài nguyên máy, lịch sử clipboard cho đoạn mã.
  { id: "coder", modules: ["agents", "codex", "assistant", "pomodoro", "notes", "system", "clipboard"], tabs: ["agents", "assistant", "timer", "notes", "system", "clip"], profiles: ["focus", "meeting"] },
  // Văn phòng: lịch + việc hôm nay, hộp thư và thông báo, họp, clipboard.
  { id: "office", modules: ["calendar", "inbox", "notifications", "profile", "pomodoro", "notes", "assistant", "clipboard"], tabs: ["today", "inbox", "timer", "notes", "assistant", "clip"], profiles: ["meeting", "presenting", "focus"] },
  // Học sinh, sinh viên: hạn nộp bài, Pomodoro theo môn, lịch, ghi chú.
  { id: "student", modules: ["pomodoro", "calendar", "notes", "assistant"], tabs: ["timer", "today", "notes", "assistant"], profiles: ["focus"] },
  // Sáng tạo: clipboard, kệ tạm, điều khiển nhanh.
  { id: "creative", modules: ["clipboard", "controls", "notes", "assistant"], tabs: ["clip", "shelf", "controls", "notes", "assistant"], profiles: ["focus", "presenting"] },
  // Game thủ: hồ sơ Game, điều khiển nhanh, tài nguyên máy.
  { id: "gamer", modules: ["peeks", "media", "system", "controls"], tabs: ["system", "controls", "assistant"], profiles: ["game"] },
  // Giải trí: nhạc, lời bài hát (vẫn cần đồng ý riêng để gọi mạng), điều khiển nhanh, hồ sơ Xem phim.
  { id: "entertainment", modules: ["media", "lyrics", "peeks", "controls"], tabs: ["lyrics", "controls", "shelf", "assistant"], profiles: ["movie"] },
];

export function presetById(id: string): PresetDef | undefined {
  return PRESETS.find((p) => p.id === id);
}

export const isPresetId = (v: unknown): v is PresetId => typeof v === "string" && (PRESET_IDS as readonly string[]).includes(v);

/** Phần của Settings mà preset đọc. */
export interface PresetInput {
  modules: Record<string, boolean>;
  tabOrder: string[];
  hiddenTabs: string[];
  pinnedTabs?: string[];
  features?: { profiles?: { builtinPatch?: Record<string, { enabled?: boolean } & Record<string, unknown>> } };
}

/** Bản vá gửi settings:set. Chỉ có các khóa thật sự đổi. */
export interface PresetPatch {
  modules?: Record<string, boolean>;
  tabOrder?: string[];
  hiddenTabs?: string[];
  pinnedTabs?: string[];
  features?: { profiles: { builtinPatch: Record<string, Record<string, unknown>> } };
}

export interface ApplyOptions {
  /** Ẩn các tab không thuộc preset (chỉ nên dùng khi người dùng chưa tự sắp tab, ví dụ lần chạy đầu). Mặc định false. */
  hideOthers?: boolean;
}

/** Gộp id hợp lệ, bỏ trùng, giữ thứ tự người dùng chọn. */
export function cleanPresetIds(ids: unknown): PresetId[] {
  if (!Array.isArray(ids)) return [];
  const out: PresetId[] = [];
  for (const v of ids.slice(0, 32)) if (isPresetId(v) && !out.includes(v)) out.push(v);
  return out;
}

/**
 * Gộp nhiều preset thành MỘT bản vá: hợp các module, tab, hồ sơ. KHÔNG BAO GIỜ tắt thứ người dùng đã bật
 * (module chỉ được đặt true; tab người dùng đã sắp giữ nguyên chỗ; hồ sơ chỉ được bật lại).
 */
export function applyPresets(settings: PresetInput, ids: readonly string[], opts: ApplyOptions = {}): PresetPatch {
  const defs = cleanPresetIds(ids).map((id) => presetById(id)!);
  if (!defs.length) return {};
  const patch: PresetPatch = {};

  const modules: Record<string, boolean> = {};
  for (const d of defs) for (const m of d.modules) if (settings.modules?.[m] !== true) modules[m] = true;
  if (Object.keys(modules).length) patch.modules = modules;

  const wanted: string[] = [];
  for (const d of defs) for (const t of d.tabs) if (!wanted.includes(t)) wanted.push(t);
  const order = Array.isArray(settings.tabOrder) ? settings.tabOrder : [];
  const nextOrder = order.length === 0 ? wanted : [...order, ...wanted.filter((t) => !order.includes(t))];
  if (JSON.stringify(nextOrder) !== JSON.stringify(order)) patch.tabOrder = nextOrder;

  const hidden = Array.isArray(settings.hiddenTabs) ? settings.hiddenTabs : [];
  let nextHidden = hidden.filter((t) => !wanted.includes(t));
  // Tab ngữ cảnh không bị ẩn: chúng tự hiện khi có dữ liệu thật và tự biến mất khi hết.
  if (opts.hideOthers) for (const t of KNOWN_TABS) if (!wanted.includes(t) && !CONTEXT_TABS.includes(t) && !nextHidden.includes(t)) nextHidden.push(t);
  nextHidden = [...new Set(nextHidden)];
  if (JSON.stringify(nextHidden) !== JSON.stringify(hidden)) patch.hiddenTabs = nextHidden;

  // Tab ngữ cảnh thuộc nhóm đã chọn được GHIM: hiện luôn trên dock (không đợi có dữ liệu) — "chọn nhóm nào hiện đúng tab của nhóm đó".
  const pinned = Array.isArray(settings.pinnedTabs) ? settings.pinnedTabs : [];
  const nextPinned = [...pinned, ...wanted.filter((t) => PINNABLE_TABS.includes(t) && !pinned.includes(t))];
  if (nextPinned.length !== pinned.length) patch.pinnedTabs = nextPinned;

  // Hồ sơ gợi ý: tất cả đang bật theo mặc định, nên chỉ bật lại hồ sơ người dùng đã tắt. Giữ nguyên các tinh chỉnh khác của họ.
  const cur = settings.features?.profiles?.builtinPatch ?? {};
  const reenable: Record<string, Record<string, unknown>> = {};
  for (const d of defs) for (const p of d.profiles) {
    if (cur[p]?.enabled === false && p !== "normal") reenable[p] = { ...cur[p], enabled: true };
  }
  if (Object.keys(reenable).length) patch.features = { profiles: { builtinPatch: { ...cur, ...reenable } } };

  return patch;
}

/**
 * Bản vá NGƯỢC của `patch` tính trên `settings` (cài đặt trước khi áp): gửi lại là về đúng như cũ. Dùng khi người dùng đổi ý trong màn làm quen
 * (chọn nhầm Lập trình rồi đổi sang Học sinh): `applyPresets` chỉ biết thêm, không tự gỡ thứ của nhóm chọn nhầm.
 */
export function undoPresetPatch(settings: PresetInput, patch: PresetPatch): PresetPatch {
  const out: PresetPatch = {};
  if (patch.modules) out.modules = Object.fromEntries(Object.keys(patch.modules).map((m) => [m, settings.modules?.[m] === true]));
  for (const k of ["tabOrder", "hiddenTabs", "pinnedTabs"] as const) if (patch[k]) out[k] = [...(settings[k] ?? [])];
  if (patch.features) out.features = { profiles: { builtinPatch: structuredClone(settings.features?.profiles?.builtinPatch ?? {}) } };
  return out;
}
