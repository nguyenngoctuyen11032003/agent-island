#!/usr/bin/env node
// Chạy Vitest với thư mục làm việc CHUẨN HÓA chữ ổ đĩa (D:\… viết hoa).
//
// Vì sao: Windows không phân biệt hoa/thường của chữ ổ đĩa, nhưng Vite/Vitest so khóa module theo chuỗi. Khi tiến trình
// được mở từ `d:\…` (thường gặp với terminal của IDE / Git Bash `pwd -W`), cùng một tệp xuất hiện dưới hai khóa (`d:/x` và
// `D:/x`) → module nạp hai lần, `vi.mock` không bắt trúng, lỗi lạ kiểu "React is not defined". Script này luôn đặt cwd về gốc
// repo với chữ ổ đĩa viết hoa rồi gọi vitest, để không ai phải nhớ quy tắc. Chạy được trên Linux/macOS (không đổi gì ở đó).
//
//   node scripts/test-win.mjs                       # = vitest run (toàn bộ)
//   node scripts/test-win.mjs tests/qa/ci            # lọc theo đường dẫn/tên
//   node scripts/test-win.mjs --testTimeout=120000 tests/inbox
//   node scripts/test-win.mjs watch tests/qa         # lệnh con của vitest được giữ nguyên
//   node scripts/test-win.mjs --print-plan [...]     # chỉ in kế hoạch (cwd + lệnh), không chạy
//
// Thoát: mã thoát của vitest (0 đạt / 1 có test đỏ …); 2 = không khởi động được vitest.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Lệnh con của vitest: giữ nguyên nếu đứng đầu; mọi trường hợp khác tự thêm `run` (không vào chế độ watch trong CI). */
export const VITEST_SUBCOMMANDS = ["run", "watch", "dev", "related", "bench", "init", "list", "typecheck"];
const PASSTHROUGH_FIRST = ["--help", "-h", "--version", "-v"];

/** `d:\a\b` → `D:\a\b`; `d:/a/b` → `D:/a/b`. Chỉ đổi trên Windows; đường dẫn UNC/không có chữ ổ đĩa giữ nguyên. */
export function normalizeDriveLetter(p, platform = process.platform) {
  if (platform !== "win32" || typeof p !== "string") return p;
  return p.replace(/^([a-z]):(?=[\\/]|$)/, (_m, d) => `${d.toUpperCase()}:`);
}

/** Thêm `run` khi cần. Tham số còn lại được giữ NGUYÊN THỨ TỰ để vitest nhận đúng. */
export function buildVitestArgs(argv) {
  const first = argv[0];
  if (first === undefined) return ["run"];
  if (VITEST_SUBCOMMANDS.includes(first) || PASSTHROUGH_FIRST.includes(first)) return [...argv];
  return ["run", ...argv];
}

/** Gốc repo = thư mục cha của `scripts/`, đã chuẩn hóa chữ ổ đĩa. */
export function repoRoot(scriptFile, platform = process.platform) {
  return normalizeDriveLetter(resolve(dirname(scriptFile), ".."), platform);
}

/**
 * Kế hoạch chạy (thuần, kiểm thử được): tệp vitest, cwd, đối số.
 * `--print-plan` là cờ của script này, không chuyển cho vitest.
 */
export function plan(argv, { scriptFile = fileURLToPath(import.meta.url), platform = process.platform, execPath = process.execPath } = {}) {
  const printOnly = argv.includes("--print-plan");
  const rest = argv.filter((a) => a !== "--print-plan");
  const cwd = repoRoot(scriptFile, platform);
  const vitestBin = join(cwd, "node_modules", "vitest", "vitest.mjs");
  return { cwd, command: execPath, args: [vitestBin, ...buildVitestArgs(rest)], vitestBin, printOnly };
}

/** Mã thoát từ kết quả `spawnSync`: ưu tiên mã của vitest; bị tín hiệu giết → 1; không chạy được → 2. */
export function exitCodeOf(result) {
  if (result.error) return 2;
  if (typeof result.status === "number") return result.status;
  return 1;
}

export function main(argv, opts = {}) {
  const p = plan(argv, opts);
  if (p.printOnly) {
    console.log(JSON.stringify({ cwd: p.cwd, command: p.command, args: p.args }, null, 2));
    return 0;
  }
  if (!existsSync(p.vitestBin)) {
    console.error(`Không thấy vitest tại ${p.vitestBin}. Chạy "npm ci" trước.`);
    return 2;
  }
  const r = spawnSync(p.command, p.args, { cwd: p.cwd, stdio: "inherit", env: process.env });
  if (r.error) console.error(`Không khởi động được vitest: ${r.error.message}`);
  return exitCodeOf(r);
}

/** So hai đường dẫn tệp, bỏ qua hoa/thường trên Windows (chữ ổ đĩa có thể khác hoa/thường giữa argv[1] và import.meta.url). */
const sameFile = (a, b) => (process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b);
if (process.argv[1] && sameFile(resolve(process.argv[1]), fileURLToPath(import.meta.url))) process.exit(main(process.argv.slice(2)));
