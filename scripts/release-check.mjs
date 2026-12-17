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
import { createPublicKey, verify } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { canonicalPayload } from "./make-update-manifest.mjs";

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

function strictB64(s) {
  if (typeof s !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(s)) return null;
  const b = Buffer.from(s, "base64");
  return b.toString("base64") === s ? b : null;
}

/** Trả về { errors, warnings } cho latest.json đã tạo. */
export function checkSigning(manifestPath, root = process.cwd()) {
  const errors = [], warnings = [];
  const key = readConfiguredPublicKey(root);
  if (key === null) return { errors: ["Không tìm thấy UPDATE_PUBLIC_KEY trong src/main/updater.ts"], warnings };
  let m;
  try { m = JSON.parse(readFileSync(manifestPath, "utf8")); } catch (e) { return { errors: [`Không đọc được ${manifestPath}: ${e.message}`], warnings }; }
  if (key === "") {
    warnings.push(m.sig ? "latest.json có chữ ký nhưng UPDATE_PUBLIC_KEY còn trống: app chưa kiểm chữ ký (xem docs/releases/SIGNING.md)" : "UPDATE_PUBLIC_KEY còn trống và latest.json chưa ký: app chỉ kiểm SHA-256 qua HTTPS");
    return { errors, warnings };
  }
  const raw = strictB64(key);
  if (!raw || raw.length !== 32) return { errors: ["UPDATE_PUBLIC_KEY trong src/main/updater.ts hỏng (cần base64 của đúng 32 byte): app sẽ từ chối mọi bản cập nhật"], warnings };
  if (!m.sig) return { errors: ["UPDATE_PUBLIC_KEY đã điền nhưng latest.json KHÔNG có chữ ký (thiếu secret UPDATE_SIGNING_KEY?): mọi app đã cài sẽ từ chối bản này"], warnings };
  const sig = strictB64(m.sig);
  let ok = false;
  try {
    const pub = createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), raw]), format: "der", type: "spki" });
    ok = !!sig && sig.length === 64 && verify(null, Buffer.from(canonicalPayload(m), "utf8"), pub, sig);
  } catch { ok = false; }
  if (!ok) errors.push("Chữ ký trong latest.json KHÔNG khớp UPDATE_PUBLIC_KEY (secret UPDATE_SIGNING_KEY là khóa khác?): mọi app đã cài sẽ từ chối bản này");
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
