#!/usr/bin/env node
// Cổng "mỗi module lõi có test": thay cho độ phủ dòng ≥ 90% của Prompt 15.5 cho tới khi người dùng duyệt @vitest/coverage-v8.
// KHÔNG phải độ phủ dòng: chỉ kiểm mỗi `src/core/*.ts` có ≥ 1 tệp test NHẬP (import/require/vi.mock/import()) nó. Mọi chỗ lệch với
// Prompt ghi ở docs/qa-matrix.md. Không phụ thuộc npm; chỉ dùng git khi có `--diff`.
//
//   node scripts/core-test-gate.mjs                      # in báo cáo + kiểm "bảng chốt" (đỏ nếu có module MỚI chưa test)
//   node scripts/core-test-gate.mjs --diff origin/main   # thêm: PR sửa src/core/** mà không thêm/sửa tệp nào dưới tests/ thì đỏ
//   node scripts/core-test-gate.mjs --json               # báo cáo dạng JSON
//   node scripts/core-test-gate.mjs --write-baseline     # rút gọn bảng chốt (CHỈ giảm; không bao giờ thêm module vào bảng)
//   node scripts/core-test-gate.mjs --write-baseline --init   # tạo bảng chốt lần đầu (khi chưa có tệp)
//
// "Bảng chốt" = scripts/core-test-baseline.json: danh sách module lõi chưa có test tại thời điểm chốt. Chỉ được GIẢM:
//   · module mới chưa test            → đỏ (hãy viết test, không thêm vào bảng);
//   · module trong bảng nay đã có test → đỏ nhẹ "bảng cũ": chạy --write-baseline để rút gọn (khóa bậc thang, không cho lùi lại);
//   · module trong bảng đã bị xóa khỏi src/core → cũng phải rút khỏi bảng.
// Module CHỈ CÓ KIỂU (không có export chạy thật) được miễn: không có gì để chạy test, tsc đã kiểm.
//
// Miễn test cho một PR (hiếm: sửa chú thích, đổi tên biến…): dòng `Miễn test core: <lý do ≥ 10 ký tự>` trong mô tả PR, truyền qua
// biến môi trường CORE_GATE_WAIVER. Lý do được in ra log; không có lý do thì không miễn.
//
// Thoát: 0 đạt · 1 vi phạm · 2 lỗi dùng sai/không đọc được git.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(HERE, "..");
export const BASELINE_FILE = "scripts/core-test-baseline.json";
const TEST_FILE_RE = /\.(?:test|spec)\.(?:m?[jt]sx?)$/;
const CORE_SRC_RE = /^src\/core\/.+\.(?:m?[jt]sx?)$/;
const TESTS_RE = /^tests\//;

const toPosix = (p) => p.split("\\").join("/");

// ───────────────────────────── đọc cây tệp ─────────────────────────────

/** Tên module (không đuôi) của mọi `src/core/*.ts` (một cấp, không đệ quy), sắp xếp. */
export function listCoreModules(root = ROOT) {
  const dir = join(root, "src", "core");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => /\.tsx?$/.test(f) && !/\.d\.ts$/.test(f) && statSync(join(dir, f)).isFile())
    .map((f) => f.replace(/\.tsx?$/, ""))
    .sort();
}

/** Mọi tệp test dưới `tests/` (đường dẫn tương đối, dùng `/`). */
export function listTestFiles(root = ROOT) {
  const out = [];
  const walk = (abs) => {
    for (const name of readdirSync(abs)) {
      if (name === "node_modules" || name === ".git") continue;
      const p = join(abs, name);
      const st = statSync(p);
      if (st.isDirectory()) walk(p);
      else if (TEST_FILE_RE.test(name)) out.push(toPosix(relative(root, p)));
    }
  };
  const base = join(root, "tests");
  if (existsSync(base)) walk(base);
  return out.sort();
}

// ───────────────────────────── phân tích tham chiếu ─────────────────────────────

/** Bỏ chú thích khối và chú thích đứng đầu dòng (không đụng `//` nằm trong chuỗi như URL). */
export function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "");
}

/**
 * Các đường dẫn module mà một tệp test NHẬP THẬT: `import … from`, `export … from`, `import "x"`, `import("x")`, `require("x")`,
 * `vi.mock/doMock/importActual/importMock/unmock("x")`. `import type …` không tính (không chạy gì).
 */
export function importedSpecifiers(source) {
  const src = stripComments(source);
  const out = new Set();
  for (const m of src.matchAll(/\b(?:import|export)\s+(type\s+)?([^;"'`]*?)\bfrom\s*["']([^"']+)["']/g)) {
    if (m[1]) continue; // import type
    out.add(m[3]);
  }
  for (const m of src.matchAll(/^[ \t]*import\s+["']([^"']+)["']/gm)) out.add(m[1]);
  for (const m of src.matchAll(/\b(?:import|require|vi\.(?:mock|doMock|importActual|importMock|unmock))\s*\(\s*["'`]([^"'`]+)["'`]/g)) out.add(m[1]);
  return [...out];
}

/** Đường dẫn `…/src/core/<tên>[.ext]` → tên module; ngược lại null. */
export function coreModuleOf(specifier) {
  const s = toPosix(specifier);
  const m = /(?:^|\/)src\/core\/([A-Za-z0-9_.-]+?)(?:\.(?:m?[jt]sx?))?$/.exec(s);
  return m ? m[1] : null;
}

/** Map tên module → danh sách tệp test nhập nó. `files` = [{ path, text }]. */
export function referenceMap(modules, files) {
  const refs = new Map(modules.map((m) => [m, []]));
  for (const f of files) {
    for (const spec of importedSpecifiers(f.text)) {
      const mod = coreModuleOf(spec);
      if (mod && refs.has(mod) && !refs.get(mod).includes(f.path)) refs.get(mod).push(f.path);
    }
  }
  return refs;
}

/** Module chỉ chứa kiểu (không có export chạy thật): không có gì để chạy test. */
export function isTypeOnly(source) {
  const src = stripComments(source);
  if (/^[ \t]*export\s+(?:declare\s+)?(?:async\s+)?(?:function|const|let|var|class|enum|default|abstract\s+class)\b/m.test(src)) return false;
  // Tái xuất (`export * from`, `export { a } from`, `export { a }`) coi như có chạy thật; `export type { … }` thì không.
  if (/^[ \t]*export\s+(?:\*|\{)/m.test(src)) return false;
  return true;
}

// ───────────────────────────── đánh giá ─────────────────────────────

/**
 * Phân loại: có test / chưa test / chỉ kiểu.
 * @returns {{ tested: string[], untested: string[], typeOnly: string[], refs: Map<string,string[]> }}
 */
export function classify(modules, refs, typeOnlySet = new Set()) {
  const tested = [];
  const untested = [];
  const typeOnly = [];
  for (const m of modules) {
    if ((refs.get(m) ?? []).length > 0) tested.push(m);
    else if (typeOnlySet.has(m)) typeOnly.push(m);
    else untested.push(m);
  }
  return { tested, untested, typeOnly, refs };
}

/**
 * So với bảng chốt. `baseline` = mảng tên module.
 * - added: chưa test mà không có trong bảng (ĐỎ)
 * - stale: có trong bảng nhưng đã có test/chỉ kiểu (ĐỎ nhẹ: phải rút)
 * - gone: có trong bảng nhưng module không còn (phải rút)
 */
export function evaluateRatchet(modules, untested, baseline) {
  const base = new Set(baseline);
  const present = new Set(modules);
  const unt = new Set(untested);
  const added = untested.filter((m) => !base.has(m));
  const stale = baseline.filter((m) => present.has(m) && !unt.has(m));
  const gone = baseline.filter((m) => !present.has(m));
  return { added, stale, gone, ok: added.length === 0 && stale.length === 0 && gone.length === 0 };
}

/** Phân tích đầu ra `git diff --name-status --no-renames`: [{ status, path }]. */
export function parseNameStatus(text) {
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const m = /^([A-Z])\d*\t(.+)$/.exec(line);
    if (m) out.push({ status: m[1], path: toPosix(m[2]) });
  }
  return out;
}

/** Lý do miễn trừ từ mô tả PR (≥ 10 ký tự) hoặc null. */
export function parseWaiver(text) {
  if (!text) return null;
  const m = /^[ \t>*-]*Miễn test core:[ \t]*(\S.*)$/im.exec(String(text));
  const reason = m ? m[1].trim() : "";
  return reason.length >= 10 ? reason : null;
}

/**
 * PR sửa `src/core/**` thì phải thêm/sửa ít nhất một tệp dưới `tests/` (xóa test không tính).
 * @param {{status:string,path:string}[]} changes
 */
export function evaluateDiff(changes, waiver = null) {
  const core = changes.filter((c) => c.status !== "D" && CORE_SRC_RE.test(c.path)).map((c) => c.path);
  const tests = changes.filter((c) => c.status !== "D" && TESTS_RE.test(c.path)).map((c) => c.path);
  if (core.length === 0) return { ok: true, core, tests, waived: false, reason: "PR không sửa src/core" };
  if (tests.length > 0) return { ok: true, core, tests, waived: false, reason: `${core.length} tệp core, ${tests.length} tệp test đi kèm` };
  if (waiver) return { ok: true, core, tests, waived: true, reason: `được miễn: ${waiver}` };
  return { ok: false, core, tests, waived: false, reason: "PR sửa src/core mà không thêm/sửa tệp nào dưới tests/" };
}

// ───────────────────────────── bảng chốt ─────────────────────────────

export function readBaseline(root = ROOT) {
  const p = join(root, BASELINE_FILE);
  if (!existsSync(p)) return null;
  const json = JSON.parse(readFileSync(p, "utf8"));
  if (!Array.isArray(json.untested) || json.untested.some((x) => typeof x !== "string")) throw new Error(`${BASELINE_FILE}: thiếu mảng "untested"`);
  return json.untested;
}

export function baselineText(untested) {
  return `${JSON.stringify({
    _doc: "Bảng chốt: module src/core/*.ts chưa có test nào nhập chúng tại thời điểm chốt. CHỈ ĐƯỢC GIẢM (xem scripts/core-test-gate.mjs). Không thêm tay: viết test thay vì thêm vào đây.",
    untested: [...untested].sort(),
  }, null, 2)}\n`;
}

// ───────────────────────────── báo cáo ─────────────────────────────

export function formatReport({ modules, cls, ratchet, baselineSize, diff }) {
  const L = [];
  const pct = modules.length ? ((cls.tested.length + cls.typeOnly.length) / modules.length) * 100 : 100;
  L.push(`Cổng test lõi (src/core/*.ts): ${modules.length} module · có test ${cls.tested.length} · chỉ kiểu ${cls.typeOnly.length} · chưa test ${cls.untested.length} (${pct.toFixed(1)}% đã phủ theo tên module)`);
  L.push(`Bảng chốt: ${baselineSize === null ? "CHƯA CÓ" : `${baselineSize} module`}  (đây là phủ theo TÊN MODULE, không phải độ phủ dòng)`);
  if (cls.untested.length) {
    L.push("Chưa test:");
    for (const m of cls.untested) L.push(`  - ${m}${ratchet && ratchet.added.includes(m) ? "   <-- MỚI, không có trong bảng chốt" : ""}`);
  }
  if (ratchet) {
    if (ratchet.added.length) L.push(`ĐỎ: ${ratchet.added.length} module chưa test và KHÔNG nằm trong bảng chốt: ${ratchet.added.join(", ")}. Viết test (không thêm vào bảng).`);
    if (ratchet.stale.length) L.push(`ĐỎ (bảng cũ): đã có test, hãy rút khỏi bảng chốt bằng "node scripts/core-test-gate.mjs --write-baseline": ${ratchet.stale.join(", ")}`);
    if (ratchet.gone.length) L.push(`ĐỎ (bảng cũ): module không còn trong src/core, hãy rút khỏi bảng chốt (--write-baseline): ${ratchet.gone.join(", ")}`);
  }
  if (diff) {
    L.push(`Diff: ${diff.ok ? "đạt" : "ĐỎ"} — ${diff.reason}`);
    if (!diff.ok) for (const f of diff.core) L.push(`  - ${f}`);
  }
  return L.join("\n");
}

// ───────────────────────────── chương trình ─────────────────────────────

function gitNameStatus(root, base) {
  const run = (range) => execFileSync("git", ["-c", "core.quotePath=false", "diff", "--name-status", "--no-renames", range], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  try { return run(`${base}...HEAD`); } catch { return run(`${base}..HEAD`); }
}

export function analyze(root = ROOT) {
  const modules = listCoreModules(root);
  const files = listTestFiles(root).map((p) => ({ path: p, text: readFileSync(join(root, p), "utf8") }));
  const refs = referenceMap(modules, files);
  const typeOnlySet = new Set(modules.filter((m) => {
    const p = ["ts", "tsx"].map((e) => join(root, "src", "core", `${m}.${e}`)).find(existsSync);
    return p ? isTypeOnly(readFileSync(p, "utf8")) : false;
  }));
  return { modules, files, refs, cls: classify(modules, refs, typeOnlySet) };
}

export function main(argv, { root = ROOT, env = process.env } = {}) {
  const flag = (k) => argv.includes(k);
  const val = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  const known = new Set(["--diff", "--json", "--write-baseline", "--init", "--help", "-h"]);
  const diffBase = val("--diff");
  for (const [i, a] of argv.entries()) {
    if (a.startsWith("-") && !known.has(a)) { console.error(`Tham số lạ: ${a}`); return 2; }
    if (a === "--diff" && (!argv[i + 1] || argv[i + 1].startsWith("-"))) { console.error("Thiếu giá trị cho --diff <base>"); return 2; }
  }
  if (flag("--help") || flag("-h")) {
    console.log("Cách dùng: node scripts/core-test-gate.mjs [--diff <base>] [--json] [--write-baseline [--init]]");
    return 0;
  }

  const { modules, cls } = analyze(root);
  let baseline;
  try { baseline = readBaseline(root); } catch (e) { console.error(`Không đọc được bảng chốt: ${e.message}`); return 2; }

  if (flag("--write-baseline")) {
    if (baseline === null && !flag("--init")) { console.error(`${BASELINE_FILE} chưa có: dùng --write-baseline --init để tạo lần đầu.`); return 2; }
    if (baseline !== null && flag("--init")) { console.error(`${BASELINE_FILE} đã có: --init chỉ để tạo lần đầu.`); return 2; }
    const next = baseline === null ? cls.untested : baseline.filter((m) => cls.untested.includes(m));
    if (baseline !== null) {
      const refused = cls.untested.filter((m) => !baseline.includes(m));
      if (refused.length) { console.error(`Từ chối: ${refused.join(", ")} là module MỚI chưa test; bảng chốt không được tăng. Hãy viết test.`); return 1; }
    }
    mkdirSync(dirname(join(root, BASELINE_FILE)), { recursive: true });
    writeFileSync(join(root, BASELINE_FILE), baselineText(next));
    console.log(`Đã ghi ${BASELINE_FILE}: ${next.length} module${baseline ? ` (trước đó ${baseline.length})` : ""}.`);
    return 0;
  }

  const ratchet = baseline === null ? null : evaluateRatchet(modules, cls.untested, baseline);
  let diff = null;
  if (diffBase) {
    let text;
    try { text = gitNameStatus(root, diffBase); } catch (e) { console.error(`Không chạy được git diff với "${diffBase}": ${String(e.stderr || e.message).trim()}`); return 2; }
    diff = evaluateDiff(parseNameStatus(text), parseWaiver(env.CORE_GATE_WAIVER));
  }

  if (flag("--json")) {
    console.log(JSON.stringify({ modules: modules.length, tested: cls.tested, typeOnly: cls.typeOnly, untested: cls.untested, baseline: baseline?.length ?? null, ratchet, diff }, null, 2));
  } else {
    console.log(formatReport({ modules, cls, ratchet, baselineSize: baseline?.length ?? null, diff }));
    if (env.GITHUB_STEP_SUMMARY) {
      try {
        writeFileSync(env.GITHUB_STEP_SUMMARY, `### Cổng test lõi\n\n\`\`\`\n${formatReport({ modules, cls, ratchet, baselineSize: baseline?.length ?? null, diff })}\n\`\`\`\n`, { flag: "a" });
      } catch { /* không có thư mục tóm tắt */ }
    }
  }
  if (baseline === null) { console.error(`${BASELINE_FILE} chưa có: không thể kiểm bảng chốt.`); return 1; }
  return ratchet.ok && (!diff || diff.ok) ? 0 : 1;
}

const sameFile = (a, b) => (process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b);
if (process.argv[1] && sameFile(resolve(process.argv[1]), fileURLToPath(import.meta.url))) process.exit(main(process.argv.slice(2)));
