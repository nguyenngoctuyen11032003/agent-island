#!/usr/bin/env node
// `npm run perf`: chạy app trên hồ sơ sạch, lấy mẫu số đo trong app, in bảng so với ngân sách (Prompt mục 3.3).
//   node scripts/perf-run.mjs [--secs 60] [--warm 20] [--out perf-result.json] [--enforce]
// Không đụng dữ liệu thật: dùng AGENT_ISLAND_HOME và --user-data-dir tạm. Cần đã build (npm run build).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const secs = Number(arg("secs", "60")), warm = Number(arg("warm", "20"));
const outFile = resolve(arg("out", join(root, "perf-result.json")));
const enforce = process.argv.includes("--enforce");

const electron = join(root, "node_modules", "electron", "dist", process.platform === "win32" ? "electron.exe" : "electron");
if (!existsSync(electron)) { console.error("Không thấy electron (chạy npm install)."); process.exit(2); }
if (!existsSync(join(root, "dist", "main", "main", "index.js"))) { console.error("Chưa build (chạy npm run build)."); process.exit(2); }

const tmp = mkdtempSync(join(tmpdir(), "agent-island-perf-"));
const env = { ...process.env, AGENT_ISLAND_HOME: join(tmp, "data"), AGENT_ISLAND_PERF_OUT: outFile, AGENT_ISLAND_PERF_SECS: String(secs), AGENT_ISLAND_PERF_WARM: String(warm), CLAUDE_CONFIG_DIR: join(tmp, "claude"), CODEX_HOME: join(tmp, "codex") };
delete env.AGENT_ISLAND_DEV;
// Bỏ qua hướng dẫn làm quen (nó mở thêm một cửa sổ Cài đặt và làm lệch số đo); mọi thứ khác là mặc định.
mkdirSync(env.AGENT_ISLAND_HOME, { recursive: true });
writeFileSync(join(env.AGENT_ISLAND_HOME, "config.json"), JSON.stringify({ onboarded: true }));
console.log(`Đo ${warm}s khởi động + ${secs}s lấy mẫu trên hồ sơ sạch (${tmp}) …`);
const r = spawnSync(electron, [".", `--user-data-dir=${join(tmp, "userdata")}`], { cwd: root, env, stdio: "inherit", timeout: (warm + secs + 90) * 1000 });
rmSync(tmp, { recursive: true, force: true });
if (!existsSync(outFile)) { console.error(`Không có báo cáo (thoát mã ${r.status}${r.error ? `, ${r.error.message}` : ""}).`); process.exit(2); }

const rep = JSON.parse(readFileSync(outFile, "utf8"));
const s = rep.summary;
const f = (v, d = 1) => (v === null ? "không có" : Number(v).toFixed(d));
console.log(`\nKết quả (${rep.when}, Electron ${rep.electron}, ${rep.platform}/${rep.arch}) — cơ sở bộ nhớ: ${s.memoryBasis}`);
console.log(`  RAM          ${f(s.privateMB.mean)} MB (đỉnh ${f(s.privateMB.max)})   ngân sách ≤ 150`);
console.log(`  CPU          ${f(s.cpuPercentMean, 2)} % một lõi              ngân sách ≤ 0,3`);
console.log(`  Đánh thức    ${f(s.idleWakeupsPerSecMean, 2)} /s                    ngân sách ≤ 2`);
console.log(`  Tiến trình   ${s.processCount} (chỉ Electron)             ngân sách ≤ 4`);
for (const [t, e] of Object.entries(s.byType)) console.log(`    ${t.padEnd(10)} x${e.count}  ${f(e.privateMB)} MB`);
console.log(`\n${rep.note}`);
if (rep.violations.length) {
  console.log("\nVƯỢT NGÂN SÁCH: " + rep.violations.map((v) => `${v.metric}=${f(v.value, 2)} > ${v.limit}`).join("; "));
  if (enforce) process.exit(1);
}
