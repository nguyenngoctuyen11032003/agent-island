import { describe, expect, it, vi } from "vitest";
import { extractIslandUrl, handleIslandUrl, registerProtocol } from "../../src/main/la/protocol";

const deps = () => ({ openTab: vi.fn(), showActivity: vi.fn(), startFocus: vi.fn(), log: vi.fn() });

describe("island://", () => {
  it("open/activity/focus gọi đúng dep", () => {
    const d = deps();
    expect(handleIslandUrl("island://open/calendar", d).ok).toBe(true);
    expect(d.openTab).toHaveBeenCalledWith("calendar");
    expect(handleIslandUrl("island://activity/ci:run-1", d).ok).toBe(true);
    expect(d.showActivity).toHaveBeenCalledWith("ci:run-1");
    expect(handleIslandUrl("island://focus", d).ok).toBe(true);
    expect(d.startFocus).toHaveBeenCalledTimes(1);
  });
  it("URL độc/sai bị từ chối, không gọi dep nào", () => {
    const d = deps();
    const bads = [
      "island://exec/calc", "island://open/../../etc", "island://open/calendar?x=1", "island://open/calendar#x", "island://focus/now",
      "island://open/a b", "island://open/%2e%2e", "http://example.com", "file:///c:/windows/system32/calc.exe", "javascript:alert(1)",
      "island://open/calendar\nisland://focus", "island://user@host/open", "island://open//x", "island:/open/x", "", "x".repeat(500),
      "island://open/Calendar", "island://activity/<script>", "island://open/\u202etab", 5, null, undefined, {},
    ];
    for (const u of bads) expect(handleIslandUrl(u as never, d).ok, String(u)).toBe(false);
    expect(d.openTab).not.toHaveBeenCalled();
    expect(d.showActivity).not.toHaveBeenCalled();
    expect(d.startFocus).not.toHaveBeenCalled();
  });
  it("dep ném lỗi → trả lỗi nội bộ, không ném; log không chứa nội dung URL", () => {
    const d = deps();
    d.openTab.mockImplementation(() => { throw new Error("x"); });
    const r = handleIslandUrl("island://open/secretname", d);
    expect(r.ok).toBe(false);
    expect(JSON.stringify(d.log.mock.calls)).not.toContain("secretname");
    handleIslandUrl("island://open/zzzzzzz", { ...d, openTab: vi.fn() });
  });
  it("mô-đun không có đường thực thi: không import child_process/shell/fs", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("../../src/main/la/protocol.ts", import.meta.url), "utf8");
    expect(src).not.toMatch(/child_process|shell\.|from "node:fs"|exec\(|spawn\(|eval\(|new Function/);
  });
});

describe("registerProtocol", () => {
  const app = () => ({ setAsDefaultProtocolClient: vi.fn(() => true), removeAsDefaultProtocolClient: vi.fn(() => true) });
  it("chỉ đăng ký khi bật; idempotent; gỡ khi tắt", () => {
    const a = app();
    const h = vi.fn();
    const p = registerProtocol(a, h);
    expect(a.setAsDefaultProtocolClient).not.toHaveBeenCalled(); // mặc định không đụng hệ thống
    p.apply(false);
    expect(a.removeAsDefaultProtocolClient).not.toHaveBeenCalled();
    p.apply(true); p.apply(true);
    expect(a.setAsDefaultProtocolClient).toHaveBeenCalledTimes(1);
    expect(a.setAsDefaultProtocolClient).toHaveBeenCalledWith("island");
    expect(p.enabled).toBe(true);
    p.apply(false);
    expect(a.removeAsDefaultProtocolClient).toHaveBeenCalledTimes(1);
    expect(p.enabled).toBe(false);
  });
  it("dev: truyền execPath + args; đăng ký thất bại → enabled false", () => {
    const a = app();
    const p = registerProtocol(a, vi.fn(), { execPath: "C:\\electron.exe", args: ["C:\\app"] });
    p.apply(true);
    expect(a.setAsDefaultProtocolClient).toHaveBeenCalledWith("island", "C:\\electron.exe", ["C:\\app"]);
    const b = app(); b.setAsDefaultProtocolClient.mockReturnValue(false);
    const q = registerProtocol(b, vi.fn());
    q.apply(true);
    expect(q.enabled).toBe(false);
  });
  it("handleArgv/handleUrl chỉ xử lý khi bật; lấy island:// đầu tiên trong argv", () => {
    const a = app();
    const h = vi.fn();
    const p = registerProtocol(a, h);
    expect(p.handleArgv(["app.exe", "island://focus"])).toBe(false);
    p.apply(true);
    expect(p.handleArgv(["app.exe", "--flag", "ISLAND://open/live", "island://focus"])).toBe(true);
    expect(h).toHaveBeenCalledWith("ISLAND://open/live");
    expect(p.handleArgv(["app.exe"])).toBe(false);
    p.handleUrl("island://focus");
    expect(h).toHaveBeenCalledTimes(2);
    expect(extractIslandUrl(["a", "x".repeat(300)])).toBeUndefined();
  });
});
