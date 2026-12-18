import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { batteryLow, reasonKey, signalBars } from "../../src/renderer/controls/format";
import { keyAction } from "../../src/renderer/controls/keys";
import { mediaErrorKind, stopStream } from "../../src/renderer/controls/media";
import { begin, settle, prune, view, type Overrides } from "../../src/renderer/controls/optimistic";
import { throttle } from "../../src/renderer/controls/throttle";

describe("optimistic", () => {
  it("giá trị chờ che giá trị poll cũ cho tới khi lệnh xong", () => {
    let o: Overrides = {};
    o = begin(o, "mute", true, 1, 0);
    expect(view(false, o, "mute")).toBe(true); // poll vẫn trả false trong lúc chờ: không nhảy ngược
    o = settle(o, "mute", 1);
    expect(view(false, o, "mute")).toBe(false); // lỗi → hoàn tác về giá trị thật
  });
  it("lệnh cũ xong sau lệnh mới không xoá giá trị chờ của lệnh mới", () => {
    let o: Overrides = {};
    o = begin(o, "vol", 30, 1, 0);
    o = begin(o, "vol", 40, 2, 0);
    o = settle(o, "vol", 1);
    expect(view(10, o, "vol")).toBe(40);
    o = settle(o, "vol", 2);
    expect(view(10, o, "vol")).toBe(10);
  });
  it("giá trị chờ quá hạn bị bỏ (lệnh treo)", () => {
    let o: Overrides = {};
    o = begin(o, "wifi", false, 1, 1000);
    o = prune(o, 1000 + 20_001, 20_000);
    expect(view(true, o, "wifi")).toBe(true);
  });
  it("không đổi object khi không có gì để xoá", () => {
    const o = begin({}, "a", 1, 1, 0);
    expect(settle(o, "b", 1)).toBe(o);
    expect(prune(o, 5, 20_000)).toBe(o);
  });
});

describe("throttle", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  it("gửi ngay lần đầu, gộp các lần sau, luôn gửi giá trị cuối", () => {
    const fn = vi.fn();
    const t = throttle(fn, 80);
    for (let v = 1; v <= 20; v++) t(v);
    expect(fn.mock.calls).toEqual([[1]]);
    vi.advanceTimersByTime(80);
    expect(fn.mock.calls).toEqual([[1], [20]]);
    vi.advanceTimersByTime(500);
    expect(fn).toHaveBeenCalledTimes(2);
  });
  it("flush gửi ngay giá trị đang chờ, cancel bỏ", () => {
    const fn = vi.fn();
    const t = throttle(fn, 80);
    t(1); t(2); t.flush();
    expect(fn.mock.calls).toEqual([[1], [2]]);
    t(3); t(4); t.cancel(); vi.advanceTimersByTime(200);
    expect(fn.mock.calls).toEqual([[1], [2], [3]]);
  });
});

describe("format", () => {
  it("vạch sóng 0–4", () => {
    expect([0, 10, 30, 55, 80, 100].map(signalBars)).toEqual([0, 1, 2, 3, 4, 4]);
  });
  it("pin yếu ≤ 20%", () => {
    expect(batteryLow(20)).toBe(true);
    expect(batteryLow(21)).toBe(false);
    expect(batteryLow(null)).toBe(false);
  });
  it("lý do → khóa i18n", () => {
    expect(reasonKey("access-denied")).toBe("controls.reason-access-denied");
    expect(reasonKey(undefined)).toBe("controls.reason-error");
  });
});

describe("keyAction", () => {
  const ev = (key: string, extra: Partial<{ tag: string; ctrl: boolean; alt: boolean; meta: boolean; editable: boolean }> = {}) => ({ key, tag: "DIV", ctrl: false, alt: false, meta: false, editable: false, ...extra });
  it("phím tắt trong tab", () => {
    expect(keyAction(ev("m"))).toBe("mute");
    expect(keyAction(ev("M"))).toBe("mute");
    expect(keyAction(ev("ArrowUp"))).toBe("vol-up");
    expect(keyAction(ev("ArrowDown"))).toBe("vol-down");
    expect(keyAction(ev("w"))).toBe("wifi");
    expect(keyAction(ev("b"))).toBe("bluetooth");
    expect(keyAction(ev("h"))).toBe("hotspot");
    expect(keyAction(ev("A"))).toBe("airplane");
    expect(keyAction(ev("c"))).toBe("mic");
    expect(keyAction(ev("s"))).toBe("shot");
    expect(keyAction(ev("R"))).toBe("record");
    expect(keyAction(ev("x"))).toBeNull();
  });
  it("bỏ qua khi đang gõ / đang ở thanh trượt / có phím bổ trợ", () => {
    expect(keyAction(ev("m", { tag: "INPUT" }))).toBeNull();
    for (const k of ["h", "a", "c", "s", "r"]) { expect(keyAction(ev(k, { tag: "INPUT" }))).toBeNull(); expect(keyAction(ev(k, { ctrl: true }))).toBeNull(); expect(keyAction(ev(k, { meta: true }))).toBeNull(); }
    expect(keyAction(ev("ArrowUp", { tag: "INPUT" }))).toBeNull();
    expect(keyAction(ev("m", { tag: "SELECT" }))).toBeNull();
    expect(keyAction(ev("m", { editable: true }))).toBeNull();
    expect(keyAction(ev("m", { ctrl: true }))).toBeNull();
    expect(keyAction(ev("w", { meta: true }))).toBeNull();
  });
});

describe("media", () => {
  it("phân loại lỗi getUserMedia", () => {
    const e = (name: string) => Object.assign(new Error(name), { name });
    expect(mediaErrorKind(e("NotFoundError"))).toBe("no-camera");
    expect(mediaErrorKind(e("OverconstrainedError"))).toBe("no-camera");
    expect(mediaErrorKind(e("NotAllowedError"))).toBe("blocked");
    expect(mediaErrorKind(e("SecurityError"))).toBe("blocked");
    expect(mediaErrorKind(e("NotReadableError"))).toBe("busy");
    expect(mediaErrorKind(e("AbortError"))).toBe("busy");
    expect(mediaErrorKind(new Error("x"))).toBe("error");
    expect(mediaErrorKind("chuỗi")).toBe("error");
  });
  it("stopStream dừng mọi track, chịu được null", () => {
    const stop = vi.fn();
    stopStream({ getTracks: () => [{ stop }, { stop }] } as unknown as MediaStream);
    expect(stop).toHaveBeenCalledTimes(2);
    expect(() => stopStream(null)).not.toThrow();
  });
});
