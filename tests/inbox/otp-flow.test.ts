import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInboxService, type QuietContext, type ServiceDeps } from "../../src/main/inbox/service";
import { InboxStore } from "../../src/main/inbox/store";
import { createWindowsToastSource, type ToastAdd, type ToastHooks } from "../../src/main/inbox/sources/windows-toast";
import { createAgentSource } from "../../src/main/inbox/sources/agent";
import { DEFAULT_INBOX_SETTINGS } from "../../src/core/inbox-ipc";
import { fakeWrapper } from "./store-helpers";

/**
 * M10 (14.4): luồng OTP trong hộp thư — mã chỉ ở RAM, hiện "Mã xác thực từ X", che khi chia sẻ màn hình, tự xóa theo otpTtlMin
 * (đồng hồ giả), sao chép riêng tư, và KHÔNG rò ra đĩa/log/view/giải thích/tóm tắt/cài đặt.
 */
type Hooks = Parameters<ToastHooks["attach"]>[0];
const T0 = 1_700_000_000_000;
const CODE = "482913";
const BODY = `Ma OTP cua ban la ${CODE}. Khong chia se cho bat ky ai.`;
const dirs: string[] = [];
const stores: InboxStore[] = [];
afterEach(() => { for (const s of stores.splice(0)) { try { s.close(); } catch { /* đã đóng */ } } for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

async function setup(over: { ttlMin?: number; maskOnShare?: boolean; screenShare?: boolean; persistDir?: string; showSensitive?: boolean; copyText?: ((t: string) => boolean) | null } = {}) {
  let t = T0;
  const clock = { now: () => t, set: (n: number) => { t = n; }, advance: (ms: number) => { t += ms; } };
  const store = over.persistDir
    ? await InboxStore.open({ persist: true, dir: over.persistDir, keyWrapper: fakeWrapper(), now: clock.now })
    : await InboxStore.open({ persist: false, now: clock.now });
  stores.push(store);
  let hooks: Hooks | undefined;
  const th: ToastHooks = { platform: "win32", attach: (h) => { hooks = h; return () => { hooks = undefined; }; }, resync: () => true, showTestToast: async () => true };
  const ctx: QuietContext = { dnd: false, dndOwners: [], locked: false, screenShare: over.screenShare ?? false, fullscreen: false };
  const logs: string[] = [];
  const copied: string[] = [];
  const onChanged = vi.fn();
  const remind = vi.fn();
  const priv = { ttl: over.ttlMin ?? 5, mask: over.maskOnShare ?? true };
  const deps: ServiceDeps = {
    store, sources: [createWindowsToastSource(th, () => true), createAgentSource()], now: clock.now, rand: () => 0.5, log: (m) => logs.push(m),
    settings: () => ({ ...DEFAULT_INBOX_SETTINGS, showSensitive: over.showSensitive ?? false }), saveSettings: () => DEFAULT_INBOX_SETTINGS, context: () => ctx, onChanged, remind, openLink: () => true, openFix: () => {},
    otpTtlMin: () => priv.ttl, maskOnShare: () => priv.mask,
    ...(over.copyText === null ? {} : { copyText: over.copyText ?? ((x: string) => { copied.push(x); return true; }) }),
  };
  const svc = createInboxService(deps);
  await svc.start();
  return { svc, store, clock, ctx, logs, copied, priv, onChanged, remind, hooks: () => hooks! };
}
const add = (i: number, o: Partial<ToastAdd> = {}): ToastAdd => ({ winId: i, app: "Vietcombank", aumid: "Vcb.App", title: "VCB", body: BODY, at: T0 + i, ...o });
const otpItem = (x: Awaited<ReturnType<typeof setup>>) => x.svc.list({ filter: "all", limit: 20, includeHandled: true }).items.find((i) => i.sensitive)!;

describe("OTP trong hộp thư: hiển thị", () => {
  it("tin có mã → view có otp.issuer + hạn, KHÔNG có mã/chữ; kênh otp trả mã", async () => {
    const x = await setup();
    x.hooks().add(add(1));
    const v = otpItem(x);
    expect(v.sensitive).toBe(true);
    expect(v.title).toBe(""); expect(v.preview).toBe("");
    expect(v.otp).toEqual({ issuer: "VCB", expiresAt: T0 + 1 + 5 * 60_000 });
    const views = x.svc.otpViews();
    expect(views).toHaveLength(1);
    expect(views[0]).toMatchObject({ id: v.id, issuer: "VCB", code: CODE, masked: false });
    expect(JSON.stringify(x.svc.list({ filter: "all", limit: 20 }))).not.toContain(CODE);
  });

  it("không suy ra được nơi gửi → không có issuer ('Mã xác thực'), không bịa", async () => {
    const x = await setup();
    x.hooks().add(add(1, { app: "Windows", aumid: undefined as unknown as string, title: "Thông báo", body: `Mã OTP của bạn là ${CODE}` }));
    const v = otpItem(x);
    expect(v.otp?.issuer).toBeUndefined();
    expect(x.svc.otpViews()[0]!.issuer).toBeUndefined();
  });

  it("nơi gửi lấy từ chữ ('từ <Tên>') khi nguồn không khai", async () => {
    const x = await setup();
    x.hooks().add(add(1, { app: "Windows", aumid: undefined as unknown as string, title: "Thông báo", body: `Mã OTP ${CODE} từ Techcombank` }));
    expect(x.svc.otpViews()[0]!.issuer).toBe("Techcombank");
  });

  it("tin thường không có otp; mới nhất trước khi có nhiều mã", async () => {
    const x = await setup();
    x.hooks().add(add(1, { app: "Zalo", aumid: "Zalo.App", title: "An", body: "tối nay đi ăn không" }));
    expect(x.svc.list({ filter: "all", limit: 5 }).items[0]!.otp).toBeUndefined();
    expect(x.svc.otpViews()).toEqual([]);
    x.hooks().add(add(2, { body: "Mã OTP: 111222" }));
    x.clock.advance(1000);
    x.hooks().add(add(3, { body: "Mã OTP: 333444", at: T0 + 1000 }));
    expect(x.svc.otpViews().map((o) => o.code)).toEqual(["333444", "111222"]);
  });
});

describe("OTP trong hộp thư: che khi chia sẻ màn hình", () => {
  it("đang chia sẻ + maskOnShare → code=null, masked=true, và mã không có trong bất kỳ chuỗi JSON nào do service trả ra", async () => {
    const x = await setup({ screenShare: true });
    x.hooks().add(add(1));
    const [o] = x.svc.otpViews();
    expect(o).toMatchObject({ code: null, masked: true });
    expect(JSON.stringify(x.svc.otpViews())).not.toContain(CODE);
    // hết chia sẻ → hiện lại
    x.ctx.screenShare = false;
    expect(x.svc.otpViews()[0]).toMatchObject({ code: CODE, masked: false });
  });
  it("maskOnShare=false → vẫn hiện khi chia sẻ (người dùng đã tắt)", async () => {
    const x = await setup({ screenShare: true, maskOnShare: false });
    x.hooks().add(add(1));
    expect(x.svc.otpViews()[0]).toMatchObject({ code: CODE, masked: false });
  });
  it("che nhưng vẫn sao chép được (bấm chủ động)", async () => {
    const x = await setup({ screenShare: true });
    x.hooks().add(add(1));
    expect(x.svc.copyCode(otpItem(x).id)).toBe(true);
    expect(x.copied).toEqual([CODE]);
  });
});

describe("OTP trong hộp thư: tự xóa theo PrivSettings.otpTtlMin (đồng hồ giả)", () => {
  it.each([1, 2, 5, 30])("otpTtlMin=%d phút: còn ngay trước hạn, mất ngay sau hạn", async (m) => {
    const x = await setup({ ttlMin: m });
    x.hooks().add(add(1, { at: T0 }));
    const id = otpItem(x).id;
    x.clock.set(T0 + m * 60_000 - 1000);
    expect(x.svc.otpViews()).toHaveLength(1);
    expect(x.svc.copyCode(id)).toBe(true);
    x.clock.set(T0 + m * 60_000 + 1000);
    expect(x.svc.otpViews()).toEqual([]);
    expect(x.svc.copyCode(id)).toBe(false);
    expect(x.svc.otpCode(id)).toBeUndefined();
    expect(otpItem(x).otp).toBeUndefined(); // dòng còn (tin nhạy cảm), nhưng không còn mã/nơi gửi để hiện
  });
  it("TTL kẹp 1..30 phút; giá trị lạ → mặc định 5 phút", async () => {
    for (const [cfg, want] of [[0, 1], [999, 30], [Number.NaN, 5]] as const) {
      const x = await setup({ ttlMin: cfg });
      x.hooks().add(add(1, { at: T0 }));
      expect(x.svc.otpViews()[0]!.expiresAt, String(cfg)).toBe(T0 + want * 60_000);
    }
  });
  it("tick mỗi phút dọn RAM; không có mã thì không đụng DB/timer", async () => {
    const x = await setup({ ttlMin: 1 });
    x.hooks().add(add(1, { at: T0 }));
    const sweep = vi.spyOn(x.store, "sweepOtp");
    x.clock.set(T0 + 61_000);
    x.svc.tick();
    expect(sweep).toHaveBeenCalled();
    expect(x.store.otpActive()).toEqual([]);
    const get = vi.spyOn(x.store, "get");
    expect(x.svc.otpViews()).toEqual([]);
    expect(get).not.toHaveBeenCalled();
  });
  it("tin cũ phát lại (Action Center sau khi máy dậy) đã quá hạn thì không có mã", async () => {
    const x = await setup({ ttlMin: 5 });
    x.hooks().add(add(1, { at: T0 - 10 * 60_000, replay: true }));
    expect(x.svc.otpViews()).toEqual([]);
  });
  it("đánh dấu đã xử lý/bỏ → mã bị xóa ngay", async () => {
    const x = await setup();
    x.hooks().add(add(1));
    const id = otpItem(x).id;
    expect(x.svc.mark(id, "handled")).toBe(true);
    expect(x.svc.otpViews()).toEqual([]);
  });
});

describe("OTP trong hộp thư: sao chép", () => {
  it("copyCode gọi copyText đúng mã, đánh dấu đã đọc, không trả mã", async () => {
    const x = await setup();
    x.hooks().add(add(1));
    const id = otpItem(x).id;
    expect(x.svc.copyCode(id)).toBe(true);
    expect(x.copied).toEqual([CODE]);
    expect(otpItem(x).state).toBe("read");
  });
  it("không có copyText → false; id lạ → false; copyText ném lỗi → false", async () => {
    const a = await setup({ copyText: null });
    a.hooks().add(add(1));
    expect(a.svc.copyCode(otpItem(a).id)).toBe(false);
    const b = await setup();
    expect(b.svc.copyCode("khong-co")).toBe(false);
    const c = await setup({ copyText: () => { throw new Error("clipboard bận"); } });
    c.hooks().add(add(1));
    expect(c.svc.copyCode(otpItem(c).id)).toBe(false);
  });
});

describe("OTP không rò ra ngoài kho RAM", () => {
  const allFiles = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? allFiles(p) : [p]; });
  const scan = (dir: string, ms: string[]) => allFiles(dir).flatMap((f) => { const b = readFileSync(f); return ms.filter((m) => b.includes(Buffer.from(m, "utf8")) || b.includes(Buffer.from(m, "utf16le"))).map((m) => `${f}: ${m}`); });

  it("lưu bền (SQLite mã hóa): mã và văn bản tin không có trong bất kỳ file nào, kể cả khi đang mở và sau khi đóng", async () => {
    const d = mkdtempSync(join(tmpdir(), "inbox-otp-")); dirs.push(d);
    const x = await setup({ persistDir: d });
    x.hooks().add(add(1));
    x.hooks().add(add(2, { title: "Zalo", body: `Mã xác thực Zalo: 905511 (đừng chia sẻ)`, at: T0 + 2 }));
    expect(x.svc.otpViews().map((o) => o.code).sort()).toEqual([CODE, "905511"].sort());
    const markers = [CODE, "905511", "Khong chia se cho bat ky ai", "đừng chia sẻ", "Ma OTP cua ban"];
    expect(scan(d, markers)).toEqual([]);
    x.store.close();
    expect(scan(d, markers)).toEqual([]);
  });

  it("log của dịch vụ không có mã hay chữ của tin (kể cả khi lỗi quyết định/ghi)", async () => {
    const x = await setup();
    x.hooks().add(add(1));
    x.svc.tick();
    x.svc.mark(otpItem(x).id, "read");
    await x.svc.catchUpAll("resume");
    expect(x.logs.join("\n")).not.toMatch(new RegExp(`${CODE}|OTP|chia se`));
  });

  it("mọi đường trả dữ liệu của service (list, digest, explain, health, settings, snapshot đếm) không chứa mã", async () => {
    const x = await setup();
    x.hooks().add(add(1));
    const id = otpItem(x).id;
    const dump = JSON.stringify({
      list: x.svc.list({ filter: "all", limit: 50, includeHandled: true }), urgent: x.svc.list({ filter: "urgent", limit: 50 }),
      explain: x.svc.explain(id), health: x.svc.health(), settings: x.svc.settings(), counts: x.svc.counts(), digest: x.svc.digest(),
    });
    expect(dump).not.toContain(CODE);
    expect(dump).not.toContain("Ma OTP cua ban");
    // tìm theo chính mã/chữ của tin: không ra gì (tin nhạy cảm không vào chỉ mục tìm kiếm)
    expect(x.svc.list({ filter: "all", limit: 50, text: CODE }).items).toEqual([]);
    expect(x.svc.list({ filter: "all", limit: 50, text: "chia se" }).items).toEqual([]);
  });

  it("dữ liệu đưa cho trợ lý AI: tin OTP không bao giờ đủ điều kiện (aiEligible=false, sensitive)", async () => {
    const x = await setup();
    x.hooks().add(add(1));
    expect(x.svc._item(otpItem(x).id)).toMatchObject({ sensitivity: "otp", aiEligible: false, title: "", preview: "" });
  });

  it("đường 'snapshot' island (onChanged: số đếm + mức ưu tiên) và nhắc lại (remind) không mang mã hay chữ của tin", async () => {
    const x = await setup();
    x.hooks().add(add(1));
    x.svc.tick();
    x.clock.advance(31 * 60_000);
    x.svc.tick();
    await x.svc.catchUpAll("resume");
    expect(x.onChanged).toHaveBeenCalled();
    const sent = JSON.stringify([...x.onChanged.mock.calls, ...x.remind.mock.calls]);
    expect(sent).not.toContain(CODE);
    expect(sent).not.toContain("Ma OTP cua ban");
  });
});
