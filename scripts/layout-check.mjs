#!/usr/bin/env node
// Kiểm tra BỐ CỤC island bằng khung dựng cô lập (UX-C, vùng ux-layout-island): dựng các thành phần THẬT (Pill, thông báo, bong bóng,
// trang chủ, mọi tab) với dữ liệu giả ở nhiều trạng thái, đo getBoundingClientRect, tìm: chồng đè, dính sát, khoảng trống bất thường,
// tràn khung/chạm mép, chữ bị cắt, lệch dòng, lệch giữa; chụp ảnh để XEM bằng mắt. Không phụ thuộc npm mới (dùng vite có sẵn để đóng gói
// khung dựng, app Electron đã build + thư viện scripts/visual/lib.mjs để chạy cô lập qua CDP).
//
//   npm run build && node scripts/layout-check.mjs                       # mọi cảnh, vi+en, chữ 100% và 200%, ảnh DPR 1 và 2
//   node scripts/layout-check.mjs --only pill --langs vi --scales 100 --dprs 1 --out <thư mục>
//   node scripts/layout-check.mjs --list                                  # liệt kê mã cảnh
//
// Tùy chọn: --langs vi,en  --scales 100,200  --dprs 1,2  --only <chuỗi con của mã cảnh, nhiều giá trị cách nhau dấu phẩy>
//           --legacy (tái hiện cách đo/chiều cao cũ trước UX-C: chỉ dùng để chụp số đo "trước" khi đã `git stash` mã sửa)  --dump (ghi cây hộp bao từng cảnh vào <out>/dump)  --out <thư mục ảnh + report.json>  --no-shots (chỉ đo)  --no-fail (luôn thoát 0)  --sheet (ghép ảnh mỗi nhóm thành một tấm)
// Mã thoát: 0 không lỗi; 1 có lỗi bố cục; 2 lỗi hạ tầng.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { decodePng, encodePng } from "./visual/png.mjs";
import { ROOT, launchApp, pageClient, sleep, waitFor } from "./visual/lib.mjs";
import { COLLECT_SRC } from "./layout/collect.mjs";
import { analyze, rowGaps } from "./layout/geometry.mjs";

const argv = process.argv.slice(2);
const flag = (k) => argv.includes(`--${k}`);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : d; };
const list = (k, d) => opt(k, d).split(",").map((s) => s.trim()).filter(Boolean);
const LANGS = list("langs", "vi,en");
const SCALES = list("scales", "100,200").map(Number);
const DPRS = list("dprs", "1,2").map(Number);
const ONLY = list("only", "");
const OUT = resolve(opt("out", join(tmpdir(), "agent-island-layout-out")));
const SHOTS = !flag("no-shots");
const wanted = (id) => !ONLY.length || ONLY.some((s) => id.includes(s));
const log = (...a) => console.log(...a);

/** Đóng gói khung dựng (IIFE + CSS) bằng vite có sẵn. Trả { js, css }. */
async function buildFixture(dir) {
  const { build } = await import("vite");
  const react = (await import("@vitejs/plugin-react")).default;
  await build({
    configFile: false, root: ROOT, logLevel: "warn", plugins: [react()], define: { "process.env.NODE_ENV": '"production"' },
    build: { outDir: dir, emptyOutDir: true, minify: false, cssCodeSplit: false, sourcemap: false, lib: { entry: join(ROOT, "scripts/layout/fixture.tsx"), formats: ["iife"], name: "LayoutFx", fileName: () => "fx.js" }, rollupOptions: { output: { inlineDynamicImports: true } } },
  });
  const files = readdirSync(dir);
  const cssFile = files.find((f) => f.endsWith(".css"));
  return { js: readFileSync(join(dir, "fx.js"), "utf8"), css: cssFile ? readFileSync(join(dir, cssFile), "utf8") : "" };
}

const SETTLE_CSS = `*,*::before,*::after{animation-duration:.001s!important;animation-delay:0s!important;animation-iteration-count:1!important;animation-fill-mode:both!important;transition-duration:0s!important;transition-delay:0s!important;caret-color:transparent!important;scroll-behavior:auto!important}
/* vòng thở của ảnh bìa nhạc đổi hộp đo theo thời điểm lấy mẫu → tắt để phép đo ổn định */
.cover,.cover.on{animation:none!important}
/* con trỏ chuột thật của máy có thể nằm trên cửa sổ đo: hàng dưới con trỏ rơi vào trạng thái rê nên kết quả đổi theo từng lần chạy. Trạng thái rê/focus có cảnh riêng (*-focus). */
#__fx,#__fx *{pointer-events:none!important}
html{background:#3a3d46!important} #root{display:none!important}
html.fx-full .expanded{max-height:none!important}`;

async function frameRect(c) {
  return JSON.parse(await c.eval(`JSON.stringify((() => { const e = document.querySelector('#__fx .iv-frame'); if (!e) return null; const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })())`));
}
async function settle(c) {
  let last = "", same = 0;
  for (let i = 0; i < 80 && same < 4; i++) {
    const cur = JSON.stringify(await frameRect(c)) + (await c.eval("document.querySelector('#__fx .iv-frame')?.scrollHeight + ':' + document.querySelector('#__fx .iv-frame')?.querySelectorAll('*').length"));
    if (cur === last && !cur.startsWith("null")) same++; else { same = 0; last = cur; }
    await sleep(70);
  }
}

async function shoot(c, vp, dpr, margin = { x: 16, y: 10 }) {
  const r = await frameRect(c);
  await c.send("Emulation.setDeviceMetricsOverride", { width: vp.w, height: vp.h, deviceScaleFactor: dpr, mobile: false });
  await sleep(60);
  const [x0, y0, w, h] = r;
  const x = Math.max(0, Math.floor(x0 - margin.x)), y = Math.max(0, Math.floor(y0 - margin.y));
  const clip = { x, y, width: Math.min(vp.w - x, Math.ceil(w + margin.x * 2)), height: Math.min(vp.h - y, Math.ceil(h + margin.y * 2)), scale: 1 };
  const shot = await c.send("Page.captureScreenshot", { format: "png", clip, fromSurface: true });
  return decodePng(Buffer.from(shot.data, "base64"));
}

/** Ghép các ảnh theo cột dọc (nhãn không vẽ: tên theo thứ tự trong `names`). */
function sheet(images) {
  const pad = 8;
  const W = Math.max(...images.map((i) => i.width)) + pad * 2;
  const H = images.reduce((t, i) => t + i.height + pad, pad);
  const data = Buffer.alloc(W * H * 4);
  for (let i = 0; i < W * H; i++) { data[i * 4] = 0x3a; data[i * 4 + 1] = 0x3d; data[i * 4 + 2] = 0x46; data[i * 4 + 3] = 255; }
  let y = pad;
  for (const im of images) {
    for (let row = 0; row < im.height; row++) Buffer.from(im.data.buffer, im.data.byteOffset + row * im.width * 4, im.width * 4).copy(data, ((y + row) * W + pad) * 4);
    y += im.height + pad;
  }
  return { width: W, height: H, data };
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const work = mkdtempSync(join(tmpdir(), "agent-island-layout-fx-"));
  let app = null;
  const report = { when: new Date().toISOString(), langs: LANGS, scales: SCALES, dprs: DPRS, scenes: [] };
  let failed = 0;
  try {
    log("Đóng gói khung dựng …");
    const fx = await buildFixture(work);
    log(`Khởi động app cô lập …`);
    app = await launchApp({ language: "vi", config: { collapseSec: 3600 }, log });
    const c = await pageClient(app, /index\.html/);
    await waitFor(c, "!!document.querySelector('.island')", 20_000, "island hiện ra");
    // Thay CSS của trang bằng CSS đóng gói kèm (cùng thứ tự nạp với main.tsx) và nạp khung dựng.
    await c.eval(`(() => { for (const n of document.querySelectorAll('link[rel=stylesheet], style')) n.remove(); const s = document.createElement('style'); s.id = '__fxcss'; s.textContent = ${JSON.stringify(fx.css)}; document.head.appendChild(s); const t = document.createElement('style'); t.id = '__visual'; t.textContent = ${JSON.stringify(SETTLE_CSS)}; document.head.appendChild(t); })()`);
    await c.eval(fx.js);
    if (flag("legacy")) await c.eval("window.__fxLegacy = true");
    await c.eval("window.__fx.prepare()");
    const ids = JSON.parse(await c.eval("JSON.stringify(window.__fx.ids())"));
    const all = [...ids.pills, ...ids.notices, ...ids.bubbles, ...ids.expanded];
    if (flag("list")) { log(all.join("\n")); return; }
    const vp = { w: 820, h: 760 };
    await c.send("Emulation.setDeviceMetricsOverride", { width: vp.w, height: vp.h, deviceScaleFactor: 1, mobile: false });
    await c.eval("document.fonts ? document.fonts.ready.then(() => true) : true");
    const groups = new Map();
    for (const lang of LANGS) for (const scale of SCALES) {
      for (const id of all) {
        if (!wanted(id)) continue;
        const tag = `${lang}-${scale}`;
        try {
          const full = id.startsWith("expfull-");
          const vpH = full ? 1640 : 760;
          await c.send("Emulation.setDeviceMetricsOverride", { width: vp.w, height: vpH, deviceScaleFactor: 1, mobile: false });
          await c.eval(`window.__fx.mount(${JSON.stringify(id)}, { lang: ${JSON.stringify(lang)}, textScale: ${scale / 100} })`);
          await settle(c);
          const data = await c.eval(`(${COLLECT_SRC})('#__fx .iv-frame')`);
          const res = analyze(data);
          if (flag("dump") && wanted(id)) { mkdirSync(join(OUT, "dump"), { recursive: true }); writeFileSync(join(OUT, "dump", `${lang}-${scale}-${id}.json`), JSON.stringify(data.nodes.map((n) => ({ id: n.id, p: n.parent, l: n.label, r: n.rect, vb: n.vb, tr: n.tr, d: n.display, pos: n.position })), null, 0)); }
          const rec = { id, lang, scale, frame: data.frame, issues: res.issues, truncated: res.truncated, gaps: Object.fromEntries(["pill", "pl", "pr", "ros-badge"].map((k) => [k, rowGaps(data, k)])) };
          report.scenes.push(rec);
          if (res.issues.length) { failed++; log(`  LỖI  ${lang}/${scale}% ${id}: ${res.issues.map((i) => `${i.kind}[${i.where ?? `${i.a} × ${i.b}`}${i.gap !== undefined ? ` gap=${i.gap}` : ""}${i.left !== undefined ? ` l=${i.left} r=${i.right}` : ""}${i.w !== undefined ? ` ${i.w}×${i.h}` : ""}]`).join("; ")}`); }
          if (SHOTS) {
            for (const dpr of DPRS) {
              const png = await shoot(c, { w: vp.w, h: vpH }, dpr);
              const file = join(OUT, "shots", lang, `${scale}`, `${dpr}x`, `${id}.png`);
              mkdirSync(dirname(file), { recursive: true });
              writeFileSync(file, encodePng(png));
              if (flag("sheet")) { const k = `${tag}-${dpr}x-${id.split("-")[0]}`; (groups.get(k) ?? groups.set(k, []).get(k)).push(png); }
            }
            await c.send("Emulation.setDeviceMetricsOverride", { width: vp.w, height: vpH, deviceScaleFactor: 1, mobile: false });
          }
        } catch (e) { failed++; log(`  LỖI HẠ TẦNG ${lang}/${scale}% ${id}: ${e.message}`); report.scenes.push({ id, lang, scale, error: String(e.message) }); }
      }
    }
    for (const [k, imgs] of groups) writeFileSync(join(OUT, `sheet-${k}.png`), encodePng(sheet(imgs)));
    c.close();
  } finally {
    writeFileSync(join(OUT, "report.json"), JSON.stringify(report, null, 2));
    if (app) await app.close();
    rmSync(work, { recursive: true, force: true });
  }
  const n = report.scenes.length;
  log(`\nTổng ${n} lượt đo (${LANGS.join("/")} × chữ ${SCALES.join("/")}%): ${failed} lượt có lỗi. Báo cáo: ${join(OUT, "report.json")}${SHOTS ? `; ảnh: ${join(OUT, "shots")}` : ""}`);
  process.exit(failed && !flag("no-fail") ? 1 : 0);
}
main().catch((e) => { console.error("Lỗi hạ tầng:", e?.stack ?? e); process.exit(2); });
