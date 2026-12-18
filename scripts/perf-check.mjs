#!/usr/bin/env node
// `npm run perf:check`: so số đo hiệu năng (perf-result.json do `npm run perf` sinh) với đường cơ sở đã commit (scripts/perf-baseline.json);
// thoát mã 1 nếu có chỉ số xấu đi > 10% (kèm sàn nhiễu tuyệt đối, xem scripts/e2e/lib/perf-compare.mjs). M11, Prompt 15.1 "Hiệu năng".
//
//   node scripts/perf-check.mjs                    đọc perf-result.json có sẵn và so
//   node scripts/perf-check.mjs --run              chạy scripts/perf-run.mjs (cần đã build) rồi so
//   node scripts/perf-check.mjs --update-baseline  ghi đường cơ sở từ kết quả (MỘT lần đo thật, ghi cả máy đo)
// Tùy chọn: --runs <N: với --run, đo N lần và so TRUNG VỊ — nên dùng ≥3 trên máy dùng chung vì một lần đo dao động >10%>  --result <tệp>  --baseline <tệp>  --limit <phần trăm, mặc định 10>  --secs <giây lấy mẫu>  --warm <giây khởi động>  --strict-machine
// Mã thoát: 0 đạt; 1 có chỉ số xấu đi; 2 thiếu dữ liệu/lỗi hạ tầng.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { LIMIT_PCT, compare, machineInfo, makeBaseline, medianResult } from "./e2e/lib/perf-compare.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const flag = (k) => argv.includes(`--${k}`);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : d; };
const resultFile = resolve(opt("result", join(root, "perf-result.json")));
const baselineFile = resolve(opt("baseline", join(root, "scripts", "perf-baseline.json")));
const limit = Number(opt("limit", String(LIMIT_PCT)));

if (flag("run")) {
  const runs = Math.max(1, Math.round(Number(opt("runs", "1"))) || 1);
  const each = [];
  for (let i = 0; i < runs; i++) {
    const out = runs === 1 ? resultFile : join(os.tmpdir(), `ai-perf-run${i + 1}-${process.pid}.json`);
    const args = [join(root, "scripts", "perf-run.mjs"), "--out", out];
    if (opt("secs")) args.push("--secs", opt("secs"));
    if (opt("warm")) args.push("--warm", opt("warm"));
    console.log(`Chạy scripts/perf-run.mjs${runs > 1 ? ` (lần ${i + 1}/${runs})` : ""} …`);
    const r = spawnSync(process.execPath, args, { stdio: "inherit", cwd: root });
    if (r.status !== 0 && !existsSync(out)) { console.error("perf-run thất bại."); process.exit(2); }
    if (runs > 1) { each.push(JSON.parse(readFileSync(out, "utf8"))); try { unlinkSync(out); } catch { /* đã xóa */ } }
  }
  if (runs > 1) {
    const sm = each.map((r) => `${r.summary.privateMB.mean.toFixed(0)} MB/${r.summary.cpuPercentMean.toFixed(2)}%`).join(", ");
    console.log(`\n${runs} lần đo (RAM TB/CPU): ${sm} → so TRUNG VỊ`);
    writeFileSync(resultFile, JSON.stringify(medianResult(each), null, 2));
  }
}
if (!existsSync(resultFile)) { console.error(`Không có ${resultFile}: chạy \`npm run perf\` hoặc dùng --run.`); process.exit(2); }
const result = JSON.parse(readFileSync(resultFile, "utf8"));
result.machine = machineInfo(os);

if (flag("update-baseline")) {
  let commit = "";
  try { commit = spawnSync("git", ["rev-parse", "--short", "HEAD"], { cwd: root, encoding: "utf8" }).stdout.trim(); } catch { /* không có git */ }
  const b = makeBaseline(result, result.machine, commit ? { commit } : {});
  writeFileSync(baselineFile, JSON.stringify(b, null, 2) + "\n");
  console.log(`Đã ghi đường cơ sở ${baselineFile}\n  máy: ${b.machine.cpu}, ${b.machine.logicalCores} lõi, ${b.machine.ramGB} GB, ${b.machine.os}\n  RAM riêng ${b.measured.privateMB.mean.toFixed(1)} MB, CPU ${b.measured.cpuPercentMean.toFixed(2)} %, tiến trình ${b.measured.processCount}`);
  process.exit(0);
}
if (!existsSync(baselineFile)) { console.error(`Chưa có đường cơ sở ${baselineFile}: chạy với --update-baseline sau một lần đo thật.`); process.exit(2); }
const baseline = JSON.parse(readFileSync(baselineFile, "utf8"));

const cmp = compare(result, baseline, { limitPct: limit });
const f = (v, dp) => (v == null ? "—" : Number(v).toFixed(dp));
console.log(`So với đường cơ sở ${baseline.when?.slice(0, 10) ?? "?"} (${baseline.machine?.cpu ?? "máy không rõ"}), ngưỡng xấu đi > ${limit}% (và vượt sàn nhiễu):\n`);
console.log("Chỉ số".padEnd(32) + "cơ sở".padStart(10) + "hiện tại".padStart(10) + "chênh".padStart(10) + "%".padStart(9) + "  kết luận");
for (const r of cmp.rows) console.log(r.label.padEnd(32) + f(r.base, r.dp).padStart(10) + f(r.cur, r.dp).padStart(10) + f(r.delta, r.dp).padStart(10) + (r.pct == null ? "—" : Number.isFinite(r.pct) ? r.pct.toFixed(1) : "∞").padStart(9) + "  " + ({ ok: "đạt", better: "tốt hơn", noise: `đạt (dưới sàn nhiễu ${r.floor})`, worse: "XẤU ĐI", "n/a": "không so được" })[r.verdict]);
if (!cmp.machineMatch) {
  console.log(`\n⚠️ Máy đo hiện tại (${result.machine.cpu}, ${result.machine.logicalCores} lõi, ${result.machine.ramGB} GB) khác máy của đường cơ sở (${baseline.machine?.cpu}, ${baseline.machine?.logicalCores} lõi, ${baseline.machine?.ramGB} GB): số đo có thể lệch vì phần cứng chứ không phải vì mã (CI nên chạy bước này ở chế độ không chặn).`);
  if (flag("strict-machine")) { console.log("--strict-machine: coi là lỗi hạ tầng."); process.exit(2); }
}
if (result.violations?.length) console.log("\nNgân sách mục 3.3 còn vượt (thông tin, không phải hồi quy): " + result.violations.map((v) => `${v.metric}=${Number(v.value).toFixed(2)} > ${v.limit}`).join("; "));
if (cmp.worse.length) { console.log(`\nKẾT LUẬN: HỒI QUY — ${cmp.worse.map((r) => r.label).join("; ")}`); process.exit(1); }
console.log("\nKẾT LUẬN: ĐẠT — không chỉ số nào xấu đi > " + limit + "%.");
