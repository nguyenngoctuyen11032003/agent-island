import { describe, expect, it, vi } from "vitest";
import { createWindowsToastSource, toastToRaw, type ToastAdd, type ToastHooks } from "../../src/main/inbox/sources/windows-toast";
import type { RawInboxItem } from "../../src/core/inbox-types";
import type { SourceContext } from "../../src/main/inbox/source";

function harness(platform: NodeJS.Platform = "win32") {
  let h: Parameters<ToastHooks["attach"]>[0] | undefined;
  const emitted: RawInboxItem[] = [];
  const read: string[][] = [];
  const health: unknown[] = [];
  let t = 1_000;
  const ctx: SourceContext = {
    sourceId: "windows-toast", now: () => t, cursor: undefined, signal: new AbortController().signal,
    emit: async (r) => { emitted.push(r); return { durable: true, outcome: "stored" }; },
    emitBatch: async (rs) => rs.map(() => ({ durable: true, outcome: "stored" as const })),
    markReadAtSource: async (ids) => { read.push(ids); },
    reportHealth: (x) => { health.push(x); }, touchSuccess: () => {}, log: () => {},
  };
  let toastCb: ((marker: string) => void) | undefined;
  const hooks: ToastHooks = {
    platform,
    attach: (x) => { h = x; return () => { h = undefined; }; },
    resync: vi.fn(() => true),
    showTestToast: async (marker) => { toastCb?.(marker); return true; },
  };
  return { ctx, hooks, emitted, read, health, get h() { return h; }, setT: (n: number) => { t = n; }, onToast: (f: (m: string) => void) => { toastCb = f; } };
}
const toast = (o: Partial<ToastAdd> = {}): ToastAdd => ({ winId: 7, app: "Zalo", aumid: "Zalo.App", title: "Lan", body: "tối nay họp nhé", at: 5_000, ...o });

describe("nguồn thông báo Windows", () => {
  it("toast → RawInboxItem có id ngoài gồm AUMID, winId và giờ tạo (winId một mình bị Windows tái dùng)", () => {
    const r = toastToRaw(toast(), true);
    expect(r.externalId).toBe("Zalo.App|7|5000");
    expect(r.channel).toBe("windows-toast");
    expect(r.routeHint).toBe("Zalo.App");
    expect(r.deepLink).toEqual({ kind: "aumid", aumid: "Zalo.App" });
    expect(toastToRaw(toast({ aumid: undefined }), true).deepLink).toEqual({ kind: "none" });
  });

  it("app lạ lấy tên hiển thị làm nguồn logic; app có trong bảng thì để lõi tự suy ra", () => {
    expect(toastToRaw(toast({ aumid: "Vendor.Xyz_abc!App", app: "Xyz Chat" }), true).logicalSource).toBe("app:Xyz Chat");
    expect(toastToRaw(toast({ aumid: "com.squirrel.Zalo.Zalo", app: "Zalo" }), true).logicalSource).toBeUndefined();
    expect(toastToRaw(toast(), false).deepLink).toEqual({ kind: "none" });
  });

  it("start lũy đẳng; mỗi toast phát đúng một lần; sau stop không phát nữa", async () => {
    const x = harness(); const s = createWindowsToastSource(x.hooks);
    await s.start(x.ctx); await s.start(x.ctx);
    x.h!.add(toast());
    expect(x.emitted).toHaveLength(1);
    await s.stop("app-quit"); await s.stop("app-quit");
    expect(x.h).toBeUndefined();
  });

  it("toast bị gỡ khỏi Action Center → đánh dấu đã đọc theo id ngoài", async () => {
    const x = harness(); const s = createWindowsToastSource(x.hooks);
    await s.start(x.ctx);
    x.h!.add(toast({ winId: 9, at: 6000 }));
    x.h!.gone([9, 12345]);
    expect(x.read).toEqual([["Zalo.App|9|6000"]]);
  });

  it("sức khỏe: Denied → needs-auth/permission-revoked; Allowed → ok; helper thoát → failing/helper-died", async () => {
    const x = harness(); const s = createWindowsToastSource(x.hooks);
    await s.start(x.ctx);
    x.h!.access("Denied");
    expect(s.health()).toMatchObject({ status: "needs-auth", reason: "permission-revoked", consecutiveFailures: 1 });
    x.h!.access("Allowed");
    expect(s.health()).toMatchObject({ status: "ok", consecutiveFailures: 0 });
    x.h!.exit(1);
    expect(s.health()).toMatchObject({ status: "failing", reason: "helper-died" });
  });

  it("không phải Windows → disabled/unsupported-os", async () => {
    const x = harness("linux"); const s = createWindowsToastSource(x.hooks);
    await s.start(x.ctx);
    expect(s.health()).toMatchObject({ status: "disabled", reason: "unsupported-os" });
  });

  it("catchUp bảo tiến trình phát lại; không có tiến trình thì báo chưa đủ", async () => {
    const x = harness(); const s = createWindowsToastSource(x.hooks);
    await s.start(x.ctx);
    expect(await s.catchUp({ reason: "resume" })).toEqual({ fetched: 0, complete: true });
    (x.hooks.resync as ReturnType<typeof vi.fn>).mockReturnValue(false);
    expect(await s.catchUp({ reason: "resume" })).toMatchObject({ complete: false, error: "helper-died" });
  });

  it("selfTest: nhận lại toast thử trong hạn thì ok và KHÔNG vào hộp thư; không nhận được thì báo app-notifications-off", async () => {
    const x = harness(); const s = createWindowsToastSource(x.hooks);
    await s.start(x.ctx); x.h!.access("Allowed");
    x.onToast((m) => { x.setT(1_120); x.h!.add(toast({ winId: 1, title: m, app: "Test" })); });
    expect(await s.selfTest!()).toMatchObject({ ok: true, latencyMs: 120 });
    expect(x.emitted).toHaveLength(0);
    x.onToast(() => {}); // toast hiện nhưng không bao giờ tới
    vi.useFakeTimers();
    const p = s.selfTest!(); await vi.advanceTimersByTimeAsync(3100); const r = await p; vi.useRealTimers();
    expect(r).toMatchObject({ ok: false, reason: "app-notifications-off" });
  });
});
