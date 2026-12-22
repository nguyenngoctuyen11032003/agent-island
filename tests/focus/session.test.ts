import { describe, expect, it } from "vitest";
import { begin, cancel, dayOf, elapsedMs, idleState, nextWakeAt, remainingMs, retag, tick, type MachineEvent, type MachineState } from "../../src/core/focus-session";

const MIN = 60_000;
const T0 = new Date(2026, 5, 10, 9, 0, 0).getTime();
const records = (ev: MachineEvent[]) => ev.flatMap((e) => (e.kind === "record" ? [e.record] : []));
const start = (task = "Viết báo cáo", minutes = 25, extra: object = {}): MachineState => begin(idleState(T0), { phase: "focus", minutes, task, ...extra }, T0).state;

describe("begin", () => {
  it("vào pha focus gắn tên việc + taskId + subject, mốc giờ đúng", () => {
    const s = start("  Viết   báo cáo ", 25, { taskId: "t-1", subject: "toan" });
    expect(s).toMatchObject({ phase: "focus", task: "Viết báo cáo", taskId: "t-1", subject: "toan", startedAt: T0, endsAt: T0 + 25 * MIN, totalMs: 25 * MIN, label: "Viết báo cáo" });
    expect(nextWakeAt(s)).toBe(T0 + 25 * MIN);
  });
  it("tên việc dài bị cắt 80, subject cắt 40, taskId cắt 300; không phải chuỗi thì bỏ", () => {
    const s = begin(idleState(T0), { phase: "focus", minutes: 5, task: "x".repeat(300), subject: "s".repeat(100), taskId: "i".repeat(400) }, T0).state;
    expect(s.task).toHaveLength(80); expect(s.subject).toHaveLength(40); expect(s.taskId).toHaveLength(300);
    const t = begin(idleState(T0), { phase: "focus", minutes: 5, task: 5 as never, subject: 5 as never, taskId: {} as never }, T0).state;
    expect(t).toMatchObject({ task: "", subject: undefined, taskId: undefined });
  });
  it("phút không hợp lệ (NaN, ∞, 0, âm, không phải số) bị bỏ qua, không đổi trạng thái", () => {
    const s0 = idleState(T0);
    for (const m of [NaN, Infinity, -Infinity, 0, -3, "5" as never]) {
      const r = begin(s0, { phase: "focus", minutes: m }, T0);
      expect(r.state).toBe(s0); expect(r.events).toEqual([]);
    }
  });
  it("nghỉ/hẹn giờ không mang tên việc, môn, taskId", () => {
    const b = begin(idleState(T0), { phase: "break", minutes: 5, task: "x", subject: "toan", taskId: "1" }, T0).state;
    expect(b).toMatchObject({ phase: "break", task: "", subject: undefined, taskId: undefined });
    const t = begin(idleState(T0), { phase: "timer", minutes: 1, label: "trứng" }, T0).state;
    expect(t).toMatchObject({ phase: "timer", label: "trứng", task: "" });
  });
  it("thay phiên focus đang chạy: ghi phần đã tập trung của phiên cũ (completed = false)", () => {
    const s = start("a");
    const r = begin(s, { phase: "focus", minutes: 25, task: "b" }, T0 + 3 * MIN);
    expect(records(r.events)).toEqual([{ task: "a", taskId: undefined, subject: undefined, startedAt: T0, ms: 3 * MIN, plannedMs: 25 * MIN, completed: false }]);
    expect(r.state.task).toBe("b");
  });
  it("bất biến: không sửa trạng thái đầu vào", () => {
    const s = Object.freeze(start("a"));
    expect(() => begin(s, { phase: "break", minutes: 5 }, T0 + MIN)).not.toThrow();
  });
});

describe("tick", () => {
  it("chưa hết giờ: không đổi", () => {
    const s = start();
    const r = tick(s, T0 + 10 * MIN);
    expect(r.state).toBe(s); expect(r.events).toEqual([]);
  });
  it("hết giờ: ghi đủ thời lượng, completed, đếm phiên, về idle, xóa tên việc", () => {
    const r = tick(start("a", 25, { subject: "ly" }), T0 + 25 * MIN);
    expect(records(r.events)).toMatchObject([{ task: "a", subject: "ly", ms: 25 * MIN, completed: true }]);
    expect(r.events.some((e) => e.kind === "ended" && e.phase === "focus")).toBe(true);
    expect(r.state).toMatchObject({ phase: "idle", task: "", sessionsToday: 1 });
    expect(r.state.subject).toBeUndefined();
    expect(nextWakeAt(r.state)).toBeUndefined();
  });
  it("máy ngủ qua nhiều giờ: ms ghi không vượt tổng của phiên", () => {
    const r = tick(start("a", 10), T0 + 5 * 60 * MIN);
    expect(records(r.events)[0]!.ms).toBe(10 * MIN);
  });
  it("hết giờ nghỉ / hẹn giờ không ghi thời gian tập trung", () => {
    const b = begin(idleState(T0), { phase: "break", minutes: 5 }, T0).state;
    const r = tick(b, T0 + 5 * MIN);
    expect(records(r.events)).toEqual([]);
    expect(r.state.sessionsToday).toBe(0);
    expect(r.events).toContainEqual({ kind: "ended", phase: "break" });
  });
  it("autoBreak: hết focus tự vào giờ nghỉ đúng thời lượng; hết nghỉ về idle (không tự focus lại)", () => {
    const r = tick(start("a", 25), T0 + 25 * MIN, { autoBreak: true, breakMinutes: 5 });
    expect(r.state).toMatchObject({ phase: "break", totalMs: 5 * MIN, startedAt: T0 + 25 * MIN, endsAt: T0 + 30 * MIN, sessionsToday: 1 });
    expect(r.events.map((e) => e.kind)).toEqual(["record", "ended", "started"]);
    const r2 = tick(r.state, T0 + 30 * MIN, { autoBreak: true, breakMinutes: 5 });
    expect(r2.state.phase).toBe("idle");
  });
  it("autoBreak tắt hoặc breakMinutes không hợp lệ: về idle", () => {
    expect(tick(start(), T0 + 25 * MIN, { autoBreak: false, breakMinutes: 5 }).state.phase).toBe("idle");
    expect(tick(start(), T0 + 25 * MIN, { autoBreak: true, breakMinutes: 0 }).state.phase).toBe("idle");
    expect(tick(start(), T0 + 25 * MIN, { autoBreak: true, breakMinutes: NaN }).state.phase).toBe("idle");
  });
  it("giờ nghỉ tự động bắt đầu từ lúc nhận ra (không kéo lùi về lúc hết focus khi máy vừa dậy)", () => {
    const wake = T0 + 3 * 60 * MIN;
    const r = tick(start("a", 25), wake, { autoBreak: true, breakMinutes: 5 });
    expect(r.state).toMatchObject({ phase: "break", startedAt: wake, endsAt: wake + 5 * MIN });
  });
  it("đồng hồ hệ thống bị lùi nhiều: đặt lại mốc, không treo hàng giờ và không phình thời gian", () => {
    const s = start("a", 25);
    const r = tick(s, T0 - 5 * 60 * MIN);
    expect(r.state).toMatchObject({ phase: "focus", startedAt: T0 - 5 * 60 * MIN, endsAt: T0 - 5 * 60 * MIN + 25 * MIN });
    expect(elapsedMs(s, T0 - 5 * 60 * MIN)).toBe(0);
  });
  it("sessionsToday qua ngày mới được đặt lại trước khi cộng", () => {
    const late = new Date(2026, 5, 10, 23, 50).getTime();
    let s = begin(idleState(late), { phase: "focus", minutes: 5, task: "a" }, late).state;
    s = tick(s, late + 5 * MIN).state;
    expect(s.sessionsToday).toBe(1);
    s = begin(s, { phase: "focus", minutes: 5, task: "b" }, late + 10 * MIN).state; // 00:00 ngày mới
    expect(s.sessionsToday).toBe(0);
    s = tick(s, late + 15 * MIN).state;
    expect(s).toMatchObject({ sessionsToday: 1, day: dayOf(late + 15 * MIN) });
  });
  it("idle: không có gì để làm", () => {
    const s = idleState(T0);
    expect(tick(s, T0 + 999 * MIN)).toEqual({ state: s, events: [] });
  });
});

describe("cancel", () => {
  it("giữa chừng: ghi thời lượng thực, về idle, KHÔNG đếm vào sessionsToday", () => {
    const r = cancel(start("a"), T0 + 7 * MIN);
    expect(records(r.events)).toMatchObject([{ ms: 7 * MIN, completed: false }]);
    expect(r.state).toMatchObject({ phase: "idle", sessionsToday: 0 });
  });
  it("hủy ngay lập tức (0 ms) không ghi gì; hủy lần hai không ghi thêm", () => {
    expect(records(cancel(start("a"), T0).events)).toEqual([]);
    const idle = cancel(start("a"), T0 + MIN).state;
    expect(cancel(idle, T0 + 2 * MIN)).toEqual({ state: idle, events: [] });
  });
  it("hủy khi máy ngủ lâu: kẹp theo tổng, không phình", () => {
    expect(records(cancel(start("a", 10), T0 + 100 * MIN).events)[0]!.ms).toBe(10 * MIN);
  });
  it("hủy khi đồng hồ lùi: ms = 0, không ghi", () => {
    expect(records(cancel(start("a"), T0 - 10 * MIN).events)).toEqual([]);
  });
  it("hủy giờ nghỉ không ghi tập trung", () => {
    const b = begin(idleState(T0), { phase: "break", minutes: 5 }, T0).state;
    expect(cancel(b, T0 + MIN).events).toEqual([]);
  });
});

describe("retag / thời gian còn lại", () => {
  it("đổi tên việc giữa phiên; ghi nhận dùng tên cuối", () => {
    let s = start("a");
    s = retag(s, { task: " b  c ", taskId: "t2" });
    expect(s).toMatchObject({ task: "b c", taskId: "t2", label: "b c" });
    expect(records(cancel(s, T0 + 2 * MIN).events)[0]).toMatchObject({ task: "b c", taskId: "t2" });
    expect(retag(s, { taskId: null }).taskId).toBeUndefined();
  });
  it("retag khi không focus: giữ nguyên", () => {
    const i = idleState(T0);
    expect(retag(i, { task: "x" })).toBe(i);
  });
  it("remainingMs / elapsedMs", () => {
    const s = start("a", 10);
    expect(remainingMs(s, T0 + 4 * MIN)).toBe(6 * MIN);
    expect(elapsedMs(s, T0 + 4 * MIN)).toBe(4 * MIN);
    expect(remainingMs(s, T0 + 99 * MIN)).toBe(0);
    expect(remainingMs(idleState(T0), T0)).toBe(0);
  });
});
