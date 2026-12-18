// Gạch 3 của Prompt 15.2: nguồn lỗi (hết token, mất mạng, giới hạn tốc độ, Windows tắt thông báo, quyền bị thu hồi, helper chết)
// → Source Health đổi ĐÚNG trạng thái và báo cho người dùng ĐÚNG HẠN. Mọi thời gian đo thật và in ra.
// "Thời gian quy định" (Prompt không nêu con số; chốt ở NOTES/qa-loss.md và đo ở đây):
//   H1 trạng thái trong dịch vụ đổi ngay trong cùng lệnh gọi nguồn báo lỗi (≤ 50 ms thật; 0 ms đồng hồ giả);
//   H2 giao diện được báo (inbox:changed → onChanged) ngay khi trạng thái/lý do ĐỔI (≤ 1 s) và KHÔNG báo lại khi lỗi lặp y hệt;
//   H3 tự kiểm toast thử phát hiện "Windows tắt thông báo" trong ≤ 3 s (mốc của Prompt 6.3 #2);
//   H4 nguồn im lặng 24 giờ → degraded/no-data-24h trong ≤ 1 nhịp tick (60 s) sau mốc;
//   H5 nextRetryAt ∈ [lúc lỗi, lúc lỗi + min(trần, gốc·2^(n−1))] (jitter đầy đủ), Retry-After lớn hơn thì tôn trọng nếu nguồn cho phép.
import { afterEach, describe, expect, it, vi } from "vitest";
import { NO_DATA_MS, localDay } from "../../../src/core/inbox-health";
import type { HealthReason, SourceStatus } from "../../../src/core/inbox-types";
import type { BackoffPolicy, Source, SourceContext } from "../../../src/main/inbox/source";
import { MIN, makeRig, toastAt, type Rig } from "./svc-harness";

const rigs: Rig[] = [];
afterEach(() => { vi.useRealTimers(); for (const r of rigs.splice(0)) r.close(); });
const rig = async (o: Parameters<typeof makeRig>[0] = {}) => { const r = await makeRig(o); rigs.push(r); return r; };

const API_BACKOFF: BackoffPolicy = { baseMs: 2_000, capMs: 300_000, jitter: "full", resetAfterSuccess: true, honorRetryAfter: true };
/** Nguồn API giả (Gmail/Graph…): chỉ làm đúng hợp đồng Source; tests điều khiển lỗi qua `fail/ok`. */
function fakeApi(id = "gmail:acc1", backoff: BackoffPolicy = API_BACKOFF) {
  let ctx: SourceContext | undefined;
  const src: Source & { fail(reason: HealthReason, o?: { detail?: string; nextRetryAt?: number }): void; ok(): void; data(): Promise<unknown> } = {
    id, type: "gmail", channel: "api", reliability: "high", backoff, requiredPermissions: [],
    async start(c) { ctx = c; c.touchSuccess(); },
    async stop() { ctx = undefined; },
    health: () => ({ status: "ok", connectionMode: "Gmail API (OAuth)", reliability: "high", consecutiveFailures: 0 }),
    async catchUp() { return { fetched: 0, complete: true }; },
    fail: (reason, o = {}) => ctx?.reportHealth({ status: "failing", reason, ...(o.detail ? { detail: o.detail } : {}), ...(o.nextRetryAt !== undefined ? { nextRetryAt: o.nextRetryAt } : {}) }),
    ok: () => ctx?.reportHealth({ status: "ok" }),
    data: () => ctx!.emit({ sourceId: id, channel: "api", kind: "email", logicalSource: "gmail", externalId: `m-${Math.random()}`, receivedAt: ctx!.now(), title: "t", body: "b", senderName: "S" }),
  };
  return src;
}
type Api = ReturnType<typeof fakeApi>;
const viewOf = (r: Rig, id: string) => r.svc.health().find((v) => v.sourceId === id)!;

describe("mất tin = 0 — gạch 3: Source Health đổi đúng trạng thái, đúng hạn", () => {
  const CASES: Array<{ reason: HealthReason; status: SourceStatus; retry: boolean; label: string }> = [
    { reason: "token-expired", status: "needs-auth", retry: false, label: "hết token" },
    { reason: "offline", status: "degraded", retry: true, label: "mất mạng" },
    { reason: "rate-limited", status: "degraded", retry: true, label: "bị giới hạn tốc độ" },
    { reason: "permission-revoked", status: "needs-auth", retry: true, label: "quyền bị thu hồi" },
    { reason: "app-notifications-off", status: "degraded", retry: true, label: "Windows tắt thông báo của app" },
    { reason: "helper-died", status: "degraded", retry: true, label: "helper chết" },
  ];

  it.each(CASES)("$label ($reason) → $status; báo ngay; thành công thì về ok và xóa lý do", async (c) => {
    const api = fakeApi();
    const r = await rig({ extraSources: [api] });
    api.ok();
    expect(viewOf(r, api.id).status).toBe("ok");
    r.changed.mockClear();

    const t0 = performance.now();
    api.fail(c.reason, { detail: "chi tiết kỹ thuật ngắn" });
    const v = viewOf(r, api.id);
    const ms = performance.now() - t0;
    expect(v.status).toBe(c.status);
    expect(v.reason).toBe(c.reason);
    expect(v.message, "có câu tiếng Việt cho người dùng").toMatch(/\S/);
    expect(ms, `H1 ${c.reason}`).toBeLessThan(50);
    // H2: giao diện được báo ngay (inbox:changed) — người dùng không phải chờ vòng hỏi 60 s
    expect(r.changed.mock.calls.length, `H2 ${c.reason}: không có inbox:changed khi nguồn đổi trạng thái`).toBeGreaterThanOrEqual(1);
    // H5: lịch thử lại
    const h = r.store.getHealth(api.id)!;
    expect(h.status).toBe(c.status);
    expect(h.reason).toBe(c.reason);
    if (c.retry) {
      expect(h.nextRetryAt).toBeDefined();
      expect(h.nextRetryAt! - r.clock.now()).toBeGreaterThanOrEqual(0);
      expect(h.nextRetryAt! - r.clock.now()).toBeLessThanOrEqual(API_BACKOFF.baseMs);
    } else expect(h.nextRetryAt, "chờ người dùng sửa, không gọi lại theo lịch").toBeUndefined();

    r.clock.advance(5 * MIN);
    api.ok();
    const back = viewOf(r, api.id);
    expect(back.status).toBe("ok");
    expect(back.reason).toBeUndefined();
    expect(r.store.getHealth(api.id)!.consecutiveFailures).toBe(0);
    console.log(`[qa-loss/health] ${c.label}: ${c.reason} → ${v.status} sau ${ms.toFixed(2)} ms thật (0 ms đồng hồ giả); inbox:changed=${r.changed.mock.calls.length}; hồi phục → ok`);
  });

  it("lỗi LẶP LẠI y hệt không làm phiền: inbox:changed chỉ phát lúc đổi (không phát lại 50 lần), backoff tăng tới trần", async () => {
    const api = fakeApi();
    const r = await rig({ extraSources: [api], rand: () => 1 }); // jitter lớn nhất ⇒ nextRetryAt = trần của bước đó
    api.ok();
    r.changed.mockClear();
    const waits: number[] = [];
    for (let i = 1; i <= 50; i++) {
      api.fail("offline");
      waits.push(r.store.getHealth(api.id)!.nextRetryAt! - r.clock.now());
      r.clock.advance(10_000);
    }
    expect(viewOf(r, api.id).status, "mất mạng chỉ degraded, không leo lên failing").toBe("degraded");
    expect(r.changed.mock.calls.length, "H2: báo khi đổi, không báo lặp").toBeLessThanOrEqual(2);
    // H5: bước n ≤ min(trần, gốc·2^(n−1)), và đạt đúng trần
    waits.forEach((w, i) => expect(w).toBeLessThanOrEqual(Math.min(API_BACKOFF.capMs, API_BACKOFF.baseMs * 2 ** i)));
    expect(waits[0]).toBe(API_BACKOFF.baseMs);
    expect(waits[49]).toBe(API_BACKOFF.capMs);
    expect(r.store.getHealth(api.id)!.consecutiveFailures).toBe(50);
  });

  it("giới hạn tốc độ có Retry-After: tôn trọng khi nguồn cho phép; bỏ qua khi chính sách không cho", async () => {
    const honor = fakeApi("gmail:honor", API_BACKOFF);
    const ignore = fakeApi("gmail:ignore", { ...API_BACKOFF, honorRetryAfter: false });
    const r = await rig({ extraSources: [honor, ignore], rand: () => 0 });
    const retryAt = r.clock.now() + 10 * MIN;
    honor.fail("rate-limited", { nextRetryAt: retryAt });
    ignore.fail("rate-limited", { nextRetryAt: retryAt });
    expect(r.store.getHealth(honor.id)!.nextRetryAt, "tôn trọng Retry-After 10 phút").toBeGreaterThanOrEqual(retryAt);
    expect(r.store.getHealth(ignore.id)!.nextRetryAt!).toBeLessThan(retryAt);
    expect(viewOf(r, honor.id).status).toBe("degraded");
    expect(viewOf(r, honor.id).message).toMatch(/giới hạn/);
  });

  it("helper chết lặp lại: degraded → failing từ lần thứ 3; nguồn sống lại thì về ok", async () => {
    const r = await rig();
    const toast = r.sources[0]!;
    r.hooks().access("Allowed");
    expect(viewOf(r, "windows-toast").status).toBe("ok");
    const seen: SourceStatus[] = [];
    for (let i = 0; i < 3; i++) { r.hooks().exit(1); seen.push(viewOf(r, "windows-toast").status); }
    expect(seen).toEqual(["degraded", "degraded", "failing"]);
    expect(viewOf(r, "windows-toast").reason).toBe("helper-died");
    r.hooks().access("Allowed");
    expect(viewOf(r, "windows-toast").status).toBe("ok");
    expect(toast.id).toBe("windows-toast");
  });

  it("quyền thông báo Windows: Denied/Unspecified → needs-auth kèm liên kết sửa; tắt chép thông báo → disabled (không phải lỗi)", async () => {
    const r = await rig();
    r.hooks().access("Denied");
    let v = viewOf(r, "windows-toast");
    expect([v.status, v.reason, v.fixUri]).toEqual(["needs-auth", "permission-revoked", "ms-settings:privacy-notifications"]);
    r.hooks().access("Allowed");
    expect(viewOf(r, "windows-toast").status).toBe("ok");
    r.hooks().access("off");
    v = viewOf(r, "windows-toast");
    expect(v.status, "người dùng chưa bật mirror: không được báo như lỗi").not.toBe("failing");
  });

  it("H3 Windows tắt thông báo của app: toast thử không quay lại → app-notifications-off trong ≤ 3 giây (đồng hồ giả), kèm liên kết ms-settings:notifications", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const r = await rig();
    r.hooks().access("Allowed");
    expect(viewOf(r, "windows-toast").status).toBe("ok");
    const p = r.svc.selfTest();                       // toast thử hiện nhưng KHÔNG tới nguồn (thông báo bị tắt)
    let done = false; let res!: Awaited<typeof p>;
    void p.then((x) => { res = x; done = true; });
    let waited = 0;
    while (!done && waited < 10_000) { await vi.advanceTimersByTimeAsync(10); waited += 10; }
    expect(done, "tự kiểm phải kết thúc").toBe(true);
    expect(res.ok).toBe(false);
    const v = viewOf(r, "windows-toast");
    expect([v.status, v.reason, v.fixUri]).toEqual(["degraded", "app-notifications-off", "ms-settings:notifications"]);
    expect(waited).toBeLessThanOrEqual(3_010);
    expect(waited, "không kết luận sớm hơn 3 giây").toBeGreaterThanOrEqual(2_990);
    expect(r.changed.mock.calls.length, "H2: giao diện được báo").toBeGreaterThanOrEqual(1);
    console.log(`[qa-loss/health] tự kiểm toast thử: Windows tắt thông báo → phát hiện sau ${waited} ms (đồng hồ giả; trần 3.000 ms)`);
  });

  it("H4 nguồn im lặng 24 giờ: degraded/no-data-24h trong ≤ 1 nhịp tick (60 s) sau mốc; có tin lại thì ok", async () => {
    const api = fakeApi();
    const r = await rig({ extraSources: [api] });
    api.ok();
    await api.data();                                  // tin cuối cùng của nguồn
    const lastEvent = r.clock.now();
    let flaggedAt: number | undefined;
    for (let t = lastEvent + 23_000; t <= lastEvent + NO_DATA_MS + 3 * MIN; t += MIN) {   // nhịp tick lệch 23 s so với tin cuối
      r.clock.set(t);
      r.svc.tick();
      api.ok();                                        // nguồn vẫn kết nối được (touchSuccess), chỉ là không có tin
      const v = viewOf(r, api.id);
      if (v.status === "degraded" && v.reason === "no-data-24h") { flaggedAt = t; break; }
      expect(v.status, `trước 24 giờ phải ok (t=+${Math.round((t - lastEvent) / MIN)} phút)`).toBe("ok");
    }
    expect(flaggedAt, "phải báo no-data-24h").toBeDefined();
    const lateBy = flaggedAt! - (lastEvent + NO_DATA_MS);
    expect(lateBy).toBeGreaterThanOrEqual(0);
    expect(lateBy).toBeLessThanOrEqual(MIN);
    await api.data();
    expect(viewOf(r, api.id).status).toBe("ok");
    console.log(`[qa-loss/health] no-data-24h: báo sau mốc 24 giờ ${lateBy / 1000} s (trần 60 s)`);
  });

  it("nguồn lỗi KHÔNG làm mất tin đã nhận: tin của nguồn khác và tin đã ghi vẫn nguyên; bộ đếm X vào = X ra đúng", async () => {
    const api = fakeApi();
    const r = await rig({ extraSources: [api] });
    api.ok();
    for (let i = 0; i < 20; i++) await api.data();
    api.fail("token-expired");
    for (let i = 0; i < 30; i++) r.toast(toastAt(i + 1, r.clock.now() + i));
    expect(r.store.exportAll()).toHaveLength(50);
    expect(r.store.verifyInvariants()).toEqual([]);
    const c = r.store.counters(api.id, localDay(r.clock.now()));
    expect(c.received).toBe(c.storedNew + c.merged + c.replayed + c.rejected);
    // nguồn hỏng gọi sau khi dịch vụ dừng: không ném
    await r.svc.stop();
    expect(() => api.fail("offline")).not.toThrow();
  });
});
