import { describe, expect, it } from "vitest";
import { createSeal, SealError } from "../../src/main/secure/seal";
import { fakeSafeStorage } from "./helpers";

describe("seal: bọc safeStorage Async", () => {
  it("seal → open khứ hồi (base64 và Buffer)", async () => {
    const s = createSeal(fakeSafeStorage());
    const b64 = await s.seal("bí mật ✓");
    expect(await s.open(b64)).toBe("bí mật ✓");
    const buf = await s.sealBuffer("clip");
    expect(Buffer.isBuffer(buf)).toBe(true);
    expect(await s.openBuffer(buf)).toBe("clip");
  });
  it("TƯƠNG THÍCH: blob do encryptString ĐỒNG BỘ cũ tạo ra giải mã được bằng bản Async (cả base64 lẫn Buffer)", async () => {
    const ss = fakeSafeStorage();
    const s = createSeal(ss);
    const legacyBuf = ss.encryptString("token-cũ");
    const legacyB64 = legacyBuf.toString("base64");
    expect(await s.open(legacyB64)).toBe("token-cũ");
    expect(await s.openBuffer(legacyBuf)).toBe("token-cũ");
    // và ngược lại: blob mới mở được bằng bản đồng bộ (đường lùi nếu phải quay về bản cũ)
    expect(ss.decryptString(Buffer.from(await s.seal("mới"), "base64"))).toBe("mới");
  });
  it("seal KHÔNG gọi bản đồng bộ", async () => {
    const ss = fakeSafeStorage();
    const s = createSeal(ss);
    await s.available(); await s.open(await s.seal("x"));
    expect(ss.calls.sync).toBe(0);
    expect(ss.calls.async).toBeGreaterThan(0);
  });
  it("khác tài khoản Windows: open ném decrypt-failed (không trả rác)", async () => {
    const blob = await createSeal(fakeSafeStorage("alice")).seal("x");
    await expect(createSeal(fakeSafeStorage("bob")).open(blob)).rejects.toMatchObject({ name: "SealError", reason: "decrypt-failed" });
  });
  it("không khả dụng / không có backend: seal và open ném unavailable; availableNow phản ánh lần hỏi gần nhất", async () => {
    const off = createSeal(fakeSafeStorage("a", { available: false }));
    expect(off.availableNow()).toBe(false);
    expect(await off.available()).toBe(false);
    await expect(off.seal("x")).rejects.toBeInstanceOf(SealError);
    await expect(createSeal(undefined).open("AAAA")).rejects.toMatchObject({ reason: "unavailable" });
    const on = createSeal(fakeSafeStorage());
    expect(on.availableNow()).toBe(false); // chưa hỏi
    await on.available();
    expect(on.availableNow()).toBe(true);
  });
  it("hỏi đồng thời gộp thành một lời hứa", async () => {
    let n = 0;
    const ss = fakeSafeStorage();
    const orig = ss.isAsyncEncryptionAvailable;
    ss.isAsyncEncryptionAvailable = async () => { n++; return orig(); };
    const s = createSeal(ss);
    await Promise.all([s.available(), s.available(), s.available()]);
    expect(n).toBe(1);
  });
  it("shouldReEncrypt → stale=true; backend lỗi/ném đồng bộ không làm sập", async () => {
    const ss = fakeSafeStorage();
    const s = createSeal(ss);
    const b = await s.seal("v");
    ss.stale = true;
    expect(await s.openEx(b)).toEqual({ text: "v", stale: true });
    const bad = createSeal(() => { throw new Error("boom"); });
    expect(await bad.available()).toBe(false);
  });
});
