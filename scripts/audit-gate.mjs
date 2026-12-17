#!/usr/bin/env node
// Cổng `npm audit` cho CI: phân biệt "có lỗ hổng" (làm CI đỏ) với "không gọi được máy chủ audit" (chỉ cảnh báo, KHÔNG đỏ).
// Không phụ thuộc npm package, chỉ dùng `npm audit --json` có sẵn.
//
//   node scripts/audit-gate.mjs --omit dev --level high            # phụ thuộc chạy thật (npm audit --omit=dev)
//   node scripts/audit-gate.mjs --only electron --level high --report   # chỉ in cảnh báo, không bao giờ đỏ
//
// Vì sao có chế độ --only: Electron nằm ở devDependencies (electron-builder đóng gói nó vào bản cài) nên
// `npm audit --omit=dev` KHÔNG thấy lỗ hổng của Electron dù nó là phần chạy thật. Xem NOTES/sec-supply.md.
//
// Thoát: 0 đạt/không gọi được máy chủ/--report · 1 có lỗ hổng ≥ mức · 2 lỗi dùng sai.
import { spawnSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

export const LEVELS = ["info", "low", "moderate", "high", "critical"];
const rank = (s) => LEVELS.indexOf(s);

/** Lỗi hạ tầng (mạng/máy chủ registry), không phải lỗ hổng. */
export function isInfraError(text) {
  return /ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENETUNREACH|EAUDITNOPJSON|ERR_SOCKET|network|getaddrinfo|socket hang up|E50[0-9]|E429|rate limit|audit endpoint|registry/i.test(String(text));
}

/**
 * Phân loại kết quả `npm audit --json`.
 * @param {any} json  đã parse; null nếu không parse được
 * @param {string} raw  đầu ra thô (để nhận biết lỗi hạ tầng khi không có JSON)
 */
export function evaluateAudit(json, raw, { level = "high", only } = {}) {
  if (!json || typeof json !== "object") return isInfraError(raw) ? { status: "infra", reason: "đầu ra không phải JSON và có dấu hiệu lỗi mạng/registry" } : { status: "error", reason: "đầu ra npm audit không đọc được" };
  if (json.error) {
    const text = `${json.error.code ?? ""} ${json.error.summary ?? ""} ${json.error.detail ?? ""}`;
    return isInfraError(text) ? { status: "infra", reason: text.trim().slice(0, 200) } : { status: "error", reason: text.trim().slice(0, 200) };
  }
  const vulns = json.vulnerabilities ?? {};
  const names = only ? [only] : Object.keys(vulns);
  const findings = [];
  for (const n of names) {
    const v = vulns[n];
    if (!v) continue;
    if (rank(v.severity) < rank(level)) continue;
    const advisories = (v.via ?? []).filter((x) => typeof x === "object").sort((a, b) => rank(b.severity) - rank(a.severity)).map((x) => ({ id: x.url?.split("/").pop() ?? "", title: x.title, severity: x.severity }));
    findings.push({ name: n, severity: v.severity, direct: Boolean(v.isDirect), range: v.range, advisories, fix: v.fixAvailable && typeof v.fixAvailable === "object" ? `${v.fixAvailable.name}@${v.fixAvailable.version}${v.fixAvailable.isSemVerMajor ? " (major)" : ""}` : null });
  }
  return { status: findings.length ? "vulnerable" : "ok", findings, counts: json.metadata?.vulnerabilities ?? {} };
}

export function formatAudit(res, { level, only, report }) {
  const label = only ? `gói ${only}` : "phụ thuộc";
  if (res.status === "ok") return `npm audit: không có lỗ hổng mức ≥ ${level} (${label}).`;
  if (res.status === "infra") return `::warning::npm audit không chạy được do hạ tầng mạng/registry (${res.reason}). KHÔNG coi là đạt: chạy lại khi có mạng.`;
  if (res.status === "error") return `::error::npm audit lỗi không rõ nguyên nhân: ${res.reason}`;
  const lines = [`npm audit: ${res.findings.length} ${label} có lỗ hổng mức ≥ ${level}${report ? " (chế độ báo cáo, không làm CI đỏ)" : ""}:`];
  for (const f of res.findings) {
    lines.push(`  - ${f.name} [${f.severity}]${f.direct ? " (trực tiếp)" : ""} ${f.range ?? ""}${f.fix ? ` → sửa: ${f.fix}` : ""}`);
    const top = f.advisories.slice(0, 6);
    for (const a of top) lines.push(`      ${a.severity} ${a.id} ${a.title}`);
    if (f.advisories.length > top.length) lines.push(`      … và ${f.advisories.length - top.length} khuyến cáo khác`);
  }
  return lines.join("\n");
}

function main(argv) {
  const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
  const level = arg("--level", "high");
  const only = arg("--only");
  const omit = arg("--omit");
  const report = argv.includes("--report");
  const fromFile = arg("--from-file"); // dùng cho test/chạy lại: đọc JSON đã lưu thay vì gọi npm
  if (!LEVELS.includes(level)) { console.error(`--level phải là một trong ${LEVELS.join("|")}`); return 2; }
  let raw;
  if (fromFile) raw = readFileSync(fromFile, "utf8");
  else {
    const args = ["audit", "--json", ...(omit ? [`--omit=${omit}`] : [])];
    const r = spawnSync("npm", args, { encoding: "utf8", shell: process.platform === "win32", maxBuffer: 64 * 1024 * 1024, timeout: 180_000 });
    raw = `${r.stdout ?? ""}${r.stdout ? "" : r.stderr ?? ""}`;
    if (r.error) raw = `${r.error.message} ${raw}`;
  }
  let json = null;
  try { json = JSON.parse(raw); } catch { /* để evaluateAudit phân loại */ }
  const res = evaluateAudit(json, raw, { level, only });
  const text = formatAudit(res, { level, only, report });
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) { try { appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### npm audit ${only ? `(${only})` : omit ? `(--omit=${omit})` : ""}\n\n\`\`\`\n${text}\n\`\`\`\n`); } catch { /* không có thư mục tóm tắt */ } }
  if (res.status === "error") return report ? 0 : 1;
  if (res.status === "vulnerable") return report ? 0 : 1;
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
