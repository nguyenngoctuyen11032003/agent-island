import { describe, expect, it, vi } from "vitest";
import type { InboxHealthView } from "../../src/core/inbox-ipc";
import { healthProblems, isSafeFixUri } from "../../src/renderer/inbox/health";
import { keyAction, listNavTarget, moveSelection } from "../../src/renderer/inbox/keys";
import { createDebouncer } from "../../src/renderer/inbox/debounce";

const k = (key: string, extra: Partial<Parameters<typeof keyAction>[0]> = {}) => keyAction({ key, ctrlKey: false, altKey: false, metaKey: false, inField: false, ...extra });

describe("phím tắt", () => {
  it("J/K/E/H/Enter", () => {
    expect(k("j")).toBe("next");
    expect(k("J")).toBe("next");
    expect(k("k")).toBe("prev");
    expect(k("ArrowDown")).toBe("next");
    expect(k("ArrowUp")).toBe("prev");
    expect(k("e")).toBe("handled");
    expect(k("h")).toBe("snooze");
    expect(k("Enter")).toBe("open");
    expect(k("x")).toBeNull();
  });
  it("không nhận phím khi đang gõ trong ô nhập hay khi có Ctrl/Alt/Win", () => {
    expect(k("j", { inField: true })).toBeNull();
    expect(k("Enter", { inField: true })).toBeNull();
    expect(k("j", { ctrlKey: true })).toBeNull();
    expect(k("e", { altKey: true })).toBeNull();
    expect(k("h", { metaKey: true })).toBeNull();
  });
  it("moveSelection kẹp trong khoảng, -1 nghĩa là chưa chọn", () => {
    expect(moveSelection(-1, 1, 5)).toBe(0);
    expect(moveSelection(-1, -1, 5)).toBe(0);
    expect(moveSelection(4, 1, 5)).toBe(4);
    expect(moveSelection(0, -1, 5)).toBe(0);
    expect(moveSelection(2, 1, 5)).toBe(3);
    expect(moveSelection(9, 0, 5)).toBe(4);
    expect(moveSelection(3, 1, 0)).toBe(-1);
  });
});

describe("Source Health", () => {
  const now = 10_000_000;
  const h = (p: Partial<InboxHealthView>): InboxHealthView => ({ sourceId: "s", label: "Gmail", status: "ok", reliability: "high", ...p });
  it("chỉ báo nguồn hỏng; nặng trước nhẹ", () => {
    const list = healthProblems([
      h({ sourceId: "a", status: "ok" }),
      h({ sourceId: "b", status: "degraded", reason: "offline" }),
      h({ sourceId: "c", status: "needs-auth", reason: "token-expired", lastSuccessAt: now - 40 * 60_000 }),
      h({ sourceId: "d", status: "disabled" }),
      h({ sourceId: "e", status: "starting" }),
    ], now);
    expect(list.map((x) => x.sourceId)).toEqual(["c", "b"]);
    expect(list[0]).toMatchObject({ tone: "danger", staleMin: 40, action: "reauth" });
    expect(list[1]).toMatchObject({ tone: "warn", action: null });
  });
  it("staleMin chỉ khi có lastSuccessAt và ≥ 1 phút", () => {
    const [x] = healthProblems([h({ status: "failing", lastSuccessAt: now - 20_000 })], now);
    expect(x!.staleMin).toBeUndefined();
  });
  it("app tắt thông báo / quyền bị thu hồi: hành động là mở cài đặt", () => {
    const [x] = healthProblems([h({ status: "failing", reason: "app-notifications-off" })], now);
    expect(x!.action).toBe("openSettings");
  });
  it("liên kết sửa nhanh chỉ ms-settings: hoặc https", () => {
    expect(isSafeFixUri("ms-settings:notifications")).toBe(true);
    expect(isSafeFixUri("https://accounts.google.com/")).toBe(true);
    expect(isSafeFixUri("http://x.com")).toBe(false);
    expect(isSafeFixUri("javascript:alert(1)")).toBe(false);
    expect(isSafeFixUri("file:///C:/x")).toBe(false);
    expect(isSafeFixUri("MS-SETTINGS:privacy")).toBe(true);
    expect(isSafeFixUri("https:evil")).toBe(false);
    expect(isSafeFixUri(undefined)).toBe(false);
    expect(isSafeFixUri("ms-settings:" + "a".repeat(3000))).toBe(false);
    const [x] = healthProblems([h({ status: "failing", fixUri: "javascript:1" })], now);
    expect(x!.fixable).toBe(false);
  });
});

describe("debounce tìm kiếm", () => {
  it("chỉ gọi lần cuối sau khoảng chờ; hủy được", () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const d = createDebouncer(fn, 250);
    d.call("a"); d.call("ab"); vi.advanceTimersByTime(200); d.call("abc");
    vi.advanceTimersByTime(249);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith("abc");
    d.call("z"); d.cancel(); vi.advanceTimersByTime(500);
    expect(fn).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});

describe("listNavTarget (duyệt danh sách nút bằng bàn phím)", () => {
  it("↓/↑ kẹp ở hai đầu, không vòng lại", () => {
    expect(listNavTarget(0, "ArrowDown", 3)).toBe(1);
    expect(listNavTarget(2, "ArrowDown", 3)).toBe(2);
    expect(listNavTarget(0, "ArrowUp", 3)).toBe(0);
    expect(listNavTarget(2, "ArrowUp", 3)).toBe(1);
  });
  it("Home/End nhảy đầu/cuối; phím khác và danh sách rỗng trả null; chưa có mục đang focus thì ↓ vào đầu, ↑ vào cuối", () => {
    expect(listNavTarget(1, "Home", 5)).toBe(0);
    expect(listNavTarget(1, "End", 5)).toBe(4);
    expect(listNavTarget(1, "a", 5)).toBeNull();
    expect(listNavTarget(0, "ArrowDown", 0)).toBeNull();
    expect(listNavTarget(-1, "ArrowDown", 4)).toBe(0);
    expect(listNavTarget(-1, "ArrowUp", 4)).toBe(3);
  });
});
