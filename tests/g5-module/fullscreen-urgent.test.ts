import { describe, expect, it } from "vitest";
import { decideSmart, fullscreenWindowAction, initialSmartMemory, type SmartInput } from "../../src/core/smart-decide";
import { DEFAULT_SMART_SETTINGS } from "../../src/core/smart-settings";

// B1: "ẩn khi toàn màn hình" không được che thẻ xin quyền/câu hỏi mức khẩn (mức 4) của agent.
const IN = (p: Partial<SmartInput> = {}): SmartInput => ({ settings: { ...DEFAULT_SMART_SETTINGS }, fgExe: "", game: false, pinned: false, assistant: "idle", captureNow: false, ...p });
const state = (p: Partial<SmartInput>) => decideSmart(IN(p), initialSmartMemory(0), 0).state;

describe("B1: quyết định chế độ island khi toàn màn hình + việc khẩn", () => {
  it("toàn màn hình + mức 4: Orb (lý do fullscreen), không ẩn hẳn", () => {
    expect(state({ fullscreen: true, attention: 4 })).toMatchObject({ mode: "orb", reason: "fullscreen", attention: 4 });
  });
  it("toàn màn hình + mức ≤ 3: vẫn như cũ (không phải orb vì khẩn)", () => {
    expect(state({ fullscreen: true, attention: 3 }).mode).toBe("normal");
    expect(state({ fullscreen: true, attention: 0 }).mode).toBe("normal");
  });
  it("không toàn màn hình + mức 4: không đổi chế độ", () => {
    expect(state({ fullscreen: false, attention: 4 }).mode).toBe("normal");
  });
  it("ghi đè 'ẩn' cho ứng dụng và ẩn khi chụp vẫn thắng việc khẩn", () => {
    const s = { ...DEFAULT_SMART_SETTINGS, overrides: [{ app: "vlc", mode: "hidden" as const }] };
    expect(state({ settings: s, fgExe: "vlc", fullscreen: true, attention: 4 })).toMatchObject({ mode: "hidden", reason: "user" });
  });
  it("hết khẩn: quay lại sau độ trễ thoát fullscreen, không nhấp nháy", () => {
    const a = decideSmart(IN({ fullscreen: true, attention: 4 }), initialSmartMemory(0), 0);
    const b = decideSmart(IN({ fullscreen: true, attention: 0 }), a.memory, 100);
    expect(b.state.mode).toBe("orb"); // đang chờ độ trễ
    expect(b.wakeAt).not.toBeNull();
  });
});

describe("B1: hành động của cửa sổ island khi toàn màn hình (hàm thuần)", () => {
  const base = { fsActive: true, held: "normal" as const, assistantLive: false, urgent: false };
  it("toàn màn hình, không gì đặc biệt → ẩn (hành vi cũ)", () => { expect(fullscreenWindowAction(base)).toBe("hide"); });
  it("toàn màn hình + khẩn (smart bật → orb) → hiện", () => { expect(fullscreenWindowAction({ ...base, held: "orb", urgent: true })).toBe("show"); });
  it("toàn màn hình + khẩn (smart tắt, vẫn normal) → hiện thu gọn, không ẩn", () => { expect(fullscreenWindowAction({ ...base, urgent: true })).toBe("show"); });
  it("toàn màn hình + khẩn nhưng đang ẩn vì chụp/ghi đè → giữ ẩn", () => { expect(fullscreenWindowAction({ ...base, held: "hidden", urgent: true })).toBe("hide"); });
  it("Live đang mở vẫn hiện như cũ; orb luôn hiện", () => {
    expect(fullscreenWindowAction({ ...base, assistantLive: true })).toBe("show");
    expect(fullscreenWindowAction({ ...base, held: "orb" })).toBe("show");
  });
  it("hết toàn màn hình: hiện lại, trừ khi smart đang giữ ẩn", () => {
    expect(fullscreenWindowAction({ ...base, fsActive: false })).toBe("show");
    expect(fullscreenWindowAction({ ...base, fsActive: false, held: "hidden" })).toBe("leave");
  });
});
