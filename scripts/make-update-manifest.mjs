#!/usr/bin/env node
// Tạo <installer>.sha256 và latest.json cho bộ cập nhật trong app (src/main/updater.ts).
//   node scripts/make-update-manifest.mjs --file release/Agent-Island-Setup-0.2.0.exe --version 0.2.0 \
//        --url https://github.com/<owner>/<repo>/releases/download/v0.2.0/Agent-Island-Setup-0.2.0.exe \
//        [--notes docs/releases/v0.2.0.md] [--out latest.json]
// Ký Ed25519 nếu có biến môi trường UPDATE_SIGNING_KEY (khóa riêng PKCS#8 PEM, lưu ở GitHub secret);
// không có khóa → manifest không có "sig" (app chỉ kiểm SHA-256 qua HTTPS, ghi rõ trong ghi chú phát hành).
import { createHash, createPrivateKey, sign } from "node:crypto";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { pathToFileURL } from "node:url";

/** Phải trùng canonicalPayload() trong src/core/update-verify.ts (test tests/release/scripts.test.ts kiểm tra). */
export function canonicalPayload(m) {
  const fields = [m.version, m.url, m.sha256, String(m.size)];
  // Trường chứa xuống dòng làm ranh giới trường nhập nhằng: không bao giờ ký chuỗi như vậy.
  for (const f of fields) if (typeof f !== "string" || /[\r\n]/.test(f)) throw new Error("canonicalPayload: trường chứa xuống dòng hoặc không phải chuỗi");
  return `agent-island-update/1\n${fields.join("\n")}`;
}

export function sha256OfFile(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

export function buildManifest({ file, version, url, notes, signingKeyPem, releasedAt = new Date().toISOString() }) {
  const m = { version, url, sha256: sha256OfFile(file), size: statSync(file).size, releasedAt };
  if (notes) m.notes = notes.slice(0, 20000);
  if (signingKeyPem) m.sig = sign(null, Buffer.from(canonicalPayload(m), "utf8"), createPrivateKey(signingKeyPem)).toString("base64");
  return m;
}

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const file = arg("file"), version = arg("version"), url = arg("url");
  if (!file || !version || !url) { console.error("Cần --file, --version, --url"); process.exit(2); }
  const notesFile = arg("notes");
  const m = buildManifest({ file, version, url, notes: notesFile ? readFileSync(notesFile, "utf8") : undefined, signingKeyPem: process.env.UPDATE_SIGNING_KEY || undefined });
  writeFileSync(`${file}.sha256`, `${m.sha256}  ${basename(file)}\n`);
  writeFileSync(arg("out") ?? "latest.json", JSON.stringify(m, null, 2) + "\n");
  console.log(`✓ ${basename(file)} ${m.size} byte sha256=${m.sha256}${m.sig ? " (đã ký Ed25519)" : " (CHƯA ký: thiếu UPDATE_SIGNING_KEY)"}`);
}
