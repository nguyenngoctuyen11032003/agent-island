import { afterEach, describe, expect, it, vi } from "vitest";
import { createInboxService, type QuietContext, type ServiceDeps } from "../../src/main/inbox/service";
import { InboxStore } from "../../src/main/inbox/store";
import { createAgentSource } from "../../src/main/inbox/sources/agent";
import { createWindowsToastSource, type ToastAdd, type ToastHooks } from "../../src/main/inbox/sources/windows-toast";
import { DEFAULT_INBOX_SETTINGS, type InboxSettings } from "../../src/core/inbox-ipc";
import type { RawInboxItem } from "../../src/core/inbox-types";

type Hooks = Parameters<ToastHooks["attach"]>[0];
const stores: InboxStore[] = [];
afterEach(() => { for (const s of stores.splice(0)) s.close(); });

async function setup(over: { ctx?: Partial<QuietContext>; settings?: Partial<InboxSettings> } = {}) {
  let t = 1_700_000_000_000;
  const clock = { now: () => t, set: (n: number) => { t = n; } };
  const store = await InboxStore.open({ persist: false, now: clock.now });
  stores.push(store);
  let hooks: Hooks | undefined;
  const th: ToastHooks = { platform: "win32", attach: (h) => { hooks = h; return () => { hooks = undefined; }; }, resync: () => true, showTestToast: async () => true };
  const toast = createWindowsToastSource(th, () => true);
  const agent = createAgentSource();
  let settings: InboxSettings = { ...DEFAULT_INBOX_SETTINGS, ...over.settings };
  const ctx: QuietContext = { dnd: false, dndOwners: [], locked: false, screenShare: false, fullscreen: false, ...over.ctx };
  const changed = vi.fn(); const reminded = vi.fn(); const logs: string[] = [];
  const deps: ServiceDeps = {
    store, sources: [toast, agent], now: clock.now, rand: () => 0.5, log: (m) => logs.push(m),
    settings: () => settings, saveSettings: (p) => (settings = { ...settings, ...p }),
    context: () => ctx, onChanged: changed, remind: reminded, openLink: () => true, openFix: () => {},
  };
  const svc = createInboxService(deps);
  await svc.start();
  return { svc, store, clock, ctx, changed, reminded, logs, toast, agent, hooks: () => hooks!, deps };
}
const add = (i: number, o: Partial<ToastAdd> = {}): ToastAdd => ({ winId: i, app: "Zalo", aumid: "Zalo.App", title: `Người ${i % 7}`, body: `tin số ${i}`, at: 1_700_000_000_000 + i, ...o });

describe("dịch vụ hộp thư: mất tin = 0", () => {
  it("200 toast + 50 tin agent, phát lại cả lô (catch-up), vẫn đúng 250 tin, mỗi tin đúng một lần", async () => {
    const x = await setup();
    x.hooks().access("Allowed");
    for (let i = 1; i <= 200; i++) x.hooks().add(add(i));
    for (let i = 1; i <= 50; i++) x.agent.push({ type: "done", sessionId: `s${i}`, project: "p", at: 1_700_000_000_000 + i });
    for (let i = 1; i <= 200; i++) x.hooks().add(add(i, { replay: true })); // máy dậy: Windows phát lại cả Action Center
    await x.svc.catchUpAll("resume");
    expect(x.store.verifyInvariants()).toEqual([]);
    const total = x.store.query({ filter: "all", limit: 500, includeHandled: true }).total + x.store.query({ filter: "silenced", limit: 500, includeHandled: true }).total;
    expect(total).toBe(250);
    expect(x.store.integrityCheck()).toBe("ok");
  });

  it("DND/họp/khóa máy không làm mất tin: vẫn nằm trong kho, verdict hold, và vào bản tóm tắt khi hết yên lặng", async () => {
    const x = await setup({ ctx: { dnd: true, dndOwners: ["meeting"] } });
    x.hooks().add(add(1, { title: "Lan", body: "họp gấp lúc 3 giờ" }));
    const r = x.svc.list({ filter: "all", limit: 50 });
    expect(r.items).toHaveLength(1);
    expect(x.svc.explain(r.items[0]!.id)?.reasons.length).toBeGreaterThan(0);
    x.clock.set(x.clock.now() + 60_000); x.svc.tick();         // bắt đầu yên lặng
    x.ctx.dnd = false; x.clock.set(x.clock.now() + 60_000); x.svc.tick(); // hết yên lặng
    const dg = x.svc.digest();
    expect(dg?.total).toBe(1);
  });

  it("tin nhạy cảm (OTP): không lộ chữ trong danh sách, mã chỉ lấy được từ RAM", async () => {
    const x = await setup({ settings: { showSensitive: false } });
    x.hooks().add(add(5, { app: "Ngân hàng", aumid: "Bank.App", title: "VCB", body: "Ma OTP cua ban la 482913. Khong chia se." }));
    const v = x.svc.list({ filter: "all", limit: 10, includeHandled: true }).items[0]!;
    expect(v.sensitive).toBe(true);
    expect(v.title).toBe(""); expect(v.preview).toBe("");
    expect(JSON.stringify(x.svc.list({ filter: "all", limit: 10 }))).not.toContain("482913");
    expect(x.svc.otpCode(v.id)).toBe("482913");
  });

  it("đánh dấu, hoãn, nhắc lại và giải thích", async () => {
    const x = await setup({ settings: { vipNames: ["Lan"] } });
    x.hooks().add(add(1, { title: "Lan", body: "gọi cho chị ngay" }));
    const v = x.svc.list({ filter: "all", limit: 10 }).items[0]!;
    expect(v.vip).toBe(true);
    expect(x.svc.mark(v.id, "read")).toBe(true);
    expect(x.svc.list({ filter: "all", limit: 10 }).items[0]!.state).toBe("read");
    expect(x.svc.snooze([v.id], x.clock.now() + 3_600_000)).toBe(true);
    expect(x.svc.list({ filter: "all", limit: 10 }).items).toHaveLength(0); // đang hoãn
    x.clock.set(x.clock.now() + 3_700_000); x.svc.tick();
    expect(x.svc.list({ filter: "all", limit: 10 }).items).toHaveLength(1); // hiện lại đúng một lần
    expect(x.svc.explain(v.id)!.steps.length).toBeGreaterThan(0);
  });

  it("sau lần tắt đột ngột: tin còn pending được quyết định lại trước khi nguồn chạy (reconcile)", async () => {
    const x = await setup();
    // Giả lập app sập giữa ghi và quyết định: ghi thẳng vào kho, không qua service.
    const r = x.store.ingest({ sourceId: "windows-toast", channel: "windows-toast", reliability: "best-effort", logicalSource: "zalo", kind: "message", receivedAt: x.clock.now(), matchText: "x y", title: "x", preview: "y", priority: 1, sensitivity: "none", externalId: "a|1|1" });
    expect(x.store.listPending().map((i) => i.id)).toContain(r.itemId);
    await x.svc.stop(); await x.svc.start();
    expect(x.store.listPending()).toHaveLength(0);
  });

  it("sức khỏe nguồn: quyền bị thu hồi → needs-auth kèm liên kết sửa nhanh ms-settings", async () => {
    const x = await setup();
    x.hooks().access("Denied");
    const h = x.svc.health().find((v) => v.sourceId === "windows-toast")!;
    expect(h.status).toBe("needs-auth");
    expect(h.fixUri).toBe("ms-settings:privacy-notifications");
    const opened: string[] = [];
    (x.deps as { openFix: (u: string) => void }).openFix = (u) => { opened.push(u); };
    expect(x.svc.open("fix:windows-toast")).toBe(true);
    expect(x.svc.open("fix:agent")).toBe(false);
  });

  it("xóa toàn bộ: kho sạch, nguồn chạy lại, không mất khả năng nhận tin mới", async () => {
    const x = await setup();
    x.hooks().add(add(1));
    expect(x.svc.counts().total).toBeGreaterThan(0);
    expect(await x.svc.wipe()).toBe(true);
    expect(x.svc.counts().total).toBe(0);
    x.hooks().add(add(2));
    expect(x.svc.counts().total).toBe(1);
  });
});

describe("dịch vụ hộp thư: dữ liệu xấu", () => {
  it("tin sai dạng bị từ chối và được đếm, không ném lỗi", async () => {
    const x = await setup();
    const bad = { sourceId: "windows-toast", channel: "windows-toast", kind: "message", receivedAt: Number.NaN } as RawInboxItem;
    const r = x.svc._ingest(bad, x.toast);
    expect(r.ack.outcome).toBe("rejected");
    expect(x.store.verifyInvariants()).toEqual([]);
  });
});

describe("hiện đầy đủ tin nhạy cảm (showSensitive)", () => {
  const otp = () => add(5, { app: "Ngân hàng", aumid: "Bank.App", title: "VCB", body: "Ma OTP cua ban la 482913. Khong chia se." });

  it("mặc định bật: chữ đầy đủ hiện cho chủ máy, vẫn gắn nhãn nhạy cảm và không đủ điều kiện cho AI", async () => {
    const x = await setup();
    x.hooks().add(otp());
    const v = x.svc.list({ filter: "all", limit: 10, includeHandled: true }).items[0]!;
    expect(v.sensitive).toBe(true);
    expect(v.revealed).toBe(true);
    expect(v.title).toBe("VCB");
    expect(v.preview).toContain("482913");
    expect(x.svc._item(v.id)?.aiEligible).toBe(false);
    // kho (đĩa) KHÔNG có chữ thô: item lưu vẫn rỗng
    expect(x.svc._item(v.id)?.preview).toBe("");
  });

  it("che khi đang chia sẻ màn hình, hiện lại khi hết chia sẻ", async () => {
    const x = await setup({ ctx: { screenShare: true } });
    x.hooks().add(otp());
    const hidden = x.svc.list({ filter: "all", limit: 10, includeHandled: true }).items[0]!;
    expect(hidden.revealed).toBeUndefined();
    expect(hidden.title).toBe(""); expect(hidden.preview).toBe("");
    expect(JSON.stringify(x.svc.list({ filter: "all", limit: 10 }))).not.toContain("482913");
  });

  it("tắt công tắc: chữ ẩn lại và bị xóa khỏi RAM", async () => {
    const x = await setup();
    x.hooks().add(otp());
    expect(x.svc.list({ filter: "all", limit: 10, includeHandled: true }).items[0]!.revealed).toBe(true);
    x.svc.setSettings({ showSensitive: false });
    const v = x.svc.list({ filter: "all", limit: 10, includeHandled: true }).items[0]!;
    expect(v.revealed).toBeUndefined();
    expect(v.preview).toBe("");
    x.svc.setSettings({ showSensitive: true });
    expect(x.svc.list({ filter: "all", limit: 10, includeHandled: true }).items[0]!.revealed).toBeUndefined(); // đã xóa, không tự quay lại
  });
});

describe("dịch vụ hộp thư: đánh dấu tất cả đã đọc", () => {
  it("hơn 500 tin chưa đọc: không còn tin nào chưa đọc", async () => {
    const x = await setup();
    x.hooks().access("Allowed");
    for (let i = 1; i <= 620; i++) x.agent.push({ type: "done", sessionId: `s${i}`, project: "p", at: 1_700_000_000_000 + i });
    expect(x.svc.counts().unread).toBe(620);
    expect(x.svc.markAll("read")).toBe(620);
    expect(x.svc.counts().unread).toBe(0);
  });
});
