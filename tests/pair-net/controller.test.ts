import { afterEach, describe, expect, it } from "vitest";
import { request } from "node:https";
import { PAIR_CHANNELS, type NetIface, type PairingSettings } from "../../src/core/m7-types";
import { createPairController, pairHandlers, type PairController } from "../../src/main/phone/controller";
import { memorySecretFiles, TLS_KEY_FILE, loadOrCreateTls } from "../../src/main/phone/tls";
import { FakeCore, FakePerms } from "./fakes";

const lo: NetIface = { name: "Wi-Fi", address: "127.0.0.1", family: "IPv4", internal: false, likelyVirtual: false };
let ctrl: PairController | null = null;
afterEach(async () => { await ctrl?.dispose(); ctrl = null; });

function make(o: { settings?: Partial<PairingSettings>; ifaces?: NetIface[]; loadTls?: typeof loadOrCreateTls; net?: "public" | "private" | "unknown"; port?: number } = {}) {
  const core = new FakeCore();
  const perms = new FakePerms();
  const settings: PairingSettings = { enabled: true, iface: "Wi-Fi", allowDanger: false, logKeepDays: 30, ...o.settings };
  const saved: Array<Partial<PairingSettings>> = [];
  const files = memorySecretFiles();
  let changes = 0;
  ctrl = createPairController({
    core, perms, settings: () => settings, saveSettings: (p) => { saved.push(p); Object.assign(settings, p); }, files,
    interfaces: () => o.ifaces ?? [lo], detectNetwork: async () => o.net ?? "private", now: () => core.clock, port: o.port ?? 0, tickMs: 0,
    onChange: () => { changes++; }, loadTls: o.loadTls, limits: { sweepMs: 30 },
  });
  return { core, perms, settings, saved, files, c: ctrl, changes: () => changes };
}
const get = (port: number, path = "/") => new Promise<number>((resolve, reject) => {
  const r = request({ host: "127.0.0.1", port, path, rejectUnauthorized: false, agent: false, headers: { host: `127.0.0.1:${port}` } }, (res) => { res.resume(); resolve(res.statusCode ?? 0); });
  r.on("error", reject); r.end();
});
const portOf = (c: PairController) => c.server!.port;

describe("luật mở cổng", () => {
  it("mặc định tắt: không nghe, không dựng TLS, tlsOk chưa có lỗi", async () => {
    const { c, files } = make({ settings: { enabled: false } });
    await c.refresh();
    expect(c.status()).toMatchObject({ enabled: false, listening: false, tlsOk: true });
    expect(files.files.size).toBe(0);
    const r = await c.startPairing();
    expect(r).toMatchObject({ ok: false, reason: "disabled" });
  });
  it("bật nhưng chưa chọn giao diện: không nghe", async () => {
    const { c } = make({ settings: { iface: "" } });
    await c.refresh();
    expect(c.status().listening).toBe(false);
    expect(await c.startPairing()).toMatchObject({ ok: false, reason: "no-iface" });
  });
  it("giao diện đại diện/không tồn tại: không nghe", async () => {
    for (const iface of ["0.0.0.0", "::", "Không có"]) {
      const { c } = make({ settings: { iface } });
      await c.refresh();
      expect(c.status().listening, iface).toBe(false);
      expect(await c.startPairing()).toMatchObject({ ok: false, reason: "iface-invalid" });
      await c.dispose();
    }
  });
  it("bật + giao diện hợp lệ nhưng chưa ghép thiết bị nào và không có phiên ghép → vẫn KHÔNG nghe", async () => {
    const { c } = make();
    await c.refresh();
    const s = c.status();
    expect(s).toMatchObject({ enabled: true, listening: false, tlsOk: true });
    expect(s.certFingerprint).toMatch(/^([0-9A-F]{4} ){15}[0-9A-F]{4}$/); // dựng sẵn để người dùng thấy dấu vân tay
    expect(s.url).toBeUndefined();
  });
  it("mở phiên ghép → nghe + mã + url + dấu vân tay; hủy khi chưa có thiết bị → đóng", async () => {
    const { c, core, changes } = make();
    const r = await c.startPairing();
    expect(r.ok).toBe(true);
    const s = c.status();
    expect(s.listening).toBe(true);
    expect(s.code).toBe("123456");
    expect(s.codeExpiresAt).toBeGreaterThan(core.clock);
    expect(s.url).toBe(`https://127.0.0.1:${portOf(c)}/`);
    expect(await get(portOf(c))).toBe(200);
    // pair-start do lõi ghi (createPairingCore.startPairing); controller không ghi trùng.
    expect(core.logs.filter((l) => l.kind === "pair-start")).toHaveLength(0);
    expect(changes()).toBeGreaterThan(0);
    const port = portOf(c);
    await c.cancelPairing();
    expect(c.status()).toMatchObject({ listening: false });
    expect(c.status().code).toBeUndefined();
    await expect(get(port)).rejects.toThrow();
  });
  it("mã hết hạn và chưa ghép → cổng đóng ở lần rà soát kế tiếp", async () => {
    const { c, core } = make();
    await c.startPairing();
    core.clock += 3 * 60_000;
    await c.refresh();
    expect(c.status().listening).toBe(false);
  });
  it("ghép xong thì cổng giữ mở dù phiên ghép đã đóng; thu hồi thiết bị cuối thì đóng và đóng socket", async () => {
    const { c, core } = make();
    await c.startPairing();
    const dev = core.pairNow("Pixel"); // dùng mã
    await c.refresh();
    expect(c.status().code).toBeUndefined();
    expect(c.status().listening).toBe(true);
    expect(c.devices()).toHaveLength(1);
    const port = portOf(c);
    expect(await get(port)).toBe(200);
    expect(await c.revoke(dev.id)).toBe(true);
    expect(c.status().listening).toBe(false);
    await expect(get(port)).rejects.toThrow();
    // revoke do lõi ghi (core.revoke); controller không ghi trùng.
    expect(core.logs.filter((l) => l.kind === "revoke")).toHaveLength(0);
  });
  it("còn thiết bị khác thì thu hồi một thiết bị không đóng cổng", async () => {
    const { c, core } = make();
    await c.startPairing();
    const a = core.pairNow("A");
    core.startPairing(core.clock);
    const b = core.pairNow("B");
    void b;
    await c.refresh();
    expect(await c.revoke(a.id)).toBe(true);
    expect(c.status().listening).toBe(true);
    expect(await c.revokeAll()).toHaveLength(1);
    expect(c.status().listening).toBe(false);
  });
  it("tắt cài đặt khi đang nghe → đóng", async () => {
    const { c, settings, core } = make();
    await c.startPairing();
    core.pairNow();
    await c.refresh();
    expect(c.status().listening).toBe(true);
    settings.enabled = false;
    await c.refresh();
    expect(c.status().listening).toBe(false);
  });
  it("không dựng được TLS → tlsOk:false và KHÔNG khởi động", async () => {
    const { c } = make({ loadTls: () => ({ ok: false, error: "hỏng" }) });
    const r = await c.startPairing();
    expect(r).toMatchObject({ ok: false, reason: "no-tls" });
    expect(c.status()).toMatchObject({ tlsOk: false, listening: false });
    expect(c.status().code).toBeUndefined();
    expect(c.server).toBeNull();
  });
  it("chứng chỉ hỏng (đĩa đầy, tệp khóa bị giữ): không làm lại mỗi nhịp 5 giây; bấm ghép thì thử ngay; một phút sau tự thử lại", async () => {
    let calls = 0;
    const { c, core } = make({ loadTls: () => { calls++; return { ok: false, error: "EPERM" }; } });
    for (let i = 0; i < 6; i++) { await c.refresh(); core.clock += 5000; }
    expect(calls).toBe(1);
    expect(await c.startPairing()).toMatchObject({ ok: false, reason: "no-tls" });
    expect(calls).toBe(2);
    core.clock += 61_000;
    await c.refresh();
    expect(calls).toBe(3);
  });
  it("IP đổi → tái sinh chứng chỉ và nghe địa chỉ mới", async () => {
    let ifaces = [lo];
    const core = new FakeCore();
    const files = memorySecretFiles();
    const settings: PairingSettings = { enabled: true, iface: "Wi-Fi", allowDanger: false, logKeepDays: 30 };
    const c = createPairController({ core, perms: new FakePerms(), settings: () => settings, saveSettings: () => {}, files, interfaces: () => ifaces, detectNetwork: async () => "private", now: () => core.clock, port: 0, tickMs: 0 });
    ctrl = c;
    await c.startPairing();
    const fp1 = c.status().certFingerprint;
    core.pairNow();
    // đổi sang địa chỉ loopback khác (cùng máy): 127.0.0.2
    ifaces = [{ ...lo, address: "127.0.0.2" }];
    await c.refresh();
    const s = c.status();
    expect(s.certFingerprint).not.toBe(fp1);
    expect(s.url).toContain("https://127.0.0.2:");
    expect(files.files.get(TLS_KEY_FILE)).toContain("PRIVATE KEY");
  });
  it("giao diện biến mất khi đang nghe → đóng", async () => {
    let ifaces = [lo];
    const core = new FakeCore();
    const settings: PairingSettings = { enabled: true, iface: "Wi-Fi", allowDanger: false, logKeepDays: 30 };
    const c = createPairController({ core, perms: new FakePerms(), settings: () => settings, saveSettings: () => {}, files: memorySecretFiles(), interfaces: () => ifaces, now: () => core.clock, port: 0, tickMs: 0, detectNetwork: async () => "unknown" });
    ctrl = c;
    await c.startPairing();
    core.pairNow();
    ifaces = [];
    await c.refresh();
    expect(c.status().listening).toBe(false);
  });
  it("cổng ổn định được lưu lại (điện thoại giữ được origin)", async () => {
    const core = new FakeCore();
    const files = memorySecretFiles();
    const mk = () => createPairController({ core, perms: new FakePerms(), settings: () => ({ enabled: true, iface: "Wi-Fi", allowDanger: false, logKeepDays: 30 }), saveSettings: () => {}, files, interfaces: () => [lo], now: () => core.clock, tickMs: 0, detectNetwork: async () => "unknown" });
    const a = mk();
    ctrl = a;
    await a.startPairing();
    const p1 = a.server!.port;
    expect(Number(files.files.get("phone-port.txt"))).toBe(p1);
    await a.dispose();
    const b = mk();
    ctrl = b;
    await b.startPairing();
    expect(b.server!.port).toBe(p1);
  });
});

describe("mạng công cộng, giao diện, nhật ký", () => {
  it("cảnh báo mạng Công cộng trong trạng thái", async () => {
    const { c } = make({ net: "public" });
    await c.startPairing();
    await new Promise((r) => setTimeout(r, 20));
    expect(c.status().publicNetwork).toBe(true);
    expect(await c.network()).toEqual({ category: "public", public: true, iface: "Wi-Fi" });
  });
  it("mạng Riêng → publicNetwork false; không rõ → bỏ trống", async () => {
    const a = make({ net: "private" });
    await a.c.startPairing();
    await new Promise((r) => setTimeout(r, 20));
    expect(a.c.status().publicNetwork).toBe(false);
    await a.c.dispose();
    const b = make({ net: "unknown" });
    await b.c.startPairing();
    await new Promise((r) => setTimeout(r, 20));
    expect(b.c.status().publicNetwork).toBeUndefined();
  });
  it("setIface: chỉ chấp nhận giao diện thật và riêng; lưu vào cài đặt", async () => {
    const { c, saved } = make({ settings: { iface: "" }, ifaces: [lo, { ...lo, name: "Pub", address: "8.8.8.8" }] });
    expect(await c.setIface("0.0.0.0")).toEqual({ ok: false, reason: "wildcard" });
    expect(await c.setIface("Pub")).toEqual({ ok: false, reason: "not-private" });
    expect(await c.setIface("Zzz")).toEqual({ ok: false, reason: "not-found" });
    expect(saved).toEqual([]);
    expect(await c.setIface(" Wi-Fi ")).toEqual({ ok: true });
    expect(saved).toEqual([{ iface: "Wi-Fi" }]);
    expect(c.interfaces().map((i) => i.address)).toEqual([]); // loopback/công cộng không nằm trong danh sách chọn
  });
  it("devices / rename / log / logClear", async () => {
    const { c, core } = make();
    const dev = core.pairNow("Máy 1");
    expect(c.rename(dev.id, "Pixel của tôi")).toBe(true);
    expect(c.devices()[0]!.name).toBe("Pixel của tôi");
    core.log({ at: 1, kind: "connect" });
    expect(c.log(10)).toHaveLength(1);
    expect(c.logClear()).toBe(1);
  });
});

describe("pairHandlers (kênh pair:*)", () => {
  it("đủ mọi kênh trong PAIR_CHANNELS", () => {
    const { c } = make();
    expect(Object.keys(pairHandlers(c)).sort()).toEqual([...PAIR_CHANNELS].sort());
  });
  it("kiểm tra đầu vào từ renderer", async () => {
    const { c, core } = make();
    const h = pairHandlers(c);
    const dev = core.pairNow("A");
    expect(h.rename({ id: dev.id, name: "  B  " })).toBe(true);
    expect(h.rename({ id: dev.id })).toBe(false);
    expect(h.rename(42)).toBe(false);
    expect(await h.revoke(undefined)).toBe(false);
    expect(await h.revoke({ id: { evil: 1 } })).toBe(false);
    expect(await h.setIface(undefined)).toEqual({ ok: false, reason: "none" });
    expect(h.log({ limit: "x" })).toEqual([]);
    expect(await h.revoke(dev.id)).toBe(true);
    expect(h.status()).toMatchObject({ enabled: true });
  });
});
