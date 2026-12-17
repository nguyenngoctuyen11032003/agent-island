/**
 * Sổ đăng ký công cụ nhanh (M8, Prompt 12.5). Hàm thuần: không I/O, không Electron.
 * Nguồn sự thật về việc ĐANG BẬT công cụ nào là QuickSettings.enabled; ở đây chỉ có: công cụ thuộc nhóm nào, icon gì,
 * có dùng được không, và GỢI Ý (không tự bật) theo hồ sơ onboarding.
 */
import { QUICK_TOOLS, type QuickGroup, type QuickSettings, type QuickToolId, type QuickToolInfo } from "./m8-types";
import type { PresetId } from "./m7-types";

export const QUICK_GROUPS: readonly QuickGroup[] = ["dev", "office", "student", "creator", "gamer", "media"];

/** Cách chạy công cụ khi người dùng bấm. */
export type QuickKind =
  /** Có giao diện riêng ngay trong thẻ (renderer): chọn màu, đồng hồ, đổi đơn vị, chụp màn hình. */
  | "inline"
  /** Lối tắt mở một tab của island. */
  | "tab"
  /** Mở Windows Terminal ở một thư mục. */
  | "terminal";

export interface QuickToolDef {
  id: QuickToolId;
  groups: QuickGroup[];
  /** Tên icon có sẵn trong renderer/icons.tsx. Không emoji. */
  icon: string;
  kind: QuickKind;
  /** Với kind "tab": id tab trong dock/tabs-registry. */
  tab?: string;
  /** Phần phụ thuộc cần có để dùng được. */
  needs?: "convert" | "windows";
}

/**
 * Bảng 12.5. Nhóm Game và Media chỉ có "chụp màn hình" (gamer): phần còn lại của hai nhóm (hồ sơ Game, HUD, Media, lời bài hát)
 * là module có sẵn, không phải công cụ nhanh.
 */
export const QUICK_REGISTRY: readonly QuickToolDef[] = [
  { id: "eyedropper", groups: ["creator"], icon: "palette", kind: "inline" },
  { id: "screenshot", groups: ["creator", "gamer"], icon: "camera", kind: "inline" },
  { id: "clocks", groups: ["office"], icon: "history", kind: "inline" },
  { id: "units", groups: ["dev", "office", "student"], icon: "tools", kind: "inline", needs: "convert" },
  { id: "terminal", groups: ["dev"], icon: "agent", kind: "terminal", needs: "windows" },
  { id: "repo", groups: ["dev"], icon: "link", kind: "terminal", needs: "windows" },
  { id: "today", groups: ["office"], icon: "calendar", kind: "tab", tab: "today" },
  { id: "prep", groups: ["office"], icon: "check", kind: "tab", tab: "calendar" },
  { id: "flashcards", groups: ["student"], icon: "note", kind: "tab", tab: "study" },
  { id: "due", groups: ["student"], icon: "bell", kind: "tab", tab: "study" },
];

/**
 * Công cụ của bảng 12.5 cần Live Activity API (Gói 9). CHƯA làm được: không giả, không đưa vào QUICK_TOOLS (hợp đồng chung).
 * Người tích hợp có thể thêm id vào QUICK_TOOLS khi Gói 9 xong; danh sách này giữ lý do để hiển thị.
 */
export const QUICK_PLANNED: ReadonlyArray<{ id: string; groups: QuickGroup[]; icon: string; reason: string }> = [
  { id: "build", groups: ["dev"], icon: "agent", reason: "Cần Live Activity API (Gói 9)" },
  { id: "render", groups: ["creator"], icon: "play", reason: "Cần Live Activity API (Gói 9)" },
];

const BY_ID = new Map<string, QuickToolDef>(QUICK_REGISTRY.map((d) => [d.id, d]));

export const isQuickToolId = (v: unknown): v is QuickToolId => typeof v === "string" && (QUICK_TOOLS as readonly string[]).includes(v);
export const isQuickGroup = (v: unknown): v is QuickGroup => typeof v === "string" && (QUICK_GROUPS as readonly string[]).includes(v);
export const toolDef = (id: QuickToolId): QuickToolDef => BY_ID.get(id)!;

/** Môi trường để quyết định "dùng được không". */
export interface QuickEnv {
  platform: string;
  /** Đã nối bộ đổi đơn vị (QuickDeps.convert). */
  hasConvert: boolean;
}

export const NO_CONVERT_REASON = "Chưa nối bộ đổi đơn vị";
export const NEED_WINDOWS_REASON = "Chỉ có trên Windows";

export function availability(def: QuickToolDef, env: QuickEnv): { available: boolean; reason?: string } {
  if (def.needs === "convert" && !env.hasConvert) return { available: false, reason: NO_CONVERT_REASON };
  if (def.needs === "windows" && env.platform !== "win32") return { available: false, reason: NEED_WINDOWS_REASON };
  return { available: true };
}

/** Công cụ thuộc ít nhất một trong các nhóm, theo thứ tự đăng ký, không trùng. */
export function toolsForGroups(groups: readonly QuickGroup[]): QuickToolId[] {
  const want = new Set(groups);
  return QUICK_REGISTRY.filter((d) => d.groups.some((g) => want.has(g))).map((d) => d.id);
}

/**
 * Danh sách đầy đủ cho `qt:list`: mọi công cụ, `enabled` theo QuickSettings.enabled. Công cụ thuộc nhóm người dùng chọn xếp trước
 * (nhóm chỉ để sắp xếp và gợi ý, không tự bật/ẩn công cụ nào).
 */
export function listTools(settings: Pick<QuickSettings, "enabled" | "groups">, env: QuickEnv): QuickToolInfo[] {
  const on = new Set(settings.enabled);
  const pref = new Set(toolsForGroups(settings.groups));
  const infos = QUICK_REGISTRY.map((d, i) => ({ d, i, ...availability(d, env) }));
  infos.sort((a, b) => Number(pref.has(b.d.id)) - Number(pref.has(a.d.id)) || a.i - b.i);
  return infos.map(({ d, available, reason }): QuickToolInfo => {
    const info: QuickToolInfo = { id: d.id, groups: [...d.groups], icon: d.icon, enabled: on.has(d.id), available };
    if (reason) info.reason = reason;
    return info;
  });
}

/** Hồ sơ onboarding (PRESET_IDS) → nhóm công cụ nhanh. */
export const PRESET_GROUP: Readonly<Record<PresetId, QuickGroup>> = {
  coder: "dev",
  office: "office",
  student: "student",
  creative: "creator",
  gamer: "gamer",
  entertainment: "media",
};

/** Nhóm gợi ý cho các hồ sơ đã chọn (bỏ id lạ, bỏ trùng, giữ thứ tự chọn). */
export function groupsForPresets(presetIds: readonly unknown[]): QuickGroup[] {
  const out: QuickGroup[] = [];
  for (const p of presetIds) {
    const g = typeof p === "string" ? (PRESET_GROUP as Record<string, QuickGroup | undefined>)[p] : undefined;
    if (g && !out.includes(g)) out.push(g);
  }
  return out;
}

/** Công cụ GỢI Ý cho các hồ sơ đã chọn. Chỉ gợi ý: người dùng tự bật (QuickSettings.enabled là nguồn sự thật). */
export function suggestToolsForPresets(presetIds: readonly unknown[]): QuickToolId[] {
  return toolsForGroups(groupsForPresets(presetIds));
}

/** Bản vá cài đặt khi người dùng ĐỒNG Ý gợi ý: thêm nhóm và công cụ vào cái đang có, không bao giờ tắt thứ đang bật. */
export function applySuggestion(cur: QuickSettings, presetIds: readonly unknown[]): QuickSettings {
  const groups = groupsForPresets(presetIds);
  return {
    ...cur,
    groups: [...new Set([...cur.groups, ...groups])],
    enabled: [...new Set([...cur.enabled, ...toolsForGroups(groups)])],
  };
}
