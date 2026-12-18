#!/usr/bin/env node
// Đo "nghe đúng tên ứng dụng" từ kết quả `stt-bench run` (chữ đã lưu, không chạy lại whisper):
//   node scripts/stt-bench/app-eval.mjs r1.json [r2.json …] [--dist dist/main] [--apps scripts/stt-bench/apps.mock.json]
// Với mỗi câu có `app` (lệnh mở ứng dụng):
//   - tên nghe đúng  = chữ nhận dạng chứa đúng tên ứng dụng (bỏ dấu, không phân biệt hoa thường, bỏ khoảng trắng; vd "note pad" ≠ "Notepad" NHƯNG "notepad" = "Notepad");
//   - hiểu đúng lệnh = resolveOpenCommand(chữ) trả về CHÍNH XÁC ứng dụng đó (sau khớp mờ) — đây là thứ quyết định người dùng có mở được app;
//   - mở nhầm        = trả về ứng dụng KHÁC (tệ hơn không hiểu);
// Với câu không có `app` (lệnh thường): "kích nhầm" = có ứng dụng được trả về.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ROOT = resolve(fileURLToPath(import.meta.url), "..", "..", "..");
const argv = process.argv.slice(2);
const flag = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : d; };
const dist = resolve(flag("dist", join(ROOT, "dist", "main")));
const appsFile = resolve(flag("apps", join(ROOT, "scripts/stt-bench/apps.mock.json")));
const files = argv.filter((a, i) => !a.startsWith("--") && !["--dist", "--apps"].includes(argv[i - 1]));
const I = require(join(dist, "core", "voice-intent.js"));
const A = require(join(dist, "core", "app-match.js"));
const mock = JSON.parse(readFileSync(appsFile, "utf8"));
const apps = [...mock.builtin.map((label) => ({ label, source: "builtin" })), ...mock.startMenu.map((label) => ({ label, source: "index" }))];
const flat = (s) => A.fold(s).replace(/ /g, "");
const pct = (a, b) => (b ? ((a / b) * 100).toFixed(1).padStart(5) + "%" : "    -");
const line = (c) => "| " + c.join(" | ") + " |";

console.log(line(["cấu hình", "nhóm", "n lệnh mở app", "tên nghe đúng (thô)", "hiểu đúng app", "mở nhầm app khác", "không hiểu", "kích nhầm / câu thường"]));
console.log(line(Array(8).fill("---")));
for (const res of files.flatMap((f) => JSON.parse(readFileSync(f, "utf8")))) {
  for (const grp of ["all", "enapp", "viapp", "mix", "vnen"]) {
    const rows = res.rows.filter((r) => r.set !== "neg" && (grp === "all" || r.cat === grp));
    const withApp = rows.filter((r) => r.app), without = rows.filter((r) => !r.app && grp === "all");
    let heard = 0, right = 0, wrong = 0;
    for (const r of withApp) {
      const hyp = r.hyp ?? "";
      const names = A.nameVariants ? [flat(r.app.replace(/ \(.*\)/, ""))] : [];
      if (names.some((n) => flat(hyp).includes(n))) heard++;
      const o = I.resolveOpenCommand(hyp, apps, { loose: true });
      if (o?.match.app.label === r.app) right++; else if (o) wrong++;
    }
    const fp = without.filter((r) => I.resolveOpenCommand(r.hyp ?? "", apps, { loose: true })).length;
    console.log(line([res.label, grp, withApp.length, pct(heard, withApp.length), pct(right, withApp.length), pct(wrong, withApp.length), pct(withApp.length - right - wrong, withApp.length), grp === "all" ? `${fp}/${without.length}` : ""]));
  }
}
