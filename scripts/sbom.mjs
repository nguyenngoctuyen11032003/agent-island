#!/usr/bin/env node
// Tạo SBOM CycloneDX từ package-lock.json bằng `npm sbom` có sẵn (không thêm phụ thuộc), rồi KIỂM tệp tạo ra.
// Dùng --package-lock-only: không cần node_modules, kết quả xác định theo lock (chạy được trên runner trống).
//
//   node scripts/sbom.mjs --out sbom/runtime.cdx.json            # chỉ phụ thuộc chạy thật (--omit dev)
//   node scripts/sbom.mjs --out sbom/full.cdx.json --all         # cả phụ thuộc build/dev
// Thoát: 0 ghi được và hợp lệ · 1 npm sbom lỗi hoặc tệp không đạt kiểm.
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Kiểm tối thiểu một BOM CycloneDX: đúng định dạng, có thành phần, mỗi thành phần có tên + phiên bản + purl. */
export function validateSbom(bom) {
  const errs = [];
  if (!bom || typeof bom !== "object") return ["không phải đối tượng JSON"];
  if (bom.bomFormat !== "CycloneDX") errs.push(`bomFormat phải là CycloneDX (đang là ${bom.bomFormat})`);
  if (!/^1\.\d+$/.test(String(bom.specVersion))) errs.push(`specVersion lạ: ${bom.specVersion}`);
  if (!bom.metadata?.component?.name) errs.push("thiếu metadata.component (gói gốc)");
  if (!Array.isArray(bom.components) || bom.components.length === 0) errs.push("không có components");
  else for (const c of bom.components) if (!c.name || !c.version || !c.purl) { errs.push(`thành phần thiếu name/version/purl: ${c.name ?? "?"}`); break; }
  return errs;
}

function main(argv) {
  const arg = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  const out = arg("--out");
  if (!out) { console.error("Thiếu --out <tệp>"); return 1; }
  const all = argv.includes("--all");
  const args = ["sbom", "--sbom-format", "cyclonedx", "--package-lock-only", ...(all ? [] : ["--omit", "dev"])];
  const r = spawnSync("npm", args, { encoding: "utf8", shell: process.platform === "win32", maxBuffer: 128 * 1024 * 1024 });
  if (r.status !== 0) { console.error(`npm sbom lỗi (mã ${r.status}): ${(r.stderr || r.error?.message || "").slice(0, 400)}`); return 1; }
  let bom;
  try { bom = JSON.parse(r.stdout); } catch { console.error("npm sbom không in JSON hợp lệ"); return 1; }
  const errs = validateSbom(bom);
  if (errs.length) { console.error("SBOM không đạt kiểm:\n" + errs.map((e) => "  - " + e).join("\n")); return 1; }
  mkdirSync(dirname(resolve(out)), { recursive: true });
  writeFileSync(out, JSON.stringify(bom, null, 2) + "\n");
  console.log(`SBOM CycloneDX ${bom.specVersion}: ${bom.components.length} thành phần (${all ? "gồm dev" : "chỉ chạy thật"}) → ${out}`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
