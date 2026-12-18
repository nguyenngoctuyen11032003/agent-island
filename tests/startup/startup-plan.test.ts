import { describe, expect, it } from "vitest";
import { AUTOSTART_FLAG, createStartupQueue, detectLaunchMode, FRESH_BOOT_SEC, resolveTierDelays, TIER_DELAY_MS } from "../../src/core/startup-plan";
import { AUTOSTART_ARGS, applyBootAutostart, canRegisterAutostart, planAutostart, readLoginState, setUserAutostart, type LoginItemApi, type LoginState } from "../../src/main/autostart";

function fakeTimers() {
  let now = 0;
  const q: Array<{ at: number; fn: () => void }> = [];
  return {
    setTimeout: (fn: () => void, ms: number) => { q.push({ at: now + ms, fn }); },
    advance(ms: number) {
      const end = now + ms;
      for (;;) {
        q.sort((a, b) => a.at - b.at);
        const n = q[0];
        if (!n || n.at > end) break;
        q.shift(); now = n.at; n.fn();
      }
      now = end;
    },
  };
}

describe("detectLaunchMode", () => {
  it("cờ --autostart = login", () => expect(detectLaunchMode(["app.exe", AUTOSTART_FLAG], 99999)).toBe("login"));
  it("máy vừa bật = login dù không có cờ", () => expect(detectLaunchMode(["app.exe"], FRESH_BOOT_SEC - 1)).toBe("login"));
  it("máy chạy lâu, không cờ = normal", () => expect(detectLaunchMode(["app.exe"], 5000)).toBe("normal"));
  it("uptime lỗi = normal", () => expect(detectLaunchMode([], Number.NaN)).toBe("normal"));
});

describe("resolveTierDelays (độ trễ khởi động cấu hình được gắn vào hàng đợi)", () => {
  it("có cờ --autostart: lớp đầu = delaySec, các lớp sau nối tiếp; mặc định 8 s", () => {
    expect(resolveTierDelays("login", ["a", AUTOSTART_FLAG], undefined)).toEqual({ modules: 8_000, sweep: 11_000, housekeeping: 18_000 });
    expect(resolveTierDelays("login", ["a", AUTOSTART_FLAG], 20)).toEqual({ modules: 20_000, sweep: 23_000, housekeeping: 30_000 });
    expect(resolveTierDelays("login", ["a", AUTOSTART_FLAG], 9999).modules).toBe(120_000);
  });
  it("delaySec = 0 → như mở tay; không cờ → bảng mặc định của chế độ", () => {
    expect(resolveTierDelays("login", ["a", AUTOSTART_FLAG], 0)).toEqual(TIER_DELAY_MS.normal);
    expect(resolveTierDelays("login", ["a"], 30)).toEqual(TIER_DELAY_MS.login);
    expect(resolveTierDelays("normal", ["a"], 30)).toEqual(TIER_DELAY_MS.normal);
  });
  it("hàng đợi dùng bảng độ trễ truyền vào", () => {
    const t = fakeTimers(); const ran: string[] = [];
    const q = createStartupQueue("login", t, () => {}, resolveTierDelays("login", ["a", AUTOSTART_FLAG], 8));
    q.add("modules", "m", () => { ran.push("m"); }); q.start();
    t.advance(7_999); expect(ran).toEqual([]);
    t.advance(2); expect(ran).toEqual(["m"]);
  });
});

describe("createStartupQueue", () => {
  it("không chạy gì trước start(); chạy theo lớp đúng mốc, lần lượt", () => {
    const t = fakeTimers(); const ran: string[] = [];
    const q = createStartupQueue("normal", t);
    q.add("sweep", "s", () => { ran.push("s"); });
    q.add("modules", "m1", () => { ran.push("m1"); });
    q.add("modules", "m2", () => { ran.push("m2"); });
    q.add("housekeeping", "h", () => { ran.push("h"); });
    t.advance(60_000);
    expect(ran).toEqual([]);
    q.start();
    t.advance(TIER_DELAY_MS.normal.modules - 1); expect(ran).toEqual([]);
    t.advance(1); expect(ran).toEqual(["m1"]);
    t.advance(100); expect(ran).toEqual(["m1", "m2"]);
    t.advance(TIER_DELAY_MS.normal.sweep); expect(ran).toEqual(["m1", "m2", "s"]);
    t.advance(TIER_DELAY_MS.normal.housekeeping); expect(ran).toEqual(["m1", "m2", "s", "h"]);
  });
  it("khi đăng nhập mọi việc nền chờ lâu hơn", () => {
    for (const k of ["modules", "sweep", "housekeeping"] as const) expect(TIER_DELAY_MS.login[k]).toBeGreaterThan(TIER_DELAY_MS.normal[k]);
    expect(TIER_DELAY_MS.login.modules).toBeGreaterThanOrEqual(5_000);
  });
  it("việc lỗi không chặn việc sau; việc async được chờ", async () => {
    const t = fakeTimers(); const ran: string[] = []; const logs: string[] = [];
    const q = createStartupQueue("normal", t, (m) => logs.push(m));
    q.add("modules", "bad", () => { throw new Error("hỏng"); });
    q.add("modules", "async", async () => { ran.push("a"); });
    q.add("modules", "after", () => { ran.push("z"); });
    q.start();
    for (let i = 0; i < 5; i++) { t.advance(500); await Promise.resolve(); await Promise.resolve(); }
    expect(ran).toEqual(["a", "z"]);
    expect(logs.join()).toContain("bad lỗi: hỏng");
  });
  it("việc thêm sau khi lớp đã tới hạn chạy ngay", () => {
    const t = fakeTimers(); const ran: string[] = [];
    const q = createStartupQueue("normal", t);
    q.add("modules", "a", () => { ran.push("a"); });
    q.start(); t.advance(1000);
    q.add("modules", "late", () => { ran.push("late"); });
    t.advance(1); expect(ran).toEqual(["a", "late"]);
  });
});

const st = (registered: boolean, enabled: boolean, current: boolean): LoginState => ({ registered, enabled, current });

describe("planAutostart (đăng ký tự khởi động)", () => {
  const base = { canRegister: true };
  it("dev/portable: không bao giờ ghi", () => {
    expect(planAutostart({ wanted: true, canRegister: false, state: st(false, false, false) })).toEqual({ type: "none" });
    expect(planAutostart({ wanted: false, canRegister: false, state: st(true, true, true) })).toEqual({ type: "none" });
  });
  it("mặc định bật + chưa đăng ký (cài mới / đường dẫn đổi sau cập nhật) → đăng ký", () => {
    expect(planAutostart({ ...base, wanted: true, state: st(false, false, false) })).toEqual({ type: "enable" });
  });
  it("người dùng đã tắt trong Windows Startup apps → KHÔNG bật lại, chỉ cập nhật cài đặt", () => {
    expect(planAutostart({ ...base, wanted: true, state: st(true, false, true) })).toEqual({ type: "adopt-off" });
  });
  it("đã đúng → không ghi; mục cũ thiếu cờ --autostart → ghi lại", () => {
    expect(planAutostart({ ...base, wanted: true, state: st(true, true, true) })).toEqual({ type: "none" });
    expect(planAutostart({ ...base, wanted: true, state: st(true, true, false) })).toEqual({ type: "enable" });
  });
  it("tắt trong app → gỡ mục; không có mục thì không làm gì", () => {
    expect(planAutostart({ ...base, wanted: false, state: st(true, true, true) })).toEqual({ type: "disable" });
    expect(planAutostart({ ...base, wanted: false, state: st(false, false, false) })).toEqual({ type: "none" });
  });
});

/** Giả lập Run key + StartupApproved: không đụng registry thật. */
function fakeLogin(init: { value?: string; approved?: boolean } = {}) {
  const sets: unknown[] = [];
  const reg = { value: init.value, approved: init.approved ?? true };
  const key = (args?: string[]) => (args ?? []).join(" ");
  const api: LoginItemApi = {
    getLoginItemSettings: (o) => {
      const has = reg.value !== undefined;
      return { openAtLogin: has && reg.value === key(o?.args), executableWillLaunchAtLogin: has && reg.approved, launchItems: has ? [{}] : [] };
    },
    setLoginItemSettings: (o) => { sets.push(o); if (o.openAtLogin) { reg.value = key(o.args); reg.approved = true; } else if (key(o.args) === reg.value || !o.args) reg.value = undefined; },
  };
  return { api, sets, reg };
}

describe("applyBootAutostart", () => {
  it("lần chạy đầu bản đóng gói: tự đăng ký với cờ --autostart", () => {
    const f = fakeLogin();
    const r = applyBootAutostart(f.api, { wanted: true, canRegister: true });
    expect(r).toEqual({ action: "enable", settingsAutostart: true });
    expect(f.sets).toEqual([{ openAtLogin: true, args: [...AUTOSTART_ARGS] }]);
    expect(readLoginState(f.api, { args: [...AUTOSTART_ARGS] })).toEqual(st(true, true, true));
  });
  it("chạy lại: không ghi thêm", () => {
    const f = fakeLogin({ value: AUTOSTART_ARGS.join(" ") });
    expect(applyBootAutostart(f.api, { wanted: true, canRegister: true }).action).toBe("none");
    expect(f.sets).toEqual([]);
  });
  it("đã tắt trong Windows Settings: không bật lại, cài đặt chuyển về tắt", () => {
    const f = fakeLogin({ value: AUTOSTART_ARGS.join(" "), approved: false });
    expect(applyBootAutostart(f.api, { wanted: true, canRegister: true })).toEqual({ action: "adopt-off", settingsAutostart: false });
    expect(f.sets).toEqual([]);
    expect(f.reg.approved).toBe(false);
  });
  it("mục cũ không cờ được nâng cấp lên có cờ", () => {
    const f = fakeLogin({ value: "" });
    expect(applyBootAutostart(f.api, { wanted: true, canRegister: true }).action).toBe("enable");
    expect(f.reg.value).toBe(AUTOSTART_ARGS.join(" "));
  });
  it("tắt trong app: gỡ cả mục mới lẫn mục cũ", () => {
    const f = fakeLogin({ value: AUTOSTART_ARGS.join(" ") });
    expect(applyBootAutostart(f.api, { wanted: false, canRegister: true }).action).toBe("disable");
    expect(f.reg.value).toBeUndefined();
  });
  it("dev: không đụng registry dù cài đặt bật", () => {
    const f = fakeLogin();
    expect(applyBootAutostart(f.api, { wanted: true, canRegister: false })).toEqual({ action: "none", settingsAutostart: true });
    expect(f.sets).toEqual([]);
  });
  it("lỗi registry không ném", () => {
    const api: LoginItemApi = { getLoginItemSettings: () => { throw new Error("khóa"); }, setLoginItemSettings: () => {} };
    expect(applyBootAutostart(api, { wanted: true, canRegister: true })).toEqual({ action: "none", settingsAutostart: true, error: "khóa" });
  });
  it("công tắc của người dùng: ghi ngay khi được phép, bỏ qua khi dev", () => {
    const f = fakeLogin();
    setUserAutostart(f.api, true, false); expect(f.sets).toEqual([]);
    setUserAutostart(f.api, true, true); expect(f.reg.value).toBe(AUTOSTART_ARGS.join(" "));
    setUserAutostart(f.api, false, true); expect(f.reg.value).toBeUndefined();
  });
  it("canRegisterAutostart: chỉ bản NSIS đã cài trên Windows", () => {
    expect(canRegisterAutostart({ isPackaged: true, env: {}, platform: "win32" })).toBe(true);
    expect(canRegisterAutostart({ isPackaged: false, env: {}, platform: "win32" })).toBe(false);
    expect(canRegisterAutostart({ isPackaged: true, env: { PORTABLE_EXECUTABLE_FILE: "x" }, platform: "win32" })).toBe(false);
    expect(canRegisterAutostart({ isPackaged: true, env: {}, platform: "darwin" })).toBe(false);
  });
});
