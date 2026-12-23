import { HOTKEY_KEYS, type HotkeyKey } from "../../../core/hotkey";

const LABELS: Record<HotkeyKey, [string, string]> = {
  hotkey: ["Mở hoặc đóng island", "Open or close the island"],
  assistantHotkey: ["Trợ lý", "Assistant"],
  liveHotkey: ["Trò chuyện trực tiếp", "Live conversation"],
  voiceHotkey: ["Giọng nói", "Voice"],
  launcherHotkey: ["Trình khởi chạy", "Launcher"],
};

/**
 * Phím tắt nằm trong mảnh cài đặt (`features.*`), trừ phím của chính ô đang ghi (`self`). Mọi ô ghi phím dùng chung danh sách này
 * để báo trùng ngay khi ghi, thay vì để phím đăng ký hỏng âm thầm. Chỉ giữ phím đã đặt.
 */
export type FeatureHotkeyId = "focus" | "note" | "orbchat" | "nextNeeds" | "profile" | "cuStop";
export function featureHotkeys(settings: Record<string, unknown>, vi: boolean, self?: FeatureHotkeyId): Array<{ label: string; v: string }> {
  const str = (x: unknown) => (typeof x === "string" ? x : "");
  const sub = (x: unknown): Record<string, unknown> => (x && typeof x === "object" ? (x as Record<string, unknown>) : {});
  const feat = (ns: string): Record<string, unknown> => {
    const f = settings.features;
    const r = f && typeof f === "object" ? (f as Record<string, unknown>)[ns] : undefined;
    return r && typeof r === "object" ? (r as Record<string, unknown>) : {};
  };
  const out: Array<{ id: FeatureHotkeyId; label: string; v: string }> = [];
  out.push({ id: "focus", label: vi ? "Tập trung vào island" : "Focus the island", v: str(feat("ui").focusHotkey) });
  out.push({ id: "note", label: vi ? "Ghi chú nhanh" : "Quick note", v: str(feat("notes").quickHotkey) });
  out.push({ id: "orbchat", label: vi ? "Trò chuyện với AI (bóng)" : "Chat with AI (orb)", v: feat("orbchat").enabled === false ? "" : str(feat("orbchat").hotkey) });
  out.push({ id: "nextNeeds", label: vi ? "Tới agent cần bạn" : "Go to the agent that needs you", v: str(sub(feat("agents").sessions).nextNeedsHotkey) });
  out.push({ id: "profile", label: vi ? "Đổi hồ sơ" : "Switch profile", v: str(feat("profiles").hotkey) });
  out.push({ id: "cuStop", label: vi ? "Dừng điều khiển máy" : "Stop computer control", v: str(feat("cu").hotkey) });
  return out.filter((o) => o.v && o.id !== self).map(({ label, v }) => ({ label, v }));
}

/** 5 phím toàn cục cấp gốc đã đặt. */
export const coreHotkeys = (settings: Record<string, unknown>, vi: boolean): Array<{ label: string; v: string }> =>
  HOTKEY_KEYS.map((k) => ({ label: LABELS[k][vi ? 0 : 1], v: typeof settings[k] === "string" ? (settings[k] as string) : "" })).filter((o) => o.v);

/** Mọi phím đã dùng ngoài phím đổi hồ sơ (ô ghi phím của Hồ sơ, A6-09). */
export const profileOtherHotkeys = (settings: Record<string, unknown>, vi: boolean) => [...coreHotkeys(settings, vi), ...featureHotkeys(settings, vi, "profile")];
