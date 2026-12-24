import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { watchFieldFocus } from "../../src/renderer/keyboard";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

// Island không nhận bàn phím mặc định. Bấm một nút làm ô nhập TỰ hiện con trỏ (tìm trong Lịch sử, đổi tên...) thì phải xin bàn phím,
// không thì con trỏ nhấp nháy mà chữ đi sang ứng dụng khác cho tới khi người dùng bấm lần thứ hai.
describe("watchFieldFocus: ô nhập tự nhận con trỏ sau một cú bấm", () => {
  const el = (tagName: string, type = "") => ({ tagName, type, isContentEditable: false });
  function setup(hasFocus = false) {
    const h: Record<string, () => void> = {};
    const button = el("BUTTON");
    const d = { activeElement: button as unknown, hasFocus: () => hasFocus, addEventListener: (t: string, f: () => void) => { h[t] = f; }, removeEventListener: (t: string) => { delete h[t]; } };
    const grabbed: unknown[] = [];
    const off = watchFieldFocus(d as unknown as Document, () => true, (f) => grabbed.push(f));
    const click = () => { h.pointerdown?.(); h.click?.(); };
    return { d, grabbed, click, off };
  }

  it("ô tự focus sau cú bấm (kể cả trễ 240 ms) thì xin bàn phím đúng một lần", () => {
    const { d, grabbed, click, off } = setup();
    click();
    const search = el("INPUT", "text");
    setTimeout(() => { d.activeElement = search; }, 240);
    vi.advanceTimersByTime(2000);
    expect(grabbed).toEqual([search]);
    off();
  });
  it("đang có bàn phím, hoặc không có ô nhập mới, thì không làm gì", () => {
    const focused = setup(true);
    focused.click(); focused.d.activeElement = el("TEXTAREA"); vi.advanceTimersByTime(2000);
    expect(focused.grabbed).toEqual([]);
    const box = setup();
    box.click(); box.d.activeElement = el("INPUT", "checkbox"); vi.advanceTimersByTime(2000);
    expect(box.grabbed).toEqual([]);
  });
  it("ô đã có con trỏ từ trước cú bấm thì không cướp bàn phím của ứng dụng khác", () => {
    const { d, grabbed, click } = setup();
    d.activeElement = el("TEXTAREA");
    click();
    vi.advanceTimersByTime(2000);
    expect(grabbed).toEqual([]);
  });
});
