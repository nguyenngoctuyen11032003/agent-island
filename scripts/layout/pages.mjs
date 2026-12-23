#!/usr/bin/env node
// Harness ĐO BỐ CỤC các trang NGOÀI island (UX-C, vùng ux-layout-pages): mọi trang Cài đặt, Onboarding (6 bước), Launcher (các trạng thái).
// Chạy app ĐÃ BUILD (dist/) trong môi trường cô lập (scripts/e2e/lib/app.mjs: AGENT_ISLAND_HOME, --user-data-dir, CLAUDE_CONFIG_DIR,
// CODEX_HOME… trỏ vào thư mục tạm; thoát bằng CDP Browser.close) và lái bằng CDP. Mỗi trang/trạng thái: đo bằng measureLayout
// (scripts/layout/pages-measure.mjs: tràn ngang/cắt chữ, giao nhau, dính sát, hàng tràn thẻ, khoảng cách, lề hàng) và (tùy chọn) chụp ảnh.
//
//   npm run build && node scripts/layout/pages.mjs                          # đo tất cả, vi+en, tối+sáng, chữ 100/150/200 %
//   node scripts/layout/pages.mjs --langs vi --schemes dark --scales 100 --scenes settings --only 03,04,21 --shots all --out <thư-mục>
//   node scripts/layout/pages.mjs --json report.json --fail-on error        # mã thoát 1 nếu còn lỗi mức "error"
//
// Tùy chọn: --langs vi,en  --schemes dark,light  --scales 100,150,200  --scenes settings,onboarding,launcher
//           --only <chuỗi con của mã trạng thái, nhiều giá trị cách nhau dấu phẩy>  --shots none|bad|all (mặc định bad)  --out <thư mục>
//           --size <rộng>x<cao>  (kích thước vùng nhìn của Cài đặt/Onboarding, ví dụ 560x440 = nhỏ nhất, 1920x1040 = rất rộng; mặc định: cửa sổ thật)
//           --json <tệp>  --fail-on error|warn|never (mặc định never)  --keep (giữ dữ liệu tạm)  --dpr <số> (mặc định 1)  --quiet
// Mã thoát: 0 đạt; 1 còn phát hiện ở mức --fail-on; 2 lỗi hạ tầng.
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { launchApp, sleep } from "../e2e/lib/app.mjs";
import { measureLayout } from "./pages-measure.mjs";

const argv = process.argv.slice(2);
const flag = (k) => argv.includes(`--${k}`);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : d; };
const list = (k, d) => opt(k, d).split(",").map((s) => s.trim()).filter(Boolean);

const LANGS = list("langs", "vi,en");
const SCHEMES = list("schemes", "dark,light");
const SCALES = list("scales", "100,150,200").map(Number);
const SCENES = list("scenes", "settings,onboarding,launcher");
const ONLY = list("only", "");
const SHOTS = opt("shots", "bad");
const OUT = resolve(opt("out", join(process.env.TEMP || ".", "ai-layout-pages")));
const JSON_OUT = opt("json", "");
const FAIL_ON = opt("fail-on", "never");
const DPR = Number(opt("dpr", "1")) || 1;
const SIZE = (() => { const m = /^(\d+)x(\d+)$/.exec(opt("size", "")); return m ? { width: +m[1], height: +m[2] } : null; })();
const QUIET = flag("quiet");
const log = (...a) => { if (!QUIET) console.log(...a); };

const wanted = (id) => !ONLY.length || ONLY.some((s) => id.includes(s));
const SETTLE_CSS = "*,*::before,*::after{animation-duration:.001s!important;animation-delay:0s!important;animation-iteration-count:1!important;animation-fill-mode:both!important;transition-duration:0s!important;transition-delay:0s!important;caret-color:transparent!important;scroll-behavior:auto!important}";

const records = []; // { id, lang, scheme, scale, scene, page, findings, atoms, shot }
mkdirSync(OUT, { recursive: true });

async function prepare(c) {
  await c.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] }).catch(() => {});
  await c.send("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {});
  await c.eval(`(() => { let s = document.getElementById('__layout'); if (!s) { s = document.createElement('style'); s.id = '__layout'; document.head.appendChild(s); } s.textContent = ${JSON.stringify(SETTLE_CSS)}; })()`);
}

/** Đợi bố cục yên: kích thước tài liệu không đổi 4 lần liên tiếp và không còn khung chờ. */
async function settle(c, root = "body") {
  let last = "", same = 0;
  for (let i = 0; i < 50 && same < 4; i++) {
    const cur = await c.eval(`(() => { const r = document.querySelector(${JSON.stringify(root)}); const busy = document.querySelector('.ai-skeleton,[aria-busy="true"]') ? 1 : 0; return document.documentElement.scrollHeight + ':' + (r ? r.scrollHeight : 0) + ':' + busy + ':' + document.querySelectorAll('*').length; })()`);
    if (cur === last && !cur.includes(":1:")) same++; else { same = 0; last = cur; }
    await sleep(90);
  }
}

async function measure(c, opts = {}) {
  return c.eval(`(${measureLayout.toString()})(${JSON.stringify(opts)})`);
}

/** Đặt kích thước vùng nhìn cố định (--size, hoặc Launcher). */
const setView = (c, v) => c.send("Emulation.setDeviceMetricsOverride", { width: v.width, height: v.height, deviceScaleFactor: DPR, mobile: false });

/** `view`: kích thước đang được đặt cố định; chụp xong trả lại đúng nó (gỡ hẳn thì cửa sổ ẩn co dần sau mỗi ảnh khi màn hình phóng 125 %). */
async function shot(c, file, scrollSel, view = SIZE) {
  // Chụp trọn nội dung cuộn: tạm nới chiều cao khung nhìn bằng phần cuộn còn thiếu của vùng cuộn.
  const m = JSON.parse(await c.eval(`JSON.stringify((() => { const e = ${scrollSel ? `document.querySelector(${JSON.stringify(scrollSel)})` : "null"}; return { w: innerWidth, h: innerHeight, extra: e ? Math.max(0, e.scrollHeight - e.clientHeight) : 0 }; })())`));
  const h = Math.min(m.h + m.extra, 6000);
  await setView(c, { width: view?.width ?? m.w, height: h });
  await sleep(250);
  await c.screenshot(file);
  if (view) await setView(c, view); else await c.send("Emulation.clearDeviceMetricsOverride");
  await sleep(120);
}

function record(r, c, scrollSel, view = SIZE) {
  return (async () => {
    const bad = r.findings.some((f) => f.sev === "error") || (SHOTS === "all");
    if (SHOTS === "all" || (SHOTS === "bad" && bad)) {
      const f = join(OUT, r.id.replace(/[\\/:]/g, "_") + ".png");
      try { await shot(c, f, scrollSel, view); r.shot = f; } catch (e) { r.shotErr = String(e.message ?? e); }
    }
    records.push(r);
    const e = r.findings.filter((f) => f.sev === "error").length, w = r.findings.length - e;
    log(`${e ? "FAIL" : w ? "warn" : "ok  "} ${r.id.padEnd(46)} lỗi ${String(e).padStart(2)}  cảnh báo ${String(w).padStart(2)}  (${r.atoms} phần tử)${r.shot ? "  → " + r.shot : ""}`);
  })();
}

async function setUi(s, scheme, scale) {
  await s.eval(`window.island.invoke('settings:set', { features: { ui: { scheme: ${JSON.stringify(scheme)}, textScale: ${scale} } } })`);
  const want = `document.documentElement.dataset.scheme === ${JSON.stringify(scheme)} && getComputedStyle(document.documentElement).getPropertyValue('--ai-text-scale').trim() === ${JSON.stringify(String(scale / 100))}`;
  const t0 = Date.now();
  while (Date.now() - t0 < 12000) { if (await s.eval(want).catch(() => false)) break; await sleep(150); }
  await sleep(350);
}

async function openSettings(app, hash = "") {
  const main = await app.waitPage(/index\.html/, 20000, "island");
  if (!main) throw new Error("Không mở được CDP tới island");
  try { await main.eval(`window.island.invoke('app:settings'${hash ? ", " + JSON.stringify(hash) : ""})`); } finally { main.close(); }
  const s = await app.waitPage(/settings\.html/, 20000, "settings");
  if (!s) throw new Error("Không mở được cửa sổ Cài đặt");
  await waitUntil(s, "document.readyState === 'complete' && !!document.head && !!document.body && !!window.island && !!document.getElementById('root')?.children.length", 20000);
  await prepare(s);
  if (SIZE) await setView(s, SIZE);
  return s;
}

async function settingsScene(app, lang) {
  const s = await openSettings(app);
  try {
    await s.eval("window.island.invoke('settings:set', { onboarded: true })");
    await waitUntil(s, "document.querySelectorAll('button.nav').length > 3 && !document.querySelector('.boot')", 20000);
    const labels = JSON.parse(await s.eval("JSON.stringify([...document.querySelectorAll('button.nav')].map((b) => b.getAttribute('aria-label')))"));
    for (const scheme of SCHEMES) for (const scale of SCALES) {
      if (!labels.some((_, i) => wanted(`${lang}/settings-${String(i + 1).padStart(2, "0")}/${scheme}/${scale}`))) continue;
      await setUi(s, scheme, scale);
      for (let i = 0; i < labels.length; i++) {
        const num = String(i + 1).padStart(2, "0");
        const id = `${lang}/settings-${num}/${scheme}/${scale}`;
        if (!wanted(id)) continue;
        await s.eval(`document.querySelectorAll('button.nav')[${i}].click()`);
        await sleep(450);
        await settle(s, ".pane");
        await s.eval("(document.querySelector('.pane'))?.scrollTo?.(0, 0)");
        const m = await measure(s, { ignore: ["nav", "aside"] });
        // Đo riêng thanh bên (không bỏ qua) chỉ ở trang đầu mỗi cấu hình để khỏi lặp
        if (i === 0) { const side = await measure(s, { root: "nav, aside, .side, .sidebar" }).catch(() => null); if (side) for (const f of side.findings) m.findings.push({ ...f, at: "[thanh bên] " + f.at }); }
        await record({ id, lang, scheme, scale, scene: "settings", page: labels[i], findings: m.findings, atoms: m.atoms }, s, ".pane");

        // Trạng thái mở hết phần thu gọn (tùy chọn dưới công tắc, mục Nâng cao), kể cả phần lồng nhau; đo xong thì gập lại.
        let opened = 0;
        for (let k = 0; k < 3; k++) { const n = await s.eval("(() => { const b = [...document.querySelectorAll('.pane :is(.opt-btn,.fold-h)[aria-expanded=false]')]; b.forEach((x) => x.click()); return b.length; })()"); if (!n) break; opened += n; await sleep(500); }
        if (opened) {
          await settle(s, ".pane");
          await s.eval("(document.querySelector('.pane'))?.scrollTo?.(0, 0)");
          const o = await measure(s, { ignore: ["nav", "aside"] });
          await record({ id: `${lang}/settings-${num}-open/${scheme}/${scale}`, lang, scheme, scale, scene: "settings", page: `${labels[i]} (mở)`, findings: o.findings, atoms: o.atoms }, s, ".pane");
          await s.eval("[...document.querySelectorAll('.pane :is(.opt-btn,.fold-h)[aria-expanded=true]')].reverse().forEach((x) => x.click())");
          await sleep(300);
        }
      }
      // Trạng thái tìm kiếm: có kết quả / không có kết quả
      for (const [name, q] of [["search-results", "a"], ["search-none", "zzzzqqqx"]]) {
        const id = `${lang}/${name}/${scheme}/${scale}`;
        if (!wanted(id)) continue;
        await s.eval(`(() => { const i = document.querySelector('.sx-in'); if (!i) return; i.focus(); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, ${JSON.stringify(q)}); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
        await sleep(500);
        await settle(s, ".pane");
        const m = await measure(s, { ignore: ["nav", "aside"] });
        await record({ id, lang, scheme, scale, scene: "settings", page: name, findings: m.findings, atoms: m.atoms }, s, ".pane");
        await s.eval(`(() => { const i = document.querySelector('.sx-in'); if (!i) return; const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, ''); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
        await sleep(250);
      }
    }
  } finally { s.close(); }
}

async function waitUntil(c, expr, ms = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (await c.eval(expr).catch(() => false)) return true; await sleep(120); }
  throw new Error("Hết giờ đợi: " + expr.slice(0, 80));
}

/** Onboarding: dùng lại cửa sổ Cài đặt, gọi lại "#welcome" (kênh app:settings). Mỗi bước: đo + chụp; bấm "Tiếp" để qua bước. */
async function onboardingScene(app, lang) {
  const s = await openSettings(app);
  try {
    await waitUntil(s, "document.querySelectorAll('button.nav').length > 3 && !document.querySelector('.boot')", 20000);
    const combos = [["dark", 100], ["light", 100], ["dark", 150], ["light", 200], ["dark", 200]].filter(([sc, k]) => SCHEMES.includes(sc) && SCALES.includes(k));
    for (const [scheme, scale] of combos) {
      if (!wanted(`${lang}/onboarding/${scheme}/${scale}`)) continue;
      await setUi(s, scheme, scale);
      const main = await app.waitPage(/index\.html/, 8000, "island");
      try { await main.eval("window.island.invoke('app:settings', '#welcome')"); } finally { main.close(); }
      await waitUntil(s, "!!document.querySelector('.ob')", 10000);
      await prepare(s);
      const steps = await s.eval("document.querySelectorAll('.ob-stepitem').length");
      for (let step = 1; step <= steps; step++) {
        await waitUntil(s, `document.querySelector('.ob-stepitem.is-cur .ob-stepnum')?.textContent?.trim() === '${step}'`, 8000);
        await sleep(300);
        await settle(s, ".ob-main");
        const id = `${lang}/onboarding/${scheme}/${scale}/step-${step}`;
        if (wanted(id)) {
          const m = await measure(s, { root: ".ob" });
          await record({ id, lang, scheme, scale, scene: "onboarding", page: `bước ${step}`, findings: m.findings, atoms: m.atoms }, s, ".ob-main");
        }
        // Bước 2: thêm trạng thái đã chọn nhóm
        if (step === 2 && wanted(`${lang}/onboarding/${scheme}/${scale}/step-2-chosen`)) {
          await s.eval("document.querySelector('.ob-preset:not([data-agents])')?.click()");
          await sleep(250);
          const m = await measure(s, { root: ".ob" });
          await record({ id: `${lang}/onboarding/${scheme}/${scale}/step-2-chosen`, lang, scheme, scale, scene: "onboarding", page: "bước 2 (đã chọn)", findings: m.findings, atoms: m.atoms }, s, ".ob-main");
          await s.eval("document.querySelector('.ob-preset.is-on:not([data-agents])')?.click()");
        }
        if (step < steps) {
          // nút chính cuối cùng trong chân trang
          await s.eval("(() => { const b = [...document.querySelectorAll('.ob-nav-end button')].pop(); b?.click(); })()");
        }
      }
      // Thoát khỏi onboarding (ghi onboarded:true, về lại trang Cài đặt)
      await s.eval("document.querySelector('.ob-head-row button')?.click()");
      await waitUntil(s, "!document.querySelector('.ob') && document.querySelectorAll('button.nav').length > 3", 12000).catch(() => {});
    }
  } finally { s.close(); }
}

async function launcherScene(app, lang) {
  const L = await app.waitPage(/launcher\.html/, 25000, "launcher");
  if (!L) { log(`(không thấy cửa sổ Launcher cho ${lang}: bỏ qua)`); return; }
  try {
    await waitUntil(L, "document.readyState === 'complete' && !!document.head && !!document.querySelector('input')", 20000);
    await prepare(L);
    const states = [
      ["empty", ""], ["calc", "= 2+2*5"], ["unit", "10 km to mi"], ["command", ">"], ["task", "t mua sữa ngày mai"], ["note", "n ý tưởng mới cho island"],
      ["mail", "m an@example.com chào bạn"], ["event", "c họp nhóm 3 giờ chiều mai"], ["hint", "n "], ["none", "zzzzqqqqxx"], ["long", "xin chào đây là một câu truy vấn rất dài để thử cách ô nhập xử lý chữ tràn trong thanh tìm kiếm của launcher"],
    ];
    for (const scheme of SCHEMES) for (const scale of SCALES) {
      if (!states.some(([n]) => wanted(`${lang}/launcher-${n}/${scheme}/${scale}`))) continue;
      await L.eval(`(() => { document.documentElement.dataset.scheme = ${JSON.stringify(scheme)}; document.documentElement.style.setProperty('--ai-text-scale', ${JSON.stringify(String(scale / 100))}); })()`);
      const view = { width: 660, height: 720 };
      await setView(L, view);
      for (const [name, q] of states) {
        const id = `${lang}/launcher-${name}/${scheme}/${scale}`;
        if (!wanted(id)) continue;
        await L.eval("window.dispatchEvent(new Event('focus'))");
        await L.eval(`(() => { const i = document.querySelector('input'); if (!i) return; i.focus(); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, ${JSON.stringify(q)}); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
        await sleep(q ? 1100 : 400);
        await settle(L, ".lnc");
        const m = await measure(L, { root: ".lnc" });
        await record({ id, lang, scheme, scale, scene: "launcher", page: `Launcher ${name}`, findings: m.findings, atoms: m.atoms }, L, null, view);
      }
      await L.send("Emulation.clearDeviceMetricsOverride");
    }
  } finally { L.close(); }
}

async function main() {
  let code = 0;
  for (const lang of LANGS) {
    log(`\n== Ngôn ngữ ${lang}: khởi động app cô lập …`);
    const app = await launchApp({ language: lang, minimal: true, keepTmp: flag("keep"), config: { collapseSec: 1, staleSec: 3600, motion: "reduced", language: lang, languageAuto: false, onboarded: true }, log: () => {} });
    try {
      await sleep(2500);
      if (SCENES.includes("settings")) await settingsScene(app, lang);
      if (SCENES.includes("onboarding")) await onboardingScene(app, lang);
      if (SCENES.includes("launcher")) await launcherScene(app, lang);
    } catch (e) { console.error("Lỗi hạ tầng:", e?.stack ?? e); code = 2; }
    finally { await app.close().catch(() => {}); }
  }
  // Tổng hợp
  const byKind = {};
  let errs = 0, warns = 0;
  for (const r of records) for (const f of r.findings) { const k = f.sev + ":" + f.kind; byKind[k] = (byKind[k] ?? 0) + 1; if (f.sev === "error") errs++; else warns++; }
  log(`\nTổng: ${records.length} trạng thái, ${errs} lỗi, ${warns} cảnh báo.`);
  for (const [k, n] of Object.entries(byKind).sort()) log(`  ${k.padEnd(28)} ${n}`);
  if (JSON_OUT) { writeFileSync(resolve(JSON_OUT), JSON.stringify({ when: new Date().toISOString(), langs: LANGS, schemes: SCHEMES, scales: SCALES, summary: { states: records.length, errors: errs, warnings: warns, byKind }, records }, null, 1)); log("Báo cáo:", resolve(JSON_OUT)); }
  if (code) process.exit(code);
  if ((FAIL_ON === "error" && errs) || (FAIL_ON === "warn" && (errs || warns))) process.exit(1);
  process.exit(0);
}
main().catch((e) => { console.error("Lỗi hạ tầng:", e?.stack ?? e); process.exit(2); });
