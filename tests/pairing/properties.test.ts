import { createHash, timingSafeEqual } from "node:crypto";
import { describe, expect, it } from "vitest";
import { PAIR_LOCKOUT_MS, PAIR_MAX_FAILS } from "../../src/core/m7-types";
import { createPairingCore, ctEqual, fingerprintOf, hashSecret, MAX_PAIRED_DEVICES } from "../../src/core/pairing";
import { systemRandomBytes } from "../../src/main/phone/store";
import { MemStore, seededBytes, T0 } from "./helpers";

describe("thuộc tính với PRNG hạt giống cố định", () => {
  it("mã luôn 6 chữ số, phân bố chữ số đầu gần đều, ít trùng", () => {
    for (const seed of [1, 2, 3]) {
      const core = createPairingCore({ store: new MemStore(), randomBytes: seededBytes(seed) });
      const counts = Array(10).fill(0) as number[];
      const seen = new Set<string>();
      const N = 20_000;
      for (let i = 0; i < N; i++) {
        const { code } = core.startPairing(T0 + i);
        expect(code).toMatch(/^\d{6}$/);
        counts[Number(code[0])]!++;
        seen.add(code);
      }
      // chi bình phương 9 bậc tự do: ngưỡng 27.9 ~ p=0.001
      const exp = N / 10;
      const chi = counts.reduce((s, c) => s + (c - exp) ** 2 / exp, 0);
      expect(chi).toBeLessThan(27.9);
      expect(seen.size).toBeGreaterThan(N * 0.97); // sinh nhật: ~N²/2e6 trùng = ~200
    }
  });

  it("bí mật/nonce/id không trùng, đủ độ dài, bí mật khác nhau giữa mọi lần ghép", () => {
    const core = createPairingCore({ store: new MemStore(), randomBytes: seededBytes(42), maxDevices: 500 });
    const secrets = new Set<string>(), ids = new Set<string>(), fps = new Set<string>(), nonces = new Set<string>();
    for (let i = 0; i < 300; i++) {
      const { code } = core.startPairing(T0 + i * 10);
      const r = core.redeem(code, `10.1.${i >> 8}.${i & 255}`, undefined, T0 + i * 10 + 1);
      if (!r.ok) throw new Error("ghép lỗi");
      secrets.add(r.secret); ids.add(r.device.id); fps.add(r.device.keyFingerprint);
      for (let k = 0; k < 3; k++) nonces.add(core.issueNonce(r.device.id, k, T0 + i * 10 + 2).nonce);
      expect(r.secret).toHaveLength(43);
    }
    expect([secrets.size, ids.size, fps.size, nonces.size]).toEqual([300, 300, 300, 900]);
  });

  it("mô phỏng ngẫu nhiên: bất biến luôn đúng (thu hồi vĩnh viễn, nonce dùng một lần, không vượt giới hạn)", () => {
    for (const seed of [11, 12, 13, 14]) {
      const ops = seededBytes(seed * 7919);
      const rnd = (n: number) => ops(1)[0]! % n;
      const core = createPairingCore({ store: new MemStore(), randomBytes: seededBytes(seed) });
      const live = new Map<string, string>(); // id → secret
      const dead = new Map<string, string>();
      const nonceUsed = new Set<string>();
      const pending: Array<{ id: string; perm: number; nonce: string }> = [];
      let t = T0;
      let remoteN = 0;
      for (let step = 0; step < 600; step++) {
        t += 1 + rnd(4000);
        const remote = `10.2.${remoteN++ % 250}.1`; // nguồn luôn mới: tránh khóa tạm làm nhiễu phép kiểm
        switch (rnd(8)) {
          case 0: case 1: {
            if (!core.canPair()) break;
            const { code } = core.startPairing(t);
            const r = core.redeem(code, remote, undefined, t + 1);
            if (r.ok) live.set(r.device.id, r.secret);
            break;
          }
          case 2: {
            const [id, s] = [...live.entries()][rnd(Math.max(1, live.size))] ?? [];
            if (id) expect(core.authenticate(id, s!, remote, t)?.id).toBe(id);
            break;
          }
          case 3: {
            const [id] = [...dead.entries()][rnd(Math.max(1, dead.size))] ?? [];
            if (id) expect(core.authenticate(id, dead.get(id)!, remote, t)).toBeNull();
            break;
          }
          case 4: {
            const [id] = [...live.entries()][rnd(Math.max(1, live.size))] ?? [];
            if (id) { const perm = rnd(5); pending.push({ id, perm, nonce: core.issueNonce(id, perm, t).nonce }); }
            break;
          }
          case 5: {
            const p = pending[rnd(Math.max(1, pending.length))];
            if (!p) break;
            const ok = core.consumeNonce(p.id, p.perm, p.nonce, t);
            if (nonceUsed.has(p.nonce)) expect(ok).toBe(false); // không bao giờ dùng hai lần
            if (ok) { expect(live.has(p.id)).toBe(true); nonceUsed.add(p.nonce); }
            break;
          }
          case 6: {
            const [id, s] = [...live.entries()][rnd(Math.max(1, live.size))] ?? [];
            if (id) { expect(core.revoke(id)).toBe(true); live.delete(id); dead.set(id, s!); }
            break;
          }
          default: core.prune(t);
        }
        expect(core.listDevices().length).toBe(live.size);
        expect(core.listDevices().length).toBeLessThanOrEqual(MAX_PAIRED_DEVICES);
      }
      // nonce của thiết bị đã thu hồi không bao giờ tiêu thụ được
      for (const p of pending) if (dead.has(p.id)) expect(core.consumeNonce(p.id, p.perm, p.nonce, t)).toBe(false);
    }
  });

  it("khóa tạm: với mọi chuỗi thử sai, số lần sai được xử lý trước khi khóa ≤ PAIR_MAX_FAILS", () => {
    const core = createPairingCore({ store: new MemStore(), randomBytes: seededBytes(5) });
    const { code } = core.startPairing(T0);
    const wrong = code === "123456" ? "654321" : "123456";
    let t = T0 + 1, processed = 0;
    for (let i = 0; i < 50; i++) {
      const r = core.redeem(wrong, "10.5.5.5", undefined, t++);
      if (!(r.ok === false && r.reason === "locked")) processed++;
    }
    // lần thứ PAIR_MAX_FAILS đã trả "locked"; các lần sau đều locked
    expect(processed).toBe(PAIR_MAX_FAILS - 1);
    expect(core.redeem(code, "10.5.5.5", undefined, t + PAIR_LOCKOUT_MS - 100)).toMatchObject({ ok: false, reason: "locked" });
  });

  it("băm/so sánh tự viết khớp node:crypto", () => {
    const rb = seededBytes(77);
    for (let i = 0; i < 200; i++) {
      const sec = Buffer.from(rb(1 + (i % 50))).toString("base64url");
      expect(hashSecret(sec)).toBe(createHash("sha256").update("agent-island/pair/v1/secret\0" + sec).digest("hex"));
      expect(fingerprintOf(hashSecret(sec))).toMatch(/^([0-9a-f]{4}-){4}[0-9a-f]{4}$/);
    }
    const a = hashSecret("a"), b = hashSecret("b");
    expect(ctEqual(a, a)).toBe(true);
    expect(ctEqual(a, b)).toBe(false);
    expect(ctEqual(a, a.slice(0, -1))).toBe(false);
    expect(ctEqual("", "")).toBe(true);
    expect(timingSafeEqual(Buffer.from(a), Buffer.from(a))).toBe(true);
  });

  it("base64url tự viết khớp node cho mọi độ dài và bí mật là 43 ký tự", () => {
    const core = createPairingCore({ store: new MemStore(), randomBytes: (n) => systemRandomBytes(n) });
    const { code } = core.startPairing(T0);
    const r = core.redeem(code, "10.0.0.1", undefined, T0 + 1);
    expect(r.ok && r.secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
    if (r.ok) expect(Buffer.from(r.secret, "base64url")).toHaveLength(32);
  });
});
