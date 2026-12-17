import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createLaSecretStore, isLaSecretKey, LaSecretError, unavailableSecretStore } from "../../src/main/la/secrets";

const dirs: string[] = [];
const tmp = (): string => { const d = mkdtempSync(join(tmpdir(), "la-sec-")); dirs.push(d); return d; };
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
const rot = (s: string): string => s.split("").reverse().join("");
const box = (avail = true) => ({ available: () => avail, encrypt: (s: string) => Buffer.from(rot(s)), decrypt: (b: Buffer | string) => rot(Buffer.from(b as Buffer).toString()) });

describe("kho bí mật", () => {
  it("lưu mã hóa, đọc lại, tải lại từ tệp; tệp không chứa giá trị rõ", () => {
    const f = join(tmp(), "s.json");
    const s = createLaSecretStore(box(), f);
    s.set("la.obs.password", "mat-khau-OBS-123");
    expect(s.get("la.obs.password")).toBe("mat-khau-OBS-123");
    const disk = readFileSync(f, "utf8");
    expect(disk).not.toContain("mat-khau-OBS-123");
    expect(disk).not.toContain(rot("mat-khau-OBS-123"));
    expect(createLaSecretStore(box(), f).get("la.obs.password")).toBe("mat-khau-OBS-123");
    s.delete("la.obs.password");
    expect(s.get("la.obs.password")).toBeUndefined();
    expect(createLaSecretStore(box(), f).get("la.obs.password")).toBeUndefined();
  });
  it("SecretBox không khả dụng → KHÔNG lưu, lỗi rõ ràng, không tạo tệp, không lộ giá trị", () => {
    const f = join(tmp(), "s.json");
    const s = createLaSecretStore(box(false), f);
    expect(s.available()).toBe(false);
    let err: unknown;
    try { s.set("la.ha.token", "GIA-TRI-BI-MAT"); } catch (e) { err = e; }
    expect(err).toBeInstanceOf(LaSecretError);
    expect((err as LaSecretError).reason).toBe("encryption-unavailable");
    expect(String((err as Error).message)).not.toContain("GIA-TRI-BI-MAT");
    expect(() => readFileSync(f)).toThrow();
    expect(s.get("la.ha.token")).toBeUndefined();
    expect(() => unavailableSecretStore.set("la.ha.token", "x")).toThrow(LaSecretError);
  });
  it("hộp bật rồi tắt: dữ liệu cũ không giải mã được → undefined (không ném)", () => {
    const f = join(tmp(), "s.json");
    let a = true;
    const b = { available: () => a, encrypt: box().encrypt, decrypt: box().decrypt };
    const s = createLaSecretStore(b, f);
    s.set("la.jira.token", "t");
    a = false;
    expect(s.get("la.jira.token")).toBeUndefined();
  });
  it("chỉ chấp nhận khóa đúng mẫu la.<connector>.<tên>", () => {
    for (const k of ["la.obs.password", "la.ci.github-secret", "la.linear.api_key"]) expect(isLaSecretKey(k)).toBe(true);
    for (const k of ["obs.password", "la.evil.x", "la.obs.", "la.obs.a b", "la.obs.a/b", "la.obs.../x", "la.obs.x\n", "__proto__", 5, "la.obs." + "x".repeat(65)]) expect(isLaSecretKey(k as never)).toBe(false);
    const s = createLaSecretStore(box());
    expect(() => s.set("evil", "x")).toThrow(LaSecretError);
    expect(() => s.set("la.obs.p", "")).toThrow(LaSecretError);
    expect(() => s.set("la.obs.p", "x".repeat(5000))).toThrow(LaSecretError);
    expect(s.get("__proto__")).toBeUndefined();
  });
  it("tệp hỏng/khóa lạ trong tệp bị bỏ qua; ghi lỗi → khôi phục giá trị cũ", () => {
    const d = tmp();
    const f = join(d, "s.json");
    writeFileSync(f, JSON.stringify({ v: 1, items: { "la.obs.ok": { k: "b", d: Buffer.from("x").toString("base64") }, "evil.key": { k: "b", d: "AA==" } } }));
    const s = createLaSecretStore(box(), f);
    expect(s.get("la.obs.ok")).toBeDefined();
    writeFileSync(f, "{hỏng");
    expect(createLaSecretStore(box(), f).get("la.obs.ok")).toBeUndefined();
    // thư mục không ghi được
    const bad = createLaSecretStore(box(), join(f, "con", "s.json"));
    expect(() => bad.set("la.obs.p", "v")).toThrow(LaSecretError);
    expect(bad.get("la.obs.p")).toBeUndefined();
  });
  it("hỗ trợ SecretBox trả chuỗi (kiểu calendar)", () => {
    const s = createLaSecretStore({ available: () => true, encrypt: (x) => `enc:${x}`, decrypt: (x) => String(x).slice(4) });
    s.set("la.linear.token", "abc");
    expect(s.get("la.linear.token")).toBe("abc");
  });
});
