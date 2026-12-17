import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createRecentSource, defaultRecentDir } from "../../src/main/launcher/recent";

describe("createRecentSource", () => {
  const dir = mkdtempSync(join(tmpdir(), "lnc-recent-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  it("đọc thư mục thật: chỉ .lnk, mới nhất trước, bỏ desktop.ini", async () => {
    mkdirSync(join(dir, "sub"));
    for (const [n, t] of [["a.docx.lnk", 1000], ["b.xlsx.lnk", 3000], ["c.pdf.lnk", 2000], ["desktop.ini", 5000], ["note.txt", 4000]] as const) {
      writeFileSync(join(dir, n), "x"); utimesSync(join(dir, n), t, t);
    }
    const r = await createRecentSource({ dir, fs: { readdir, stat } }).list();
    expect(r.map((x) => x.name)).toEqual(["b.xlsx.lnk", "c.pdf.lnk", "a.docx.lnk"]);
  });
  it("bỏ lối tắt ảo của ứng dụng Store (ms-…, tên có = & %)", async () => {
    const fs = { readdir: async () => ["ms-gamingoverlay--startuptips-TitleId=1.lnk", "ms-screensketcheditfilePath=C%3A.lnk", "bao cao.docx.lnk", "a&b.lnk"], stat: async () => ({ mtimeMs: 5 }) };
    expect((await createRecentSource({ dir: "R", fs }).list()).map((x) => x.name)).toEqual(["bao cao.docx.lnk"]);
  });
  it("thư mục không có → rỗng; không ném lỗi", async () => {
    expect(await createRecentSource({ dir: join(dir, "nope"), fs: { readdir, stat } }).list()).toEqual([]);
    expect(await createRecentSource({ dir: "", fs: { readdir, stat } }).list()).toEqual([]);
  });
  it("giới hạn số mục; stat lỗi thì bỏ mục đó", async () => {
    const fs = { readdir: async () => Array.from({ length: 100 }, (_, i) => `f${i}.lnk`), stat: async (p: string) => { if (p.endsWith("f3.lnk")) throw new Error("x"); return { mtimeMs: Number(/f(\d+)\.lnk/.exec(p)![1]) + 1 }; } };
    const r = await createRecentSource({ dir: "R", fs, max: 10 }).list();
    expect(r).toHaveLength(10);
    expect(r[0]!.name).toBe("f99.lnk");
    expect(r.some((x) => x.name === "f3.lnk")).toBe(false);
  });
  it("đường dẫn mặc định theo APPDATA", () => expect(defaultRecentDir({ APPDATA: "C:\\Users\\u\\AppData\\Roaming" } as NodeJS.ProcessEnv)).toBe("C:\\Users\\u\\AppData\\Roaming\\Microsoft\\Windows\\Recent"));
});
