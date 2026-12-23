// Hẹn giờ và phiên tập trung khi app khởi động lại (cập nhật, treo, tắt máy). Trước đây: mất hẳn hẹn giờ, mất luôn phần đã tập trung.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_FOCUS_SETTINGS } from "../../src/core/m8-types";
import { createFocusService } from "../../src/main/focus/service";
import type { FocusFs } from "../../src/main/focus/store";
import type { ModuleContext } from "../../src/main/modules/host";
import { createPomodoro } from "../../src/main/modules/pomodoro";

const MIN = 60_000, T0 = new Date(2026, 5, 10, 9, 0, 0).getTime();

/** Tiến trình chết: mọi timer mất (clearAllTimers của vitest kéo đồng hồ về giờ thật nên phải đặt lại). */
const dropTimers = () => { const t = Date.now(); vi.clearAllTimers(); vi.setSystemTime(t); };
/** Máy giả: `open()` = mở app (đĩa giữ nguyên), `quit()` = thoát êm, `kill()` = mất điện. */
function machine(language: "vi" | "en" = "vi") {
  const disk: Record<string, string> = {}; let run: string | undefined;
  const fs: FocusFs = {
    readFileSync: (p) => { if (!(p in disk)) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" }); return disk[p]!; }, writeFileSync: (p, d) => { disk[p] = d; },
    renameSync: (a, b) => { disk[b] = disk[a]!; delete disk[a]; }, mkdirSync: () => undefined, statSync: (p) => { if (!(p in disk)) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" }); return { size: disk[p]!.length }; }, unlinkSync: (p) => { delete disk[p]; },
  };
  const open = () => {
    const seen: Array<{ key: string; text: string }> = []; let chimes = 0;
    const ctx = {
      settings: () => ({ focusMinutes: 25, breakMinutes: 5, language, features: { focus: DEFAULT_FOCUS_SETTINGS } }) as never,
      emit: (a) => { seen.push({ key: a.key, text: a.summary.text }); }, remove: () => {}, setData: () => {}, setDnd: () => {}, chime: () => { chimes++; }, isExpanded: () => false, log: () => {},
    } satisfies ModuleContext;
    const pomo = createPomodoro({ load: () => (run === undefined ? undefined : JSON.parse(run)), save: (v) => { run = JSON.stringify(v); } });
    pomo.start(ctx);
    const svc = createFocusService({ dir: "d", fs, runtime: () => pomo, now: () => Date.now(), settings: () => ({ ...DEFAULT_FOCUS_SETTINGS, focusMinutes: 25, breakMinutes: 5 }) }); // feature đăng ký SAU module
    return { pomo, svc, seen, chimes: () => chimes, quit: () => { pomo.suspend(); svc.flush(); pomo.stop(); dropTimers(); }, kill: dropTimers };
  };
  return { open, corrupt: (s: string) => { run = s; }, saved: () => run };
}
const pass = (ms: number) => { vi.setSystemTime(Date.now() + ms); };

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(T0); });
afterEach(() => { vi.useRealTimers(); });

describe("app khởi động lại giữa chừng", () => {
  for (const how of ["quit", "kill"] as const) {
    it(`hẹn giờ 30 phút, app ${how === "quit" ? "thoát" : "chết"} ở phút 10 rồi mở lại → chạy tiếp, báo đúng giờ`, () => {
      const m = machine(); const a = m.open(); a.pomo.begin("timer", 30, "Luộc trứng"); vi.advanceTimersByTime(10 * MIN); a[how](); pass(MIN);
      const b = m.open();
      expect(b.pomo.state()).toMatchObject({ mode: "timer", label: "Luộc trứng", endsAt: T0 + 30 * MIN });
      vi.advanceTimersByTime(19 * MIN + 1000);
      expect(b.seen.at(-1)).toEqual({ key: "end", text: "Hết giờ: Luộc trứng" }); expect(b.chimes()).toBe(1);
    });
  }
  it("phiên tập trung qua lần cập nhật app: chạy tiếp và ghi đúng MỘT phiên 25 phút", () => {
    const m = machine(); const a = m.open(); a.svc.start({ task: "Viết báo cáo", taskId: "t1" }); vi.advanceTimersByTime(10 * MIN); a.quit();
    expect(a.svc.stats().todayMs).toBe(0);
    pass(MIN); const b = m.open(); expect(b.svc.state()).toMatchObject({ phase: "focus", task: "Viết báo cáo", taskId: "t1" });
    vi.advanceTimersByTime(14 * MIN + 1000);
    expect(b.svc.stats()).toMatchObject({ todayMs: 25 * MIN, sessionsToday: 1 }); expect(b.pomo.state()).toMatchObject({ mode: "idle", sessionsToday: 1 });
  });
  it("tắt máy ở phút 10, hôm sau mới mở → ghi 10 phút đã tập trung, không báo gì, không tính là xong phiên", () => {
    const m = machine(); const a = m.open(); a.svc.start({ task: "x" }); vi.advanceTimersByTime(10 * MIN); a.quit(); pass(20 * 60 * MIN);
    const b = m.open(); expect(b.pomo.state()).toMatchObject({ mode: "idle", sessionsToday: 0 }); expect(b.seen).toEqual([]);
    expect(b.svc.stats().byTask).toEqual([{ task: "x", ms: 10 * MIN }]);
    b.quit(); const c = m.open(); expect(c.svc.stats().byTask).toEqual([{ task: "x", ms: 10 * MIN }]); // không ghi lần hai
  });
  it("hẹn giờ hết trong lúc app tắt: mở lại sau 20 phút vẫn báo; sau nửa ngày thì thôi", () => {
    for (const [late, want] of [[20, [{ key: "end", text: "Hết giờ: Họp" }]], [12 * 60, []]] as const) {
      const m = machine(); const a = m.open(); a.pomo.begin("timer", 5, "Họp"); a.kill(); pass((5 + late) * MIN);
      const b = m.open(); expect(b.seen.filter((x) => x.key === "end")).toEqual(want); expect(b.pomo.state().mode).toBe("idle"); b.kill();
    }
  });
  it("số phiên trong ngày không về 0 khi mở lại app; sang ngày mới thì về 0", () => {
    const m = machine(); const a = m.open(); a.svc.start({ minutes: 25 }); vi.advanceTimersByTime(25 * MIN + 1000); expect(a.pomo.state().sessionsToday).toBe(1); a.quit();
    const b = m.open(); expect(b.pomo.state().sessionsToday).toBe(1); b.quit(); pass(24 * 60 * MIN);
    expect(m.open().pomo.state().sessionsToday).toBe(0);
  });
  it("tệp hỏng, giá trị vô lý hoặc đồng hồ lùi → đứng yên, không ném, không treo hàng ngày", () => {
    for (const raw of ["null", "[]", "{}", '{"state":{"phase":"timer"}}', '{"state":{"phase":"timer","startedAt":1,"endsAt":"mai","totalMs":5},"savedAt":1}', '{"state":{"phase":"nổ","startedAt":1,"endsAt":9e15,"totalMs":9e15},"savedAt":1}']) {
      const m = machine(); m.corrupt(raw); expect(m.open().pomo.state().mode).toBe("idle");
    }
    const m = machine(); const a = m.open(); a.pomo.begin("timer", 30, "x"); a.kill(); pass(-5 * 60 * MIN);
    const b = m.open(); vi.advanceTimersByTime(30 * MIN + 2000); expect(b.pomo.state().mode).toBe("idle");
  });
  it("người dùng tắt module (không phải thoát app) → phiên kết thúc, bật lại không tự chạy tiếp", () => {
    const m = machine(); const a = m.open(); a.svc.start({ task: "x" }); vi.advanceTimersByTime(10 * MIN); a.pomo.stop();
    expect(a.svc.stats().todayMs).toBe(10 * MIN); expect(m.open().pomo.state().mode).toBe("idle");
  });
});

describe("module tắt, ngôn ngữ", () => {
  it("module Tập trung đang tắt → start báo 'disabled', không báo xong giả", () => {
    const a = machine().open(); a.pomo.stop();
    expect(a.svc.start({ task: "x" })).toEqual({ ok: false, error: "disabled" }); expect(a.pomo.state().mode).toBe("idle");
    expect(a.pomo.begin("timer", 5, "x")).toBe(false);
  });
  it("giao diện tiếng Anh → chữ trên island là tiếng Anh", () => {
    const a = machine("en").open();
    a.pomo.begin("focus", 1); a.pomo.begin("break", 1); a.pomo.begin("timer", 1); vi.advanceTimersByTime(MIN + 1000);
    expect(a.seen.map((s) => s.text)).toEqual(["Focus", "Break", "Timer", "Time's up: timer"]);
  });
});
