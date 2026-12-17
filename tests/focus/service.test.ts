import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dayKey } from "../../src/core/focus-stats";
import { DEFAULT_FOCUS_SETTINGS, type FocusSessionState, type FocusSettings } from "../../src/core/m8-types";
import { createFocusService, type FocusService, type FocusSettingsView } from "../../src/main/focus/service";
import { FOCUS_FILE, openFocusStore, type FocusFs } from "../../src/main/focus/store";
import type { ModuleContext } from "../../src/main/modules/host";
import { createPomodoro } from "../../src/main/modules/pomodoro";

const MIN = 60_000;
const T0 = new Date(2026, 5, 10, 9, 0, 0).getTime();

/** fs trong RAM, có thể bắt lỗi ghi. */
function memFs(files: Record<string, string> = {}) {
  const f: Record<string, string> = { ...files };
  const st = { failWrite: false, writes: 0, renames: [] as Array<[string, string]> };
  const fs: FocusFs = {
    readFileSync: (p) => { if (!(p in f)) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" }); return f[p]!; },
    writeFileSync: (p, d) => { if (st.failWrite) throw new Error("đĩa đầy"); st.writes++; f[p] = d; },
    renameSync: (a, b) => { if (!(a in f)) throw new Error("ENOENT"); st.renames.push([a, b]); f[b] = f[a]!; delete f[a]; },
    mkdirSync: () => undefined,
    statSync: (p) => { if (!(p in f)) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" }); return { size: f[p]!.length }; },
    unlinkSync: (p) => { delete f[p]; },
  };
  return { fs, files: f, st };
}
const FILE = `data/${FOCUS_FILE}`.replace("/", "\\");
const mkCtx = (): ModuleContext & { dnd: boolean[]; emitted: string[]; chimes: number } => {
  const c = { dnd: [] as boolean[], emitted: [] as string[], chimes: 0 };
  return Object.assign(c, {
    settings: () => ({ focusMinutes: 25, breakMinutes: 5, features: { focus: { ...DEFAULT_FOCUS_SETTINGS, ...focusCfg } } }) as never,
    emit: (a: { key: string }) => { c.emitted.push(a.key); }, remove: () => {}, setData: () => {}, setDnd: (on: boolean) => { c.dnd.push(on); },
    chime: () => { c.chimes++; }, isExpanded: () => false, log: () => {},
  });
};

let mem: ReturnType<typeof memFs>;
let pomo: ReturnType<typeof createPomodoro>;
let ctx: ReturnType<typeof mkCtx>;
let focusCfg: Partial<FocusSettings>;
let svc: FocusService;
let studyCalls: Array<[string | undefined, number]>;
const mkSvc = (over: { fs?: FocusFs } = {}) => createFocusService({
  dir: "data", runtime: () => pomo, fs: over.fs ?? mem.fs, now: () => Date.now(),
  settings: (): Partial<FocusSettingsView> => ({ ...DEFAULT_FOCUS_SETTINGS, ...focusCfg, focusMinutes: 25, breakMinutes: 5 }),
});

beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(T0);
  mem = memFs(); ctx = mkCtx(); focusCfg = {}; studyCalls = [];
  pomo = createPomodoro({ onFocusDone: (s, ms) => studyCalls.push([s, ms]) });
  pomo.start(ctx);
  svc = mkSvc();
});
afterEach(() => { svc.dispose(); pomo.stop(); vi.useRealTimers(); });

describe("start / state / stop", () => {
  it("start: phiên focus mang tên việc, dùng focusMinutes mặc định; Pomodoro cũ thấy mode focus + Không làm phiền", () => {
    const r = svc.start({ task: "  Viết báo cáo  ", taskId: "t1", subject: "toan" });
    expect(r.ok).toBe(true);
    expect(svc.state()).toMatchObject({ phase: "focus", task: "Viết báo cáo", taskId: "t1", subject: "toan", startedAt: T0, endsAt: T0 + 25 * MIN, blockedApps: [] });
    expect(pomo.state()).toMatchObject({ mode: "focus", task: "Viết báo cáo", subject: "toan", totalMs: 25 * MIN });
    expect(ctx.dnd.at(-1)).toBe(true);
  });
  it("minutes tùy chọn; không hợp lệ bị từ chối và không đổi gì", () => {
    expect(svc.start({ task: "a", minutes: 50 })).toMatchObject({ ok: true });
    expect(pomo.state().totalMs).toBe(50 * MIN);
    for (const m of [0, -1, NaN, Infinity, 0.5, "x" as never]) expect(svc.start({ task: "b", minutes: m })).toEqual({ ok: false, error: "invalid-minutes" });
    expect(svc.state().task).toBe("a");
    expect(svc.start({ task: "c", minutes: 99999 })).toMatchObject({ ok: true });
    expect(pomo.state().totalMs).toBe(600 * MIN); // kẹp 600 phút
  });
  it("tắt tính năng: start bị từ chối nhưng Pomodoro cũ vẫn chạy", () => {
    focusCfg = { enabled: false };
    expect(svc.start({ task: "a" })).toEqual({ ok: false, error: "disabled" });
    pomo.begin("focus", 25, "Học");
    expect(pomo.state().mode).toBe("focus");
    expect(svc.state()).toMatchObject({ phase: "focus", task: "Học" });
  });
  it("stop giữa chừng: ghi phần đã tập trung vào thống kê và vào callback môn học; về idle", () => {
    svc.start({ task: "Báo cáo", subject: "ly" });
    vi.advanceTimersByTime(7 * MIN);
    expect(svc.stop().phase).toBe("idle");
    expect(studyCalls).toEqual([["ly", 7 * MIN]]);
    const s = svc.stats();
    expect(s.todayMs).toBe(7 * MIN);
    expect(s.sessionsToday).toBe(Number(7 * MIN >= 5 * MIN)); // đủ 5 phút nên đếm là một phiên
    expect(s.byTask).toEqual([{ task: "Báo cáo", ms: 7 * MIN }]);
    svc.stop(); // lần hai không ghi thêm
    expect(svc.stats().todayMs).toBe(7 * MIN);
  });
  it("hủy quá sớm (< 5 phút): cộng thời gian nhưng không đếm là một phiên", () => {
    svc.start({ task: "a" });
    vi.advanceTimersByTime(2 * MIN);
    svc.stop();
    expect(svc.stats()).toMatchObject({ todayMs: 2 * MIN, sessionsToday: 0 });
  });
  it("hết giờ: một phiên đủ thời lượng, study ghi đúng một lần, về idle", () => {
    svc.start({ task: "Email", subject: "toan" });
    vi.advanceTimersByTime(25 * MIN + 1000);
    expect(svc.state().phase).toBe("idle");
    expect(studyCalls).toEqual([["toan", 25 * MIN]]);
    expect(svc.stats()).toMatchObject({ todayMs: 25 * MIN, sessionsToday: 1, weekMs: 25 * MIN });
    expect(ctx.chimes).toBe(1);
  });
  it("máy ngủ 5 giờ giữa phiên 10 phút: chỉ ghi 10 phút", () => {
    svc.start({ task: "a", minutes: 10 });
    vi.setSystemTime(T0 + 5 * 60 * MIN);
    vi.advanceTimersByTime(1000);
    expect(svc.stats().todayMs).toBe(10 * MIN);
  });
  it("autoBreak: hết focus tự vào giờ nghỉ 5 phút; blockedApps rỗng trong giờ nghỉ", () => {
    focusCfg = { autoBreak: true, blockApps: ["slack"] };
    svc.start({ task: "a" });
    expect(svc.state().blockedApps).toEqual(["slack"]);
    vi.advanceTimersByTime(25 * MIN + 1000);
    expect(svc.state()).toMatchObject({ phase: "break", blockedApps: [] });
    expect(pomo.state().totalMs).toBe(5 * MIN);
    vi.advanceTimersByTime(5 * MIN + 1000);
    expect(svc.state().phase).toBe("idle");
  });
  it("muteNotifications tắt → không bật Không làm phiền chung", () => {
    // Pomodoro đọc cài đặt từ ctx: dựng ctx riêng với muteNotifications = false.
    const c2 = mkCtx();
    (c2 as { settings: () => unknown }).settings = () => ({ focusMinutes: 25, breakMinutes: 5, features: { focus: { ...DEFAULT_FOCUS_SETTINGS, muteNotifications: false } } });
    const p2 = createPomodoro(); p2.start(c2);
    p2.begin("focus", 25, "a");
    expect(c2.dnd.at(-1)).toBe(false);
    p2.stop();
  });
});

describe("setTask", () => {
  it("đổi tên việc giữa phiên; thống kê ghi tên cuối", () => {
    svc.start({ task: "a", taskId: "t1" });
    vi.advanceTimersByTime(10 * MIN);
    expect(svc.setTask("  b  ", "t2")).toMatchObject({ task: "b", taskId: "t2" });
    svc.stop();
    expect(svc.stats().byTask).toEqual([{ task: "b", ms: 10 * MIN }]);
  });
  it("khi idle không làm gì", () => {
    expect(svc.setTask("x").phase).toBe("idle");
  });
});

describe("chặn thông báo theo ứng dụng", () => {
  it("setBlocked theo phiên; chỉ chặn trong focus; kết thúc phiên thì trả về danh sách cài đặt", () => {
    focusCfg = { blockApps: ["zalo.exe"] };
    expect(svc.suppress("Zalo")).toBe(false); // chưa focus
    svc.start({ task: "a" });
    expect(svc.suppress("zalo")).toBe(true);
    expect(svc.suppress("Slack")).toBe(false);
    expect(svc.setBlocked(["Slack.exe", "slack", "  "])).toEqual(["slack"]);
    expect(svc.suppress("slack")).toBe(true);
    expect(svc.suppress("zalo")).toBe(false);
    expect(svc.state().blockedApps).toEqual(["slack"]);
    svc.stop();
    expect(svc.suppress("slack")).toBe(false);
    svc.start({ task: "b" });
    expect(svc.state().blockedApps).toEqual(["zalo"]); // chỉnh sửa theo phiên đã hết
  });
  it("đặt trước khi bắt đầu phiên thì được giữ cho phiên đó", () => {
    svc.setBlocked(["teams"]);
    svc.start({ task: "a" });
    expect(svc.suppress("Teams.exe")).toBe(true);
  });
  it("mặc định blockApps rỗng: không chặn gì", () => {
    svc.start({ task: "a" });
    for (const a of ["slack", "zalo", "chrome", undefined]) expect(svc.suppress(a)).toBe(false);
  });
  it("sửa cài đặt giữa phiên: bỏ chỉnh sửa theo phiên, theo danh sách mới", () => {
    svc.start({ task: "a" });
    svc.setBlocked(["slack"]);
    focusCfg = { blockApps: ["zalo"] };
    svc.settingsChanged();
    expect(svc.suppress("slack")).toBe(false);
    expect(svc.suppress("zalo")).toBe(true);
  });
});

describe("onState (sự kiện focus:state)", () => {
  it("phát khi đổi pha, không phát lặp khi không đổi", () => {
    const seen: FocusSessionState[] = [];
    svc.onState((s) => seen.push(s));
    svc.start({ task: "a" });
    expect(seen.map((s) => s.phase)).toEqual(["focus"]);
    svc.setTask("b");
    svc.stop();
    expect(seen.map((s) => s.phase + ":" + s.task)).toEqual(["focus:a", "focus:b", "idle:"]);
  });
  it("người nghe ném lỗi không làm hỏng đồng hồ; hủy đăng ký hoạt động", () => {
    const off = svc.onState(() => { throw new Error("hỏng"); });
    expect(() => svc.start({ task: "a" })).not.toThrow();
    off();
    const spy = vi.fn(); const off2 = svc.onState(spy); off2();
    svc.stop();
    expect(spy).not.toHaveBeenCalled();
  });
});

describe("lưu bền focus.json", () => {
  it("ghi gộp: nhiều bản ghi liên tiếp chỉ một lần ghi sau trễ; không timer khi không có gì để lưu", () => {
    expect(vi.getTimerCount()).toBe(0); // pomodoro idle + service chưa có dữ liệu: KHÔNG timer nào
    svc.start({ task: "a" }); vi.advanceTimersByTime(MIN); svc.stop();
    svc.start({ task: "b" }); vi.advanceTimersByTime(1500); svc.stop();
    expect(mem.st.writes).toBe(0);
    expect(vi.getTimerCount()).toBe(1); // chỉ timer lưu gộp
    vi.advanceTimersByTime(3500);
    expect(mem.st.writes).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
    const saved = JSON.parse(mem.files[FILE]!) as { v: number; days: Record<string, { ms: number }> };
    expect(saved.v).toBe(1);
    expect(saved.days[dayKey(T0)]!.ms).toBe(MIN + 1500);
  });
  it("phiên mới khởi động đọc lại dữ liệu đã lưu", () => {
    svc.start({ task: "a" }); vi.advanceTimersByTime(10 * MIN); svc.stop(); svc.flush();
    const svc2 = mkSvc();
    expect(svc2.stats()).toMatchObject({ todayMs: 10 * MIN, byTask: [{ task: "a", ms: 10 * MIN }] });
    svc2.dispose();
  });
  it("dispose ghi nốt dữ liệu chưa lưu", () => {
    svc.start({ task: "a" }); vi.advanceTimersByTime(MIN); svc.stop();
    expect(mem.files[FILE]).toBeUndefined();
    svc.dispose();
    expect(mem.files[FILE]).toBeDefined();
  });
  it("ghi lỗi: giữ trong RAM, thử lại lần sau, không ném", () => {
    mem.st.failWrite = true;
    svc.start({ task: "a" }); vi.advanceTimersByTime(MIN); svc.stop();
    expect(() => vi.advanceTimersByTime(4000)).not.toThrow();
    expect(svc.stats().todayMs).toBe(MIN);
    mem.st.failWrite = false;
    svc.start({ task: "b" }); vi.advanceTimersByTime(MIN); svc.stop(); vi.advanceTimersByTime(4000);
    expect(JSON.parse(mem.files[FILE]!).days[dayKey(T0)].ms).toBe(2 * MIN);
  });
  it("JSON hỏng: đổi tên .corrupt-<ms>, bắt đầu rỗng; ghi tiếp bình thường", () => {
    const m2 = memFs({ [FILE]: "{không phải json" });
    const store = openFocusStore("data", m2.fs, () => 12345);
    expect(store.log.days).toEqual({});
    expect(store.corruptBackup).toBe(`${FILE}.corrupt-12345`);
    expect(m2.files[`${FILE}.corrupt-12345`]).toBe("{không phải json");
    expect(m2.files[FILE]).toBeUndefined();
    expect(store.save()).toBe(true);
    expect(JSON.parse(m2.files[FILE]!)).toEqual({ v: 1, days: {} });
  });
  it("JSON hợp lệ nhưng sai hình (mảng, số, v lạ) → bắt đầu rỗng, mảng/số bị đổi tên", () => {
    for (const body of ["[]", "5", "null"]) {
      const m2 = memFs({ [FILE]: body });
      const s = openFocusStore("data", m2.fs, () => 1);
      expect(s.log.days).toEqual({});
      expect(s.corruptBackup).toBeDefined();
    }
    const m3 = memFs({ [FILE]: JSON.stringify({ v: 9, days: { "2026-06-10": { ms: 5 } } }) });
    expect(openFocusStore("data", m3.fs, () => 1).log.days).toEqual({});
  });
  it("file quá lớn coi như hỏng", () => {
    const m2 = memFs({ [FILE]: "x".repeat(3 * 1024 * 1024) });
    expect(openFocusStore("data", m2.fs, () => 7).corruptBackup).toBe(`${FILE}.corrupt-7`);
  });
  it("ghi nguyên tử: ghi file tạm rồi đổi tên, file tạm lỗi bị dọn", () => {
    const store = openFocusStore("data", mem.fs, () => 99);
    store.save();
    expect(mem.st.renames).toEqual([[`${FILE}.99.tmp`, FILE]]);
    expect(Object.keys(mem.files)).toEqual([FILE]);
    mem.st.failWrite = true;
    expect(store.save()).toBe(false);
    expect(Object.keys(mem.files)).toEqual([FILE]);
  });
  it("dữ liệu cũ hơn 90 ngày trong file bị dọn khi nạp", () => {
    const old = new Date(T0); old.setDate(old.getDate() - 120);
    const m2 = memFs({ [FILE]: JSON.stringify({ v: 1, days: { [dayKey(old.getTime())]: { ms: MIN, sessions: 1, tasks: {} }, [dayKey(T0)]: { ms: 2 * MIN, sessions: 1, tasks: {} } } }) });
    const s = openFocusStore("data", m2.fs, () => T0);
    expect(Object.keys(s.log.days)).toEqual([dayKey(T0)]);
  });
});

describe("không tốn CPU khi rảnh", () => {
  it("idle: không timer nào (Pomodoro cũ chạy nhịp cả lúc rảnh, nay chỉ chạy khi có pha)", () => {
    expect(vi.getTimerCount()).toBe(0);
    svc.start({ task: "a" });
    expect(vi.getTimerCount()).toBe(1); // nhịp 1 s của Pomodoro
    vi.advanceTimersByTime(2000);
    svc.stop();
    expect(vi.getTimerCount()).toBe(1); // timer lưu gộp
    vi.advanceTimersByTime(4000);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("runtime chưa sẵn", () => {
  it("start trả no-runtime, state là idle, không ném", () => {
    const s = createFocusService({ dir: "data", runtime: () => undefined, fs: mem.fs, settings: () => ({}) });
    expect(s.start({ task: "a" })).toEqual({ ok: false, error: "no-runtime" });
    expect(s.state().phase).toBe("idle");
    expect(s.stop().phase).toBe("idle");
    expect(s.suppress("slack")).toBe(false);
    s.dispose();
  });
  it("nối muộn: attach() sau khi runtime xuất hiện", () => {
    let rt: typeof pomo | undefined;
    const s = createFocusService({ dir: "data", runtime: () => rt, fs: mem.fs, settings: () => ({ ...DEFAULT_FOCUS_SETTINGS }) });
    expect(s.attach()).toBe(false);
    rt = pomo;
    expect(s.attach()).toBe(true);
    pomo.begin("focus", 10, "legacy"); // đi đường cũ vẫn được thống kê
    vi.advanceTimersByTime(4 * MIN);
    pomo.cancel();
    expect(s.stats()).toMatchObject({ todayMs: 4 * MIN, byTask: [{ task: "legacy", ms: 4 * MIN }] });
    s.dispose();
  });
});
