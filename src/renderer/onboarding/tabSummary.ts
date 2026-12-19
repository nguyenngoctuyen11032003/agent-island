/**
 * Tóm tắt "Sẽ hiện các tab: ..." theo nhóm đã chọn ở bước "Bạn làm gì?". Hàm THUẦN (có test), dùng đúng nguồn của dock:
 * bộ lõi BASE_TABS (luôn có), tab của nhóm (presets.ts, KỂ CẢ tab ngữ cảnh như Clipboard/Kệ/Hộp thư: nhóm đã chọn thì được ghim, hiện luôn)
 * và các tab ngữ cảnh còn lại (CONTEXT_TABS, dock-smart.ts, chỉ tự hiện khi có dữ liệu).
 */
import { BASE_TABS, CONTEXT_TABS, MERGED_INTO, PINNABLE_TABS } from "../../core/dock-smart";
import { cleanPresetIds, KNOWN_TABS, presetById } from "../../core/presets";

export interface TabSummary {
  /** Bộ mặc định phổ quát: luôn hiện (4 nút). */
  always: string[];
  /** Tab thêm theo nhóm đã chọn (không trùng bộ lõi), đã gộp nút phụ vào nút chủ; gồm cả tab ngữ cảnh của nhóm (được ghim, hiện luôn). */
  chosen: string[];
  /** Tab ngữ cảnh CHƯA thuộc nhóm nào đã chọn: không chiếm chỗ, tự hiện khi có dữ liệu thật (phiên agent, clip, tệp trên kệ, thư, lời bài hát). */
  auto: string[];
}

/** Tab ngữ cảnh nêu cho người dùng (live activity là tính năng cho nhà phát triển nên không nêu ở đây). */
export const AUTO_TABS: readonly string[] = CONTEXT_TABS.filter((t) => t !== "liveact");

/** `agents:false` (người dùng trả lời "không dùng agent"): tab Agent không được ghim nên không nêu trong nhóm đã chọn. */
export function tabSummary(presetIds: readonly string[], opts: { agents?: boolean } = {}): TabSummary {
  const chosen: string[] = [];
  for (const id of cleanPresetIds(presetIds)) {
    for (const raw of presetById(id)?.tabs ?? []) {
      const tab = MERGED_INTO[raw] ?? raw;
      if (!KNOWN_TABS.includes(tab) || BASE_TABS.includes(tab) || chosen.includes(tab)) continue;
      if (CONTEXT_TABS.includes(tab) && (!PINNABLE_TABS.includes(tab) || (tab === "agents" && opts.agents === false))) continue;
      chosen.push(tab);
    }
  }
  return { always: [...BASE_TABS], chosen, auto: AUTO_TABS.filter((t) => !chosen.includes(t)) };
}

/** Mọi id tab mà tabSummary có thể trả (để test kiểm đủ nhãn i18n). */
export function allSummaryTabs(): string[] {
  return [...new Set([...BASE_TABS, ...KNOWN_TABS.map((t) => MERGED_INTO[t] ?? t), ...AUTO_TABS])];
}
