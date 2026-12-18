// Thử nghiệm THẬT: Electron + safeStorage (DPAPI) thật, dữ liệu GIẢ, thư mục tạm cô lập.
// Chạy (từ gốc repo, sau `npx tsc -p tsconfig.main.json`):  node tests/secure/real/run.mjs
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";

const root = resolve(import.meta.dirname, "..", "..", "..");
const electron = createRequire(import.meta.url)(join(root, "node_modules", "electron"));
const work = mkdtempSync(join(tmpdir(), "sec-real-run-"));
const out = join(work, "out.json");
const env = { ...process.env, AGENT_ISLAND_HOME: work, SEC_DIST: join(root, "dist", "main"), SEC_OUT: out };
delete env.ELECTRON_RUN_AS_NODE;
if (!existsSync(join(root, "dist", "main", "main", "secure", "vault.js"))) { console.error("Chưa build main: chạy `npx tsc -p tsconfig.main.json` trước."); process.exit(2); }
const p = spawn(electron, [join(import.meta.dirname, "harness-main.cjs"), `--user-data-dir=${join(work, "ud")}`], { env, stdio: "inherit", windowsHide: true });
const to = setTimeout(() => { console.error("QUÁ HẠN"); p.kill(); }, 120_000);
p.on("exit", (code) => {
  clearTimeout(to);
  const res = existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : [];
  console.log(`\n${res.filter((r) => r.ok).length}/${res.length} bước đạt (mã thoát ${code})`);
  rmSync(work, { recursive: true, force: true });
  process.exit(code === 0 && res.length > 0 ? 0 : 1);
});
