import { describe, expect, it } from "vitest";
import { AUDIT_MAX_LINES, checkStopHotkey, CuSession, describeAction, formatLine, nextState, parseLine, parseLines, parseToolCall, RateLimiter, sessionDurationMs, trimLines, type CuAction, type CuAuditRecord, type SessionEvent, type SessionState } from "../../src/core/cu";
import { prng } from "./core-helpers";

const mk = (now = 1000, durationMs = 60_000) => new CuSession({ id: "s1", level: "ask-medium", now, durationMs });
const act = (tool: string, args?: unknown): CuAction => { const r = parseToolCall(tool, args); if (!r.ok) throw new Error(r.message); return r.action; };

describe("máy trạng thái phiên", () => {
  it("off → armed → running → paused → running → stopped", () => {
    const s = mk();
    expect(s.state).toBe("armed");
    expect(s.canExecute(1000)).toEqual({ ok: true });
    expect(s.noteAction(1100)).toBe(true); expect(s.state).toBe("running"); expect(s.actionCount).toBe(1);
    expect(s.pause("user-input", 1200)).toBe(true); expect(s.state).toBe("paused"); expect(s.pauseReason).toBe("user-input");
    expect(s.canExecute(1300)).toEqual({ ok: false, code: "paused" });
    expect(s.noteAction(1300)).toBe(false);
    expect(s.resume(1400)).toBe(true); expect(s.state).toBe("running"); expect(s.pauseReason).toBeNull();
    expect(s.stop("user")).toBe(true); expect(s.state).toBe("stopped"); expect(s.stopReason).toBe("user");
    expect(s.history).toEqual(["off", "armed", "running", "paused", "running", "stopped"]);
  });
  it("stopped là trạng thái cuối: mọi sự kiện sau đó bị từ chối", () => {
    const s = mk(); s.stop("hotkey");
    expect(s.noteAction(2000)).toBe(false); expect(s.resume(2000)).toBe(false); expect(s.pause("user-input", 2000)).toBe(false); expect(s.stop("user")).toBe(false);
    expect(s.extend(1000, 2000)).toBeNull(); expect(s.stopReason).toBe("hotkey"); expect(s.canExecute(2000)).toEqual({ ok: false, code: "stopped" });
  });
  it("hết hạn tự dừng với lý do expired, kể cả khi đang tạm dừng", () => {
    const s = mk(1000, 5000); s.noteAction(1500); s.pause("user-input", 2000);
    expect(s.canExecute(5999)).toEqual({ ok: false, code: "paused" });
    expect(s.canExecute(6000)).toEqual({ ok: false, code: "expired" });
    expect(s.state).toBe("stopped"); expect(s.stopReason).toBe("expired");
    expect(s.remainingMs(7000)).toBe(0);
  });
  it("gia hạn do người dùng, có trần 120 phút còn lại, không hồi sinh phiên đã dừng", () => {
    const s = mk(0, 10 * 60_000);
    expect(s.extend(10 * 60_000, 60_000)).toBe(20 * 60_000);
    expect(s.extend(10_000 * 60_000, 60_000)).toBe(60_000 + 120 * 60_000);
    s.tick(10_000_000_000); expect(s.state).toBe("stopped");
    expect(s.extend(60_000, 10_000_000_000)).toBeNull();
    expect(mk().extend(-5, 1000)).toBeNull();
  });
  it("sessionDurationMs kẹp theo cấu hình và trần 120 phút", () => {
    expect(sessionDurationMs(undefined, 30)).toBe(30 * 60_000); expect(sessionDurationMs(10, 30)).toBe(10 * 60_000); expect(sessionDurationMs(999, 30)).toBe(30 * 60_000);
    expect(sessionDurationMs(0, 30)).toBe(60_000); expect(sessionDurationMs("x", 500)).toBe(120 * 60_000); expect(sessionDurationMs(NaN, 5)).toBe(5 * 60_000);
  });
  it("thuộc tính: chuỗi sự kiện ngẫu nhiên chỉ đi qua các chuyển trạng thái hợp lệ; stopped hấp thụ", () => {
    const events: SessionEvent[] = ["start", "action", "pause", "resume", "stop"];
    const r = prng(99);
    for (let n = 0; n < 400; n++) {
      let st: SessionState = "off"; let stoppedAt = -1;
      for (let i = 0; i < 25; i++) {
        const e = r.pick(events); const nx = nextState(st, e);
        if (nx !== undefined) st = nx;
        if (st === "stopped" && stoppedAt < 0) stoppedAt = i;
        if (stoppedAt >= 0) expect(st).toBe("stopped");
        expect(["off", "armed", "running", "paused", "stopped"]).toContain(st);
      }
    }
    expect(nextState("off", "action")).toBeUndefined(); expect(nextState("armed", "resume")).toBeUndefined(); expect(nextState("running", "start")).toBeUndefined();
  });
});

describe("giới hạn tần suất", () => {
  it("khoảng nghỉ tối thiểu 80 ms: suất sau được hẹn muộn hơn", () => {
    const l = new RateLimiter({ maxPerMin: 60, minGapMs: 80 });
    expect(l.acquire(1000)).toEqual({ ok: true, at: 1000 });
    expect(l.acquire(1010)).toEqual({ ok: true, at: 1080 });
    expect(l.acquire(1020)).toEqual({ ok: true, at: 1160 });
    expect(l.acquire(5000)).toEqual({ ok: true, at: 5000 });
  });
  it("tối đa N/phút: vượt thì từ chối kèm thời gian thử lại, qua 60 s thì lại được", () => {
    const l = new RateLimiter({ maxPerMin: 5, minGapMs: 0 });
    for (let i = 0; i < 5; i++) expect(l.acquire(1000 + i).ok).toBe(true);
    const r = l.acquire(2000);
    expect(r).toMatchObject({ ok: false }); if (!r.ok) expect(r.retryAfterMs).toBe(1000 + 60_000 - 2000);
    expect(l.acquire(61_000).ok).toBe(true);
  });
  it("release trả lại suất", () => {
    const l = new RateLimiter({ maxPerMin: 1, minGapMs: 0 });
    const a = l.acquire(100); expect(a.ok).toBe(true); expect(l.acquire(200).ok).toBe(false);
    if (a.ok) l.release(a.at); expect(l.acquire(300).ok).toBe(true);
  });
  it("thuộc tính: trong mọi cửa sổ 60 s không quá N suất; hai suất liên tiếp cách ≥ minGap", () => {
    const r = prng(41);
    for (let t = 0; t < 60; t++) {
      const max = r.int(1, 30), gap = r.int(0, 200);
      const l = new RateLimiter({ maxPerMin: max, minGapMs: gap });
      let now = 0; const ats: number[] = [];
      for (let i = 0; i < 300; i++) {
        now += r.int(0, 3000);
        const a = l.acquire(now);
        if (a.ok) { expect(a.at).toBeGreaterThanOrEqual(now); ats.push(a.at); } else expect(a.retryAfterMs).toBeGreaterThan(0);
      }
      for (let i = 1; i < ats.length; i++) expect(ats[i]! - ats[i - 1]!).toBeGreaterThanOrEqual(gap);
      for (let i = 0; i + max < ats.length; i++) expect(ats[i + max]! - ats[i]!).toBeGreaterThanOrEqual(60_000);
    }
  });
});

const rec = (o: Partial<CuAuditRecord> = {}): CuAuditRecord => ({ ts: 1, sid: "s1", seq: 1, type: "click", risk: "medium", decision: "approved", ok: true, summary: "Nhấp chuột trái tại (1, 2)", sensitive: false, ...o });

describe("nhật ký kiểm toán", () => {
  it("che bí mật và ký tự điều khiển trong tóm tắt; khứ hồi qua JSON", () => {
    const line = formatLine(rec({ summary: "Gõ “sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCDEF\u202e” (50 ký tự)" }));
    expect(line).not.toMatch(/abcdefghijklmnopqrstuvwxyz0123456789/); expect(line).not.toMatch(/\u202e/); expect(line).not.toMatch(/\n/);
    expect(parseLine(line)).toMatchObject({ sid: "s1", decision: "approved" });
  });
  it("hành động nhạy cảm: mô tả chỉ có độ dài, KHÔNG có chữ đã gõ", () => {
    const a = act("computer", { action: "type", text: "MatKhauBiMat123!" });
    const s = describeAction(a, { lang: "vi", hideText: true });
    expect(s).toBe("Gõ 16 ký tự (nội dung ẩn)"); expect(s).not.toMatch(/MatKhau/);
    expect(describeAction(a, { lang: "en", hideText: true })).toMatch(/16 characters/);
    expect(describeAction(a, { lang: "vi" })).toMatch(/MatKhauBiMat123/);
  });
  it("dòng hỏng/giả mạo bị bỏ qua", () => {
    const text = [formatLine(rec()), "{hỏng", '{"ts":1}', JSON.stringify({ ...rec(), risk: "weird" }), "x".repeat(5000), formatLine(rec({ seq: 2 }))].join("\n");
    expect(parseLines(text).map((r) => r.seq)).toEqual([1, 2]);
  });
  it("vòng giới hạn: giữ phần mới nhất theo dòng và theo byte", () => {
    const lines = Array.from({ length: AUDIT_MAX_LINES + 50 }, (_, i) => formatLine(rec({ seq: i })));
    const t = trimLines(lines); expect(t).toHaveLength(AUDIT_MAX_LINES); expect(parseLine(t[t.length - 1]!)!.seq).toBe(AUDIT_MAX_LINES + 49);
    const big = trimLines(lines, 100000, 2000); expect(big.reduce((n, l) => n + l.length + 1, 0)).toBeLessThanOrEqual(2000 + 400); expect(parseLine(big[big.length - 1]!)!.seq).toBe(AUDIT_MAX_LINES + 49);
    expect(trimLines([], 10, 10)).toEqual([]);
  });
});

describe("phím dừng khẩn cấp", () => {
  it("mặc định hợp lệ; từ chối phím yếu/hệ thống/Win", () => {
    expect(checkStopHotkey("Ctrl+Alt+Shift+S")).toEqual({ ok: true, accelerator: "Ctrl+Alt+Shift+S" });
    expect(checkStopHotkey("Shift+Alt+Ctrl+F12")).toEqual({ ok: true, accelerator: "Ctrl+Alt+Shift+F12" });
    expect(checkStopHotkey("Ctrl+Shift+K")).toEqual({ ok: true, accelerator: "Ctrl+Shift+K" });
    for (const [k, why] of [["F12", "invalid"], ["", "invalid"], ["Ctrl+S", "weak"], ["Shift+S", "invalid"], ["Ctrl+Alt+Delete", "invalid"], ["Super+S", "invalid"], ["Ctrl+Super+S", "meta"], ["Alt+F4", "weak"], ["Ctrl+Shift+Esc", "invalid"], ["Ctrl+Alt+Tab", "invalid"], [5, "invalid"], ["Ctrl+Alt+Space", "invalid"]] as const) {
      const r = checkStopHotkey(k); expect(r.ok, String(k)).toBe(false); if (!r.ok) expect(r.reason, String(k)).toBeTruthy(); void why;
    }
  });
});
