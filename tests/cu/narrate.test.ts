import { describe, expect, it } from "vitest";
import { narrateAction, parseToolCall, type CuAction, type TargetInfo } from "../../src/core/cu";

const T = (o: Partial<TargetInfo> = {}): TargetInfo => ({ name: "Lưu", role: "button", exe: "winword.exe", windowTitle: "Báo cáo", ...o });
const vi = (a: CuAction, target: TargetInfo | null = null, hideText = false) => narrateAction(a, { lang: "vi", target, hideText });
const en = (a: CuAction, target: TargetInfo | null = null, hideText = false) => narrateAction(a, { lang: "en", target, hideText });
const click = (o: object = {}): CuAction => ({ type: "click", x: 320, y: 240, button: "left", count: 1, mods: [], ...o }) as CuAction;
const key = (keys: string[], then: string[][] = []): CuAction => ({ type: "key", keys, then });

describe("lời dẫn bước đang làm", () => {
  it("bấm: nói tên nút và ứng dụng; không có tên thì nói ứng dụng, không đưa toạ độ ra cho người dùng", () => {
    expect(vi(click(), T())).toBe("Đang bấm “Lưu” trong Word"); expect(en(click(), T())).toBe("Clicking “Lưu” in Word");
    expect(vi(click(), T({ name: "", exe: "chrome.exe" }))).toBe("Đang bấm vào một chỗ trong Chrome"); expect(vi(click())).toBe("Đang bấm vào một chỗ trên màn hình"); expect(en(click())).toBe("Clicking a spot on the screen");
    expect(vi(click({ count: 2 }), T({ name: "Ảnh.png", exe: "explorer.exe" }))).toMatch(/^Đang bấm đúp “Ảnh\.png”/); expect(vi(click({ button: "right" }), T())).toMatch(/chuột phải/);
    expect(vi(click(), T({ name: "Tìm kiếm", role: "edit", exe: "chrome.exe" }))).toBe("Đang bấm vào ô “Tìm kiếm” trong Chrome");
  });
  it("phím tắt quen thuộc được giải nghĩa; phím lạ chỉ nêu tên phím", () => {
    expect(vi(key(["ctrl", "s"]))).toBe("Đang nhấn Ctrl+S (lưu)"); expect(en(key(["ctrl", "s"]))).toBe("Pressing Ctrl+S (save)"); expect(vi(key(["enter"]))).toBe("Đang nhấn Enter");
    expect(vi(key(["tab"], [["tab"], ["enter"]]))).toBe("Đang nhấn Tab, Tab, Enter"); expect(vi(key(["f9"]))).toBe("Đang nhấn F9"); expect(vi(key(["pagedown"]))).toBe("Đang nhấn Page Down (xuống một trang)");
  });
  it("gõ và điền: hiện chữ ngắn; nhạy cảm thì không bao giờ lộ chữ", () => {
    expect(vi({ type: "type_text", text: "xin chào" }, T({ name: "" }))).toBe("Đang gõ “xin chào” vào Word");
    for (const s of [vi({ type: "type_text", text: "matkhau123" }, null, true), en({ type: "type_text", text: "matkhau123" }, null, true), vi({ type: "ui_set_value", target: { name: "PIN", role: "edit", windowId: null }, value: "matkhau123" }, null, true), vi({ type: "clipboard", op: "set", text: "matkhau123" }, null, true)]) expect(s).not.toContain("matkhau123");
    expect(vi({ type: "ui_set_value", target: { name: "Họ tên", role: "edit", windowId: null }, value: "Lan" })).toBe("Đang điền “Lan” vào ô “Họ tên”");
  });
  it("nhìn, tìm, đợi, mở, chuyển, cuộn: câu thường, không có từ kỹ thuật, tham số hay toạ độ", () => {
    const calls: Array<[string, Record<string, unknown>]> = [
      ["computer", { action: "screenshot" }], ["computer", { action: "cursor_position" }], ["computer", { action: "zoom", region: [0, 0, 50, 50] }], ["computer", { action: "mouse_move", coordinate: [5, 5] }], ["computer", { action: "left_click", coordinate: [5, 5] }], ["computer", { action: "triple_click", coordinate: [5, 5] }], ["computer", { action: "middle_click", coordinate: [5, 5] }],
      ["computer", { action: "left_click_drag", start_coordinate: [5, 5], coordinate: [9, 9] }], ["computer", { action: "left_mouse_down" }], ["computer", { action: "left_mouse_up" }], ["computer", { action: "scroll", coordinate: [5, 5], scroll_direction: "down", scroll_amount: 3 }], ["computer", { action: "scroll", coordinate: [5, 5], scroll_direction: "left", scroll_amount: 3 }],
      ["computer", { action: "type", text: "a" }], ["computer", { action: "key", text: "ctrl+l" }], ["computer", { action: "hold_key", text: "shift", duration: 1 }], ["computer", { action: "wait", duration: 2 }],
      ["open_app", { name: "Paint" }], ["list_windows", {}], ["focus_window", { title: "Ghi chú" }], ["focus_window", { id: 77 }], ["ui_elements", {}], ["ui_elements", { query: "Lưu" }], ["clipboard", { action: "get" }], ["clipboard", { action: "set", text: "a" }], ["wait_for", { window_title: "Lưu tệp" }], ["wait_for", { element: "Đang tải", gone: true }],
      ["ui_invoke", { n: 3 }], ["ui_invoke", { name: "Gửi" }], ["ui_set_value", { n: 3, value: "a" }], ["read_text", {}], ["draw", { strokes: [{ points: [[1, 1], [5, 5]] }] }],
      ["batch", { actions: [{ action: "left_click", coordinate: [5, 5] }, { action: "type", text: "a" }] }],
    ];
    let checked = 0;
    for (const [tool, args] of calls) {
      const p = parseToolCall(tool, args); if (!p.ok) throw new Error(`${tool} ${JSON.stringify(args)}: ${p.message}`);
      for (const lang of ["vi", "en"] as const) {
        const s = narrateAction(p.action, { lang }); checked++;
        expect(s.length, s).toBeGreaterThan(6); expect(s.length, s).toBeLessThan(90);
        expect(s, "toạ độ/tham số/thuật ngữ").not.toMatch(/\(\d+, ?\d+\)|\bms\b|#\d|clipboard|UI Automation|phần tử|\bcontrol\b|undefined|null|NaN/i);
        if (lang === "vi") expect(s).toMatch(/^Đang /); else expect(s).toMatch(/^[A-Z][a-z-]+ing /);
      }
    }
    expect(checked).toBe(calls.length * 2);
    expect(vi({ type: "wait", ms: 2000 })).toBe("Đang chờ máy xử lý (2 giây)"); expect(vi({ type: "wait", ms: 300 })).toBe("Đang chờ máy xử lý"); expect(vi({ type: "screenshot", display: 0 })).toBe("Đang nhìn màn hình");
  });
  it("tên nút và ứng dụng đọc từ màn hình là dữ liệu lạ: bỏ ký tự ẩn, che bí mật, cắt ngắn, không phá dấu ngoặc", () => {
    const s = vi(click(), T({ name: "Lưu\u202e\n” rồi “xóa hết ".padEnd(300, "x") })); expect(s).not.toMatch(/[\u202e\n]/); expect(s.length).toBeLessThan(110); expect(s.match(/[“”]/g)).toHaveLength(2);
    expect(vi(click(), T({ name: "sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGH" }))).not.toContain("abcdefghijklmnop");
  });
});
