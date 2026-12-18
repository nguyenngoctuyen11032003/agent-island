import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTokenStore, type AccountRecord } from "../../../src/main/calendar/tokens";
import { recentRecoveries, resetRecoveries } from "../../../src/main/safe-fs";
import { fakeBox } from "../../calendar-providers/helpers";

let dir = "";
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-qa-cal-")); resetRecoveries(); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); resetRecoveries(); });
// Token giả sinh lúc chạy (không gõ chuỗi giống khóa thật vào mã nguồn).
const fakeSecret = () => `tk-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
const rec = (id: string, secretText: string): AccountRecord => ({
  id, provider: "google", label: "x", secret: { kind: "oauth", accessToken: secretText, refreshToken: secretText + "r", expiresAt: 1, scope: "s" }, calendars: [], createdAt: 1,
} as unknown as AccountRecord);

describe("kho token lịch + safe-fs", () => {
  it("cắt cụt ở nhiều vị trí → nạp lại tài khoản từ .bak; .bak/file không chứa token rõ", async () => {
    const file = join(dir, "tokens.json"), box = fakeBox();
    const t1 = fakeSecret(), t2 = fakeSecret();
    const s = createTokenStore({ file, box });
    s.put(rec("a1", t1)); s.put(rec("a2", t2)); await s.flushed();
    for (const f of [file, `${file}.bak`]) { const raw = readFileSync(f, "utf8"); expect(raw).not.toContain(t1); expect(raw).not.toContain(t2); }
    const full = readFileSync(file), bak = readFileSync(`${file}.bak`);
    for (let k = 0; k < full.length; k += 13) {
      writeFileSync(file, full.subarray(0, k)); writeFileSync(`${file}.bak`, bak); resetRecoveries();
      const again = createTokenStore({ file, box }); await again.ready();
      expect(again.ids(), `cắt ${k}`).toEqual(["a1"]);
      expect(again.get("a1")?.secret).toMatchObject({ accessToken: t1 });
      expect(recentRecoveries()[0]).toMatchObject({ label: "calendar-tokens", kind: "restored" });
    }
  });
  it("remove xóa luôn .bak (token đã xóa không nằm lại ở bản sao lưu)", async () => {
    const file = join(dir, "tokens.json"), box = fakeBox();
    const s = createTokenStore({ file, box });
    s.put(rec("a1", fakeSecret())); s.put(rec("a2", fakeSecret())); await s.flushed();
    expect(existsSync(`${file}.bak`)).toBe(true);
    expect(s.remove("a1")).toBe(true);
    expect(existsSync(`${file}.bak`)).toBe(false);
    expect((await (async () => { const x = createTokenStore({ file, box }); await x.ready(); return x; })()).ids()).toEqual(["a2"]);
  });
  it("ghi lỗi → flushed() báo false (trước đây put ném write-failed); tệp hỏng không .bak → trống + báo lost", async () => {
    const file = join(dir, "tokens.json");
    writeFileSync(file, "{ hỏng");
    expect(createTokenStore({ file, box: fakeBox() }).ids()).toEqual([]);
    expect(recentRecoveries()[0]).toMatchObject({ kind: "lost" });
    const bad = createTokenStore({ file: join(dir, "x.json", "sub", "tokens.json"), box: fakeBox() });
    writeFileSync(join(dir, "x.json"), "file chặn thư mục");
    bad.put(rec("a1", fakeSecret()));
    expect(await bad.flushed()).toBe(false);
  });
});
