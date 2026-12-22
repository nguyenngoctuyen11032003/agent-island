// Hồi quy cho đợt rà soát UX phần Cài đặt / Onboarding / Launcher / khay / trang điện thoại (SET-xx trong NOTES/ux-qa).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hookInstalledText, hookRemovedText } from "../../src/core/labels";
import { PAGE_CLIENT_LOGIC, renderPage } from "../../src/main/phone/page";
import { launcherBounds } from "../../src/main/launcher";
import { createLauncherController } from "../../src/renderer/launcher/controller";
import { isDraftDirty, resetAllProfiles } from "../../src/renderer/profiles/model";
import { createRowFlash, optimisticSettings } from "../../src/renderer/settings-model";
import { acceptConfirm } from "../../src/renderer/settings-ui";
import { holdSec } from "../../src/renderer/settings-tabs/sec";
import { fakeBridge, fakeTimers, flush, resp, row } from "../launcher-ui/helpers";
import { prof } from "../profiles-ui/fixtures";

const read = (f: string) => readFileSync(join(__dirname, "..", "..", "src", f), "utf8");
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("SET-01: bật/tắt liên tiếp không làm mất thay đổi trước", () => {
  const s = { modules: { a: false, b: false }, autostart: false, features: { lnc: { enabled: true, sources: { apps: true } }, ui: { bubbles: true } } };
  it("bản lạc quan: module gộp theo khóa, features gộp nông theo namespace", () => {
    const one = optimisticSettings(s, { modules: { a: true } });
    const two = optimisticSettings(one, { modules: { b: true } });
    expect(two.modules).toEqual({ a: true, b: true });
    const f = optimisticSettings(s, { features: { lnc: { sources: { apps: false } } } });
    expect(f.features.lnc).toEqual({ enabled: true, sources: { apps: false } });
    expect(f.features.ui).toEqual({ bubbles: true });
    expect(s.modules.a).toBe(false); // không sửa tại chỗ
  });
  it("công tắc tính năng chỉ gửi khóa vừa đổi", () => {
    for (const f of ["renderer/Settings.tsx", "renderer/settings-tabs/assistant.tsx"]) expect(read(f), f).not.toMatch(/modules: \{ \.\.\./);
    expect(read("renderer/Settings.tsx")).toContain("optimisticSettings(");
  });
});

describe("SET-02 / SET-14: onboarding", () => {
  it("liên kết từ thẻ đi qua resolveRoute; ghi onboarded lỗi thì ném ra cho màn thử lại", () => {
    const line = read("renderer/Settings.tsx").split("\n").find((l) => l.includes("return <Onboarding"))!;
    expect(line).toContain("openSettings={gotoPage}");
    expect(line).toContain('invoke("settings:set", { onboarded: true })');
  });
});

describe("SET-03 / SET-16: trang điện thoại", () => {
  const ctx = {} as { layoutShifted(a: string[], b: string[]): boolean; fmtWait(ms: number, m?: string, s?: string): string };
  vm.runInNewContext(`${PAGE_CLIENT_LOGIC};this.layoutShifted=layoutShifted;this.fmtWait=fmtWait`, ctx);
  it("thẻ bị gỡ / đổi chiều cao phía trên thì coi là xê dịch; chỉ thêm ở cuối thì không", () => {
    expect(ctx.layoutShifted(["1:0", "2:0"], ["2:0"])).toBe(true);
    expect(ctx.layoutShifted(["1:0", "2:0"], ["1:1", "2:0"])).toBe(true);
    expect(ctx.layoutShifted(["1:0"], ["1:0", "2:0"])).toBe(false);
    expect(ctx.layoutShifted([], ["1:0"])).toBe(false);
  });
  it("mọi nút quyết định đều chờ bố cục đứng yên", () => {
    const html = renderPage({ lang: "vi", nonce: "n", fingerprint: "f" });
    expect(html).toContain("dn.onclick=function(){if(!settled())return;");
    expect(html).toContain("al.onclick=function(){if(!settled())return;");
    expect(html).toContain("dn0.onclick=function(){if(!settled())return;");
  });
  it("đơn vị thời gian khóa theo ngôn ngữ", () => {
    expect(ctx.fmtWait(120_000, "phút", "giây")).toBe("2 phút");
    expect(ctx.fmtWait(30_000, "phút", "giây")).toBe("30 giây");
    expect(renderPage({ lang: "vi", nonce: "n", fingerprint: "f" })).toContain('"unitMin":"phút"');
  });
});

describe("SET-04: launcher nằm trọn trong vùng làm việc", () => {
  it("màn cao: giữ 720 px ở 20%; màn thấp: thu chiều cao và đẩy lên", () => {
    expect(launcherBounds({ x: 0, y: 0, width: 1920, height: 1040 })).toEqual({ x: 630, y: 208, width: 660, height: 720 });
    const low = launcherBounds({ x: 100, y: 50, width: 1280, height: 600 });
    expect(low).toEqual({ x: 410, y: 50, width: 660, height: 600 });
  });
  it("danh sách kết quả co lại và cuộn; dòng đang chọn được cuộn vào tầm nhìn", () => {
    expect(read("renderer/styles/launcher.css")).toMatch(/\.lnc-list \{[^}]*flex: 0 1 auto;[^}]*min-height: 0;[^}]*overflow-y: auto/);
    expect(read("renderer/Launcher.tsx")).toContain('scrollIntoView({ block: "nearest" })');
  });
});

describe("SET-05: đánh dấu kết quả tìm kiếm giữ đủ 2,5 giây", () => {
  const el = () => { const c = new Set<string>(); return { c, classList: { add: (x: string) => c.add(x), remove: (x: string) => c.delete(x) } }; };
  it("tự gỡ sau 2,5 s; lần nhảy mới gỡ cái cũ; clear dọn hết", () => {
    vi.useFakeTimers();
    const f = createRowFlash(2500), a = el(), b = el();
    f.flash(a);
    vi.advanceTimersByTime(2400);
    expect(a.c.has("hit")).toBe(true);
    f.flash(b);
    expect(a.c.has("hit")).toBe(false);
    vi.advanceTimersByTime(2500);
    expect(b.c.has("hit")).toBe(false);
    f.flash(a); f.clear();
    expect(a.c.has("hit")).toBe(false);
  });
  it("effect nhảy không tự dọn khi setJump(null)", () => {
    expect(read("renderer/Settings.tsx")).not.toContain('el?.classList.remove("hit")');
  });
});

describe("SET-06: neo lại mốc khi nội dung phía trên nạp muộn", () => {
  it("cuộn lại khi DOM đổi, dừng khi người dùng tự cuộn hoặc hết giờ", () => {
    vi.useFakeTimers();
    let mutate: () => void = () => {};
    const disconnect = vi.fn();
    vi.stubGlobal("MutationObserver", class { constructor(cb: () => void) { mutate = cb; } observe() {} disconnect = disconnect; });
    vi.stubGlobal("CSS", { escape: (x: string) => x });
    vi.stubGlobal("document", { documentElement: {} });
    vi.stubGlobal("getComputedStyle", () => ({ fontSize: "16px" }));
    const listeners = new Map<string, () => void>();
    const scrollTo = vi.fn();
    const rect = { getBoundingClientRect: () => ({ top: 0, height: 0 }) };
    const pane = { querySelector: () => rect, ...rect, scrollTop: 0, scrollTo, addEventListener: (n: string, fn: () => void) => listeners.set(n, fn), removeEventListener: (n: string) => listeners.delete(n) };
    holdSec(pane as unknown as HTMLElement, "codex", 1500);
    mutate();
    expect(scrollTo).toHaveBeenCalledTimes(1);
    listeners.get("wheel")!();
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(listeners.size).toBe(0);
    holdSec(pane as unknown as HTMLElement, "codex", 1500);
    vi.advanceTimersByTime(1500);
    expect(disconnect).toHaveBeenCalledTimes(2);
  });
});

describe("SET-07: bấm đúp không xác nhận hành động phá hủy", () => {
  it("bỏ cú bấm thứ hai của bấm đúp và cú bấm quá sớm", () => {
    expect(acceptConfirm(1000, 1100)).toBe(false);
    expect(acceptConfirm(1000, 2000, 2)).toBe(false);
    expect(acceptConfirm(1000, 1400, 1)).toBe(true);
    expect(acceptConfirm(1000, 1400, 0)).toBe(true); // bàn phím
  });
  it("cả ba nơi xác nhận hai bước đều dùng", () => {
    for (const f of ["renderer/settings-ui.tsx", "renderer/phone/PhoneView.tsx", "renderer/launcher/LauncherSettings.tsx"]) expect(read(f), f).toMatch(/acceptConfirm\(armedAt/);
  });
});

describe("SET-08 / SET-15: hồ sơ", () => {
  it("chỉ gạt bật/tắt thì không tính là đã sửa", () => {
    const p = prof({ id: "work" });
    expect(isDraftDirty({ ...p, enabled: !p.enabled }, p, p.rule.apps.join(", "), false)).toBe(false);
    expect(isDraftDirty({ ...p, name: `${p.name}!` }, p, p.rule.apps.join(", "), false)).toBe(true);
    expect(read("renderer/profiles/settings/ProfileRow.tsx")).toContain("enabled: p.enabled");
  });
  it("đặt lại tất cả báo thất bại khi một reset trả false", async () => {
    const setPriority = vi.fn(async () => true);
    expect(await resetAllProfiles({ reset: async (id) => id !== "work", setPriority }, ["sleep", "work"])).toBe(false);
    expect(await resetAllProfiles({ reset: async () => true, setPriority }, ["sleep"])).toBe(true);
  });
});

describe("SET-09: thông báo hook theo ngôn ngữ", () => {
  it("tiếng Anh không lẫn tiếng Việt", () => {
    expect(hookInstalledText("en", "C:\\b.json", "Không tìm thấy Node.js")).toBe("Hooks installed. Backup: C:\\b.json ⚠ Node.js was not found on PATH: hooks will not run. Install Node.js 20+ and install again.");
    expect(hookInstalledText("vi", null)).toBe("Đã cài hook.");
    expect(hookRemovedText("en", true, "b")).toBe("Hooks removed. Backup: b");
    expect(hookRemovedText("en", false, null)).toBe("No hooks to remove.");
    expect(hookRemovedText("vi", false, null)).toBe("Không có hook để gỡ.");
  });
});

describe("SET-13: bấm dòng của câu cũ không chạy", () => {
  it("đang chờ kết quả câu mới thì bỏ qua cú bấm", async () => {
    const bridge = fakeBridge({});
    const ctl = createLauncherController({ bridge, timers: fakeTimers(), slowMs: 180, retryIndexingMs: 1500 });
    const run = vi.spyOn(bridge, "run");
    ctl.setQuery("a");
    bridge.calls[0]!.resolve(resp([["apps", [row("1", "apps", "Chrome")]]]));
    await flush();
    ctl.setQuery("ab");
    await ctl.run({ index: 0 });
    expect(run).not.toHaveBeenCalled();
  });
});

describe("khay và ô nhập", () => {
  it("module Trợ lý tắt thì khay không còn mục Trợ lý / Live", () => {
    const src = read("main/app/tray.ts");
    expect(src).toMatch(/modOn\("assistant"\) \? \[\{ label: t\.assistant/);
    expect(src).toMatch(/const key = .*modOn\("assistant"\)/);
  });
  it("ô chữ/số và cỡ chữ lưu nốt khi cửa sổ đóng (SET-12)", () => {
    expect(read("renderer/settings-ui.tsx").match(/useFlushOnUnload\(/g)!.length).toBeGreaterThanOrEqual(3);
    expect(read("renderer/settings-tabs/appearance.tsx")).toContain("useFlushOnUnload(");
  });
  it("màn hình đã ngắt vẫn hiện đúng lựa chọn (SET-11)", () => {
    expect(read("renderer/Settings.tsx")).toContain("Màn hình đã ngắt");
  });
  it("lưu trực tiếp có bắt lỗi (SET-10)", () => {
    for (const f of ["power", "updates", "peeks"]) expect(read(`renderer/settings-tabs/${f}.tsx`), f).toContain("trySave(");
  });
});
