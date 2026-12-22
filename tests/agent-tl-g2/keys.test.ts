import { describe, expect, it } from "vitest";
import { isSearchShortcut, isTypingTarget, rowKeyAction, searchKeyAction } from "../../src/renderer/agents/board/keys";

const k = (key: string, o: Partial<{ ctrlKey: boolean; altKey: boolean; metaKey: boolean; shiftKey: boolean; isComposing: boolean; keyCode: number }> = {}) => ({ key, ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, ...o });
const row = { onRow: true, needs: false };

describe("G2-3 phím trên hàng phiên (roving tabindex)", () => {
  it("mũi tên/Home/End điều hướng; Enter và Space mở timeline", () => {
    expect(rowKeyAction(k("ArrowDown"), row)).toEqual({ type: "nav", dir: 1 });
    expect(rowKeyAction(k("ArrowUp"), row)).toEqual({ type: "nav", dir: -1 });
    expect(rowKeyAction(k("Home"), row)).toEqual({ type: "nav", dir: "first" });
    expect(rowKeyAction(k("End"), row)).toEqual({ type: "nav", dir: "last" });
    expect(rowKeyAction(k("Enter"), row)).toEqual({ type: "open" });
    expect(rowKeyAction(k(" "), row)).toEqual({ type: "open" });
  });
  it("P ghim, H ẩn, O mở cửa sổ, R/F2 đổi tên (không phân biệt hoa thường)", () => {
    expect(rowKeyAction(k("p"), row)).toEqual({ type: "pin" });
    expect(rowKeyAction(k("P", { shiftKey: true }), row)).toEqual({ type: "pin" });
    expect(rowKeyAction(k("h"), row)).toEqual({ type: "hide" });
    expect(rowKeyAction(k("o"), row)).toEqual({ type: "jump" });
    expect(rowKeyAction(k("r"), row)).toEqual({ type: "rename" });
    expect(rowKeyAction(k("F2"), row)).toEqual({ type: "rename" });
  });
  it("Z (nhắc lại sau) chỉ có tác dụng với phiên Cần bạn", () => {
    expect(rowKeyAction(k("z"), row)).toBeNull();
    expect(rowKeyAction(k("z"), { onRow: true, needs: true })).toEqual({ type: "snooze" });
  });
  it("không nuốt phím: có Ctrl/Alt/Meta, đang soạn bộ gõ, hoặc phím không phải từ chính hàng (đang gõ ở ô nhập con)", () => {
    expect(rowKeyAction(k("p", { ctrlKey: true }), row)).toBeNull();
    expect(rowKeyAction(k("h", { altKey: true }), row)).toBeNull();
    expect(rowKeyAction(k("o", { metaKey: true }), row)).toBeNull();
    expect(rowKeyAction(k("p", { isComposing: true }), row)).toBeNull();
    expect(rowKeyAction(k("Process", { keyCode: 229 }), row)).toBeNull();
    expect(rowKeyAction(k("p"), { onRow: false, needs: false })).toBeNull();
    expect(rowKeyAction(k("ArrowDown"), { onRow: false, needs: false })).toBeNull();
    expect(rowKeyAction(k("ArrowDown", { shiftKey: true }), row)).toBeNull();
  });
  it("phím lạ → null (Tab đi tiếp theo mặc định của trình duyệt)", () => {
    expect(rowKeyAction(k("Tab"), row)).toBeNull();
    expect(rowKeyAction(k("x"), row)).toBeNull();
  });
});

describe("G2-1 phím tìm kiếm", () => {
  it("/ hoặc Ctrl+F khi không gõ ở đâu khác → focus ô tìm", () => {
    expect(isSearchShortcut(k("/"), false)).toBe(true);
    expect(isSearchShortcut(k("f", { ctrlKey: true }), false)).toBe(true);
    expect(isSearchShortcut(k("F", { ctrlKey: true }), false)).toBe(true);
  });
  it("không cướp '/' khi đang gõ vào ô nhập/vùng soạn thảo; không bắt Ctrl+Shift+F / Alt", () => {
    expect(isSearchShortcut(k("/"), true)).toBe(false);
    expect(isSearchShortcut(k("f", { ctrlKey: true }), true)).toBe(false);
    expect(isSearchShortcut(k("/", { ctrlKey: true }), false)).toBe(false);
    expect(isSearchShortcut(k("f", { ctrlKey: true, shiftKey: true }), false)).toBe(false);
    expect(isSearchShortcut(k("f", { ctrlKey: true, altKey: true }), false)).toBe(false);
    expect(isSearchShortcut(k("/", { isComposing: true }), false)).toBe(false);
  });
  it("isTypingTarget: input chữ, textarea, select, contenteditable; không phải nút/checkbox", () => {
    expect(isTypingTarget({ tagName: "INPUT", type: "text" })).toBe(true);
    expect(isTypingTarget({ tagName: "INPUT" })).toBe(true);
    expect(isTypingTarget({ tagName: "TEXTAREA" })).toBe(true);
    expect(isTypingTarget({ tagName: "SELECT" })).toBe(true);
    expect(isTypingTarget({ tagName: "DIV", isContentEditable: true })).toBe(true);
    expect(isTypingTarget({ tagName: "INPUT", type: "checkbox" })).toBe(false);
    expect(isTypingTarget({ tagName: "BUTTON" })).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
  it("Esc: có chữ → xóa (và tiêu thụ phím để island không thu lại); rỗng → rời ô", () => {
    expect(searchKeyAction(k("Escape"), "abc")).toBe("clear");
    expect(searchKeyAction(k("Escape"), "")).toBe("blur");
    expect(searchKeyAction(k("ArrowDown"), "abc")).toBe("toFirst");
    expect(searchKeyAction(k("Enter"), "abc")).toBe("toFirst");
    expect(searchKeyAction(k("a"), "abc")).toBeNull();
  });
  it("đang soạn bằng bộ gõ thì Esc/Enter/mũi tên thuộc về bộ gõ", () => {
    expect(searchKeyAction(k("Escape", { isComposing: true }), "abc")).toBeNull();
    expect(searchKeyAction(k("Enter", { keyCode: 229 }), "abc")).toBeNull();
  });
});
