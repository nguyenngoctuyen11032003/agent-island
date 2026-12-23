import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Máy yếu, đang họp: reg.exe chạy quá 4 giây bị giết. "Không đọc được" không phải là "đã thôi dùng mic / thôi chia sẻ màn hình".
const reg = vi.hoisted(() => ({ mode: "ok" as "ok" | "timeout" | "missing", out: (_k: string) => "" }));
vi.mock("node:child_process", async (o) => ({
  ...(await o<typeof import("node:child_process")>()),
  execFile: (_f: string, a: string[], _o: unknown, cb: (e: Error | null, out: string) => void) => {
    setTimeout(() => {
      if (reg.mode === "timeout") cb(Object.assign(new Error("hết giờ"), { killed: true, code: null, signal: "SIGTERM" }), "");
      else if (reg.mode === "missing") cb(Object.assign(new Error("không có khóa"), { killed: false, code: 1 }), "");
      else cb(null, reg.out(a[1]!));
    }, 1);
  },
}));
vi.mock("electron", () => ({ powerMonitor: { on() {}, removeListener() {} } }));

import { createCalls } from "../../src/main/modules/calls";
import { ModuleHost } from "../../src/main/modules/host";
import { createSignalCollector } from "../../src/main/profiles/collector";
import { createConsentWatch } from "../../src/main/profiles/consent-watch";

const ft = (ms: number) => "0x" + ((BigInt(ms) + 11644473600000n) * 10000n).toString(16);
const using = (key: string, exe: string) => `\r\nHKEY_CURRENT_USER\\${key}\\NonPackaged\\C:#Apps#${exe}\r\n    LastUsedTimeStart    REG_QWORD    ${ft(Date.now() - 1000)}\r\n    LastUsedTimeStop    REG_QWORD    0x0\r\n`;
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 23, 10)); reg.mode = "ok"; reg.out = () => ""; });
afterEach(() => { vi.useRealTimers(); });

describe.runIf(process.platform === "win32")("đọc registry quá giờ giữa cuộc họp", () => {
  it("Không làm phiền của cuộc gọi vẫn giữ; đọc lại được và app đã nhả mic thì mới tắt", async () => {
    const host = new ModuleHost(() => ({ language: "vi" }) as never);
    host.register(createCalls(host));
    reg.out = (k) => (k.endsWith("microphone") ? using("mic", "Zoom.exe") : "");
    await host.startModule("calls");
    await vi.advanceTimersByTimeAsync(50);
    expect(host.dndRequested()).toBe(true);
    reg.mode = "timeout";
    await vi.advanceTimersByTimeAsync(120_000);
    expect(host.dndRequested()).toBe(true);
    reg.mode = "missing"; // khóa không tồn tại = chắc chắn không ai dùng
    await vi.advanceTimersByTimeAsync(120_000);
    expect(host.dndRequested()).toBe(false);
    await host.stopAll();
  });
  it("đang chia sẻ màn hình: hồ sơ không rơi về 'không chia sẻ' (nội dung riêng tư sẽ hiện ra)", async () => {
    reg.out = (k) => (/graphicsCapture/i.test(k) ? using("cap", "Zoom.exe") : "");
    const c = createSignalCollector({ probe: { start: () => () => {} }, onSignals: () => {}, consent: createConsentWatch(), inputs: { meetingApps: () => ["zoom"] }, library: { get: async () => [], refresh: async () => [], cached: () => [] } });
    c.start();
    await vi.advanceTimersByTimeAsync(50);
    expect(c.snapshot().screenShare).toBe("yes");
    reg.mode = "timeout";
    await vi.advanceTimersByTimeAsync(30_000);
    expect(c.snapshot().screenShare).toBe("yes");
    reg.mode = "ok"; reg.out = () => "";
    await vi.advanceTimersByTimeAsync(30_000);
    expect(c.snapshot().screenShare).toBe("no");
    c.stop();
  });
});
