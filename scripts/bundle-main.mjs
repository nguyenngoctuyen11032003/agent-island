#!/usr/bin/env node
// Gộp mã tiến trình chính (dist/main/**, ~550 tệp do tsc sinh) thành MỘT tệp cho bản đóng gói: mở app chỉ đọc 1 tệp thay vì ~480
// (mỗi tệp trong asar còn phải tra cứu + kiểm băm + tự biên dịch). Số đo: NOTES/perf-sau.md.
//   node scripts/bundle-main.mjs            (cần đã `npm run build:main`; electron-builder tự gọi qua scripts/before-pack.cjs)
// Sinh ra: dist/main/main/khoi-dong.js (điểm vào của bản đóng gói, xem extraMetadata.main) → bật bộ đệm biên dịch rồi nạp ung-dung.js.
// Bản chạy từ mã nguồn vẫn dùng dist/main/main/index.js (từng tệp rời) nên công cụ thử `require` từng mô-đun không đổi.
// Gộp từ mã CommonJS ĐÃ biên dịch: mỗi mô-đun vẫn là một hàm riêng, chạy lười đúng thứ tự require cũ (kể cả require trong hàm, vòng lặp nhập).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

export const BUNDLE = "ung-dung.js", ENTRY = "khoi-dong.js";
/** Nạp trước bundle bằng tệp rời (bộ đệm biên dịch phải bật TRƯỚC khi nạp bundle; mốc khởi động dùng chung một bản). */
const SEPARATE = ["app/compile-cache.js", "app/startup-marks.js"];
/** Gói ngoài của tiến trình chính, vẫn nằm trong node_modules của asar. */
export const EXTERNALS = ["electron", "qrcode-generator"];

export async function bundleMain(root = resolve(dirname(fileURLToPath(import.meta.url)), "..")) {
  const base = join(root, "dist", "main", "main"), entry = join(base, "index.js");
  if (!existsSync(entry)) throw new Error("Chưa build tiến trình chính (npm run build:main).");
  const separate = new Map(SEPARATE.map((f) => [join(base, f).toLowerCase(), `./${f}`]));
  const r = await build({
    entryPoints: [entry], outfile: join(base, BUNDLE), bundle: true, platform: "node", format: "cjs", target: "node22", metafile: true, write: true, logLevel: "silent",
    external: EXTERNALS, charset: "utf8", legalComments: "none",
    // Bỏ khoảng trắng và chú thích (nhẹ hơn ~1 MB, ít RAM giữ mã nguồn hơn); GIỮ tên hàm và ngắt dòng để nhật ký lỗi còn đọc được.
    minifyWhitespace: true, lineLimit: 240,
    plugins: [{
      name: "giu-duong-dan",
      setup(b) {
        b.onResolve({ filter: /^\./ }, (a) => { const p = separate.get(join(a.resolveDir, a.path.replace(/(\.js)?$/, ".js")).toLowerCase()); return p ? { path: p, external: true } : undefined; });
        // __dirname phải vẫn là thư mục của TỆP GỐC (preload.js, renderer, build/…), không phải thư mục của bundle.
        b.onLoad({ filter: /\.js$/ }, (a) => {
          const src = readFileSync(a.path, "utf8");
          if (/\b__filename\b/.test(src)) throw new Error(`${a.path} dùng __filename: bundle không giữ được, hãy dùng __dirname`);
          const rel = relative(base, dirname(a.path)).split("\\").join("/");
          return { loader: "js", contents: rel ? src.replace(/\b__dirname\b/g, `require("node:path").join(__dirname, ${JSON.stringify(rel)})`) : src };
        });
      },
    }],
  });
  if (r.warnings.length) throw new Error("Gộp tiến trình chính có cảnh báo: " + r.warnings.map((w) => `${w.location?.file ?? ""}: ${w.text}`).join("; "));
  writeFileSync(join(base, ENTRY), `"use strict";\nrequire("./app/compile-cache.js");\nrequire("./${BUNDLE}");\n`);
  const out = Object.values(r.metafile.outputs)[0];
  return { modules: Object.keys(r.metafile.inputs).length, bytes: out.bytes, imports: [...new Set(out.imports.filter((i) => i.external).map((i) => i.path))].sort() };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  bundleMain().then((r) => console.log(`Gộp ${r.modules} mô-đun → ${BUNDLE} (${Math.round(r.bytes / 1024)} KB)`), (e) => { console.error(e.message); process.exit(1); });
}
