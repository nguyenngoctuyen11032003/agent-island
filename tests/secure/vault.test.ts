import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { resetRecoveries } from "../../src/main/safe-fs";
import { createSeal } from "../../src/main/secure/seal";
import { decryptText, ENC_PREFIX, encryptText, Vault, VaultError } from "../../src/main/secure/vault";
import { fakeSafeStorage } from "./helpers";

const root = mkdtempSync(join(tmpdir(), "ai-vault-"));
let n = 0;
const fresh = () => join(root, `v${++n}`);
afterAll(() => { try { rmSync(root, { recursive: true, force: true }); } catch { /* Windows */ } });
beforeEach(() => resetRecoveries());
const mk = (dir: string, user = "alice", o: { available?: boolean } = {}) => new Vault({ seal: createSeal(fakeSafeStorage(user, o)), keyFile: join(dir, "vault.key") });

describe("AES-GCM của vault", () => {
  const dek = Buffer.alloc(32, 7);
  it("khứ hồi, nonce mới mỗi lần, có tiền tố", () => {
    const a = encryptText(dek, "xin chào"), b = encryptText(dek, "xin chào");
    expect(a.startsWith(ENC_PREFIX)).toBe(true);
    expect(a).not.toBe(b);
    expect(decryptText(dek, a)).toBe("xin chào");
  });
  it("sai khóa / bị sửa 1 byte / cụt / không có tiền tố → VaultError", () => {
    const a = encryptText(dek, "dữ liệu");
    expect(() => decryptText(Buffer.alloc(32, 8), a)).toThrow(VaultError);
    const raw = Buffer.from(a.slice(ENC_PREFIX.length), "base64"); raw[raw.length - 1] ^= 1;
    expect(() => decryptText(dek, ENC_PREFIX + raw.toString("base64"))).toThrow(VaultError);
    expect(() => decryptText(dek, ENC_PREFIX + "AAAA")).toThrow(VaultError);
    expect(() => decryptText(dek, "[1,2]")).toThrow(VaultError);
  });
});

describe("Vault.init", () => {
  it("lần đầu: tạo vault.key (DEK bọc bằng safeStorage Async), trạng thái ready, KHÔNG gọi bản đồng bộ", async () => {
    const dir = fresh();
    const ss = fakeSafeStorage();
    const v = new Vault({ seal: createSeal(ss), keyFile: join(dir, "vault.key") });
    expect(await v.init()).toBe("ready");
    expect(v.origin).toBe("created");
    const j = JSON.parse(readFileSync(join(dir, "vault.key"), "utf8")) as { v: number; wrapped: string };
    expect(j.v).toBe(1);
    expect(j.wrapped).not.toMatch(/[^A-Za-z0-9+/=]/);
    expect(ss.calls.sync).toBe(0);
  });
  it("khởi động lại: mở đúng DEK cũ, giải mã được dữ liệu của lần trước", async () => {
    const dir = fresh();
    const a = mk(dir); await a.init();
    const enc = a.encode("{\"x\":1}");
    const b = mk(dir); expect(await b.init()).toBe("ready");
    expect(b.origin).toBe("existing");
    expect(b.decode(enc)).toBe("{\"x\":1}");
  });
  it("khác tài khoản Windows: GIỮ vault.key cũ dưới tên .unreadable-<ts>, tạo khóa mới; dữ liệu cũ không giải mã được", async () => {
    const dir = fresh();
    const a = mk(dir, "alice"); await a.init();
    const enc = a.encode("bí mật của alice");
    const keyBefore = readFileSync(join(dir, "vault.key"), "utf8");
    const b = mk(dir, "bob"); expect(await b.init()).toBe("ready");
    expect(b.origin).toBe("replaced");
    const kept = readdirSync(dir).filter((f) => f.startsWith("vault.key.unreadable-"));
    expect(kept.length).toBe(1);
    expect(readFileSync(join(dir, kept[0]!), "utf8")).toBe(keyBefore); // nguyên vẹn, cứu được khi đăng nhập lại
    expect(() => b.decode(enc)).toThrow(VaultError);
    expect(b.decode(b.encode("của bob"))).toBe("của bob");
  });
  it("DPAPI không khả dụng: state unavailable, KHÔNG mã hóa, KHÔNG tạo/đụng vault.key", async () => {
    const dir = fresh();
    const v = mk(dir, "alice", { available: false });
    expect(await v.init()).toBe("unavailable");
    expect(v.active()).toBe(false);
    expect(v.encode("plain")).toBe("plain");
    expect(existsSync(join(dir, "vault.key"))).toBe(false);
    const a = mk(dir); await a.init();
    const before = readFileSync(join(dir, "vault.key"), "utf8");
    await mk(dir, "alice", { available: false }).init();
    expect(readFileSync(join(dir, "vault.key"), "utf8")).toBe(before);
  });
  it("không ghi được vault.key: unavailable (không bao giờ mã hóa bằng khóa không lưu được)", async () => {
    const dir = fresh();
    writeFileSync(dir.replace(/v\d+$/, "") + `blocker${n}`, "x"); // đường dẫn cha là FILE → mkdir thất bại
    const v = new Vault({ seal: createSeal(fakeSafeStorage()), keyFile: join(dir.replace(/v\d+$/, "") + `blocker${n}`, "sub", "vault.key") });
    expect(await v.init()).toBe("unavailable");
    expect(v.encode("p")).toBe("p");
  });
  it("vault.key bị xóa khi app chạy (ví dụ 'Xóa dữ liệu'): lần mã hóa kế ghi lại từ bộ nhớ, khởi động sau vẫn đọc được", async () => {
    const dir = fresh();
    let t = 1000;
    const v = new Vault({ seal: createSeal(fakeSafeStorage()), keyFile: join(dir, "vault.key"), now: () => t });
    await v.init();
    rmSync(join(dir, "vault.key")); rmSync(join(dir, "vault.key.bak"), { force: true });
    t += 5000;
    const enc = v.encode("x");
    expect(existsSync(join(dir, "vault.key"))).toBe(true);
    const b = mk(dir); await b.init();
    expect(b.decode(enc)).toBe("x");
  });
  it("vault.key hỏng + còn .bak: dùng .bak; hỏng hết: giữ bản hỏng (.corrupt), tạo khóa mới", async () => {
    const dir = fresh();
    const a = mk(dir); await a.init();
    const enc = a.encode("d");
    // ghi lần hai để sinh .bak (xoay khi đè)
    const b = mk(dir); await b.init();
    writeFileSync(join(dir, "vault.key.bak"), readFileSync(join(dir, "vault.key")));
    writeFileSync(join(dir, "vault.key"), "{cụt");
    const c = mk(dir); await c.init();
    expect(c.decode(enc)).toBe("d");
    writeFileSync(join(dir, "vault.key"), "{cụt"); rmSync(join(dir, "vault.key.bak"));
    const d = mk(dir); expect(await d.init()).toBe("ready");
    expect(readdirSync(dir).some((f) => f.startsWith("vault.key.corrupt"))).toBe(true);
    expect(() => d.decode(enc)).toThrow(VaultError);
  });
  it("shouldReEncrypt: bọc lại DEK bằng khóa mới, DEK không đổi", async () => {
    const dir = fresh();
    const ss = fakeSafeStorage();
    const a = new Vault({ seal: createSeal(ss), keyFile: join(dir, "vault.key") }); await a.init();
    const enc = a.encode("d");
    ss.stale = true;
    const b = new Vault({ seal: createSeal(ss), keyFile: join(dir, "vault.key") }); await b.init();
    expect(b.decode(enc)).toBe("d");
  });
});

describe("hiệu năng mã hóa (chỉ để biết cỡ; biên rất rộng)", () => {
  it("130 KB: một lần mã hóa + giải mã đồng bộ < 100 ms", async () => {
    const v = mk(fresh()); await v.init();
    const text = JSON.stringify(Array.from({ length: 260 }, (_, i) => ({ id: `s${i}`, t: "x".repeat(480) })));
    const t0 = performance.now();
    const e = v.encode(text);
    const t1 = performance.now();
    expect(v.decode(e)).toBe(text);
    expect(t1 - t0).toBeLessThan(100);
  });
});
