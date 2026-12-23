import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error script .mjs không có khai báo kiểu
import { bundleMain, ENTRY, BUNDLE, EXTERNALS } from "../../scripts/bundle-main.mjs";
// @ts-expect-error script .mjs không có khai báo kiểu
import { runtimeExternals, yamlTopList } from "../../scripts/release-check.mjs";

// Bản đóng gói nạp MỘT tệp tiến trình chính thay vì ~480 tệp rời trong asar. Bản gộp phải chạy y hệt bản rời: đường dẫn, thứ tự nạp, nạp lười, nhập vòng.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const yml = readFileSync(join(ROOT, "electron-builder.yml"), "utf8");
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
function app(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "ai-gop-")); dirs.push(root);
  const all: Record<string, string> = { "app/compile-cache.js": `"use strict"; (globalThis.log ??= []).push("cache");`, "app/startup-marks.js": `"use strict"; globalThis.log.push("marks"); exports.n = 1;`, ...files };
  for (const [f, s] of Object.entries(all)) { const p = join(root, "dist", "main", "main", f); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, s); }
  return root;
}
const run = (root: string, file: string) => JSON.parse(execFileSync(process.execPath, ["-e", `require(${JSON.stringify(join(root, "dist", "main", "main", file))}); console.log(JSON.stringify(globalThis.log))`], { encoding: "utf8" }));

describe("gộp tiến trình chính", () => {
  it("chạy y hệt bản rời: __dirname của từng tệp, nạp lười, nhập vòng, tên hàm; bộ đệm biên dịch bật trước tiên và chỉ một lần", async () => {
    const root = app({
      "index.js": `"use strict"; require("./app/compile-cache"); require("./app/startup-marks"); const s = require("./sau/tep"); const L = globalThis.log;
        L.push(__dirname, s.dir, s.noi()); L.push("truoc"); L.push(s.luoi()); L.push(require("../core/c").ten);`,
      "sau/tep.js": `"use strict"; exports.dir = __dirname; const v = require("./vong"); exports.noi = function tenHam(d = __dirname) { return tenHam.name + d + v.lay(); }; exports.luoi = () => require("./luoi").x;`,
      "sau/vong.js": `"use strict"; const t = require("./tep"); exports.lay = () => typeof t.noi;`,
      "sau/luoi.js": `"use strict"; globalThis.log.push("luoi-nap"); exports.x = "luoi";`,
      "../core/c.js": `"use strict"; exports.ten = "Tiếng Việt";`,
    });
    const split = run(root, "index.js");
    const r = await bundleMain(root);
    expect(r.modules).toBe(5);
    expect(run(root, ENTRY)).toEqual(split);
    expect(split[0]).toBe("cache");
    expect(split.filter((x: string) => x === "cache")).toHaveLength(1);
    expect(split.at(-1)).toBe("Tiếng Việt");
  });
  it("tệp dùng __filename bị chặn ngay lúc đóng gói thay vì chạy sai trên máy người dùng", async () => {
    await expect(bundleMain(app({ "index.js": `console.log(__filename);` }))).rejects.toThrow(/__filename/);
  });
});

describe("cấu hình đóng gói khớp bản gộp", () => {
  const files: string[] = yamlTopList(yml, "files");
  const off = files.indexOf("!dist/main/**");
  it("điểm vào, bundle và bước gộp có đủ; mọi tệp rời khai báo SAU dòng loại dist/main", () => {
    expect(yml).toContain(`main: dist/main/main/${ENTRY}`);
    expect(yml).toMatch(/^beforePack: scripts\/before-pack\.cjs$/m);
    expect(off).toBeGreaterThan(-1);
    for (const f of [ENTRY, BUNDLE, "preload.js", "app/compile-cache.js", "app/startup-marks.js"]) expect(files.indexOf(`dist/main/main/${f}`), f).toBeGreaterThan(off);
  });
  it("mọi tệp .js nạp bằng đường dẫn (preload, máy chủ MCP…) đều nằm trong gói", () => {
    const walk = (d: string): string[] => readdirSync(join(ROOT, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : /\.ts$/.test(e.name) ? [`${d}/${e.name}`] : []));
    const found = new Set<string>();
    for (const f of walk("src/main")) for (const m of readFileSync(join(ROOT, f), "utf8").matchAll(/(?:join|resolve)\((?:__dirname|dir), ((?:"[^"]+"(?:, )?)+)\)/g)) {
      const rel = posix.join(posix.dirname(f).replace(/^src\//, "dist/main/"), ...[...m[1]!.matchAll(/"([^"]+)"/g)].map((x) => x[1]!));
      if (rel.startsWith("dist/main/") && rel.endsWith(".js")) found.add(rel);
    }
    expect([...found].sort()).toEqual(["dist/main/main/preload.js", "dist/main/mcp/cu-server/index.js"]);
    for (const f of found) expect(files.indexOf(f), f).toBeGreaterThan(off);
  });
  it("gói ngoài của bản gộp đúng bằng gói thật sự được nạp lúc chạy", () => {
    expect([...EXTERNALS].sort()).toEqual([...new Set(["electron", ...runtimeExternals(ROOT)])].sort());
  });
});
