// Ghi lại tổng kiểm (SHA-256) của fixture API v1 vào tests/la-contract/fixtures/FROZEN.json.
// CHỈ chạy khi cố ý đổi fixture — mà với API v1, đổi fixture hợp lệ/không hợp lệ đã có nghĩa là PHÁ VỠ TƯƠNG THÍCH (xem docs/live-activity-api.md, mục 17).
//   node tests/la-contract/freeze.mjs
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
const out = {};
for (const kind of ["valid", "invalid"]) {
  for (const f of readdirSync(join(dir, kind)).filter((x) => x.endsWith(".json")).sort()) {
    const canon = JSON.stringify(JSON.parse(readFileSync(join(dir, kind, f), "utf8")));
    out[`${kind}/${f}`] = createHash("sha256").update(canon, "utf8").digest("hex");
  }
}
writeFileSync(join(dir, "FROZEN.json"), JSON.stringify(out, null, 2) + "\n");
console.log(Object.keys(out).length + " fixture đã đóng băng");
