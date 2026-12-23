import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

function walk(d: string, out: string[] = []): string[] {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(n)) out.push(p);
  }
  return out;
}

describe("preload: kênh invoke thô là danh sách đóng", () => {
  const src = readFileSync("src/main/preload.ts", "utf8");
  const allowed = new Set([...(/RAW_INVOKE[^=]*=\s*new Set\(\[([^\]]*)\]/.exec(src)?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1]));

  it("có danh sách và chặn kênh lạ", () => {
    expect(allowed.size).toBeGreaterThan(30);
    expect(src).toContain("Kênh không được phép");
  });

  it("mọi kênh thô renderer dùng đều nằm trong danh sách", () => {
    const missing = new Set<string>();
    for (const f of walk("src/renderer")) {
      const t = readFileSync(f, "utf8");
      // Kiểu trả về có thể lồng ngoặc nhọn (Array<{…}>) và tên kênh có thể có chữ hoa (perm:decideBatch): mẫu cũ bỏ sót cả hai nên ba kênh thật từng bị chặn.
      for (const m of t.matchAll(/\binvoke(?:<[^\n]*?>)?\(\s*["'`]([a-z]+:[a-zA-Z:-]+)["'`]/g)) if (!allowed.has(m[1])) missing.add(`${m[1]} (${f})`);
    }
    expect([...missing]).toEqual([]);
  });

  it("kênh nhạy cảm vẫn nằm trong danh sách có chủ đích", () => {
    for (const c of ["perm:decide", "agent:launch", "app:quit", "open:link"]) expect(allowed.has(c)).toBe(true);
  });
});
