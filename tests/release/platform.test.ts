import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { autostartStatus, electronAutostart, reconcileAutostart, type AutostartAdapter } from "../../src/main/autostart";
import { CrashLoopGuard, RotatingLog, sanitizeForLog } from "../../src/main/crash-recovery";
import { handleSecondInstance, type WindowLike } from "../../src/main/single-instance";

/** Adapter giả: ghi lại trạng thái như registry Run, không đụng máy thật. */
function mockAdapter(initial = false, fail = false): AutostartAdapter & { writes: boolean[] } {
  let on = initial;
  const writes: boolean[] = [];
  return {
    writes,
    isEnabled: () => { if (fail) throw new Error("registry bị khóa"); return on; },
    setEnabled: (v) => { if (fail) throw new Error("registry bị khóa"); writes.push(v); on = v; },
  };
}

describe("autostart", () => {
  it("bật khi cài đặt muốn bật mà hệ thống chưa bật", () => {
    const a = mockAdapter(false);
    expect(reconcileAutostart(a, true)).toEqual({ ok: true, changed: true, enabled: true });
    expect(a.writes).toEqual([true]);
  });
  it("không ghi lại khi đã đúng trạng thái", () => {
    const a = mockAdapter(true);
    expect(reconcileAutostart(a, true)).toEqual({ ok: true, changed: false, enabled: true });
    expect(a.writes).toEqual([]);
  });
  it("tắt sạch khi cài đặt tắt", () => {
    const a = mockAdapter(true);
    reconcileAutostart(a, false);
    expect(a.isEnabled()).toBe(false);
  });
  it("lỗi adapter → trả lỗi, không ném", () => {
    expect(reconcileAutostart(mockAdapter(false, true), true)).toEqual({ ok: false, error: "registry bị khóa" });
    expect(autostartStatus(mockAdapter(false, true), true)).toEqual({ wanted: true, actual: null, inSync: false, error: "registry bị khóa" });
  });
  it("trạng thái lệch được báo ra", () => {
    expect(autostartStatus(mockAdapter(true), false)).toEqual({ wanted: false, actual: true, inSync: false });
  });
  it("electronAutostart đọc/ghi qua getLoginItemSettings/setLoginItemSettings với cùng tham số", () => {
    const calls: unknown[] = [];
    let state = false;
    const fakeApp = {
      getLoginItemSettings: (o?: unknown) => { calls.push(["get", o]); return { openAtLogin: state, executableWillLaunchAtLogin: state }; },
      setLoginItemSettings: (o: { openAtLogin: boolean }) => { calls.push(["set", o]); state = o.openAtLogin; },
    };
    const a = electronAutostart(fakeApp, { args: ["--hidden"] });
    a.setEnabled(true);
    expect(a.isEnabled()).toBe(true);
    expect(calls).toEqual([["set", { openAtLogin: true, args: ["--hidden"] }], ["get", { args: ["--hidden"] }]]);
  });
});

function fakeWin(o: Partial<{ destroyed: boolean; minimized: boolean; visible: boolean }> = {}) {
  const log: string[] = [];
  const w: WindowLike & { log: string[] } = {
    log,
    isDestroyed: () => !!o.destroyed,
    isMinimized: () => !!o.minimized,
    isVisible: () => o.visible !== false,
    restore: () => log.push("restore"),
    showInactive: () => log.push("showInactive"),
    moveTop: () => log.push("moveTop"),
  };
  return w;
}

describe("single-instance", () => {
  it("lần mở thứ hai đưa island lên (khôi phục nếu thu nhỏ, hiện nếu ẩn)", () => {
    const w = fakeWin({ minimized: true, visible: false });
    const opened: string[] = [];
    expect(handleSecondInstance(["app.exe"], { island: () => w, openSettings: () => opened.push("s") })).toBe("island");
    expect(w.log).toEqual(["restore", "showInactive", "moveTop"]);
    expect(opened).toEqual([]);
  });
  it("--settings mở Cài đặt", () => {
    const opened: string[] = [];
    expect(handleSecondInstance(["app.exe", "--settings"], { island: () => fakeWin(), openSettings: () => opened.push("s") })).toBe("settings");
    expect(opened).toEqual(["s"]);
  });
  it("island chưa có/đã hủy → mở Cài đặt để người dùng thấy app đang chạy", () => {
    const opened: string[] = [];
    expect(handleSecondInstance([], { island: () => fakeWin({ destroyed: true }), openSettings: () => opened.push("s") })).toBe("settings");
    expect(handleSecondInstance([], { island: () => null, openSettings: () => opened.push("s") })).toBe("settings");
    expect(opened.length).toBe(2);
  });
});

describe("crash-recovery", () => {
  let dir = "";
  afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); dir = ""; });

  it("sanitizeForLog che secret, rút đường dẫn home, cắt dài", () => {
    const s = sanitizeForLog("token=abc123 at C:\\Users\\bob\\x.js sk-ABCDEFGHIJKLMN", "C:\\Users\\bob");
    expect(s).not.toContain("abc123");
    expect(s).not.toContain("ABCDEFGHIJKLMN");
    expect(s).toContain("~\\x.js");
    expect(sanitizeForLog("x".repeat(10_000), "").length).toBeLessThanOrEqual(4000);
  });

  it("RotatingLog xoay vòng, giữ tối đa `keep` tệp cũ, không vượt giới hạn", () => {
    dir = mkdtempSync(join(tmpdir(), "ai-log-"));
    const log = new RotatingLog(dir, { maxBytes: 200, keep: 2, home: "", now: () => 0 });
    for (let i = 0; i < 30; i++) log.write("error", `dòng số ${i} ` + "x".repeat(20));
    const files = readdirSync(dir).sort();
    expect(files).toEqual(["main.log", "main.log.1", "main.log.2"]);
    for (const f of files) expect(readFileSync(join(dir, f)).length).toBeLessThanOrEqual(200);
    expect(readFileSync(join(dir, "main.log"), "utf8")).toContain("dòng số 29");
  });

  it("RotatingLog che secret trước khi ghi", () => {
    dir = mkdtempSync(join(tmpdir(), "ai-log-"));
    const log = new RotatingLog(dir, { home: "" });
    log.write("error", "Bearer abcdefghijklmnop");
    expect(readFileSync(join(dir, "main.log"), "utf8")).not.toContain("abcdefghijklmnop");
  });

  it("RotatingLog không ném khi thư mục không ghi được", () => {
    dir = mkdtempSync(join(tmpdir(), "ai-log-"));
    const blocker = join(dir, "file");
    writeFileSync(blocker, "x");
    const log = new RotatingLog(join(blocker, "sub"), { home: "" });
    expect(() => log.write("error", "x")).not.toThrow();
  });

  it("CrashLoopGuard: tải lại có trễ tăng dần, bỏ cuộc khi crash dồn dập", () => {
    const g = new CrashLoopGuard({ max: 3, windowMs: 60_000, baseDelayMs: 500 });
    expect(g.onCrash(0)).toEqual({ action: "reload", delayMs: 500 });
    expect(g.onCrash(1000)).toEqual({ action: "reload", delayMs: 1000 });
    expect(g.onCrash(2000)).toEqual({ action: "reload", delayMs: 2000 });
    expect(g.onCrash(3000)).toEqual({ action: "give-up" });
  });
  it("CrashLoopGuard: crash cách xa nhau thì đếm lại", () => {
    const g = new CrashLoopGuard({ max: 3, windowMs: 60_000, baseDelayMs: 500 });
    for (let i = 0; i < 10; i++) expect(g.onCrash(i * 61_000).action).toBe("reload");
  });
});
