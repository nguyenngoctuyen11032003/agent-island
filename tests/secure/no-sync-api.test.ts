// Cổng: Electron 46 gỡ safeStorage đồng bộ. Mã nguồn (trừ mô-đun seal) KHÔNG được gọi encryptString/decryptString/isEncryptionAvailable
// và KHÔNG được import safeStorage ngoài `secure/electron-seal.ts`.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..", "..", "src");
function walk(d: string, out: string[] = []): string[] {
  for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p, out); else if (/\.(ts|tsx|mjs|cjs|js)$/.test(n)) out.push(p); }
  return out;
}
const strip = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

describe("không dùng safeStorage đồng bộ", () => {
  const files = walk(root).map((f) => ({ f: relative(root, f).replace(/\\/g, "/"), t: strip(readFileSync(f, "utf8")) }));
  it("không có lệnh gọi encryptString( / decryptString( / isEncryptionAvailable", () => {
    const bad = files.filter(({ t }) => /\b(?:encryptString|decryptString|isEncryptionAvailable)\s*\(/.test(t)).map((x) => x.f);
    expect(bad).toEqual([]);
  });
  it("chỉ secure/electron-seal.ts import safeStorage", () => {
    const bad = files.filter(({ f, t }) => f !== "main/secure/electron-seal.ts" && /import[^;]*\bsafeStorage\b[^;]*from\s*["']electron["']|electron["']\)?\.safeStorage|\bsafeStorage\.(?:encrypt|decrypt|is)/.test(t)).map((x) => x.f);
    expect(bad).toEqual([]);
  });
});
