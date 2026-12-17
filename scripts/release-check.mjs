#!/usr/bin/env node
// Kiểm tra trước khi phát hành (CI release.yml chạy với tag, ví dụ v0.2.0):
//   node scripts/release-check.mjs v0.2.0
// - tag đúng dạng vX.Y.Z[-pre] và trùng "version" trong package.json
// - có ghi chú phát hành docs/releases/<tag>.md, không rỗng, không còn chỗ trống của mẫu (TODO)
// Sau khi tạo latest.json (CI chạy thêm):
//   node scripts/release-check.mjs --manifest release/latest.json
// - UPDATE_PUBLIC_KEY trong src/main/updater.ts đã điền → latest.json BẮT BUỘC có sig và sig phải khớp khóa đó
//   (chặn phát hành bản "chưa ký"/ký nhầm khóa mà mọi app đã cài sẽ từ chối).
// - UPDATE_PUBLIC_KEY còn trống → cho qua (app chưa kiểm chữ ký), chỉ in cảnh báo.
// - Manifest v2 ("agent-island-update/2"): kiểm seq/releasedAt/expiresAt đúng như app sẽ kiểm (hạn dùng ≤ 90 ngày, chưa hết hạn),
//   chữ ký khớp khóa CHÍNH hoặc khóa PHỤ (UPDATE_BACKUP_PUBLIC_KEY); ký bằng khóa phụ = đang XOAY khóa → cảnh báo to.
//   Khóa phụ khai báo mà hỏng/trùng khóa chính → dừng.
import { createPublicKey, verify } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { canonicalPayload, SCHEME_V1, SCHEME_V2 } from "./make-update-manifest.mjs";

const TAG = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z.-]+)?$/;

/** Trả về danh sách lỗi (rỗng = đạt). */
export function checkRelease(tag, root = process.cwd()) {
  const errors = [];
  if (!TAG.test(String(tag))) errors.push(`Tag "${tag}" không đúng dạng vX.Y.Z`);
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  if (`v${pkg.version}` !== tag) errors.push(`Tag ${tag} khác version trong package.json (${pkg.version})`);
  const notes = join(root, "docs", "releases", `${tag}.md`);
  if (!existsSync(notes)) errors.push(`Thiếu ghi chú phát hành ${notes}`);
  else {
    const text = readFileSync(notes, "utf8");
    if (text.trim().length < 20) errors.push(`${notes} gần như rỗng`);
    if (/\bTODO\b/.test(text)) errors.push(`${notes} còn TODO của mẫu`);
  }
  return errors;
}

/** Đọc hằng UPDATE_PUBLIC_KEY từ mã nguồn app (null nếu không tìm thấy khai báo). */
export function readConfiguredPublicKey(root = process.cwd()) {
  const src = readFileSync(join(root, "src", "main", "updater.ts"), "utf8");
  const m = /export const UPDATE_PUBLIC_KEY\s*=\s*"([^"]*)"/.exec(src);
  return m ? m[1] : null;
}

/** Đọc hằng UPDATE_BACKUP_PUBLIC_KEY (null nếu mã nguồn chưa có khai báo: cây mã cũ). */
export function readConfiguredBackupKey(root = process.cwd()) {
  const src = readFileSync(join(root, "src", "main", "updater.ts"), "utf8");
  const m = /export const UPDATE_BACKUP_PUBLIC_KEY\s*=\s*"([^"]*)"/.exec(src);
  return m ? m[1] : null;
}

function strictB64(s) {
  if (typeof s !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(s)) return null;
  const b = Buffer.from(s, "base64");
  return b.toString("base64") === s ? b : null;
}

const SPKI = Buffer.from("302a300506032b6570032100", "hex");
const ISO_UTC = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?Z$/;
const DAY_MS = 86_400_000;

function isoMs(s) {
  if (typeof s !== "string") return null;
  const m = ISO_UTC.exec(s);
  if (!m) return null;
  const [y, mo, d, h, mi, se] = m.slice(1, 7).map(Number);
  const t = Date.UTC(y, mo - 1, d, h, mi, se, m[7] ? Number(m[7].padEnd(3, "0")) : 0);
  const dt = new Date(t);
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d && dt.getUTCHours() === h ? t : null;
}

function pubKeyObject(b64) {
  const raw = strictB64(b64);
  if (!raw || raw.length !== 32) return null;
  try { return createPublicKey({ key: Buffer.concat([SPKI, raw]), format: "der", type: "spki" }); } catch { return null; }
}

function verifyWith(m, pub) {
  try {
    const sig = strictB64(m.sig);
    return !!sig && sig.length === 64 && verify(null, Buffer.from(canonicalPayload(m), "utf8"), pub, sig);
  } catch { return false; }
}

/** Kiểm cấu trúc/hạn dùng của manifest v2 giống app (lỗi ở đây = mọi app sẽ từ chối bản này). */
function checkV2(m, now) {
  const errors = [], warnings = [];
  if (!Number.isSafeInteger(m.seq) || m.seq < 1) errors.push("latest.json v2: seq phải là số nguyên ≥ 1");
  const rel = isoMs(m.releasedAt), exp = isoMs(m.expiresAt);
  if (rel === null) errors.push("latest.json v2: releasedAt không phải ISO-8601 UTC (đuôi Z)");
  if (exp === null) errors.push("latest.json v2: expiresAt không phải ISO-8601 UTC (đuôi Z)");
  if (rel !== null && exp !== null) {
    if (exp <= rel) errors.push("latest.json v2: expiresAt không sau releasedAt: app sẽ từ chối (bad-validity)");
    else if (exp - rel > 90 * DAY_MS) errors.push("latest.json v2: hạn dùng quá 90 ngày sau releasedAt: app sẽ từ chối (bad-validity)");
    if (exp <= now) errors.push("latest.json v2: expiresAt đã qua: app sẽ từ chối (expired)");
    else if (exp - now < 14 * DAY_MS) warnings.push("latest.json v2: hạn dùng còn dưới 14 ngày: cần chạy làm mới manifest (make-update-manifest --refresh) trước khi hết hạn");
    if (rel > now + DAY_MS) errors.push("latest.json v2: releasedAt ở tương lai quá 1 ngày (đồng hồ máy ký lệch?): app sẽ từ chối (clock-skew)");
  }
  if (typeof m.notes === "string" && m.notes.length > 20000) errors.push("latest.json v2: notes dài quá 20000 ký tự: app sẽ từ chối");
  return { errors, warnings };
}

/** Trả về { errors, warnings } cho latest.json đã tạo. `now` chỉ để thử. */
export function checkSigning(manifestPath, root = process.cwd(), now = Date.now()) {
  const errors = [], warnings = [];
  const key = readConfiguredPublicKey(root);
  if (key === null) return { errors: ["Không tìm thấy UPDATE_PUBLIC_KEY trong src/main/updater.ts"], warnings };
  const backup = readConfiguredBackupKey(root);
  let m;
  try { m = JSON.parse(readFileSync(manifestPath, "utf8")); } catch (e) { return { errors: [`Không đọc được ${manifestPath}: ${e.message}`], warnings }; }
  if (m.scheme !== undefined && m.scheme !== SCHEME_V1 && m.scheme !== SCHEME_V2) return { errors: [`latest.json có lược đồ lạ "${String(m.scheme).slice(0, 40)}": app sẽ từ chối`], warnings };
  const v2 = m.scheme === SCHEME_V2;
  if (!v2 && (m.seq !== undefined || m.expiresAt !== undefined)) errors.push("latest.json v1 mang seq/expiresAt: lược đồ nhập nhằng, app sẽ từ chối");
  if (v2) { const r = checkV2(m, now); errors.push(...r.errors); warnings.push(...r.warnings); }

  if (key === "") {
    if (backup) errors.push("UPDATE_BACKUP_PUBLIC_KEY đã điền nhưng UPDATE_PUBLIC_KEY còn trống: app sẽ từ chối mọi bản cập nhật (bad-key)");
    warnings.push(m.sig ? "latest.json có chữ ký nhưng UPDATE_PUBLIC_KEY còn trống: app chưa kiểm chữ ký (xem docs/releases/SIGNING.md)" : "UPDATE_PUBLIC_KEY còn trống và latest.json chưa ký: app chỉ kiểm SHA-256 qua HTTPS");
    return { errors, warnings };
  }
  const pub = pubKeyObject(key);
  if (!pub) return { errors: [...errors, "UPDATE_PUBLIC_KEY trong src/main/updater.ts hỏng (cần base64 của đúng 32 byte): app sẽ từ chối mọi bản cập nhật"], warnings };
  let backupPub = null;
  if (backup) {
    backupPub = pubKeyObject(backup);
    if (!backupPub) return { errors: [...errors, "UPDATE_BACKUP_PUBLIC_KEY hỏng (cần base64 của đúng 32 byte): app sẽ từ chối mọi bản cập nhật"], warnings };
    if (backup === key) return { errors: [...errors, "UPDATE_BACKUP_PUBLIC_KEY trùng UPDATE_PUBLIC_KEY (khóa phụ vô dụng): app sẽ từ chối mọi bản cập nhật"], warnings };
  } else if (backup === "") {
    warnings.push("Chưa có khóa phụ (UPDATE_BACKUP_PUBLIC_KEY trống): nếu khóa chính bị lộ sẽ KHÔNG xoay được mà không bắt người dùng cài tay (xem docs/releases/SIGNING.md)");
  }
  if (!m.sig) return { errors: [...errors, "UPDATE_PUBLIC_KEY đã điền nhưng latest.json KHÔNG có chữ ký (thiếu secret UPDATE_SIGNING_KEY?): mọi app đã cài sẽ từ chối bản này"], warnings };
  const byPrimary = verifyWith(m, pub);
  const byBackup = !byPrimary && backupPub !== null && verifyWith(m, backupPub);
  if (!byPrimary && !byBackup) errors.push(`Chữ ký trong latest.json KHÔNG khớp UPDATE_PUBLIC_KEY${backupPub ? " cũng không khớp khóa phụ" : ""} (secret UPDATE_SIGNING_KEY là khóa khác?): mọi app đã cài sẽ từ chối bản này`);
  if (byBackup) warnings.push("latest.json được ký bằng KHÓA PHỤ: app sẽ thu hồi khóa chính ngay khi nhận bản này (quy trình xoay khóa, xem docs/releases/SIGNING.md). Chỉ làm khi đã chủ ý xoay khóa");
  if (!v2) warnings.push("latest.json dùng lược đồ cũ v1 (không có seq/hạn dùng): không chống được phát lại. Dùng --scheme 2 (mặc định) khi không cần tương thích app cũ");
  return { errors, warnings };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  if (process.argv[2] === "--manifest") {
    const { errors, warnings } = checkSigning(process.argv[3] ?? "release/latest.json");
    for (const w of warnings) console.warn(`! ${w}`);
    for (const e of errors) console.error(`✗ ${e}`);
    if (errors.length) process.exit(1);
    console.log("✓ chữ ký latest.json phù hợp với cấu hình khóa trong app");
  } else {
    const errors = checkRelease(process.argv[2] ?? process.env.GITHUB_REF_NAME ?? "");
    for (const e of errors) console.error(`✗ ${e}`);
    if (errors.length) process.exit(1);
    console.log("✓ tag, version và ghi chú phát hành khớp nhau");
  }
}
