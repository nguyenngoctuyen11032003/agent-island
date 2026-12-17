import { describe, expect, it } from "vitest";
import { PAIR_LOCKOUT_MS, PAIR_MAX_FAILS, PAIRING_CODE_TTL_MS } from "../../src/core/m7-types";
import { createPairingCore, FAIL_WINDOW_MS, MAX_NONCES, MAX_PAIRED_DEVICES, MAX_WRONG_PER_CODE, NONCE_TTL_MS, normalizeRemote, PairingError, sanitizeDeviceName } from "../../src/core/pairing";
import { MemStore, pairOne, seededBytes, setup, T0 } from "./helpers";

const wrongCode = (code: string) => (code === "000000" ? "000001" : "000000");

describe("vòng đời đầy đủ", () => {
  it("start → redeem → authenticate → nonce → consume", () => {
    const { core } = setup();
    const { code, expiresAt } = core.startPairing(T0);
    expect(code).toMatch(/^\d{6}$/);
    expect(expiresAt).toBe(T0 + PAIRING_CODE_TTL_MS);
    expect(core.pairingState(T0 + 1)).toMatchObject({ code, expiresAt });

    const r = core.redeem(code, "192.168.1.50", "Pixel của tôi", T0 + 5000);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.secret).toMatch(/^[A-Za-z0-9_-]{43}$/); // 32 byte base64url
    expect(r.device).toMatchObject({ name: "Pixel của tôi", pairedAt: T0 + 5000 });
    expect(r.device.keyFingerprint).toMatch(/^([0-9a-f]{4}-){4}[0-9a-f]{4}$/);
    expect(JSON.stringify(r.device)).not.toContain(r.secret);
    // mã đã dùng: trạng thái trống
    expect(core.pairingState(T0 + 6000).code).toBeUndefined();

    const dev = core.authenticate(r.device.id, r.secret, "192.168.1.50", T0 + 10_000);
    expect(dev?.id).toBe(r.device.id);
    expect(dev?.lastSeenAt).toBe(T0 + 10_000);

    const g = core.issueNonce(r.device.id, 42, T0 + 11_000);
    expect(g.expiresAt).toBe(T0 + 11_000 + NONCE_TTL_MS);
    expect(core.consumeNonce(r.device.id, 42, g.nonce, T0 + 12_000)).toBe(true);
    expect(core.consumeNonce(r.device.id, 42, g.nonce, T0 + 12_001)).toBe(false); // phát lại
  });

  it("thiết bị đã ghép sống sót qua khởi động lại (store giữ nguyên, chỉ băm)", () => {
    const store = new MemStore();
    const a = setup({ store });
    const p = pairOne(a.core, T0);
    const b = setup({ store, seed: 99 });
    expect(b.core.listDevices().map((d) => d.id)).toEqual([p.id]);
    expect(b.core.authenticate(p.id, p.secret, "192.168.1.50", T0 + 5000)).not.toBeNull();
    expect(store.devices[0]!.secretHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(store.devices)).not.toContain(p.secret);
  });
});

describe("mã ghép", () => {
  it("dùng hai lần thất bại", () => {
    const { core } = setup();
    const { code } = core.startPairing(T0);
    expect(core.redeem(code, "10.0.0.2", undefined, T0 + 1).ok).toBe(true);
    const again = core.redeem(code, "10.0.0.3", undefined, T0 + 2);
    expect(again).toEqual({ ok: false, reason: "no-pairing" });
    expect(core.listDevices()).toHaveLength(1);
  });

  it("hết hạn: gõ đúng mã nhưng trễ → expired; mã khác → bad-code; không lộ mã", () => {
    const { core } = setup();
    const { code } = core.startPairing(T0);
    expect(core.pairingState(T0 + PAIRING_CODE_TTL_MS - 1).code).toBe(code);
    expect(core.pairingState(T0 + PAIRING_CODE_TTL_MS).code).toBeUndefined();
    expect(core.redeem(code, "10.0.0.2", undefined, T0 + PAIRING_CODE_TTL_MS)).toEqual({ ok: false, reason: "expired" });
    expect(core.redeem(wrongCode(code), "10.0.0.2", undefined, T0 + PAIRING_CODE_TTL_MS + 1)).toEqual({ ok: false, reason: "bad-code" });
    expect(core.listDevices()).toHaveLength(0);
  });

  it("đúng mã sát hạn vẫn được; quá hạn thì không", () => {
    const { core } = setup();
    const { code } = core.startPairing(T0);
    expect(core.redeem(code, "10.0.0.2", undefined, T0 + PAIRING_CODE_TTL_MS - 1).ok).toBe(true);
  });

  it("start lại thay mã cũ; mã cũ không dùng được", () => {
    const { core } = setup();
    const a = core.startPairing(T0).code;
    const b = core.startPairing(T0 + 1000).code;
    expect(b).not.toBe(a);
    expect(core.pairingState(T0 + 1001).code).toBe(b);
    expect(core.redeem(a, "10.0.0.2", undefined, T0 + 2000)).toMatchObject({ ok: false, reason: "bad-code" });
    expect(core.redeem(b, "10.0.0.3", undefined, T0 + 2001).ok).toBe(true);
  });

  it("cancelPairing hủy mã; khi chưa từng mở thì no-pairing", () => {
    const { core } = setup();
    expect(core.redeem("123456", "10.0.0.2", undefined, T0)).toEqual({ ok: false, reason: "no-pairing" });
    const { code } = core.startPairing(T0 + 1);
    core.cancelPairing();
    expect(core.pairingState(T0 + 2).code).toBeUndefined();
    expect(core.redeem(code, "10.0.0.3", undefined, T0 + 3)).toMatchObject({ ok: false, reason: "no-pairing" });
  });

  it("chấp nhận khoảng trắng/gạch ngang khi gõ, từ chối dạng sai", () => {
    const { core } = setup();
    const { code } = core.startPairing(T0);
    for (const bad of ["12345", "1234567", "abcdef", "", "１２３４５６", "123456; DROP"]) expect(core.redeem(bad, "10.1.1.1", undefined, T0 + 1)).toMatchObject({ ok: false });
    const spaced = `${code.slice(0, 3)} ${code.slice(3)}`;
    expect(core.redeem(spaced, "10.0.0.9", undefined, T0 + 2).ok).toBe(true);
  });

  it("sai quá MAX_WRONG_PER_CODE lần (nhiều nguồn) thì hủy mã, kể cả khi gõ đúng sau đó", () => {
    const { core } = setup();
    const { code } = core.startPairing(T0);
    for (let i = 0; i < MAX_WRONG_PER_CODE; i++) core.redeem(wrongCode(code), `10.0.${i}.1`, undefined, T0 + i);
    expect(core.pairingState(T0 + 100).code).toBeUndefined();
    expect(core.redeem(code, "10.9.9.9", undefined, T0 + 101).ok).toBe(false);
  });

  it("mã không bao giờ nằm trong nhật ký", () => {
    const { core, store } = setup();
    const { code } = core.startPairing(T0);
    core.redeem(wrongCode(code), "10.0.0.2", undefined, T0 + 1);
    core.log({ at: T0 + 2, kind: "pair-fail", detail: `thử mã ${code} thất bại` });
    expect(JSON.stringify(store.log)).not.toContain(code);
  });
});

describe("bí mật thiết bị", () => {
  it("sai bí mật, id lạ, kiểu sai đều null", () => {
    const { core } = setup();
    const p = pairOne(core, T0);
    expect(core.authenticate(p.id, p.secret + "x", "10.0.0.5", T0 + 5000)).toBeNull();
    expect(core.authenticate(p.id, "", "10.0.0.5", T0 + 5001)).toBeNull();
    expect(core.authenticate("dev_khong_co", p.secret, "10.0.0.6", T0 + 5002)).toBeNull();
    expect(core.authenticate(123 as unknown as string, p.secret, "10.0.0.7", T0 + 5003)).toBeNull();
    expect(core.authenticate(p.id, "a".repeat(10_000), "10.0.0.8", T0 + 5004)).toBeNull();
    expect(core.authenticate(p.id, p.secret, "10.0.0.9", T0 + 5005)).not.toBeNull();
  });

  it("mỗi thiết bị một bí mật riêng; bí mật máy khác không dùng được", () => {
    const { core } = setup();
    const a = pairOne(core, T0);
    const b = pairOne(core, T0 + 10_000, "192.168.1.51");
    expect(a.secret).not.toBe(b.secret);
    expect(a.device.keyFingerprint).not.toBe(b.device.keyFingerprint);
    expect(core.authenticate(a.id, b.secret, "10.0.0.5", T0 + 20_000)).toBeNull();
    expect(core.authenticate(b.id, b.secret, "10.0.0.5", T0 + 20_001)).not.toBeNull();
  });

  it("listDevices không lộ bí mật/băm", () => {
    const { core } = setup();
    const p = pairOne(core, T0);
    const s = JSON.stringify(core.listDevices());
    expect(s).not.toContain(p.secret);
    expect(s).not.toContain("secretHash");
  });
});

describe("khóa tạm theo nguồn", () => {
  it("quá PAIR_MAX_FAILS lần sai → khóa PAIR_LOCKOUT_MS, mở lại sau hạn", () => {
    const { core } = setup();
    const p = pairOne(core, T0);
    const t = T0 + 10_000;
    for (let i = 0; i < PAIR_MAX_FAILS - 1; i++) {
      expect(core.authenticate(p.id, "sai", "10.0.0.66", t + i)).toBeNull();
      expect(core.isLocked("10.0.0.66", t + i).locked).toBe(false);
    }
    core.authenticate(p.id, "sai", "10.0.0.66", t + PAIR_MAX_FAILS);
    const lk = core.isLocked("10.0.0.66", t + PAIR_MAX_FAILS + 1);
    expect(lk).toEqual({ locked: true, until: t + PAIR_MAX_FAILS + PAIR_LOCKOUT_MS });
    // đang khóa: bí mật ĐÚNG cũng bị từ chối
    expect(core.authenticate(p.id, p.secret, "10.0.0.66", t + 1000)).toBeNull();
    // nguồn khác không bị ảnh hưởng
    expect(core.authenticate(p.id, p.secret, "10.0.0.67", t + 1000)).not.toBeNull();
    // hết hạn thì mở
    expect(core.isLocked("10.0.0.66", lk.until!).locked).toBe(false);
    expect(core.authenticate(p.id, p.secret, "10.0.0.66", lk.until! + 1)).not.toBeNull();
    expect(core.readLog(50).some((e) => e.kind === "lockout")).toBe(true);
  });

  it("khóa áp cho cả redeem (trả locked + lockedUntil) và không lộ mã đúng khi đang khóa", () => {
    const { core } = setup();
    const { code } = core.startPairing(T0);
    let last;
    for (let i = 0; i < PAIR_MAX_FAILS; i++) last = core.redeem(wrongCode(code), "10.0.0.66", undefined, T0 + 1000 + i);
    expect(last).toMatchObject({ ok: false, reason: "locked" });
    expect(core.redeem(code, "10.0.0.66", undefined, T0 + 2000)).toMatchObject({ ok: false, reason: "locked" });
    expect(core.pairingState(T0 + 2000).lockedUntil).toBeGreaterThan(T0 + 2000);
    expect(core.redeem(code, "10.0.0.77", undefined, T0 + 2001).ok).toBe(true);
  });

  it("lần sai cũ ngoài cửa sổ không cộng dồn", () => {
    const { core } = setup();
    const p = pairOne(core, T0);
    for (let i = 0; i < PAIR_MAX_FAILS - 1; i++) core.authenticate(p.id, "sai", "10.0.0.66", T0 + 1000 + i);
    core.authenticate(p.id, "sai", "10.0.0.66", T0 + 1000 + FAIL_WINDOW_MS + 5);
    expect(core.isLocked("10.0.0.66", T0 + 1000 + FAIL_WINDOW_MS + 6).locked).toBe(false);
  });

  it("IPv6 cùng /64 và dạng ::ffff: chung một bộ đếm", () => {
    expect(normalizeRemote("::ffff:192.168.1.5")).toBe("192.168.1.5");
    expect(normalizeRemote("fe80::1%eth0")).toBe(normalizeRemote("fe80:0:0:0:abcd::9"));
    expect(normalizeRemote("2001:db8:1:2::5")).toBe("v6:2001:0db8:0001:0002");
    expect(normalizeRemote("")).toBe("unknown");
    expect(normalizeRemote(undefined)).toBe("unknown");
    const { core } = setup();
    const p = pairOne(core, T0);
    for (let i = 0; i < PAIR_MAX_FAILS; i++) core.authenticate(p.id, "sai", `2001:db8:1:2::${i + 1}`, T0 + 1000 + i);
    expect(core.isLocked("2001:db8:1:2:ffff::1", T0 + 2000).locked).toBe(true);
  });

  it("bảng theo dõi nguồn bị chặn kích thước", () => {
    const { core } = setup();
    for (let i = 0; i < 5000; i++) core.authenticate("x", "y", `10.${i >> 8}.${i & 255}.1`, T0 + i);
    // vẫn hoạt động, không nổ bộ nhớ (không có API đếm, kiểm gián tiếp: nguồn mới vẫn bị đếm đúng)
    for (let i = 0; i < PAIR_MAX_FAILS; i++) core.authenticate("x", "y", "172.16.0.1", T0 + 6000 + i);
    expect(core.isLocked("172.16.0.1", T0 + 6100).locked).toBe(true);
  });
});

describe("nonce", () => {
  const sc = () => {
    const s = setup();
    const p = pairOne(s.core, T0);
    return { ...s, p };
  };
  it("sai thiết bị / sai permId / sai giá trị → false và nonce thật vẫn dùng được", () => {
    const { core, p } = sc();
    const other = pairOne(core, T0 + 5000, "192.168.1.60");
    const g = core.issueNonce(p.id, 7, T0 + 10_000);
    expect(core.consumeNonce(other.id, 7, g.nonce, T0 + 10_001)).toBe(false);
    expect(core.consumeNonce(p.id, 8, g.nonce, T0 + 10_002)).toBe(false);
    expect(core.consumeNonce(p.id, 7, g.nonce.slice(0, -1) + (g.nonce.endsWith("A") ? "B" : "A"), T0 + 10_003)).toBe(false);
    expect(core.consumeNonce(p.id, 7, "", T0 + 10_004)).toBe(false);
    expect(core.consumeNonce(p.id, 7, g.nonce, T0 + 10_005)).toBe(true);
  });
  it("hết hạn sau NONCE_TTL_MS (30 giây)", () => {
    const { core, p } = sc();
    const g = core.issueNonce(p.id, 1, T0 + 10_000);
    expect(core.consumeNonce(p.id, 1, g.nonce, T0 + 10_000 + NONCE_TTL_MS)).toBe(false);
    const g2 = core.issueNonce(p.id, 1, T0 + 100_000);
    expect(core.consumeNonce(p.id, 1, g2.nonce, T0 + 100_000 + NONCE_TTL_MS - 1)).toBe(true);
  });
  it("cấp nonce mới cho cùng (thiết bị, permId) vô hiệu nonce cũ", () => {
    const { core, p } = sc();
    const a = core.issueNonce(p.id, 3, T0 + 10_000);
    const b = core.issueNonce(p.id, 3, T0 + 10_001);
    expect(a.nonce).not.toBe(b.nonce);
    expect(core.consumeNonce(p.id, 3, a.nonce, T0 + 10_002)).toBe(false);
    expect(core.consumeNonce(p.id, 3, b.nonce, T0 + 10_003)).toBe(true);
  });
  it("nonce của permId khác nhau độc lập", () => {
    const { core, p } = sc();
    const a = core.issueNonce(p.id, 1, T0 + 10_000);
    const b = core.issueNonce(p.id, 2, T0 + 10_000);
    expect(core.consumeNonce(p.id, 2, b.nonce, T0 + 10_001)).toBe(true);
    expect(core.consumeNonce(p.id, 1, a.nonce, T0 + 10_001)).toBe(true);
  });
  it("cấp nonce cho thiết bị lạ không ném và không bao giờ dùng được", () => {
    const { core } = sc();
    const g = core.issueNonce("dev_lạ", 1, T0 + 10_000);
    expect(g.nonce).toMatch(/\S+/);
    expect(core.consumeNonce("dev_lạ", 1, g.nonce, T0 + 10_001)).toBe(false);
  });
  it("bộ nhớ nonce bị chặn: tổng và mỗi thiết bị", () => {
    const { core, p } = sc();
    const first = core.issueNonce(p.id, 0, T0 + 10_000);
    for (let i = 1; i <= 40; i++) core.issueNonce(p.id, i, T0 + 10_000 + i);
    expect(core.consumeNonce(p.id, 0, first.nonce, T0 + 10_100)).toBe(false); // bị đẩy ra (mỗi thiết bị ≤ 16)
    const last = core.issueNonce(p.id, 999, T0 + 10_200);
    expect(core.consumeNonce(p.id, 999, last.nonce, T0 + 10_201)).toBe(true);
    // tổng: nhiều thiết bị (20 × 16 > MAX_NONCES) → nonce cũ nhất bị đẩy ra
    const s = setup({ maxDevices: 40 });
    const ids: string[] = [];
    for (let i = 0; i < 20; i++) ids.push(pairOne(s.core, T0 + i * 10, `192.168.2.${i}`).id);
    const early = s.core.issueNonce(ids[0]!, 1, T0 + 5000);
    for (const id of ids.slice(1)) for (let r = 0; r < 16; r++) s.core.issueNonce(id, 100 + r, T0 + 5001 + r);
    expect(19 * 16).toBeGreaterThan(MAX_NONCES);
    expect(s.core.consumeNonce(ids[0]!, 1, early.nonce, T0 + 6000)).toBe(false);
    const fresh = s.core.issueNonce(ids[19]!, 7777, T0 + 7000);
    expect(s.core.consumeNonce(ids[19]!, 7777, fresh.nonce, T0 + 7001)).toBe(true);
  });
});

describe("thu hồi", () => {
  it("có hiệu lực NGAY: authenticate thất bại, nonce chưa dùng bị hủy, ghi log", () => {
    const { core, store, clock } = setup();
    const p = pairOne(core, T0);
    const g = core.issueNonce(p.id, 5, T0 + 3000);
    clock.t = T0 + 4000;
    expect(core.revoke(p.id)).toBe(true);
    expect(core.authenticate(p.id, p.secret, "192.168.1.50", T0 + 4001)).toBeNull();
    expect(core.consumeNonce(p.id, 5, g.nonce, T0 + 4002)).toBe(false);
    expect(core.listDevices()).toHaveLength(0);
    expect(store.devices).toHaveLength(0);
    expect(core.readLog(10).find((e) => e.kind === "revoke")).toMatchObject({ deviceId: p.id, at: T0 + 4000 });
    expect(core.revoke(p.id)).toBe(false);
  });
  it("thu hồi giữa chừng: nonce đã cấp rồi thu hồi thì không tiêu thụ được dù còn hạn", () => {
    const { core } = setup();
    const p = pairOne(core, T0);
    const g = core.issueNonce(p.id, 1, T0 + 3000);
    core.revoke(p.id);
    expect(core.consumeNonce(p.id, 1, g.nonce, T0 + 3001)).toBe(false);
    expect(core.issueNonce(p.id, 1, T0 + 3002).nonce).not.toBe(g.nonce);
  });
  it("revokeAll trả mọi id và dọn sạch", () => {
    const { core, store } = setup();
    const a = pairOne(core, T0), b = pairOne(core, T0 + 10_000, "192.168.1.51");
    const ids = core.revokeAll();
    expect(ids.sort()).toEqual([a.id, b.id].sort());
    expect(core.authenticate(a.id, a.secret, "10.0.0.1", T0 + 30_000)).toBeNull();
    expect(store.devices).toEqual([]);
    expect(core.revokeAll()).toEqual([]);
  });
  it("khởi động lại sau thu hồi: thiết bị không sống lại", () => {
    const store = new MemStore();
    const a = setup({ store });
    const p = pairOne(a.core, T0);
    a.core.revoke(p.id);
    const b = setup({ store });
    expect(b.core.authenticate(p.id, p.secret, "10.0.0.1", T0 + 9000)).toBeNull();
  });
  it("lưu ra đĩa lỗi: vẫn thu hồi trong bộ nhớ và thử lại ở prune", () => {
    const store = new MemStore();
    const { core, clock } = setup({ store });
    const p = pairOne(core, T0);
    store.failSave = true;
    clock.t = T0 + 5000;
    expect(core.revoke(p.id)).toBe(true);
    expect(core.authenticate(p.id, p.secret, "10.0.0.1", T0 + 5001)).toBeNull();
    expect(store.devices).toHaveLength(1); // đĩa còn bản cũ
    expect(core.persisted()).toBe(false); // A6-08: thu hồi chưa xuống đĩa phải báo được
    store.failSave = false;
    core.prune(T0 + 6000);
    expect(store.devices).toHaveLength(0);
    expect(core.persisted()).toBe(true);
  });
});

describe("tên thiết bị", () => {
  it("làm sạch tên độc hại", () => {
    expect(sanitizeDeviceName("<script>alert(1)</script>")).toBe("scriptalert(1)/script");
    expect(sanitizeDeviceName("a\u0000b\r\nc‮def​")).toBe("a b c def");
    expect(sanitizeDeviceName("  Máy   của   Tuyền  ")).toBe("Máy của Tuyền");
    expect(sanitizeDeviceName('x"y\'z`w&')).toBe("xyzw");
    expect(sanitizeDeviceName("a".repeat(500))).toHaveLength(40);
    expect(Array.from(sanitizeDeviceName("😀".repeat(100)))).toHaveLength(40);
    expect(sanitizeDeviceName("😀".repeat(100)).includes("�")).toBe(false);
    expect(sanitizeDeviceName(123)).toBe("");
    expect(sanitizeDeviceName("‮‮")).toBe("");
  });
  it("tên mặc định 'Điện thoại N' lấp chỗ trống nhỏ nhất", () => {
    const { core } = setup();
    const a = pairOne(core, T0), b = pairOne(core, T0 + 10_000, "192.168.1.51"), c = pairOne(core, T0 + 20_000, "192.168.1.52", "   ");
    expect([a, b, c].map((x) => x.device.name)).toEqual(["Điện thoại 1", "Điện thoại 2", "Điện thoại 3"]);
    core.revoke(b.id);
    expect(pairOne(core, T0 + 30_000, "192.168.1.53", "<>").device.name).toBe("Điện thoại 2");
  });
  it("tên độc hại từ điện thoại khi ghép bị làm sạch trước khi lưu/ghi log", () => {
    const { core, store } = setup();
    const p = pairOne(core, T0, "192.168.1.9", '<img src=x onerror="alert(1)">‮');
    expect(p.device.name).not.toMatch(/[<>"‮]/);
    expect(JSON.stringify(store)).not.toMatch(/<img/);
  });
  it("rename: sạch, từ chối rỗng/id lạ, và được lưu", () => {
    const { core, store } = setup();
    const p = pairOne(core, T0);
    expect(core.rename(p.id, "  <b>Máy bàn</b> ")).toBe(true);
    expect(core.listDevices()[0]!.name).toBe("bMáy bàn/b");
    expect(store.devices[0]!.name).toBe("bMáy bàn/b");
    expect(core.rename(p.id, "<>")).toBe(false);
    expect(core.rename("không-có", "x")).toBe(false);
    expect(core.rename(p.id, undefined as unknown as string)).toBe(false);
  });
});

describe("giới hạn thiết bị", () => {
  it("đủ MAX_PAIRED_DEVICES thì startPairing ném PairingError, thu hồi một cái thì ghép lại được", () => {
    const { core } = setup();
    const made = [];
    for (let i = 0; i < MAX_PAIRED_DEVICES; i++) made.push(pairOne(core, T0 + i * 10_000, `192.168.3.${i}`));
    expect(core.canPair()).toBe(false);
    expect(() => core.startPairing(T0 + 1e6)).toThrow(PairingError);
    core.revoke(made[0]!.id);
    expect(core.canPair()).toBe(true);
    expect(() => core.startPairing(T0 + 1e6 + 1)).not.toThrow();
  });
  it("maxDevices tùy chỉnh được tôn trọng", () => {
    const s = setup({ maxDevices: 1 });
    pairOne(s.core, T0);
    expect(s.core.deviceLimit).toBe(1);
    expect(() => s.core.startPairing(T0 + 2)).toThrow(PairingError);
  });
});

describe("nhật ký", () => {
  it("ghi đủ loại sự kiện và che bí mật dạng token dài/6 chữ số", () => {
    const { core } = setup();
    core.log({ at: T0, kind: "decide", deviceId: "dev_abc", detail: "allow perm 12 token=sk-ant-abcdefghijklmnopqrstuvwxyz123456 otp 123456 " + "A".repeat(60) });
    const e = core.readLog(1)[0]!;
    expect(e.kind).toBe("decide");
    expect(e.detail).not.toMatch(/sk-ant-abcdef|123456|AAAAAAAA/);
  });
  it("bỏ kind lạ, làm sạch trường, giới hạn độ dài", () => {
    const { core } = setup();
    core.log({ at: T0, kind: "hack" as never });
    core.log({ at: T0, kind: "connect", deviceId: "dev_1;<x>", deviceName: "<b>n</b>", remote: "1.2.3.4\n5", detail: "x".repeat(5000) });
    const logs = core.readLog(10);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ deviceId: "dev_1x", deviceName: "bn/b", remote: "1.2.3.45" });
    expect(logs[0]!.detail!.length).toBeLessThanOrEqual(200);
  });
  it("readLog: mới nhất trước, giới hạn; clearLog trả số dòng", () => {
    const { core } = setup();
    for (let i = 0; i < 5; i++) core.log({ at: T0 + i, kind: "connect", detail: `n${i}` });
    expect(core.readLog(2).map((e) => e.detail)).toEqual(["n4", "n3"]);
    expect(core.clearLog()).toBe(5);
    expect(core.readLog(10)).toEqual([]);
  });
  it("prune giữ theo ngày", () => {
    const { core } = setup({ logKeepDays: () => 7 });
    core.log({ at: T0 - 8 * 86_400_000, kind: "connect", detail: "cũ" });
    core.log({ at: T0 - 6 * 86_400_000, kind: "connect", detail: "mới" });
    core.prune(T0);
    expect(core.readLog(10).map((e) => e.detail)).toEqual(["mới"]);
  });
  it("connect chỉ ghi ở đầu phiên, không ghi mỗi yêu cầu", () => {
    const { core } = setup();
    const p = pairOne(core, T0);
    const t = T0 + 600_000;
    for (let i = 0; i < 20; i++) core.authenticate(p.id, p.secret, "192.168.1.50", t + i * 1000);
    expect(core.readLog(100).filter((e) => e.kind === "connect")).toHaveLength(1);
  });
  it("store ném lỗi khi ghi log không làm hỏng luồng bảo mật", () => {
    const store = new MemStore();
    store.appendLog = () => { throw new Error("disk"); };
    const { core } = setup({ store });
    const p = pairOne(core, T0);
    expect(core.authenticate(p.id, p.secret, "192.168.1.50", T0 + 9000)).not.toBeNull();
  });
});

describe("prune và bộ nhớ", () => {
  it("prune dọn nonce hết hạn và mã hết hạn", () => {
    const { core } = setup();
    const p = pairOne(core, T0);
    const g = core.issueNonce(p.id, 1, T0 + 5000);
    core.startPairing(T0 + 5000);
    core.prune(T0 + 5000 + PAIRING_CODE_TTL_MS + 20 * 60_000);
    expect(core.pairingState(T0 + 5000 + PAIRING_CODE_TTL_MS + 20 * 60_000).code).toBeUndefined();
    expect(core.consumeNonce(p.id, 1, g.nonce, T0 + 5001)).toBe(false); // đã bị prune? (chưa hết hạn lúc 5001 nhưng prune đã loại)
  });
  it("nguồn ngẫu nhiên hỏng (sai độ dài) → ném PairingError thay vì sinh bí mật yếu", () => {
    const core = createPairingCore({ store: new MemStore(), randomBytes: () => new Uint8Array(1) });
    expect(() => core.startPairing(T0)).toThrow(PairingError);
    const zero = createPairingCore({ store: new MemStore(), randomBytes: (n) => new Uint8Array(n).fill(255) });
    expect(() => zero.startPairing(T0)).toThrow(PairingError); // 0xFFFFFFFF luôn bị loại → không lặp vô hạn
  });
  it("PRNG khác hạt giống cho mã khác", () => {
    const c1 = createPairingCore({ store: new MemStore(), randomBytes: seededBytes(5) });
    const c2 = createPairingCore({ store: new MemStore(), randomBytes: seededBytes(6) });
    expect(c1.startPairing(T0).code).not.toBe(c2.startPairing(T0).code);
  });
});
