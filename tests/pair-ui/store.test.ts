import { describe, expect, it, vi } from "vitest";
import type { NetIface, PairStatus, PairingLogEntry, PhoneDevice } from "../../src/core/m7-types";
import type { PairApi } from "../../src/renderer/phone/client";
import { createPhoneStore } from "../../src/renderer/phone/store";

const NOW = 1_800_000_000_000;
const dev = (id: string, name = id): PhoneDevice => ({ id, name, pairedAt: NOW, lastSeenAt: NOW, keyFingerprint: "AB12CD34" });
const st = (p: Partial<PairStatus> = {}): PairStatus => ({ enabled: true, listening: true, tlsOk: true, url: "https://192.168.1.5:8443/", ...p });

function fake(over: Partial<PairApi> = {}, init: { status?: PairStatus; devices?: PhoneDevice[]; ifaces?: NetIface[]; log?: PairingLogEntry[] } = {}) {
  const state = { status: init.status ?? st(), devices: init.devices ?? [], ifaces: init.ifaces ?? [{ name: "Wi-Fi", address: "192.168.1.5", family: "IPv4", internal: false, likelyVirtual: false } as NetIface], log: init.log ?? [] };
  const api: PairApi = {
    status: vi.fn(async () => state.status),
    start: vi.fn(async () => { state.status = st({ code: "123456", codeExpiresAt: NOW + 120_000, certFingerprint: "AB12" }); return state.status; }),
    cancel: vi.fn(async () => { state.status = st(); }),
    devices: vi.fn(async () => state.devices),
    rename: vi.fn(async (id: string, name: string) => { state.devices = state.devices.map((d) => (d.id === id ? { ...d, name } : d)); return true; }),
    revoke: vi.fn(async (id: string) => { state.devices = state.devices.filter((d) => d.id !== id); return true; }),
    revokeAll: vi.fn(async () => { const ids = state.devices.map((d) => d.id); state.devices = []; return ids; }),
    interfaces: vi.fn(async () => state.ifaces),
    setIface: vi.fn(async () => true),
    network: vi.fn(async () => ({ publicNetwork: false })),
    log: vi.fn(async () => state.log),
    logClear: vi.fn(async () => { const n = state.log.length; state.log = []; return n; }),
    saveSettings: vi.fn(async () => undefined),
    ...over,
  };
  return { api, state };
}

describe("kho trạng thái", () => {
  it("refresh nạp trạng thái, thiết bị, mạng", async () => {
    const { api } = fake({}, { devices: [dev("a")] });
    const s = createPhoneStore(api);
    expect(s.get().load).toBe("loading");
    await s.refresh();
    expect(s.get().load).toBe("ready");
    expect(s.get().devices).toHaveLength(1);
    expect(s.get().ifaces).toHaveLength(1);
    expect(s.get().status?.publicNetwork).toBe(false);
  });
  it("status lỗi lần đầu → load=error; lần sau giữ dữ liệu cũ và báo lỗi nhẹ", async () => {
    let fail = true;
    const { api } = fake({ status: vi.fn(async () => { if (fail) throw new Error("x"); return st(); }) });
    const s = createPhoneStore(api);
    await s.refresh();
    expect(s.get().load).toBe("error");
    fail = false;
    await s.refresh();
    expect(s.get().load).toBe("ready");
    fail = true;
    await s.refresh();
    expect(s.get().load).toBe("ready");
    expect(s.get().status).not.toBeNull();
    expect(s.get().error).toBe("refresh");
    fail = false;
    await s.refresh();
    expect(s.get().error).toBeNull();
  });
  it("trả về không phải PairStatus (thiếu tlsOk) bị coi là lỗi, không hiện rác", async () => {
    const { api } = fake({ status: vi.fn(async () => ({}) as PairStatus) });
    const s = createPhoneStore(api);
    await s.refresh();
    expect(s.get().load).toBe("error");
  });
  it("thiết bị lỗi không làm hỏng phần còn lại", async () => {
    const { api } = fake({ devices: vi.fn(async () => { throw new Error("x"); }) });
    const s = createPhoneStore(api);
    await s.refresh();
    expect(s.get().load).toBe("ready");
    expect(s.get().devicesError).toBe(true);
  });
  it("mã sai định dạng từ lõi bị bỏ", async () => {
    const { api } = fake({}, { status: st({ code: "12ab", codeExpiresAt: NOW }) });
    const s = createPhoneStore(api);
    await s.refresh();
    expect(s.get().status?.code).toBeUndefined();
  });
  it("start đặt mã; cancel xóa mã và báo", async () => {
    const { api } = fake();
    const s = createPhoneStore(api);
    await s.refresh();
    await s.start();
    expect(s.get().status?.code).toBe("123456");
    expect(s.get().busy).toBeNull();
    await s.cancel();
    expect(s.get().status?.code).toBeUndefined();
    expect(s.get().notice?.kind).toBe("cancelled");
  });
  it("start bị từ chối ({ok:false}) hoặc ném lỗi → error=start", async () => {
    const a = fake({ start: vi.fn(async () => ({ ok: false as const, reason: "locked" })) });
    const s1 = createPhoneStore(a.api);
    await s1.refresh();
    await s1.start();
    expect(s1.get().error).toBe("start");
    const b = fake({ start: vi.fn(async () => { throw new Error("x"); }) });
    const s2 = createPhoneStore(b.api);
    await s2.refresh();
    await s2.start();
    expect(s2.get().error).toBe("start");
    expect(s2.get().busy).toBeNull();
    s2.dismissError();
    expect(s2.get().error).toBeNull();
  });
  it("không chạy hai hành động cùng lúc (chống bấm đúp)", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const { api } = fake({ start: vi.fn(async () => { await gate; return st({ code: "123456", codeExpiresAt: NOW }); }) });
    const s = createPhoneStore(api);
    await s.refresh();
    const p1 = s.start();
    expect(s.get().busy).toBe("start");
    await s.start();
    release();
    await p1;
    expect(api.start).toHaveBeenCalledTimes(1);
  });
  it("ghép xong (mã biến mất + có thiết bị mới) → thông báo 'paired'", async () => {
    const { api, state } = fake();
    const s = createPhoneStore(api);
    await s.refresh();
    await s.start();
    state.devices = [dev("new", "Pixel")];
    state.status = st();
    await s.refresh();
    expect(s.get().notice).toMatchObject({ kind: "paired", name: "Pixel" });
  });
  it("mã biến mất mà không có thiết bị mới (hết hạn/hủy) → không báo ghép", async () => {
    const { api, state } = fake();
    const s = createPhoneStore(api);
    await s.refresh();
    await s.start();
    state.status = st();
    await s.refresh();
    expect(s.get().notice).toBeNull();
  });
  it("đổi tên: kiểm trước khi gọi lõi; hợp lệ thì gọi và báo", async () => {
    const { api } = fake({}, { devices: [dev("a", "A"), dev("b", "B")] });
    const s = createPhoneStore(api);
    await s.refresh();
    expect(await s.rename("a", "  ")).toEqual({ ok: false, reason: "empty" });
    expect(await s.rename("a", "b")).toEqual({ ok: false, reason: "dup" });
    expect(api.rename).not.toHaveBeenCalled();
    expect(await s.rename("a", "  Điện  thoại  mới ")).toEqual({ ok: true });
    expect(api.rename).toHaveBeenCalledWith("a", "Điện thoại mới");
    expect(s.get().devices.find((d) => d.id === "a")?.name).toBe("Điện thoại mới");
    expect(s.get().notice).toMatchObject({ kind: "renamed", name: "Điện thoại mới" });
  });
  it("đổi tên giữ nguyên tên cũ thì không gọi lõi", async () => {
    const { api } = fake({}, { devices: [dev("a", "A")] });
    const s = createPhoneStore(api);
    await s.refresh();
    expect(await s.rename("a", "A")).toEqual({ ok: true });
    expect(api.rename).not.toHaveBeenCalled();
  });
  it("đổi tên bị lõi từ chối → failed + error", async () => {
    const { api } = fake({ rename: vi.fn(async () => false) }, { devices: [dev("a", "A")] });
    const s = createPhoneStore(api);
    await s.refresh();
    expect(await s.rename("a", "Z")).toEqual({ ok: false, reason: "failed" });
    expect(s.get().error).toBe("rename");
  });
  it("thu hồi: gọi lõi, làm mới, báo tên; lỗi thì nói rõ thiết bị vẫn còn hiệu lực", async () => {
    const { api } = fake({}, { devices: [dev("a", "Pixel"), dev("b", "iPhone")] });
    const s = createPhoneStore(api);
    await s.refresh();
    await s.revoke("a");
    expect(s.get().devices.map((d) => d.id)).toEqual(["b"]);
    expect(s.get().notice).toMatchObject({ kind: "revoked", name: "Pixel" });
    const bad = fake({ revoke: vi.fn(async () => { throw new Error("x"); }) }, { devices: [dev("a")] });
    const s2 = createPhoneStore(bad.api);
    await s2.refresh();
    await s2.revoke("a");
    expect(s2.get().error).toBe("revoke");
    expect(s2.get().devices).toHaveLength(1);
  });
  it("thu hồi tất cả", async () => {
    const { api } = fake({}, { devices: [dev("a"), dev("b")] });
    const s = createPhoneStore(api);
    await s.refresh();
    await s.revokeAll();
    expect(s.get().devices).toEqual([]);
    expect(s.get().notice?.kind).toBe("revokedAll");
  });
  it("chọn giao diện: trả true khi lõi chấp nhận; false khi từ chối", async () => {
    const { api } = fake();
    const s = createPhoneStore(api);
    await s.refresh();
    expect(await s.setIface("192.168.1.5")).toBe(true);
    expect(api.setIface).toHaveBeenCalledWith("192.168.1.5");
    const no = fake({ setIface: vi.fn(async () => false) });
    const s2 = createPhoneStore(no.api);
    await s2.refresh();
    expect(await s2.setIface("0.0.0.0")).toBe(false);
    expect(s2.get().error).toBe("iface");
  });
  it("nhật ký: tải, lỗi, xóa", async () => {
    const log: PairingLogEntry[] = [{ at: 1, kind: "connect" }];
    const { api } = fake({}, { log });
    const s = createPhoneStore(api);
    await s.loadLog();
    expect(s.get().logLoad).toBe("ready");
    expect(s.get().log).toHaveLength(1);
    await s.clearLog();
    expect(s.get().log).toEqual([]);
    expect(s.get().notice?.kind).toBe("logCleared");
    const bad = fake({ log: vi.fn(async () => { throw new Error("x"); }) });
    const s2 = createPhoneStore(bad.api);
    await s2.loadLog();
    expect(s2.get().logLoad).toBe("error");
  });
  it("subscribe được gọi khi đổi và hủy được", async () => {
    const { api } = fake();
    const s = createPhoneStore(api);
    const fn = vi.fn();
    const off = s.subscribe(fn);
    await s.refresh();
    expect(fn).toHaveBeenCalled();
    off();
    fn.mockClear();
    await s.refresh();
    expect(fn).not.toHaveBeenCalled();
  });
  it("notice.seq tăng mỗi lần (để vùng aria-live đọc lại câu giống nhau)", async () => {
    const { api } = fake();
    const s = createPhoneStore(api);
    await s.refresh();
    await s.cancel();
    const a = s.get().notice!.seq;
    await s.cancel();
    expect(s.get().notice!.seq).toBeGreaterThan(a);
  });
});

describe("thu hồi nhưng chưa lưu được ra đĩa (A6-08)", () => {
  it("revoke thành công trong bộ nhớ mà status báo devicesPersisted=false → error revokeSave", async () => {
    const { api, state } = fake({}, { devices: [dev("a")] });
    (api.revoke as ReturnType<typeof vi.fn>).mockImplementation(async (id: string) => { state.devices = state.devices.filter((d) => d.id !== id); state.status = st({ devicesPersisted: false }); return true; });
    const s = createPhoneStore(api);
    await s.refresh();
    await s.revoke("a");
    expect(s.get().error).toBe("revokeSave");
  });
  it("revokeAll tương tự; lưu được thì không báo lỗi", async () => {
    const { api, state } = fake({}, { devices: [dev("a")] });
    (api.revokeAll as ReturnType<typeof vi.fn>).mockImplementation(async () => { state.devices = []; state.status = st({ devicesPersisted: false }); return ["a"]; });
    const s = createPhoneStore(api);
    await s.refresh();
    await s.revokeAll();
    expect(s.get().error).toBe("revokeSave");
    const ok = fake({}, { devices: [dev("b")] });
    const s2 = createPhoneStore(ok.api);
    await s2.refresh();
    await s2.revoke("b");
    expect(s2.get().error).toBeNull();
  });
});
