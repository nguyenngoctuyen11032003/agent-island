import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPomodoro } from "../../src/main/modules/pomodoro";
import type { ModuleContext } from "../../src/main/modules/host";

const T0 = new Date(2026, 5, 10, 9, 0, 0).getTime();
const MIN = 60_000;
let ctx: ModuleContext;
let dnd: boolean[];
const ctxMock = (): ModuleContext => ({
  settings: () => ({}) as never, emit: () => {}, remove: () => {}, setData: () => {}, setDnd: (on) => { dnd.push(on); },
  chime: () => {}, isExpanded: () => false, log: () => {},
});

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(T0); dnd = []; ctx = ctxMock(); });
afterEach(() => vi.useRealTimers());

describe("pomodoro gắn môn học", () => {
  it("tương thích ngược: begin không có môn, state không có subject, không gọi callback", () => {
    const calls: unknown[] = [];
    const p = createPomodoro({ onFocusDone: (s, ms) => calls.push([s, ms]) });
    p.start(ctx);
    p.begin("focus", 25, "Học");
    expect(p.state()).toMatchObject({ mode: "focus", label: "Học", totalMs: 25 * MIN });
    expect(p.state().subject).toBeUndefined();
    vi.advanceTimersByTime(25 * MIN + 1000);
    expect(p.state()).toMatchObject({ mode: "idle", sessionsToday: 1 });
    expect(calls).toEqual([[undefined, 25 * MIN]]); // vẫn báo thời lượng, môn = undefined
    p.stop();
  });
  it("tạo không tham số vẫn chạy (createPomodoro())", () => {
    const p = createPomodoro();
    p.start(ctx);
    p.begin("timer", 1, "trứng");
    vi.advanceTimersByTime(61_000);
    expect(p.state().mode).toBe("idle");
    p.stop();
  });
  it("hết giờ: ghi đúng môn và thời lượng", () => {
    const calls: Array<[string | undefined, number]> = [];
    const p = createPomodoro({ onFocusDone: (s, ms) => calls.push([s, ms]) });
    p.start(ctx);
    p.begin("focus", 25, undefined, "toan");
    expect(p.state().subject).toBe("toan");
    vi.advanceTimersByTime(25 * MIN + 1000);
    expect(calls).toEqual([["toan", 25 * MIN]]);
    expect(p.state().subject).toBeUndefined();
    p.stop();
  });
  it("hủy giữa chừng: ghi thời lượng THỰC", () => {
    const calls: Array<[string | undefined, number]> = [];
    const p = createPomodoro({ onFocusDone: (s, ms) => calls.push([s, ms]) });
    p.start(ctx);
    p.begin("focus", 25, undefined, "ly");
    vi.advanceTimersByTime(7 * MIN);
    p.cancel();
    expect(calls).toEqual([["ly", 7 * MIN]]);
    expect(p.state()).toMatchObject({ mode: "idle", sessionsToday: 0 });
    p.cancel(); // hủy lần hai không ghi thêm
    expect(calls).toHaveLength(1);
    p.stop();
  });
  it("bắt đầu phiên mới khi phiên tập trung đang chạy: ghi phần đã tập trung của phiên cũ", () => {
    const calls: Array<[string | undefined, number]> = [];
    const p = createPomodoro({ onFocusDone: (s, ms) => calls.push([s, ms]) });
    p.start(ctx);
    p.begin("focus", 25, undefined, "a");
    vi.advanceTimersByTime(3 * MIN);
    p.begin("focus", 25, undefined, "b");
    expect(calls).toEqual([["a", 3 * MIN]]);
    vi.advanceTimersByTime(25 * MIN + 1000);
    expect(calls).toEqual([["a", 3 * MIN], ["b", 25 * MIN]]);
    p.stop();
  });
  it("nghỉ/hẹn giờ không ghi thời gian tập trung và không mang môn", () => {
    const calls: unknown[] = [];
    const p = createPomodoro({ onFocusDone: (...a) => calls.push(a) });
    p.start(ctx);
    p.begin("break", 5, undefined, "toan");
    expect(p.state().subject).toBeUndefined();
    vi.advanceTimersByTime(5 * MIN + 1000);
    p.begin("timer", 1, "x", "toan");
    vi.advanceTimersByTime(61_000);
    expect(calls).toEqual([]);
    p.stop();
  });
  it("stop() khi đang tập trung ghi phần đã làm; callback ném lỗi không làm hỏng đồng hồ", () => {
    const calls: Array<[string | undefined, number]> = [];
    const p = createPomodoro({ onFocusDone: (s, ms) => { calls.push([s, ms]); throw new Error("hỏng"); } });
    p.start(ctx);
    p.begin("focus", 25, undefined, "toan");
    vi.advanceTimersByTime(2 * MIN);
    expect(() => p.stop()).not.toThrow();
    expect(calls).toEqual([["toan", 2 * MIN]]);
    p.start(ctx);
    p.begin("focus", 1, undefined, "toan");
    expect(() => vi.advanceTimersByTime(61_000)).not.toThrow();
    expect(p.state().mode).toBe("idle");
    p.stop();
  });
  it("setOnFocusDone nối callback sau khi tạo; môn rỗng/không phải chuỗi/quá dài", () => {
    const calls: Array<[string | undefined, number]> = [];
    const p = createPomodoro();
    p.setOnFocusDone((s, ms) => calls.push([s, ms]));
    p.start(ctx);
    p.begin("focus", 1, undefined, "   ");
    expect(p.state().subject).toBeUndefined();
    p.begin("focus", 1, undefined, 5 as unknown as string);
    expect(p.state().subject).toBeUndefined();
    p.begin("focus", 1, undefined, "x".repeat(100));
    expect(p.state().subject).toHaveLength(40);
    vi.advanceTimersByTime(61_000);
    expect(calls.at(-1)![1]).toBe(MIN);
    p.stop();
  });
  it("tham số phút không hợp lệ vẫn bị bỏ qua như cũ (không đổi trạng thái, không ghi)", () => {
    const calls: unknown[] = [];
    const p = createPomodoro({ onFocusDone: (...a) => calls.push(a) });
    p.start(ctx);
    p.begin("focus", NaN, undefined, "a");
    p.begin("focus", 0, undefined, "a");
    expect(p.state().mode).toBe("idle");
    expect(calls).toEqual([]);
    p.stop();
  });
  it("máy ngủ qua giờ: thời lượng ghi không vượt tổng của phiên", () => {
    const calls: Array<[string | undefined, number]> = [];
    const p = createPomodoro({ onFocusDone: (s, ms) => calls.push([s, ms]) });
    p.start(ctx);
    p.begin("focus", 10, undefined, "a");
    vi.setSystemTime(T0 + 5 * 60 * MIN); // nhảy 5 giờ (ngủ máy)
    vi.advanceTimersByTime(1000);
    expect(calls).toEqual([["a", 10 * MIN]]);
    p.stop();
  });
});

describe("pomodoro: chuông hết giờ không bị chính DND của phiên tập trung nuốt", () => {
  it("setDnd(false) xảy ra TRƯỚC chime('done') khi phiên tập trung kết thúc", () => {
    const order: string[] = [];
    const c = { ...ctxMock(), setDnd: (on: boolean) => { order.push(`dnd:${on}`); }, chime: (k: string) => { order.push(`chime:${k}`); } } as unknown as ModuleContext;
    const p = createPomodoro();
    p.start(c);
    p.begin("focus", 25, "Học");
    vi.advanceTimersByTime(25 * MIN + 1000);
    expect(order.lastIndexOf("chime:done")).toBeGreaterThan(order.lastIndexOf("dnd:false"));
    expect(order.filter((x) => x === "chime:done")).toHaveLength(1);
    p.stop();
  });
});
