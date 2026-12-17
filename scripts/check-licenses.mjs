#!/usr/bin/env node
// Kiểm giấy phép của phụ thuộc: mọi gói trong package-lock.json phải có giấy phép nằm trong danh sách
// tương thích với GPL-3.0-or-later (scripts/license-policy.json), hoặc có ngoại lệ GHI LÝ DO trong cùng tệp.
// Không phụ thuộc npm, không gọi mạng. Giấy phép lạ/thiếu KHÔNG bị bỏ qua: luôn xuất hiện trong báo cáo.
//
//   node scripts/check-licenses.mjs                 # gói chạy thật (prod) vi phạm → thoát 1; gói dev chỉ cảnh báo
//   node scripts/check-licenses.mjs --strict-dev    # gói dev vi phạm cũng thoát 1
//   node scripts/check-licenses.mjs --json out.json # ghi thêm báo cáo máy đọc được
//   node scripts/check-licenses.mjs --root <thư mục> --policy <tệp>   (dùng cho test)
//
// Thoát: 0 đạt · 1 có vi phạm · 2 lỗi đầu vào (thiếu lock, chính sách hỏng).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

/** Tách biểu thức SPDX thành cây: { op:"or"|"and", items } | { id } (có thể kèm exception: WITH). */
export function parseSpdx(expr) {
  const tokens = String(expr).replace(/\(/g, " ( ").replace(/\)/g, " ) ").split(/\s+/).filter(Boolean);
  let i = 0;
  const peek = () => tokens[i];
  const parseOr = () => {
    const items = [parseAnd()];
    while (peek() && peek().toUpperCase() === "OR") { i++; items.push(parseAnd()); }
    return items.length === 1 ? items[0] : { op: "or", items };
  };
  const parseAnd = () => {
    const items = [parseAtom()];
    while (peek() && peek().toUpperCase() === "AND") { i++; items.push(parseAtom()); }
    return items.length === 1 ? items[0] : { op: "and", items };
  };
  const parseAtom = () => {
    const t = tokens[i++];
    if (t === undefined) throw new Error("biểu thức SPDX cụt");
    if (t === "(") {
      const n = parseOr();
      if (tokens[i++] !== ")") throw new Error("thiếu dấu )");
      return n;
    }
    if (t === ")") throw new Error("dấu ) thừa");
    const node = { id: t };
    if (peek() && peek().toUpperCase() === "WITH") { i++; node.exception = tokens[i++]; }
    return node;
  };
  const tree = parseOr();
  if (i !== tokens.length) throw new Error("còn ký tự thừa sau biểu thức SPDX");
  return tree;
}

/** Biểu thức có thoả danh sách cho phép? OR: một nhánh đạt là đủ; AND: mọi nhánh phải đạt. */
export function expressionAllowed(expr, allowed) {
  const set = new Set(allowed.map((s) => s.toLowerCase()));
  let tree;
  try { tree = parseSpdx(expr); } catch { return false; }
  const ok = (n) => {
    if (n.op === "or") return n.items.some(ok);
    if (n.op === "and") return n.items.every(ok);
    return set.has(n.id.toLowerCase());
  };
  return ok(tree);
}

/** Chuẩn hoá các dạng khai báo giấy phép cũ của npm về một chuỗi SPDX (hoặc null nếu không có). */
export function normalizeLicenseField(meta) {
  if (!meta) return null;
  const lic = meta.license;
  if (typeof lic === "string" && lic.trim()) return lic.trim();
  if (lic && typeof lic === "object" && typeof lic.type === "string") return lic.type.trim();
  if (Array.isArray(meta.licenses) && meta.licenses.length) {
    const ids = meta.licenses.map((l) => (typeof l === "string" ? l : l && l.type)).filter(Boolean);
    if (ids.length) return ids.length === 1 ? ids[0] : `(${ids.join(" OR ")})`;
  }
  return null;
}

const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));

/** Tên gói từ đường dẫn trong lock: "node_modules/a/node_modules/@s/b" → "@s/b". */
export function nameFromLockPath(p) {
  const i = p.lastIndexOf("node_modules/");
  return i < 0 ? p : p.slice(i + "node_modules/".length);
}

/**
 * Quét và phân loại. Trả về { packages, violations, devViolations, usedExceptions, unusedExceptions, counts }.
 * `root` chứa package-lock.json (+ node_modules nếu muốn bù giấy phép còn thiếu trong lock).
 */
export function checkLicenses({ root, policy }) {
  const lockPath = join(root, "package-lock.json");
  if (!existsSync(lockPath)) throw new Error(`Thiếu ${lockPath}`);
  const lock = readJson(lockPath);
  const entries = Object.entries(lock.packages ?? {}).filter(([p, v]) => p !== "" && !v.link);
  const exceptions = policy.exceptions ?? [];
  const used = new Set();
  const packages = [];
  for (const [path, meta] of entries) {
    const name = meta.name ?? nameFromLockPath(path);
    const version = meta.version ?? "?";
    let license = normalizeLicenseField(meta);
    let source = "lock";
    if (!license) {
      const pj = join(root, path, "package.json");
      if (existsSync(pj)) {
        try { license = normalizeLicenseField(readJson(pj)); source = "node_modules"; } catch { /* hỏng: coi như thiếu */ }
      }
    }
    const dev = Boolean(meta.dev || meta.devOptional);
    const optionalMissing = Boolean(meta.optional) && !license;
    const entry = { name, version, license: license ?? null, source: license ? source : "none", dev, optional: Boolean(meta.optional), path };
    if (license && expressionAllowed(license, policy.allowed ?? [])) {
      entry.status = "ok";
    } else {
      const idx = exceptions.findIndex((e) => e.package === name && (!e.version || e.version === version) && (!e.license || e.license === (license ?? "UNKNOWN")));
      if (idx >= 0) {
        used.add(idx);
        entry.status = "exception";
        entry.reason = exceptions[idx].reason;
      } else {
        entry.status = license ? "disallowed" : "unknown";
        if (optionalMissing) entry.note = "tuỳ chọn theo nền tảng, không cài trên máy này và lock không ghi giấy phép";
      }
    }
    packages.push(entry);
  }
  const bad = packages.filter((p) => p.status === "disallowed" || p.status === "unknown");
  return {
    total: packages.length,
    packages,
    violations: bad.filter((p) => !p.dev),
    devViolations: bad.filter((p) => p.dev),
    exceptions: packages.filter((p) => p.status === "exception"),
    unusedExceptions: exceptions.filter((_, i) => !used.has(i)),
    counts: countByLicense(packages),
  };
}

function countByLicense(packages) {
  const m = {};
  for (const p of packages) { const k = p.license ?? "(không rõ)"; m[k] = (m[k] ?? 0) + 1; }
  return Object.fromEntries(Object.entries(m).sort((a, b) => b[1] - a[1]));
}

/** Kiểm cấu trúc chính sách: ngoại lệ BẮT BUỘC có lý do (không cho "cho qua" im lặng). */
export function validatePolicy(policy) {
  const errs = [];
  if (!policy || typeof policy !== "object") return ["chính sách phải là một đối tượng JSON"];
  if (!Array.isArray(policy.allowed) || policy.allowed.length === 0 || !policy.allowed.every((s) => typeof s === "string" && s)) errs.push("`allowed` phải là mảng chuỗi SPDX không rỗng");
  for (const [i, e] of (policy.exceptions ?? []).entries()) {
    if (!e || typeof e.package !== "string" || !e.package) errs.push(`exceptions[${i}]: thiếu \`package\``);
    if (!e || typeof e.reason !== "string" || e.reason.trim().length < 15) errs.push(`exceptions[${i}]: \`reason\` bắt buộc, ≥ 15 ký tự (nêu vì sao chấp nhận được)`);
  }
  return errs;
}

export function formatReport(r, { strictDev = false } = {}) {
  const L = [];
  L.push(`Kiểm giấy phép: ${r.total} gói (GPL-3.0-or-later phải tương thích)`);
  L.push("Phân bố giấy phép:");
  for (const [k, n] of Object.entries(r.counts)) L.push(`  ${String(n).padStart(4)}  ${k}`);
  if (r.exceptions.length) {
    L.push("", `Ngoại lệ đã ghi (${r.exceptions.length}):`);
    for (const p of r.exceptions) L.push(`  ~ ${p.name}@${p.version} [${p.license ?? "không rõ"}]${p.dev ? " (dev)" : ""} — ${p.reason}`);
  }
  const fmt = (p) => `  ! ${p.name}@${p.version} [${p.license ?? "KHÔNG RÕ"}]${p.note ? ` (${p.note})` : ""}`;
  if (r.violations.length) { L.push("", `VI PHẠM gói chạy thật (${r.violations.length}):`, ...r.violations.map(fmt)); }
  if (r.devViolations.length) { L.push("", `${strictDev ? "VI PHẠM" : "Cảnh báo"} gói chỉ dùng khi build/dev (${r.devViolations.length}; không đi kèm bản phát hành):`, ...r.devViolations.map(fmt)); }
  if (r.unusedExceptions.length) { L.push("", "Ngoại lệ không còn dùng tới (nên xoá khỏi chính sách):", ...r.unusedExceptions.map((e) => `  - ${e.package}`)); }
  return L.join("\n");
}

function main(argv) {
  const arg = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  const root = resolve(arg("--root") ?? join(HERE, ".."));
  const policyPath = resolve(arg("--policy") ?? join(HERE, "license-policy.json"));
  const strictDev = argv.includes("--strict-dev");
  let policy;
  try { policy = readJson(policyPath); } catch (e) { console.error(`Không đọc được chính sách ${policyPath}: ${e.message}`); return 2; }
  const perr = validatePolicy(policy);
  if (perr.length) { console.error("Chính sách giấy phép không hợp lệ:\n" + perr.map((e) => "  - " + e).join("\n")); return 2; }
  let r;
  try { r = checkLicenses({ root, policy }); } catch (e) { console.error(e.message); return 2; }
  console.log(formatReport(r, { strictDev }));
  const out = arg("--json");
  if (out) writeFileSync(out, JSON.stringify({ total: r.total, counts: r.counts, violations: r.violations, devViolations: r.devViolations, exceptions: r.exceptions }, null, 2));
  const fail = r.violations.length > 0 || (strictDev && r.devViolations.length > 0);
  console.log(fail ? "\nKẾT QUẢ: KHÔNG ĐẠT" : "\nKẾT QUẢ: đạt");
  return fail ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
