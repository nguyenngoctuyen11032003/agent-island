import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createTokenStore, TokenStoreError, type AccountRecord, type TokenStore } from "../../src/main/calendar/tokens";
import { fakeBox, tmpDir } from "./helpers";

const rec = (id: string, over: Partial<AccountRecord> = {}): AccountRecord => ({
  id, provider: "google", label: "nguoi.dung@example.test", createdAt: 1,
  secret: { kind: "oauth", accessToken: "ACCESS-TOKEN-AAA", refreshToken: "REFRESH-TOKEN-BBB", expiresAt: 5, scope: "x" },
  calendars: [{ id: id + ":1", remoteId: "primary", name: "Chính", color: "#112233", enabled: true }], ...over,
});

/** Mở kho và chờ giải mã xong (safeStorage Async: `get` chỉ đầy đủ sau `ready()`). */
const open = async (o: Parameters<typeof createTokenStore>[0]): Promise<TokenStore> => { const s = createTokenStore(o); await s.ready(); return s; };

describe("kho token", () => {
  it("lưu rồi đọc lại; tệp không chứa bản rõ của token hay nhãn", async () => {
    const d = tmpDir(), file = join(d, "tokens.json");
    const s = await open({ file, box: fakeBox() });
    s.put(rec("a1")); expect(await s.flushed()).toBe(true);
    expect(s.get("a1")?.secret).toMatchObject({ refreshToken: "REFRESH-TOKEN-BBB" });
    const raw = readFileSync(file, "utf8");
    for (const bad of ["ACCESS-TOKEN-AAA", "REFRESH-TOKEN-BBB", "nguoi.dung@example.test", "Chính"]) expect(raw).not.toContain(bad);
  });
  it("ghi nguyên tử: không để lại tệp tạm; hai put liên tiếp nhanh giữ đúng thứ tự (bản sau thắng)", async () => {
    const d = tmpDir();
    const box = fakeBox();
    const s = await open({ file: join(d, "tokens.json"), box });
    s.put(rec("a1")); s.put(rec("a2")); s.put(rec("a1", { label: "moi-nhat" })); await s.flushed();
    expect((await open({ file: join(d, "tokens.json"), box })).get("a1")?.label).toBe("moi-nhat");
    expect(readdirSync(d).filter((n) => n !== "tokens.json.bak").sort()).toEqual(["tokens.json"]); // M11: safe-fs thêm .bak; điều cần chứng minh là không còn .tmp
  });
  it("available() false: put ném lỗi và không ghi gì", () => {
    const d = tmpDir(), file = join(d, "tokens.json");
    const s = createTokenStore({ file, box: fakeBox(false) });
    expect(() => s.put(rec("a1"))).toThrowError(TokenStoreError);
    try { s.put(rec("a1")); } catch (e) { expect((e as TokenStoreError).code).toBe("encryption-unavailable"); }
    expect(existsSync(file)).toBe(false);
    expect(readdirSync(d)).toEqual([]);
  });
  it("available() false: get trả undefined, không ném", async () => {
    const d = tmpDir(), file = join(d, "tokens.json");
    const a = createTokenStore({ file, box: fakeBox() }); a.put(rec("a1")); await a.flushed();
    const box = fakeBox(false);
    expect((await open({ file, box })).get("a1")).toBeUndefined();
  });
  it("bền qua lần mở lại và xóa khi remove", async () => {
    const d = tmpDir(), file = join(d, "tokens.json");
    const box = fakeBox();
    const a = createTokenStore({ file, box }); a.put(rec("a1")); await a.flushed();
    const s2 = await open({ file, box });
    expect(s2.ids()).toEqual(["a1"]);
    expect(s2.remove("a1")).toBe(true);
    expect(s2.remove("a1")).toBe(false);
    expect((await open({ file, box })).ids()).toEqual([]);
    expect(readFileSync(file, "utf8")).not.toContain("REFRESH-TOKEN-BBB");
  });
  it("khối mã hỏng của một tài khoản không làm hỏng tài khoản khác", async () => {
    const d = tmpDir(), file = join(d, "tokens.json");
    const box = fakeBox();
    const s = createTokenStore({ file, box });
    s.put(rec("a1")); s.put(rec("a2")); await s.flushed();
    const j = JSON.parse(readFileSync(file, "utf8"));
    j.accounts.a1.enc = "v1:AAAA";
    writeFileSync(file, JSON.stringify(j));
    const s2 = await open({ file, box });
    expect(s2.get("a1")).toBeUndefined();
    expect(s2.get("a2")?.id).toBe("a2");
  });
  it("tệp hỏng hoàn toàn: coi như rỗng", () => {
    const d = tmpDir(), file = join(d, "tokens.json");
    writeFileSync(file, "{not json");
    expect(createTokenStore({ file, box: fakeBox() }).ids()).toEqual([]);
  });
  it("patch cập nhật và ghi lại", async () => {
    const d = tmpDir(), file = join(d, "tokens.json");
    const box = fakeBox();
    const s = createTokenStore({ file, box });
    s.put(rec("a1"));
    s.patch("a1", (r) => ({ ...r, needsAuth: true })); await s.flushed();
    expect((await open({ file, box })).get("a1")?.needsAuth).toBe(true);
  });
  it("chỉ chứa id và provider ở phần rõ", async () => {
    const d = tmpDir(), file = join(d, "tokens.json");
    const a = createTokenStore({ file, box: fakeBox() }); a.put(rec("a1", { provider: "graph" })); await a.flushed();
    const j = JSON.parse(readFileSync(file, "utf8"));
    expect(Object.keys(j.accounts.a1).sort()).toEqual(["enc", "provider"]);
  });
});
