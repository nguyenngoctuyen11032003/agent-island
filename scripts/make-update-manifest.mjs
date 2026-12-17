#!/usr/bin/env node
// Tạo <installer>.sha256 và latest.json cho bộ cập nhật trong app (src/main/updater.ts).
//   node scripts/make-update-manifest.mjs --file release/Agent-Island-Setup-0.2.0.exe --version 0.2.0 \
//        --url https://github.com/<owner>/<repo>/releases/download/v0.2.0/Agent-Island-Setup-0.2.0.exe \
//        [--notes docs/releases/v0.2.0.md] [--out latest.json] \
//        [--scheme 2|1] [--seq N] [--valid-days 60] [--released-at 2026-12-20T00:00:00.000Z]
// Làm mới (ký lại manifest của bản ĐÃ phát hành để gia hạn expiresAt, seq tăng, không cần tệp trình cài):
//   node scripts/make-update-manifest.mjs --refresh latest.json [--out latest.json] [--valid-days 60]
//
// Lược đồ (mặc định v2 = "agent-island-update/2"): ký version, url, sha256, size, seq, expiresAt, releasedAt, notes.
//   --scheme 1 phát lược đồ cũ (chỉ ký version, url, sha256, size) để tương thích app cũ; app mới ghi cảnh báo "lược đồ cũ".
//   seq mặc định = số giây Unix của releasedAt (tăng dần theo thời gian mà không cần lưu bộ đếm); expiresAt = releasedAt + valid-days
//   (mặc định 60, tối đa 90 ngày = UPDATE_MAX_VALIDITY_DAYS; app từ chối hạn xa hơn).
// Ký Ed25519 nếu có biến môi trường UPDATE_SIGNING_KEY (khóa riêng PKCS#8 PEM, lưu ở GitHub secret);
// không có khóa → manifest không có "sig" (app chỉ kiểm SHA-256 qua HTTPS, ghi rõ trong ghi chú phát hành).
import { createHash, createPrivateKey, sign } from "node:crypto";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { pathToFileURL } from "node:url";

export const SCHEME_V1 = "agent-island-update/1";
export const SCHEME_V2 = "agent-island-update/2";
export const MAX_VALIDITY_DAYS = 90;
const DAY_MS = 86_400_000;

function line(f, name) {
  // Trường chứa xuống dòng làm ranh giới trường nhập nhằng: không bao giờ ký chuỗi như vậy.
  if (typeof f !== "string" || /[\r\n]/.test(f)) throw new Error(`canonicalPayload: trường ${name} chứa xuống dòng hoặc không phải chuỗi`);
  return f;
}

/** Phải trùng canonicalPayload() trong src/core/update-verify.ts (test tests/release/scripts.test.ts kiểm tra). */
export function canonicalPayload(m) {
  if (m.scheme !== undefined && m.scheme !== SCHEME_V1 && m.scheme !== SCHEME_V2) throw new Error("canonicalPayload: lược đồ lạ");
  if (m.scheme !== SCHEME_V2) {
    const fields = [m.version, m.url, m.sha256, String(m.size)];
    for (const f of fields) if (typeof f !== "string" || /[\r\n]/.test(f)) throw new Error("canonicalPayload: trường chứa xuống dòng hoặc không phải chuỗi");
    return `${SCHEME_V1}\n${fields.join("\n")}`;
  }
  if (typeof m.seq !== "number" || !Number.isSafeInteger(m.seq) || m.seq < 1) throw new Error("canonicalPayload: seq không hợp lệ");
  if (m.notes !== undefined && typeof m.notes !== "string") throw new Error("canonicalPayload: notes không phải chuỗi");
  const lines = [SCHEME_V2, line(m.version, "version"), line(m.url, "url"), line(m.sha256, "sha256"), line(String(m.size), "size"), String(m.seq), line(m.expiresAt, "expiresAt"), line(m.releasedAt, "releasedAt"), JSON.stringify(m.notes ?? "")];
  return lines.join("\n");
}

export function sha256OfFile(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

function validity(releasedAt, validDays) {
  if (!Number.isInteger(validDays) || validDays < 1 || validDays > MAX_VALIDITY_DAYS) throw new Error(`valid-days phải là số nguyên từ 1 đến ${MAX_VALIDITY_DAYS} (app từ chối hạn dùng xa hơn)`);
  const t = Date.parse(releasedAt);
  if (!Number.isFinite(t)) throw new Error("releasedAt không phải ngày giờ hợp lệ");
  return { releasedAtIso: new Date(t).toISOString(), expiresAt: new Date(t + validDays * DAY_MS).toISOString(), defaultSeq: Math.floor(t / 1000) };
}

function finish(m, signingKeyPem) {
  const payload = canonicalPayload(m); // luôn kiểm (cả khi không ký): không phát manifest mà app/ký đều sẽ từ chối vì xuống dòng
  if (signingKeyPem) m.sig = sign(null, Buffer.from(payload, "utf8"), createPrivateKey(signingKeyPem)).toString("base64");
  return m;
}

export function buildManifest({ file, version, url, notes, signingKeyPem, releasedAt = new Date().toISOString(), scheme = 2, seq, validDays = 60 }) {
  const base = { version, url, sha256: sha256OfFile(file), size: statSync(file).size };
  if (scheme === 1 || scheme === SCHEME_V1) {
    const m = { ...base, releasedAt };
    if (notes) m.notes = notes.slice(0, 20000);
    return finish(m, signingKeyPem);
  }
  if (scheme !== 2 && scheme !== SCHEME_V2) throw new Error("scheme phải là 1 hoặc 2");
  const v = validity(releasedAt, validDays);
  const s = seq ?? v.defaultSeq;
  const m = { scheme: SCHEME_V2, ...base, seq: s, releasedAt: v.releasedAtIso, expiresAt: v.expiresAt };
  if (notes) m.notes = notes.slice(0, 20000);
  return finish(m, signingKeyPem);
}

/** Ký lại manifest của bản đã phát hành (cùng version/url/sha256/size/notes): seq mới, releasedAt = lúc ký, expiresAt mới. Luôn ra v2. */
export function refreshManifest({ previous, signingKeyPem, releasedAt = new Date().toISOString(), validDays = 60, seq }) {
  for (const k of ["version", "url", "sha256", "size"]) if (previous?.[k] === undefined) throw new Error(`manifest cũ thiếu ${k}`);
  const v = validity(releasedAt, validDays);
  const m = { scheme: SCHEME_V2, version: previous.version, url: previous.url, sha256: previous.sha256, size: previous.size, seq: seq ?? v.defaultSeq, releasedAt: v.releasedAtIso, expiresAt: v.expiresAt };
  if (typeof previous.notes === "string" && previous.notes) m.notes = previous.notes.slice(0, 20000);
  if (previous.seq !== undefined && m.seq <= previous.seq) throw new Error(`seq mới (${m.seq}) phải lớn hơn seq của manifest cũ (${previous.seq})`);
  return finish(m, signingKeyPem);
}

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const signingKeyPem = process.env.UPDATE_SIGNING_KEY || undefined;
  const validDays = arg("valid-days") !== undefined ? Number(arg("valid-days")) : 60;
  const schemeArg = arg("scheme");
  const scheme = schemeArg === undefined ? 2 : Number(schemeArg);
  const seq = arg("seq") !== undefined ? Number(arg("seq")) : undefined;
  const releasedAt = arg("released-at") ?? new Date().toISOString();
  const refresh = arg("refresh");
  try {
    if (refresh) {
      const m = refreshManifest({ previous: JSON.parse(readFileSync(refresh, "utf8")), signingKeyPem, releasedAt, validDays, seq });
      writeFileSync(arg("out") ?? refresh, JSON.stringify(m, null, 2) + "\n");
      console.log(`✓ làm mới manifest ${m.version} seq=${m.seq} hết hạn ${m.expiresAt}${m.sig ? " (đã ký Ed25519)" : " (CHƯA ký: thiếu UPDATE_SIGNING_KEY)"}`);
    } else {
      const file = arg("file"), version = arg("version"), url = arg("url");
      if (!file || !version || !url) { console.error("Cần --file, --version, --url (hoặc --refresh <latest.json>)"); process.exit(2); }
      if (![1, 2].includes(scheme)) { console.error("--scheme phải là 1 hoặc 2"); process.exit(2); }
      const notesFile = arg("notes");
      const m = buildManifest({ file, version, url, notes: notesFile ? readFileSync(notesFile, "utf8") : undefined, signingKeyPem, releasedAt, scheme, seq, validDays });
      writeFileSync(`${file}.sha256`, `${m.sha256}  ${basename(file)}\n`);
      writeFileSync(arg("out") ?? "latest.json", JSON.stringify(m, null, 2) + "\n");
      console.log(`✓ ${basename(file)} ${m.size} byte sha256=${m.sha256} lược đồ v${scheme}${scheme === 2 ? ` seq=${m.seq} hết hạn ${m.expiresAt}` : " (cũ)"}${m.sig ? " (đã ký Ed25519)" : " (CHƯA ký: thiếu UPDATE_SIGNING_KEY)"}`);
    }
  } catch (e) {
    console.error(`✗ ${e.message}`);
    process.exit(1);
  }
}
