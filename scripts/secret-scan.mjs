#!/usr/bin/env node
// Quét bí mật trong tệp được git theo dõi (thay cho gitleaks của Prompt 15.5: không thêm action/phụ thuộc bên thứ ba, chạy được
// cả máy dev lẫn CI). Không phụ thuộc npm; chỉ dùng `git ls-files` / `git diff --name-status`.
//
//   node scripts/secret-scan.mjs                    # quét mọi tệp được git theo dõi
//   node scripts/secret-scan.mjs --diff origin/main # chỉ quét tệp thêm/sửa trong PR (base...HEAD)
//   node scripts/secret-scan.mjs --json             # kết quả dạng JSON (vẫn KHÔNG chứa giá trị bí mật)
//   node scripts/secret-scan.mjs --verbose          # liệt kê từng giá trị đã được cho phép (tệp:dòng, dấu vân, lý do)
//   node scripts/secret-scan.mjs --list-rules       # liệt kê các mẫu
//
// KHÔNG BAO GIỜ in giá trị bí mật: chỉ in `tệp:dòng`, mã luật, nhãn và "dấu vân" (8 ký tự đầu của SHA-256 giá trị) để đối chiếu
// với danh sách cho phép. Danh sách cho phép: scripts/secret-scan-allowlist.json — mỗi mục BẮT BUỘC có `reason` (≥ 10 ký tự),
// `path` (glob) và `rule` hoặc `fingerprint`. Ngoài ra có thể ghi chú ngay tại dòng: `secret-scan:allow <lý do ≥ 10 ký tự>`
// (trên cùng dòng hoặc dòng ngay trên).
//
// Thoát: 0 sạch · 1 có phát hiện chưa được cho phép · 2 lỗi dùng sai/cấu hình/git.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(HERE, "..");
export const ALLOWLIST_FILE = "scripts/secret-scan-allowlist.json";
export const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_LINE_SCAN = 20_000; // dòng dài hơn (tệp đã nén) chỉ quét 20k ký tự đầu: tránh regex chậm

// ───────────────────────────── tiện ích ─────────────────────────────

export const fingerprint = (value) => createHash("sha256").update(value).digest("hex").slice(0, 8);

/** Entropy Shannon (bit/ký tự). */
export function entropy(s) {
  if (!s) return 0;
  const freq = new Map();
  for (const ch of s) freq.set(ch, (freq.get(ch) ?? 0) + 1);
  let h = 0;
  for (const n of freq.values()) { const p = n / s.length; h -= p * Math.log2(p); }
  return h;
}

/** Giá trị trông như chỗ giữ chỗ/ví dụ (chỉ dùng cho luật chung chung, KHÔNG dùng cho mẫu có tiền tố riêng của nhà cung cấp). */
export function looksPlaceholder(v) {
  return /example|placeholder|your[_-]?|xxxx|\*{3,}|0000|1234|dummy|fake|sample|redacted|changeme|<[^>]*>|\$\{|\{\{|%[A-Z_]+%|process\.env|undefined|null/i.test(v);
}

/**
 * Giá trị hiển nhiên là mẫu giả: chứa EXAMPLE, dãy abcdefg…/1234567890, hoặc một ký tự lặp ≥ 10 lần. Khóa thật không có các dãy này
 * (xác suất ngẫu nhiên không đáng kể), còn chuỗi mẫu trong tài liệu/test thì luôn có. Áp dụng cho mọi luật theo giá trị (trừ PEM).
 */
export function obviousFake(v) {
  return /EXAMPLE|abcdefg|ABCDEFG|123456789|(.)\1{9,}/i.test(v);
}

const hasLetterAndDigit = (v) => /[A-Za-z]/.test(v) && /\d/.test(v);

// ───────────────────────────── luật ─────────────────────────────
const B64_BODY = /^\s*([A-Za-z0-9+/]{40,}={0,2})\s*$/;
/**
 * Mẫu thân khóa (≤ 48 ký tự đầu) ngay sau tiêu đề PEM ở dòng i: cùng dòng (`-----BEGIN …-----MIIE…` hoặc `\n` literal trong chuỗi)
 * hoặc 4 dòng kế tiếp. Rỗng nếu không có thân (chỉ là chuỗi tiêu đề). Dùng cho cả lọc lẫn "dấu vân" (tiêu đề + thân).
 */
export function pemBody(lines, i, m) {
  const rest = lines[i].slice(m.index + m[0].length);
  const same = /^(?:\\r)?(?:\\n|\s)*([A-Za-z0-9+/]{40,})/.exec(rest);
  if (same) return same[1].slice(0, 48);
  for (let k = i + 1; k <= i + 4 && k < lines.length; k++) { const mm = B64_BODY.exec(lines[k]); if (mm) return mm[1].slice(0, 48); }
  return "";
}

// Mỗi luật: id, nhãn, regex (cờ g), `value(m)` lấy phần bí mật từ kết quả khớp (mặc định m[0]), `ok(value, m)` lọc dương tính giả.

const rules = [
  // Chỉ báo khi sau tiêu đề có THÂN khóa (dòng base64 dài trong 4 dòng kế tiếp, hoặc cùng dòng). Một chuỗi tiêu đề trơ trọi
  // (tài liệu, biểu thức chính quy, chuỗi dùng để kiểm `redact`) không phải khóa.
  { id: "pem-private-key", label: "Khóa riêng PEM", re: /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/g, value: (m, lines, i) => m[0] + pemBody(lines, i, m), okCtx: (lines, i, m) => pemBody(lines, i, m) !== "" },
  { id: "aws-access-key-id", label: "AWS access key id", re: /\b(?:AKIA|ASIA|AGPA|AIDA|AROA|ANPA|ANVA|AIPA)[0-9A-Z]{16}\b/g },
  { id: "aws-secret-key", label: "AWS secret access key", re: /aws_?secret_?access_?key["']?\s*[:=]\s*["']?([A-Za-z0-9/+=]{40})(?![A-Za-z0-9/+=])/gi, value: (m) => m[1], ok: (v) => !looksPlaceholder(v) },
  { id: "github-token", label: "Token GitHub", re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/g },
  { id: "github-fine-grained", label: "Token GitHub fine-grained", re: /\bgithub_pat_[A-Za-z0-9_]{50,}\b/g },
  { id: "gitlab-token", label: "Token GitLab", re: /\bglpat-[A-Za-z0-9_-]{20,}/g },
  { id: "slack-token", label: "Token Slack", re: /\bxox[abprso]-[A-Za-z0-9-]{10,}/g },
  { id: "slack-webhook", label: "Slack incoming webhook", re: /https:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]+\/B[A-Z0-9]+\/[A-Za-z0-9]{20,}/g },
  { id: "anthropic-key", label: "Khóa API Anthropic", re: /\bsk-ant-[A-Za-z0-9]*-?[A-Za-z0-9_-]{20,}/g },
  { id: "openai-key", label: "Khóa API kiểu sk- (OpenAI/tương thích)", re: /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{32,}/g, ok: (v) => hasLetterAndDigit(v) && entropy(v) >= 3.5 },
  { id: "google-api-key", label: "Khóa API Google", re: /\bAIza[0-9A-Za-z_-]{35}(?![0-9A-Za-z_-])/g },
  { id: "google-oauth-secret", label: "Client secret OAuth Google", re: /\bGOCSPX-[A-Za-z0-9_-]{28}/g },
  { id: "stripe-key", label: "Khóa Stripe", re: /\b(?:sk|rk)_(?:live|test)_[0-9A-Za-z]{24,}/g },
  { id: "npm-token", label: "Token npm", re: /\bnpm_[A-Za-z0-9]{36}\b/g },
  { id: "huggingface-token", label: "Token Hugging Face", re: /\bhf_[A-Za-z0-9]{34,}\b/g },
  { id: "sendgrid-key", label: "Khóa SendGrid", re: /\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])/g },
  { id: "telegram-bot-token", label: "Token bot Telegram", re: /\b\d{8,10}:AA[A-Za-z0-9_-]{33}(?![A-Za-z0-9_-])/g },
  { id: "digitalocean-token", label: "Token DigitalOcean", re: /\bdo[opr]_v1_[a-f0-9]{64}\b/g },
  { id: "azure-storage-key", label: "Khóa Azure Storage", re: /AccountKey=[A-Za-z0-9+/]{60,}={0,2}/g },
  { id: "jwt", label: "JWT (3 đoạn base64url)", re: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g },
  { id: "basic-auth-url", label: "URL có tài khoản:mật khẩu", re: /\b[a-z][a-z0-9+.-]*:\/\/([^\s:@/"'<>]{2,}):([^\s:@/"'<>]{4,})@[A-Za-z0-9.-]+/g, value: (m) => m[2], ok: (v) => !looksPlaceholder(v) && !/^(?:pass|password|pwd|secret|user|token)$/i.test(v) && entropy(v) >= 2.5 },
  { id: "authorization-header", label: "Header Authorization cứng", re: /Authorization["']?\s*[:=]\s*["']?(?:Bearer|token|Basic)\s+([A-Za-z0-9._~+/=-]{20,})/gi, value: (m) => m[1], ok: (v) => !looksPlaceholder(v) && entropy(v) >= 3.5 },
  { id: "generic-secret-assignment", label: "Gán bí mật (api_key/secret/token/password = chuỗi entropy cao)", re: /\b[A-Za-z0-9_.-]*(?:api[_-]?key|secret|token|passw(?:or)?d|private[_-]?key)["']?\s*[:=]\s*["']([A-Za-z0-9/+_=.-]{20,})["']/gi, value: (m) => m[1], ok: (v) => !looksPlaceholder(v) && hasLetterAndDigit(v) && entropy(v) >= 4.0 },
];

export const RULES = rules.map((r) => ({ id: r.id, label: r.label }));

/** Tên tệp nhạy cảm: nếu được git theo dõi thì báo (trừ khi có trong danh sách cho phép). */
const SENSITIVE_NAMES = [
  { id: "sensitive-file-env", label: "Tệp .env được theo dõi", re: /(?:^|\/)\.env(?:\.[^/]+)?$/i, except: /\.(?:example|sample|template)$/i },
  { id: "sensitive-file-key", label: "Tệp khóa/chứng chỉ riêng được theo dõi", re: /\.(?:pfx|p12|jks|keystore|key)$/i },
  { id: "sensitive-file-ssh", label: "Khóa SSH được theo dõi", re: /(?:^|\/)id_(?:rsa|dsa|ecdsa|ed25519)$/ },
];

// ───────────────────────────── quét ─────────────────────────────

/** Ghi chú cho phép tại dòng: `secret-scan:allow <lý do ≥ 10 ký tự>`. */
export function inlineAllow(line) {
  const m = /(?:\/\/|#|\/\*|<!--)[ \t]*secret-scan:allow\s+(\S.*)/.exec(line);
  return m && m[1].trim().length >= 10 ? m[1].trim() : null;
}

/**
 * Quét văn bản của một tệp. Trả về phát hiện KHÔNG chứa giá trị bí mật.
 * @returns {{path:string,line:number,rule:string,label:string,fp:string,allowedInline?:string}[]}
 */
export function scanText(path, text, ruleSet = rules) {
  const out = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw.length > MAX_LINE_SCAN ? raw.slice(0, MAX_LINE_SCAN) : raw;
    for (const r of ruleSet) {
      r.re.lastIndex = 0;
      for (const m of line.matchAll(r.re)) {
        const value = r.value ? r.value(m, lines, i) : m[0];
        if (r.id !== "pem-private-key" && obviousFake(value)) continue;
        if (r.ok && !r.ok(value, m)) continue;
        if (r.okCtx && !r.okCtx(lines, i, m)) continue;
        const f = { path, line: i + 1, rule: r.id, label: r.label, fp: fingerprint(value) };
        const inline = inlineAllow(raw) ?? (i > 0 ? inlineAllow(lines[i - 1]) : null);
        if (inline) f.allowedInline = inline;
        out.push(f);
      }
    }
  }
  return out;
}

export function sensitiveNameFindings(path) {
  const out = [];
  for (const s of SENSITIVE_NAMES) if (s.re.test(path) && !(s.except && s.except.test(path))) out.push({ path, line: 0, rule: s.id, label: s.label, fp: fingerprint(path) });
  return out;
}

/** Tệp nhị phân: có byte NUL trong 8 KB đầu. */
export const isBinary = (buf) => buf.subarray(0, 8192).includes(0);

// ───────────────────────────── danh sách cho phép ─────────────────────────────

export function globToRegExp(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") {
      if (glob[i + 1] === "*") { re += ".*"; i++; if (glob[i + 1] === "/") i++; } else re += "[^/]*";
    } else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

/** Kiểm cấu trúc danh sách cho phép; ném lỗi tiếng Việt nếu sai. Trả về mảng mục đã biên dịch. */
export function parseAllowlist(json) {
  if (!json || !Array.isArray(json.allow)) throw new Error(`${ALLOWLIST_FILE}: thiếu mảng "allow"`);
  return json.allow.map((e, i) => {
    const where = `${ALLOWLIST_FILE}: mục #${i + 1}`;
    if (typeof e.path !== "string" || !e.path) throw new Error(`${where}: thiếu "path"`);
    if (typeof e.reason !== "string" || e.reason.trim().length < 10) throw new Error(`${where} (${e.path}): "reason" phải ≥ 10 ký tự (nói vì sao đây không phải bí mật thật)`);
    if (!e.rule && !e.fingerprint) throw new Error(`${where} (${e.path}): cần "rule" hoặc "fingerprint" (không cho phép cả tệp mọi luật)`);
    if (e.rule && !RULES.some((r) => r.id === e.rule) && !SENSITIVE_NAMES.some((s) => s.id === e.rule)) throw new Error(`${where} (${e.path}): luật không tồn tại: ${e.rule}`);
    return { ...e, re: globToRegExp(String(e.path).replace(/\\/g, "/")), used: 0 };
  });
}

/** Chia phát hiện thành chưa được phép / đã cho phép; đếm mục danh sách không dùng đến. */
export function applyAllowlist(findings, allow) {
  const blocked = [];
  const allowed = [];
  for (const f of findings) {
    if (f.allowedInline) { allowed.push({ ...f, reason: f.allowedInline, by: "inline" }); continue; }
    const hit = allow.find((a) => a.re.test(f.path) && (!a.rule || a.rule === f.rule) && (!a.fingerprint || a.fingerprint === f.fp));
    if (hit) { hit.used++; allowed.push({ ...f, reason: hit.reason, by: "allowlist" }); } else blocked.push(f);
  }
  return { blocked, allowed, unused: allow.filter((a) => a.used === 0) };
}

// ───────────────────────────── git ─────────────────────────────

const git = (root, args) => execFileSync("git", ["-c", "core.quotePath=false", ...args], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });

export function trackedFiles(root = ROOT) {
  return git(root, ["ls-files", "-z"]).split("\0").filter(Boolean);
}

export function changedFiles(root, base) {
  const run = (range) => git(root, ["diff", "--name-status", "--no-renames", range]);
  let text;
  try { text = run(`${base}...HEAD`); } catch { text = run(`${base}..HEAD`); }
  return text.split(/\r?\n/).map((l) => /^([A-Z])\d*\t(.+)$/.exec(l)).filter((m) => m && m[1] !== "D").map((m) => m[2].replace(/\\/g, "/"));
}

// ───────────────────────────── chương trình ─────────────────────────────

/** Quét danh sách tệp (đường dẫn tương đối). Tệp không còn trên đĩa/nhị phân/quá lớn được đếm riêng, không gây lỗi. */
export function scanFiles(root, files) {
  const findings = [];
  const skipped = { binary: 0, large: 0, missing: 0 };
  for (const rel of files) {
    const abs = join(root, rel);
    let st;
    try { st = statSync(abs); } catch { skipped.missing++; continue; }
    if (!st.isFile()) { skipped.missing++; continue; }
    findings.push(...sensitiveNameFindings(rel));
    if (st.size > MAX_FILE_BYTES) { skipped.large++; continue; }
    const buf = readFileSync(abs);
    if (isBinary(buf)) { skipped.binary++; continue; }
    findings.push(...scanText(rel, buf.toString("utf8")));
  }
  return { findings, skipped };
}

export function formatFinding(f) {
  return `${f.path}${f.line ? `:${f.line}` : ""}  [${f.rule}] ${f.label}  (fp=${f.fp})`;
}

export function main(argv, { root = ROOT, env = process.env } = {}) {
  const known = new Set(["--diff", "--json", "--list-rules", "--verbose", "--help", "-h"]);
  for (const [i, a] of argv.entries()) {
    if (a.startsWith("-") && !known.has(a)) { console.error(`Tham số lạ: ${a}`); return 2; }
    if (a === "--diff" && (!argv[i + 1] || argv[i + 1].startsWith("-"))) { console.error("Thiếu giá trị cho --diff <base>"); return 2; }
  }
  if (argv.includes("--help") || argv.includes("-h")) { console.log("Cách dùng: node scripts/secret-scan.mjs [--diff <base>] [--json] [--verbose] [--list-rules]"); return 0; }
  if (argv.includes("--list-rules")) {
    for (const r of RULES) console.log(`${r.id}\t${r.label}`);
    for (const s of SENSITIVE_NAMES) console.log(`${s.id}\t${s.label}`);
    return 0;
  }
  const diffBase = argv.includes("--diff") ? argv[argv.indexOf("--diff") + 1] : null;

  let allow;
  try {
    const p = join(root, ALLOWLIST_FILE);
    allow = parseAllowlist(existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : { allow: [] });
  } catch (e) { console.error(`Danh sách cho phép không hợp lệ: ${e.message}`); return 2; }

  let files;
  try { files = diffBase ? changedFiles(root, diffBase) : trackedFiles(root); } catch (e) { console.error(`Không chạy được git: ${String(e.stderr || e.message).trim()}`); return 2; }

  const { findings, skipped } = scanFiles(root, files);
  const { blocked, allowed, unused } = applyAllowlist(findings, allow);
  const unusedWarn = diffBase ? [] : unused; // quét một phần thì mục không dùng là bình thường

  if (argv.includes("--json")) {
    console.log(JSON.stringify({ scanned: files.length, skipped, blocked, allowed: allowed.map(({ path, line, rule, fp, reason, by }) => ({ path, line, rule, fp, reason, by })), unusedAllow: unusedWarn.map((a) => ({ path: a.path, rule: a.rule, fingerprint: a.fingerprint })) }, null, 2));
  } else {
    console.log(`Quét bí mật: ${files.length} tệp${diffBase ? ` (diff so với ${diffBase})` : " được git theo dõi"} · bỏ qua nhị phân ${skipped.binary}, quá lớn ${skipped.large}, không còn ${skipped.missing} · luật ${RULES.length} mẫu + ${SENSITIVE_NAMES.length} tên tệp`);
    if (argv.includes("--verbose")) for (const a of allowed) console.log(`  cho phép: ${formatFinding(a)} — ${a.by === "inline" ? "ghi chú tại dòng" : "allowlist"}: ${a.reason}`);
    else if (allowed.length) {
      const per = new Map();
      for (const a of allowed) per.set(a.path, (per.get(a.path) ?? 0) + 1);
      console.log(`Đã cho phép ${allowed.length} giá trị giả ở ${per.size} tệp (lý do trong ${ALLOWLIST_FILE}; xem chi tiết bằng --verbose):`);
      for (const [p, n] of per) console.log(`  ${p}: ${n}`);
    }
    for (const a of unusedWarn) console.warn(`  CẢNH BÁO: mục allowlist không còn khớp gì (xóa đi): ${a.path} [${a.rule ?? a.fingerprint}]`);
    if (blocked.length === 0) console.log("Không có phát hiện chưa được cho phép.");
    else {
      console.log(`CÓ ${blocked.length} PHÁT HIỆN CHƯA ĐƯỢC CHO PHÉP (giá trị không được in; xem tệp:dòng):`);
      for (const f of blocked) {
        console.log(`  ${formatFinding(f)}`);
        if (env.GITHUB_ACTIONS) console.log(`::error file=${f.path}${f.line ? `,line=${f.line}` : ""}::Phát hiện bí mật [${f.rule}] ${f.label}. Xóa/đổi khóa này; nếu là giá trị giả thì thêm vào ${ALLOWLIST_FILE} kèm lý do.`);
      }
      console.log("Khóa đã lộ trong lịch sử git coi như đã bị lộ: THU HỒI/XOAY khóa, đừng chỉ xóa khỏi tệp.");
    }
  }
  if (env.GITHUB_STEP_SUMMARY) {
    try {
      const body = blocked.length ? blocked.map(formatFinding).join("\n") : "Không có phát hiện chưa được cho phép.";
      writeFileSync(env.GITHUB_STEP_SUMMARY, `### Quét bí mật\n\n\`\`\`\n${files.length} tệp quét · ${allowed.length} được cho phép\n${body}\n\`\`\`\n`, { flag: "a" });
    } catch { /* không có thư mục tóm tắt */ }
  }
  return blocked.length ? 1 : 0;
}

const sameFile = (a, b) => (process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b);
if (process.argv[1] && sameFile(resolve(process.argv[1]), fileURLToPath(import.meta.url))) process.exit(main(process.argv.slice(2)));
