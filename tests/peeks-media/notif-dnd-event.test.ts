import { afterEach, describe, expect, it, vi } from "vitest";
import { bindHost, mainModule, pushNotification } from "../../src/main/modules/notifications";
import type { ModuleContext, ModuleHost } from "../../src/main/modules/host";
import { loadSettings } from "../../src/main/settings";

afterEach(() => { vi.useRealTimers(); mainModule?.stop(); });

function setup() {
  let owners: string[] = [];
  const subs = new Set<() => void>();
  const host = {
    dndRequested: () => owners.length > 0, dndOwners: () => owners, onDndChange: (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; },
    fail: () => {}, onChange: () => {},
  } as unknown as ModuleHost;
  bindHost(host);
  const settings = { ...loadSettings(), dndUntil: 0, language: "vi" as const, privacyMode: false };
  const emitted: string[] = []; const removed: string[] = [];
  const ctx = { settings: () => settings, emit: (a: { key: string }) => { emitted.push(a.key); }, remove: (k: string) => { removed.push(k); }, setData: () => {}, log: () => {} } as unknown as ModuleContext;
  return { ctx, emitted, removed, setDnd: (on: boolean) => { owners = on ? ["focus"] : []; for (const f of [...subs]) f(); }, subs };
}

describe("A8-06: DND do module khác nhả được bắt bằng sự kiện, không cần nhịp nền", () => {
  it("nhả DND -> gỡ thẻ 'N tin chờ' ngay mà không cần chạy hẹn giờ nào", async () => {
    vi.useFakeTimers();
    const x = setup();
    await mainModule!.start(x.ctx);
    x.setDnd(true);
    pushNotification({ title: "Tin", body: "nội dung" });
    expect(x.emitted).toContain("pending");
    x.removed.length = 0;
    x.setDnd(false);               // không advanceTimers
    expect(x.removed).toContain("pending");
  });

  it("không còn hẹn giờ lặp: chạy 1 giờ giả lập không gọi thêm lần nào; stop gỡ người nghe", async () => {
    vi.useFakeTimers();
    const x = setup();
    await mainModule!.start(x.ctx);
    x.removed.length = 0;
    vi.advanceTimersByTime(3_600_000);
    expect(x.removed).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
    mainModule!.stop();
    expect(x.subs.size).toBe(0);
  });
});
