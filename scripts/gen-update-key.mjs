#!/usr/bin/env node
// Tạo cặp khóa Ed25519 cho latest.json (một lần, do người phát hành chạy trên máy của mình):
//   node scripts/gen-update-key.mjs <đường-dẫn-khóa-riêng.pem>
// - Khóa riêng ghi vào tệp (quyền 600). KHÔNG commit; dán nội dung vào GitHub secret UPDATE_SIGNING_KEY rồi xóa tệp.
// - Khóa công khai (base64 32 byte) in ra màn hình: dán vào UPDATE_PUBLIC_KEY trong src/main/updater.ts.
import { generateKeyPairSync } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";

const out = process.argv[2];
if (!out) { console.error("Cách dùng: node scripts/gen-update-key.mjs <tệp-khóa-riêng.pem>"); process.exit(2); }
if (existsSync(out)) { console.error(`${out} đã tồn tại: không ghi đè.`); process.exit(1); }
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
writeFileSync(out, privateKey.export({ format: "pem", type: "pkcs8" }), { mode: 0o600 });
const raw = publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("base64");
console.log(`Khóa riêng: ${out}\nUPDATE_PUBLIC_KEY = "${raw}"`);
