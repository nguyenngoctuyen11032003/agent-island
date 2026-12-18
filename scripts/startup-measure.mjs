#!/usr/bin/env node
// Đo thời gian khởi động: từ lúc tiến trình bắt đầu tới khi island hiện + nạp xong. Hồ sơ tạm, không đụng dữ liệu thật.
//   node scripts/startup-measure.mjs [--runs 5] [--login]    (--login: thêm cờ --autostart như khi Windows đăng nhập)
// Cần đã build (npm run build:main && npm run build:renderer). Mốc ghi bởi src/main/app/startup-marks.ts.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const runs = Number(arg("runs", "5"));
const login = process.argv.includes("--login");
// --warm: dùng lại cùng một hồ sơ giữa các lần (lần đầu là lần mồi, không tính) = máy đã chạy app trước đó (cache biên dịch đã có).
const warm = process.argv.includes("--warm");
const shared = warm ? mkdtempSync(join(tmpdir(), "agent-island-start-")) : null;
const electron = join(root, "node_modules", "electron", "dist", process.platform === "win32" ? "electron.exe" : "electron");
if (!existsSync(join(root, "dist", "main", "main", "index.js"))) { console.error("Chưa build."); process.exit(2); }

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const results = [];
for (let i = warm ? -1 : 0; i < runs; i++) {
  const tmp = shared ?? mkdtempSync(join(tmpdir(), "agent-island-start-"));
  const out = join(tmp, "marks.json");
  const data = join(tmp, "data");
  mkdirSync(data, { recursive: true });
  if (!existsSync(join(data, "config.json"))) writeFileSync(join(data, "config.json"), JSON.stringify({ onboarded: true, port: 47700 + Math.floor(Math.random() * 200) }));
  const env = { ...process.env, AGENT_ISLAND_HOME: data, AGENT_ISLAND_STARTUP_OUT: out, CLAUDE_CONFIG_DIR: join(tmp, "claude"), CODEX_HOME: join(tmp, "codex") };
  delete env.AGENT_ISLAND_DEV;
  const args = [".", `--user-data-dir=${join(tmp, "userdata")}`, ...(login ? ["--autostart"] : [])];
  const child = spawn(electron, args, { cwd: root, env, stdio: "ignore" });
  const t0 = Date.now();
  let marks = {};
  while (Date.now() - t0 < 25000) {
    await new Promise((r) => setTimeout(r, 250));
    try { marks = JSON.parse(readFileSync(out, "utf8")); } catch { continue; }
    if (marks["island-loaded"] !== undefined && marks["boot-done"] !== undefined) break;
  }
  await new Promise((r) => setTimeout(r, 1500));
  try { marks = JSON.parse(readFileSync(out, "utf8")); } catch { /* giữ mốc cũ */ }
  const exited = new Promise((r) => child.once("exit", r));
  spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  await Promise.race([exited, new Promise((r) => setTimeout(r, 6000))]);
  await new Promise((r) => setTimeout(r, 1500));
  if (!shared) try { rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* thư mục tạm, hệ điều hành dọn sau */ }
  if (i < 0) continue;
  results.push(marks);
  console.log(`lần ${i + 1}:`, JSON.stringify(marks));
}
const keys = [...new Set(results.flatMap((m) => Object.keys(m)))];
console.log(`\nTrung vị ${runs} lần (ms kể từ lúc tiến trình bắt đầu)${login ? " [--autostart]" : ""}:`);
for (const k of keys) { const v = results.map((m) => m[k]).filter((x) => x !== undefined); console.log(`  ${k.padEnd(16)} ${median(v)}   (min ${Math.min(...v)}, max ${Math.max(...v)})`); }

if (shared) try { rmSync(shared, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* bỏ qua */ }
