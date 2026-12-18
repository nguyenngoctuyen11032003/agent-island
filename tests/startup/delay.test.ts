import { describe, expect, it } from "vitest";
import { AUTOSTART_FLAG, DEFAULT_DELAY_SEC, isAutostartLaunch, MAX_DELAY_SEC, resolveDelaySec, startupDelayMs } from "../../src/core/startup-delay";
import { AUTOSTART_LOGIN_OPTS, electronAutostart } from "../../src/main/autostart";
import startup from "../../src/main/settings-fragments/startup";

describe("trễ khi khởi động cùng Windows", () => {
  it("mặc định ~8 s; chỉ áp dụng khi có cờ --autostart", () => {
    expect(DEFAULT_DELAY_SEC).toBe(8);
    expect(startupDelayMs(["app.exe", AUTOSTART_FLAG], undefined)).toBe(8000);
    expect(startupDelayMs(["app.exe"], undefined)).toBe(0);
    expect(startupDelayMs(["app.exe", "--settings"], 30)).toBe(0);
    expect(isAutostartLaunch(["x", "--autostart"])).toBe(true);
  });
  it("đọc từ cài đặt: số, chuỗi số, kẹp 0..120, rác → mặc định", () => {
    expect(resolveDelaySec(15)).toBe(15);
    expect(resolveDelaySec("20")).toBe(20);
    expect(resolveDelaySec(0)).toBe(0);
    expect(resolveDelaySec(-5)).toBe(0);
    expect(resolveDelaySec(9999)).toBe(MAX_DELAY_SEC);
    expect(resolveDelaySec(2.6)).toBe(3);
    for (const bad of ["", "abc", NaN, null, {}, []]) expect(resolveDelaySec(bad)).toBe(DEFAULT_DELAY_SEC);
    expect(startupDelayMs([AUTOSTART_FLAG], 0)).toBe(0);
    expect(startupDelayMs([AUTOSTART_FLAG], 12)).toBe(12_000);
  });
  it("mảnh cài đặt startup: mặc định + validate chặt", () => {
    expect(startup.defaults).toEqual({ delaySec: 8, strictSafeMode: false, checkHooks: true });
    expect(startup.validate({ delaySec: 500, strictSafeMode: "yes", checkHooks: false }, startup.defaults)).toEqual({ delaySec: 120, strictSafeMode: false, checkHooks: false });
    expect(startup.validate(undefined, startup.defaults)).toEqual(startup.defaults);
    expect(startup.validate({ delaySec: "x" }, { delaySec: 3, strictSafeMode: true, checkHooks: true }).delaySec).toBe(3);
  });
});

describe("mục tự khởi động kèm cờ", () => {
  it("electronAutostart mặc định ghi/đọc với args=[--autostart] (để trạng thái ở Cài đặt không báo lệch)", () => {
    const calls: unknown[] = [];
    const app = { getLoginItemSettings: (o?: unknown) => { calls.push(["get", o]); return { openAtLogin: true }; }, setLoginItemSettings: (o: unknown) => { calls.push(["set", o]); } };
    const a = electronAutostart(app);
    a.setEnabled(true); a.isEnabled();
    expect(calls).toEqual([["set", { openAtLogin: true, args: [AUTOSTART_FLAG] }], ["get", { args: [AUTOSTART_FLAG] }]]);
    expect(AUTOSTART_LOGIN_OPTS.args).toEqual([AUTOSTART_FLAG]);
  });
  // applyAutostart (luôn ghi lại) đã bỏ: một cơ chế duy nhất là applyBootAutostart (tests/startup/startup-plan.test.ts), tôn trọng việc tắt
  // trong Startup apps và không ghi khi dev/portable.
});
