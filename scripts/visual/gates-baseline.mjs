#!/usr/bin/env node
// Cập nhật đường cơ sở của cổng tĩnh (tests/design-gates/baseline-*.json).
//   node scripts/visual/gates-baseline.mjs            # chỉ GIẢM: lấy min(cũ, mới) từng file, xóa file đã sạch; từ chối nếu có tăng
//   node scripts/visual/gates-baseline.mjs --force    # ghi lại đúng số hiện tại (dùng khi di chuyển/đổi tên file; xem kỹ git diff)
//   node scripts/visual/gates-baseline.mjs --check    # chỉ in tổng, không ghi
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ratchetViolations, scanColors, scanSymbols, totalOf } from "./gates-lib.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const force = process.argv.includes("--force");
const checkOnly = process.argv.includes("--check");

const JOBS = [
  { file: "tests/design-gates/baseline-colors.json", note: "Số màu viết cứng (#hex, rgb(, rgba(, hsl() mỗi file trong src/renderer (.css, .tsx), trừ design/tokens.css. Chỉ được GIẢM.", scan: scanColors },
  { file: "tests/design-gates/baseline-symbols.json", note: "Ký tự đặc biệt (mũi tên, kỹ thuật, hình học, dingbats) còn dùng trong src/renderer, mỗi file mỗi ký tự. Chỉ được GIẢM; emoji thật phải bằng 0 (không có đường cơ sở).", scan: scanSymbols },
];

let failed = false;
for (const job of JOBS) {
  const path = join(root, job.file);
  const cur = job.scan(root);
  const old = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")).files ?? {} : null;
  let next = cur;
  if (old && !force) {
    const up = ratchetViolations(cur, old);
    if (up.length) {
      failed = true;
      console.error(`${job.file}: có file TĂNG so với đường cơ sở (sửa mã, không nới đường cơ sở):`);
      for (const u of up) console.error(`  ${u.file}${u.ch ? ` "${u.ch}"` : ""}: ${u.base} -> ${u.cur}`);
      continue;
    }
    next = cur; // không tăng ở đâu cả nên số hiện tại đã <= cũ
  }
  console.log(`${job.file}: ${Object.keys(next).length} file, tổng ${totalOf(next)}${old ? ` (trước: ${totalOf(old)})` : ""}`);
  if (!checkOnly) writeFileSync(path, JSON.stringify({ _note: job.note, files: next }, null, 2) + "\n");
}
process.exit(failed ? 1 : 0);
