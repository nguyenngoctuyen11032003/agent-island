import { describe, expect, it } from "vitest";
import { giveUpNoticeText, noticeText, wireRecoveryNotice, type NoticeEvent } from "../../../src/main/health/recovery-notice";

/** Đồng hồ + bộ hẹn giờ giả: không phụ thuộc thời gian thật. */
function harness(opts: { vi?: boolean; windowMs?: number; cooldownMs?: number } = {}) {
  let t = 0;
  const timers: Array<{ at: number; fn: () => void; id: number }> = [];
  let nextId = 1;
  const shown: Array<{ title: string; body: string }> = [];
  let handler: (e: NoticeEvent) => void = () => undefined;
  let unsub = 0;
  const logs: string[] = [];
  const h = wireRecoveryNotice({
    subscribe: (fn) => { handler = fn; return () => { unsub++; }; },
    show: (n) => void shown.push(n),
    vi: () => opts.vi ?? true,
    setTimer: (fn, ms) => { const id = nextId++; timers.push({ at: t + ms, fn, id }); return id; },
    clearTimer: (id) => { const i = timers.findIndex((x) => x.id === id); if (i >= 0) timers.splice(i, 1); },
    now: () => t,
    log: (m) => logs.push(m),
    ...(opts.windowMs !== undefined ? { windowMs: opts.windowMs } : {}),
    ...(opts.cooldownMs !== undefined ? { cooldownMs: opts.cooldownMs } : {}),
  });
  const advance = (ms: number) => {
    t += ms;
    for (;;) { const due = timers.filter((x) => x.at <= t).sort((a, b) => a.at - b.at)[0]; if (!due) break; timers.splice(timers.indexOf(due), 1); due.fn(); }
  };
  return { h, shown, emit: (e: NoticeEvent) => handler(e), advance, logs, unsubs: () => unsub };
}
const ev = (label: string, kind: "restored" | "lost" = "restored", problem: NoticeEvent["problem"] = "truncated"): NoticeEvent => ({ label, kind, problem, ...(kind === "restored" ? { from: "bak" as const } : {}) });

describe("thông báo khôi phục dữ liệu (nối ở main/index.ts)", () => {
  it("một sự cố → một thông báo chi tiết, sau cửa sổ gom, không lộ đường dẫn", () => {
    const x = harness();
    x.emit({ ...ev("settings"), ...({ file: "C:\\Users\\nguoi-dung\\AppData\\config.json" } as object) } as NoticeEvent);
    expect(x.shown).toHaveLength(0);
    x.advance(1500);
    expect(x.shown).toHaveLength(1);
    expect(x.shown[0]!.title).toBe("Agent Island");
    expect(x.shown[0]!.body).toContain("Cài đặt");
    expect(x.shown[0]!.body).toContain("khôi phục");
    expect(x.shown[0]!.body).not.toMatch(/Users|AppData|\\/);
  });

  it("nhiều kho hỏng lúc khởi động → MỘT thông báo tóm tắt, trỏ tới trang Sức khỏe", () => {
    const x = harness();
    for (const l of ["settings", "chat", "tasks", "shelf", "remind", "focus"]) x.emit(ev(l));
    x.advance(1500);
    expect(x.shown).toHaveLength(1);
    expect(x.shown[0]!.body).toContain("và 2 mục khác");
    expect(x.shown[0]!.body).toContain("Sức khỏe");
  });

  it("mất dữ liệu (không có bản sao lưu) dùng lời khác với khôi phục; tiếng Anh theo ngôn ngữ", () => {
    const x = harness({ vi: false });
    x.emit(ev("tasks", "lost", "syntax"));
    x.advance(2000);
    expect(x.shown[0]!.body).toMatch(/no usable backup/);
    expect(noticeText([ev("tasks", "lost"), ev("chat", "restored")], false)).toMatch(/Some data was damaged/);
    expect(noticeText([ev("tasks", "lost"), ev("chat", "restored")], true)).toMatch(/Một số dữ liệu bị hỏng/);
  });

  it("sự kiện lặp (phát lại khi có người nghe mới) không báo lại; sự cố khác loại thì có", () => {
    const x = harness({ cooldownMs: 1000 });
    x.emit(ev("chat")); x.advance(1500);
    x.emit(ev("chat")); x.advance(5000);
    expect(x.shown).toHaveLength(1);
    x.emit(ev("chat", "lost")); x.advance(5000);
    expect(x.shown).toHaveLength(2);
  });

  it("đợt kế tiếp phải chờ hết thời gian nghỉ (chống dội), nhưng không bị mất", () => {
    const x = harness({ cooldownMs: 60_000 });
    x.emit(ev("chat")); x.advance(1500);
    x.emit(ev("tasks")); x.advance(10_000);
    expect(x.shown).toHaveLength(1);
    x.advance(60_000);
    expect(x.shown).toHaveLength(2);
    expect(x.shown[1]!.body).toContain("Việc cần làm");
  });

  it("stop(): hủy nghe, bỏ phần đang chờ; flush() hiện ngay; show ném lỗi không làm sập", () => {
    const x = harness();
    x.emit(ev("chat")); x.h.stop(); x.advance(5000);
    expect(x.shown).toHaveLength(0);
    expect(x.unsubs()).toBe(1);
    x.emit(ev("tasks")); x.advance(5000);
    expect(x.shown).toHaveLength(0);
    const y = harness();
    y.emit(ev("chat")); y.h.flush();
    expect(y.shown).toHaveLength(1);
    let t = 0;
    const h = wireRecoveryNotice({ subscribe: (fn) => { fn(ev("chat")); return () => undefined; }, show: () => { throw new Error("Windows từ chối"); }, vi: () => true, setTimer: (fn) => { fn(); return 1; }, clearTimer: () => undefined, now: () => t++ });
    expect(() => h.flush()).not.toThrow();
  });

  it("thông báo giao diện bỏ cuộc: ngắn, vi/en, không chứa đường dẫn", () => {
    for (const vi of [true, false]) { const s = giveUpNoticeText(vi); expect(s.length).toBeGreaterThan(20); expect(s.length).toBeLessThan(120); expect(s).not.toMatch(/[A-Z]:\\/); }
    expect(giveUpNoticeText(true)).not.toBe(giveUpNoticeText(false));
  });
});

describe("bản lưu tạm tải lại được", () => {
  it("cache lịch hỏng → không bật thông báo; đi kèm dữ liệu thật thì chỉ nêu dữ liệu thật", () => {
    const cache = { kind: "lost" as const, label: "calendar-cache", problem: "syntax" as const };
    expect(noticeText([cache], true)).toBe("");
    expect(noticeText([{ ...cache, problem: "undecryptable" }], true)).toBe("");
    const both = noticeText([cache, { kind: "restored", label: "calendars", from: "bak", problem: "truncated" }], true);
    expect(both).toContain("Link lịch đã dán"); expect(both).not.toMatch(/lưu tạm/);
  });
});
