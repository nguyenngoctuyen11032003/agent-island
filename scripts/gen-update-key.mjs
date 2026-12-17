#!/usr/bin/env node
// Tạo cặp khóa Ed25519 cho latest.json (một lần, do người phát hành chạy trên máy của mình):
//   node scripts/gen-update-key.mjs <đường-dẫn-khóa-riêng.pem>   khóa riêng ghi vào tệp NGOÀI thư mục repo (quyền 600)
//   node scripts/gen-update-key.mjs                              không có đường dẫn: in khóa riêng ra stdout MỘT lần
//   thêm --backup để tạo cặp khóa PHỤ (dự trù xoay khóa): in UPDATE_BACKUP_PUBLIC_KEY, khóa riêng CẤT OFFLINE, KHÔNG đặt vào CI.
// - Khóa riêng KHÔNG BAO GIỜ được ghi vào thư mục repo (script từ chối). Dán nội dung vào GitHub secret UPDATE_SIGNING_KEY rồi xóa tệp.
// - Khóa công khai (base64 32 byte, đúng định dạng verifyManifestSignature trong app mong đợi) in ra: dán vào
//   UPDATE_PUBLIC_KEY (khóa chính) hoặc UPDATE_BACKUP_PUBLIC_KEY (khóa phụ, --backup) trong src/main/updater.ts qua một PR.
//   Xem docs/releases/SIGNING.md.
import { generateKeyPairSync } from "node:crypto";
import { existsSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, basename, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** Đường dẫn thật (theo dõi symlink/junction) của tệp, kể cả khi tệp chưa tồn tại: lấy thư mục cha gần nhất có thật. */
function realTarget(p) {
  const abs = resolve(p);
  let dir = dirname(abs);
  const tail = [basename(abs)];
  while (!existsSync(dir)) {
    const up = dirname(dir);
    if (up === dir) break;
    tail.unshift(basename(dir));
    dir = up;
  }
  return join(realpathSync(dir), ...tail);
}

/** true nếu `target` nằm trong (hoặc bằng) thư mục `root`. */
export function isInside(target, root = REPO_ROOT) {
  const rel = relative(realTarget(root), realTarget(target));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

/** Sinh cặp khóa trong bộ nhớ: { privatePem, publicKeyB64 }. */
export function generateUpdateKey() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return {
    privatePem: privateKey.export({ format: "pem", type: "pkcs8" }),
    publicKeyB64: publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("base64"),
  };
}

const WARNING = [
  "CẢNH BÁO: đoạn khóa riêng bên dưới chỉ hiện MỘT lần, không được lưu ở đâu cả.",
  "  - Dán ngay vào GitHub secret UPDATE_SIGNING_KEY, rồi xóa khỏi lịch sử terminal/clipboard.",
  "  - KHÔNG gửi qua chat/email, KHÔNG commit vào repo.",
].join("\n");
const WARNING_BACKUP = [
  "CẢNH BÁO (KHÓA PHỤ): đoạn khóa riêng bên dưới chỉ hiện MỘT lần, không được lưu ở đâu cả.",
  "  - Chép vào nơi cất OFFLINE (ổ USB mã hóa/két mật khẩu), làm ít nhất HAI bản sao ở hai nơi.",
  "  - KHÔNG đặt khóa phụ vào GitHub secret/CI: nó chỉ dùng khi nghi lộ khóa chính (xem docs/releases/SIGNING.md).",
  "  - KHÔNG gửi qua chat/email, KHÔNG commit vào repo.",
].join("\n");

function main(argv) {
  const flags = argv.filter((a) => a.startsWith("-"));
  const paths = argv.filter((a) => !a.startsWith("-"));
  const backup = flags.includes("--backup");
  if (flags.some((f) => f !== "--backup") || paths.length > 1) { console.error("Cách dùng: node scripts/gen-update-key.mjs [--backup] [tệp-khóa-riêng.pem]"); return 2; }
  const out = paths[0];
  if (out) {
    if (isInside(out)) {
      console.error(`Từ chối: ${resolve(out)} nằm trong thư mục repo (${REPO_ROOT}). Khóa riêng phải lưu NGOÀI repo, ví dụ ở thư mục cá nhân của bạn.`);
      return 1;
    }
    if (existsSync(out)) { console.error(`${out} đã tồn tại: không ghi đè.`); return 1; }
  }
  const { privatePem, publicKeyB64 } = generateUpdateKey();
  if (out) {
    writeFileSync(out, privatePem, { mode: 0o600, flag: "wx" });
    console.log(backup
      ? `Khóa riêng PHỤ đã ghi vào: ${resolve(out)} (giữ kín, ngoài repo; CẤT OFFLINE, không đưa vào CI)`
      : `Khóa riêng đã ghi vào: ${resolve(out)} (giữ kín, ngoài repo; dán vào secret UPDATE_SIGNING_KEY rồi xóa hoặc cất kho khóa)`);
  } else {
    console.error(backup ? WARNING_BACKUP : WARNING);
    console.log(privatePem.trimEnd());
  }
  console.log(backup ? `UPDATE_BACKUP_PUBLIC_KEY = "${publicKeyB64}"` : `UPDATE_PUBLIC_KEY = "${publicKeyB64}"`);
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exit(main(process.argv.slice(2)));
