#!/usr/bin/env node
// `npm run e2e`: chạy TOÀN BỘ kịch bản E2E cô lập (scripts/e2e/scenarios/*.mjs), mỗi kịch bản một tiến trình Node riêng và một app Electron
// riêng (thư mục tạm, cổng ngẫu nhiên, CDP riêng; không đụng dữ liệu thật/registry). Cần đã build: `npm run build`.
//
//   node scripts/e2e/run.mjs                       chạy tất cả
//   node scripts/e2e/run.mjs --only s1,s6          chỉ các kịch bản có tên chứa chuỗi
//   node scripts/e2e/run.mjs --list                liệt kê
//   node scripts/e2e/run.mjs --out <thư mục>       lưu ảnh chụp + e2e-report.json (mặc định: thư mục tạm, xóa khi xong)
//   node scripts/e2e/run.mjs --timeout 300         hạn mỗi kịch bản (giây)
// Mã thoát: 0 = mọi kịch bản đạt (kịch bản bỏ qua có chủ đích được liệt kê, không tính là hỏng); 1 = có ca hỏng; 2 = lỗi hạ tầng.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const flag = (k) => argv.includes(`--${k}`);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : d; };

const all = readdirSync(join(here, "scenarios")).filter((f) => f.endsWith(".mjs")).sort();
const only = opt("only", "").split(",").map((s) => s.trim()).filter(Boolean);
const chosen = all.filter((f) => !only.length || only.some((o) => f.includes(o)));
if (flag("list")) { for (const f of all) console.log(f); process.exit(0); }
if (!chosen.length) { console.error("Không có kịch bản nào khớp --only."); process.exit(2); }

const limitS = Number(opt("timeout", "300"));
const keepOut = !!opt("out", "");
const OUT = resolve(opt("out", mkdtempSync(join(tmpdir(), "ai-e2e-run-"))));
mkdirSync(OUT, { recursive: true });

const runOne = (file) => new Promise((res) => {
  const rf = join(OUT, file.replace(/\.mjs$/, ".result.json"));
  const logf = join(OUT, file.replace(/\.mjs$/, ".log"));
  const t0 = Date.now();
  const child = spawn(process.execPath, [join(here, "scenarios", file)], { env: { ...process.env, E2E_RESULT: rf, E2E_OUT: OUT, E2E_TIMEOUT_MS: String(limitS * 1000) }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  let text = "";
  const pipe = (d) => { text += d; process.stdout.write(String(d).split("\n").map((l) => (l ? `[${file.slice(0, 2)}] ${l}` : l)).join("\n")); };
  child.stdout.on("data", pipe); child.stderr.on("data", pipe);
  // Chó canh trong kịch bản (limitS) tự đóng app êm; đây chỉ là lưới cuối: kill đúng cây PID của kịch bản này.
  const hard = setTimeout(() => { text += "\n[run] quá hạn cứng, kill cây tiến trình của kịch bản\n"; if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" }); else child.kill("SIGKILL"); }, (limitS + 90) * 1000);
  child.on("exit", (code) => {
    clearTimeout(hard);
    writeFileSync(logf, text);
    let r = null; try { r = JSON.parse(readFileSync(rf, "utf8")); } catch { /* không có kết quả */ }
    res({ file, code, ms: Date.now() - t0, result: r });
  });
});

console.log(`Chạy ${chosen.length} kịch bản E2E (hạn ${limitS}s/kịch bản). Ảnh/nhật ký: ${OUT}\n`);
const runs = [];
for (const f of chosen) runs.push(await runOne(f));

console.log("\n==== TỔNG KẾT E2E ====");
let bad = 0, infra = 0, skipped = 0, checks = 0, passed = 0;
for (const r of runs) {
  const real = (r.result?.results ?? []).filter((x) => !x.info);
  const p = real.filter((x) => x.ok).length;
  checks += real.length; passed += p;
  const tag = r.code === 0 ? "ĐẠT   " : r.code === 3 ? "BỎ QUA" : r.code === 2 ? "HẠ TẦNG" : "HỎNG  ";
  if (r.code === 1 || (r.code !== 0 && r.code !== 2 && r.code !== 3)) bad++;
  if (r.code === 2) infra++;
  if (r.code === 3) skipped++;
  console.log(`${tag} ${r.file.padEnd(28)} ${String(p).padStart(3)}/${String(real.length).padEnd(3)} ${(r.ms / 1000).toFixed(1)}s${r.code === 3 ? "  — " + r.result?.skipped : ""}`);
  for (const x of real.filter((x) => !x.ok)) console.log(`        ✗ ${x.name}${x.detail ? " — " + x.detail.slice(0, 200) : ""}`);
}
console.log(`\n${passed}/${checks} kiểm tra đạt; kịch bản: ${runs.length - bad - infra - skipped} đạt, ${bad} hỏng, ${infra} lỗi hạ tầng, ${skipped} bỏ qua.`);
writeFileSync(join(OUT, "e2e-report.json"), JSON.stringify({ when: new Date().toISOString(), runs: runs.map((r) => ({ file: r.file, code: r.code, ms: r.ms, result: r.result })) }, null, 1));
if (!keepOut) { try { rmSync(OUT, { recursive: true, force: true, maxRetries: 5 }); } catch { /* bỏ qua */ } } else console.log("Báo cáo: " + join(OUT, "e2e-report.json"));
process.exit(infra ? 2 : bad ? 1 : 0);
