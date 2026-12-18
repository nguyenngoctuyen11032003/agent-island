import { afterEach, describe, expect, it, vi } from "vitest";
import { createInboxService } from "../../src/main/inbox/service";
import { InboxStore } from "../../src/main/inbox/store";
import { createWindowsToastSource, type ToastHooks } from "../../src/main/inbox/sources/windows-toast";
import { DEFAULT_INBOX_SETTINGS } from "../../src/core/inbox-ipc";

type Hooks = Parameters<ToastHooks["attach"]>[0];
const stores: InboxStore[] = [];
afterEach(() => { for (const s of stores.splice(0)) s.close(); });

async function setup(access?: string) {
  const store = await InboxStore.open({ persist: false });
  stores.push(store);
  let hooks: Hooks | undefined;
  const th: ToastHooks = { platform: "win32", attach: (h) => { hooks = h; return () => { hooks = undefined; }; }, resync: () => true, showTestToast: async () => true, ...(access ? { accessNow: () => access } : {}) };
  const toast = createWindowsToastSource(th, () => true);
  let onChanged: () => void = () => {};
  const svc = createInboxService({
    store, sources: [toast], log: () => {}, settings: () => DEFAULT_INBOX_SETTINGS, saveSettings: () => DEFAULT_INBOX_SETTINGS,
    context: () => ({ dnd: false, dndOwners: [], locked: false, screenShare: false, fullscreen: false }),
    onChanged: () => onChanged(), remind: () => {}, openLink: () => true, openFix: () => {},
  });
  await svc.start();
  return { svc, toast, hooks: () => hooks!, setOnChanged: (f: () => void) => { onChanged = f; } };
}

describe("độ trễ toast → hộp thư (phần island: nguồn → kho → sự kiện changed)", () => {
  it("đo 50 toast giả có timestamp: p95 < 100 ms (số đo thật in ra)", async () => {
    const x = await setup(); x.hooks().access("Allowed");
    const lat: number[] = [];
    for (let i = 1; i <= 50; i++) {
      const t0 = performance.now();
      const done = new Promise<void>((res) => x.setOnChanged(() => { lat.push(performance.now() - t0); res(); }));
      x.hooks().add({ winId: i, app: "Zalo", aumid: "Zalo.App", title: `Người ${i}`, body: `tin ${i}`, at: Date.now() });
      await done;
    }
    lat.sort((a, b) => a - b);
    const p = (q: number) => lat[Math.min(lat.length - 1, Math.floor(q * lat.length))]!.toFixed(2);
    console.log(`[latency] island poll->store->changed n=${lat.length} p50=${p(0.5)}ms p95=${p(0.95)}ms max=${lat[lat.length - 1]!.toFixed(2)}ms`);
    expect(lat[Math.floor(0.95 * lat.length)]!).toBeLessThan(100);
  });

  it("nguồn báo estLatencyMs = (nhận − giờ tạo toast); toast phát lại không tính", async () => {
    const x = await setup(); x.hooks().access("Allowed");
    x.hooks().add({ winId: 1, app: "Zalo", title: "a", body: "b", at: Date.now() - 340 });
    expect(x.toast.health().estLatencyMs).toBeGreaterThanOrEqual(340);
    expect(x.toast.health().estLatencyMs).toBeLessThan(2000);
    x.hooks().add({ winId: 2, app: "Zalo", title: "c", body: "d", at: Date.now() - 9000, replay: true });
    expect(x.toast.health().estLatencyMs).toBeLessThan(2000);
  });
});

describe("E2E-07: nguồn chưa bật không bị coi là lỗi", () => {
  it("mirror tắt (access=off): trạng thái disabled, selfTest trả notReady và dịch vụ KHÔNG đánh dấu degraded/unknown", async () => {
    const x = await setup("off");
    expect(x.toast.health().status).toBe("disabled");
    const r = await x.svc.selfTest();
    expect(r.ok).toBe(false);
    const h = x.svc.health().find((v) => v.sourceId === "windows-toast")!;
    expect(h.status).not.toBe("degraded");
    vi.restoreAllMocks();
  });

  it("quyền đã là Allowed trước khi nguồn gắn vào (lệch thứ tự khởi động): vẫn lên ok nhờ accessNow", async () => {
    const x = await setup("Allowed");
    expect(x.toast.health().status).toBe("ok");
  });
});
