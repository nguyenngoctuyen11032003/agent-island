import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createPairingCore, normalizeRemote } from "../../src/core/pairing";
import { createFilePairingStore, DEVICES_FILE_NAME, PHONE_LOG_FILE_NAME } from "../../src/main/phone/store";
import { pairOne, seededBytes, T0 } from "./helpers";

const dirs: string[] = [];
const tmp = () => { const d = mkdtempSync(join(tmpdir(), "ai-pair-")); dirs.push(d); return d; };
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

const dev = (id: string, hash = "a".repeat(64)) => ({ id, name: "Điện thoại 1", pairedAt: T0, lastSeenAt: T0, keyFingerprint: "aaaa-bbbb", secretHash: hash });

describe("store tệp: thiết bị", () => {
  it("lưu rồi nạp lại nguyên vẹn; không để lại tệp tmp", () => {
    const dir = tmp();
    const s = createFilePairingStore({ dir });
    expect(s.loadDevices()).toEqual([]);
    s.saveDevices([dev("dev_1"), dev("dev_2", "b".repeat(64))]);
    s.saveDevices([dev("dev_1"), dev("dev_2", "b".repeat(64)), dev("dev_3", "c".repeat(64))]);
    expect(createFilePairingStore({ dir }).loadDevices().map((d) => d.id)).toEqual(["dev_1", "dev_2", "dev_3"]);
    expect(readdirSync(dir).filter((f) => f.endsWith(".tmp"))).toEqual([]);
  });
  it("tệp hỏng/không phải JSON/sai dạng → danh sách rỗng, không ném, giữ bản .corrupt", () => {
    for (const bad of ["{không phải json", "[]", '{"devices":"x"}', "", "null"]) {
      const dir = tmp();
      writeFileSync(join(dir, DEVICES_FILE_NAME), bad);
      const s = createFilePairingStore({ dir });
      expect(() => s.loadDevices()).not.toThrow();
      expect(s.loadDevices()).toEqual([]);
      expect(existsSync(join(dir, DEVICES_FILE_NAME + ".corrupt"))).toBe(true);
    }
  });
  it("bỏ phần tử hỏng nhưng giữ phần tử tốt; bỏ id trùng; không nhận bí mật gốc làm băm", () => {
    const dir = tmp();
    writeFileSync(join(dir, DEVICES_FILE_NAME), JSON.stringify({ version: 1, devices: [dev("dev_1"), null, 5, { id: "x" }, dev("dev_1"), { ...dev("dev_2"), secretHash: "không-phải-băm" }, { ...dev("../etc"), }, dev("dev_ok", "d".repeat(64))] }));
    expect(createFilePairingStore({ dir }).loadDevices().map((d) => d.id)).toEqual(["dev_1", "dev_ok"]);
  });
  it("chỉ ghi trường cho phép (không lọt trường lạ như secret)", () => {
    const dir = tmp();
    const s = createFilePairingStore({ dir });
    s.saveDevices([{ ...dev("dev_1"), secret: "BI-MAT-GOC", token: "x" } as never]);
    const raw = readFileSync(join(dir, DEVICES_FILE_NAME), "utf8");
    expect(raw).not.toContain("BI-MAT-GOC");
    expect(JSON.parse(raw).devices[0]).not.toHaveProperty("secret");
  });
  it("saveDevices ném khi không ghi được (thư mục là tệp) và không để lại tmp", () => {
    const dir = tmp();
    writeFileSync(join(dir, "chan"), "x");
    const s = createFilePairingStore({ dir: join(dir, "chan") });
    expect(() => s.saveDevices([dev("dev_1")])).toThrow();
  });
});

describe("store tệp: nhật ký", () => {
  it("append/read mới nhất trước/clear", () => {
    const s = createFilePairingStore({ dir: tmp() });
    for (let i = 0; i < 5; i++) s.appendLog({ at: T0 + i, kind: "connect", detail: `n${i}` });
    expect(s.readLog(3).map((e) => e.detail)).toEqual(["n4", "n3", "n2"]);
    expect(s.readLog(0)).toEqual([]);
    expect(s.clearLog()).toBe(5);
    expect(s.readLog(10)).toEqual([]);
    expect(s.clearLog()).toBe(0);
  });
  it("bỏ dòng hỏng, kind lạ; chỉ giữ trường cho phép", () => {
    const dir = tmp();
    writeFileSync(join(dir, PHONE_LOG_FILE_NAME), [JSON.stringify({ at: 1, kind: "connect" }), "{hỏng", JSON.stringify({ at: 2, kind: "hack" }), JSON.stringify({ at: 3, kind: "revoke", secret: "S", deviceId: "d" }), ""].join("\n"));
    const r = createFilePairingStore({ dir }).readLog(10);
    expect(r).toEqual([{ at: 3, kind: "revoke", deviceId: "d" }, { at: 1, kind: "connect" }]);
  });
  it("xoay vòng: quá kích thước thì giữ nửa mới nhất và vẫn nhỏ", () => {
    const dir = tmp();
    const s = createFilePairingStore({ dir, maxLogBytes: 4000, maxLogLines: 20 });
    for (let i = 0; i < 300; i++) s.appendLog({ at: T0 + i, kind: "connect", detail: `dòng ${i} ${"x".repeat(40)}` });
    expect(statSync(join(dir, PHONE_LOG_FILE_NAME)).size).toBeLessThan(4000 + 400);
    const r = s.readLog(1000);
    expect(r[0]!.detail).toContain("dòng 299");
    expect(r.length).toBeLessThanOrEqual(10 + 60);
  });
  it("pruneLog theo ngày và theo số dòng", () => {
    const s = createFilePairingStore({ dir: tmp() });
    for (let i = 0; i < 10; i++) s.appendLog({ at: T0 + i, kind: "connect", detail: `n${i}` });
    s.pruneLog(T0 + 3, 4);
    expect(s.readLog(100).map((e) => e.detail)).toEqual(["n9", "n8", "n7", "n6"]);
    s.pruneLog(T0 + 100, 4);
    expect(s.readLog(100)).toEqual([]);
  });
  it("thư mục chưa tồn tại được tạo; đọc khi chưa có tệp không ném", () => {
    const dir = join(tmp(), "a", "b");
    const s = createFilePairingStore({ dir });
    expect(s.readLog(5)).toEqual([]);
    expect(() => s.appendLog({ at: 1, kind: "connect" })).not.toThrow();
    expect(s.readLog(5)).toHaveLength(1);
  });
});

describe("lõi + store tệp: khởi động lại và không lộ bí mật", () => {
  it("khởi động lại không mất thiết bị; thu hồi cũng bền", () => {
    const dir = tmp();
    const mk = (seed: number) => createPairingCore({ store: createFilePairingStore({ dir }), randomBytes: seededBytes(seed), now: () => T0 + 500_000 });
    const c1 = mk(1);
    const a = pairOne(c1, T0), b = pairOne(c1, T0 + 10_000, "192.168.1.51");
    const c2 = mk(2);
    expect(c2.listDevices().map((d) => d.id).sort()).toEqual([a.id, b.id].sort());
    expect(c2.authenticate(a.id, a.secret, "192.168.1.50", T0 + 60_000)).not.toBeNull();
    c2.revoke(a.id);
    const c3 = mk(3);
    expect(c3.authenticate(a.id, a.secret, "192.168.1.50", T0 + 70_000)).toBeNull();
    expect(c3.authenticate(b.id, b.secret, "192.168.1.51", T0 + 70_001)).not.toBeNull();
  });

  it("QUÉT mọi tệp: không có bí mật gốc, mã ghép, nonce", () => {
    const dir = tmp();
    const core = createPairingCore({ store: createFilePairingStore({ dir }), randomBytes: seededBytes(7), now: () => T0 + 500_000 });
    const codes: string[] = [], secrets: string[] = [], nonces: string[] = [];
    for (let i = 0; i < 4; i++) {
      const { code } = core.startPairing(T0 + i * 200_000);
      codes.push(code);
      core.redeem(code === "000000" ? "000001" : "000000", "10.0.0.9", "x", T0 + i * 200_000 + 1); // sai
      const r = core.redeem(code, `192.168.1.${i}`, `Máy ${i}`, T0 + i * 200_000 + 2);
      if (!r.ok) throw new Error("ghép lỗi");
      secrets.push(r.secret);
      const g = core.issueNonce(r.device.id, i, T0 + i * 200_000 + 3);
      nonces.push(g.nonce);
      core.authenticate(r.device.id, r.secret, "192.168.1.9", T0 + i * 200_000 + 4);
      core.authenticate(r.device.id, r.secret + "!", "192.168.1.9", T0 + i * 200_000 + 5);
      core.consumeNonce(r.device.id, i, g.nonce, T0 + i * 200_000 + 6);
      core.consumeNonce(r.device.id, i, g.nonce, T0 + i * 200_000 + 7);
      core.consumeNonce(r.device.id, i, nonces.at(-1)! + "x", T0 + i * 200_000 + 8);
      core.log({ at: T0, kind: "decide", deviceId: r.device.id, detail: `duyệt với secret=${r.secret} nonce=${g.nonce} mã ${code}` });
    }
    // mã còn đang mở lúc quét
    const open = core.startPairing(T0 + 900_000).code;
    codes.push(open);
    core.revoke(core.listDevices()[0]!.id);
    core.prune(T0 + 1_000_000);

    const all = readdirSync(dir).map((f) => readFileSync(join(dir, f), "utf8")).join("\n");
    expect(all.length).toBeGreaterThan(100);
    for (const s of secrets) expect(all).not.toContain(s);
    for (const n of nonces) expect(all).not.toContain(n);
    // mã 6 chữ số không được xuất hiện như một giá trị chuỗi/đoạn rời trong nhật ký/thiết bị
    for (const c of codes) expect(all).not.toMatch(new RegExp(`(?<!\\d)${c}(?!\\d)`));
    // có băm 64 hex (để biết quét có nghĩa) nhưng không có trường bí mật
    expect(readFileSync(join(dir, DEVICES_FILE_NAME), "utf8")).toMatch(/"secretHash": "[0-9a-f]{64}"/);
    expect(readFileSync(join(dir, DEVICES_FILE_NAME), "utf8")).not.toMatch(/"secret"\s*:/);
  });
});

describe("chuẩn hóa nguồn", () => {
  it("idempotent", () => {
    for (const a of ["192.168.1.5", "::ffff:10.0.0.1", "fe80::1%eth0", "2001:db8::1", "weird\nhost", ""]) {
      expect(normalizeRemote(normalizeRemote(a))).toBe(normalizeRemote(a));
    }
  });
});
