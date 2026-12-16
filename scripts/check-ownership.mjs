#!/usr/bin/env node
// Kiểm tra nhánh của một agent chỉ đụng file nó sở hữu (OWNERSHIP.md).
//   node scripts/check-ownership.mjs <agent> [nhánh=HEAD] [--base main]
// Thoát 0 = đạt; 1 = có file ngoài phạm vi; 2 = sai tham số / lỗi git.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkChanges, findAgent, parseOwnership } from "./ownership-lib.mjs";

const rawArgs = process.argv.slice(2);
// --skip-unknown: nhánh feat/* không thuộc agent A–H nào (việc sau giai đoạn A–H) → bỏ qua, không báo lỗi.
const skipUnknown = rawArgs.includes("--skip-unknown");
const args = rawArgs.filter((a) => a !== "--skip-unknown");
const baseIdx = args.indexOf("--base");
const base = baseIdx >= 0 ? args[baseIdx + 1] : "main";
const USAGE = "Cách dùng: node scripts/check-ownership.mjs <agent> [nhánh=HEAD] [--base main] [--skip-unknown]";
if (baseIdx >= 0 && (!base || base.startsWith("--"))) { console.error(`Thiếu giá trị cho --base.\n${USAGE}`); process.exit(2); }
const pos = baseIdx >= 0 ? args.filter((_, i) => i !== baseIdx && i !== baseIdx + 1) : args;
const [agentName, branch = "HEAD"] = pos;

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const agents = parseOwnership(readFileSync(join(root, "OWNERSHIP.md"), "utf8"));
const agent = findAgent(agents, agentName);
if (!agent && skipUnknown) {
  console.log(`Bỏ qua kiểm tra ownership: "${agentName ?? ""}" không phải agent A–H trong OWNERSHIP.md.`);
  process.exit(0);
}
if (!agent) {
  console.error(`Không biết agent "${agentName ?? ""}". Dùng một trong: ${agents.map((a) => `${a.letter}/${a.slug}`).join(", ")}\n${USAGE}`);
  process.exit(2);
}

const git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8" });
let out;
try {
  // Ba chấm: chỉ các thay đổi của nhánh kể từ điểm tách khỏi base. --no-renames: đổi tên = xóa + thêm, cả hai đều phải hợp lệ.
  // core.quotePath=false: đường dẫn có ký tự Unicode (tiếng Việt) giữ nguyên, không bị git đặt trong ngoặc kép + escape.
  out = git("-c", "core.quotePath=false", "diff", "--name-status", "--no-renames", `${base}...${branch}`);
} catch (e) {
  console.error(`git diff ${base}...${branch} lỗi: ${e.message}`);
  process.exit(2);
}
const changes = out.split(/\r?\n/).filter(Boolean).map((l) => { const [status, ...p] = l.split("\t"); return { status: status[0], path: p.join("\t") }; });

const r = checkChanges(agent, changes);
console.log(`Agent ${agent.letter} · ${agent.slug} — ${base}...${branch}: ${changes.length} file thay đổi.`);
if (branch === "HEAD") {
  const dirty = git("status", "--porcelain").split(/\r?\n/).filter(Boolean);
  if (dirty.length) console.warn(`⚠ Có ${dirty.length} thay đổi chưa commit: không được kiểm tra (commit rồi chạy lại).`);
}
if (r.ok) { console.log("✓ Đạt: mọi file đều thuộc phạm vi sở hữu."); process.exit(0); }
console.error(`✗ ${r.violations.length} file ngoài phạm vi:`);
for (const v of r.violations) console.error(`  ${v.status} ${v.path} — ${v.reason}`);
console.error("→ Hoàn tác các file trên; thay đổi file chung thì ghi vào mục YÊU CẦU CHO NGƯỜI TÍCH HỢP trong NOTES/<slug>.md.");
process.exit(1);
