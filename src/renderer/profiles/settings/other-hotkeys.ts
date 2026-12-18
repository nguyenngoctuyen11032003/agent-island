import { HOTKEY_KEYS, type HotkeyKey } from "../../../core/hotkey";

const LABELS: Record<HotkeyKey, [string, string]> = {
  hotkey: ["Mở hoặc đóng island", "Open or close the island"],
  assistantHotkey: ["Trợ lý", "Assistant"],
  liveHotkey: ["Trò chuyện trực tiếp", "Live conversation"],
  voiceHotkey: ["Giọng nói", "Voice"],
  launcherHotkey: ["Trình khởi chạy", "Launcher"],
};

/**
 * Danh sách đầy đủ phím tắt đã dùng ở nơi khác (để ô ghi phím của Hồ sơ phát hiện trùng, A6-09): 5 phím toàn cục
 * + phím "tập trung vào island" + phím ghi chú nhanh. Chỉ giữ phím đã đặt.
 */
export function profileOtherHotkeys(settings: Record<string, unknown>, vi: boolean): Array<{ label: string; v: string }> {
  const str = (x: unknown) => (typeof x === "string" ? x : "");
  const feat = (ns: string): Record<string, unknown> => {
    const f = settings.features;
    const r = f && typeof f === "object" ? (f as Record<string, unknown>)[ns] : undefined;
    return r && typeof r === "object" ? (r as Record<string, unknown>) : {};
  };
  const out = HOTKEY_KEYS.map((k) => ({ label: LABELS[k][vi ? 0 : 1], v: str(settings[k]) }));
  out.push({ label: vi ? "Tập trung vào island" : "Focus the island", v: str(feat("input").focusHotkey) });
  out.push({ label: vi ? "Ghi chú nhanh" : "Quick note", v: str(feat("notes").quickHotkey) });
  out.push({ label: vi ? "Trò chuyện với AI (bóng)" : "Chat with AI (orb)", v: feat("orbchat").enabled === false ? "" : str(feat("orbchat").hotkey) });
  return out.filter((o) => o.v);
}
