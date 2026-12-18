#!/usr/bin/env node
// ĐO THẬT onboarding qua CDP trên app đã build (Gói 12, 16.2/16.6): chạy hai đường (tối thiểu và đầy đủ) trong môi trường cô lập
// (AGENT_ISLAND_HOME, --user-data-dir, CLAUDE_CONFIG_DIR, CODEX_HOME tạm; thoát bằng CDP Browser.close), đo thời gian máy của từng bước,
// kiểm kết quả thật (config.json, hook trong settings.json, thông báo thử hiện trên island). KHÔNG phải đo người thật:
// thời gian của người = thời gian máy (script này) + thời gian đọc/bấm (xem estimateSeconds trong src/renderer/onboarding/model.ts).
//
//   npm run build && node tests/onboarding/manual/onboarding-timing.mjs [--lang vi|en] [--path min|full|both] [--shots <thư-mục>]
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { launchApp, sleep } from "../../../scripts/e2e/lib/app.mjs";

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : d; };
const LANG = opt("lang", "vi");
const PATHS = opt("path", "both") === "both" ? ["min", "full"] : [opt("path", "both")];
const SHOTS = opt("shots", "");
if (SHOTS) mkdirSync(resolve(SHOTS), { recursive: true });

const results = [];
const ok = (what, cond, detail = "") => { results.push({ what, ok: !!cond, detail }); console.log(cond ? "OK  " : "FAIL", what, detail ? "— " + detail : ""); return !!cond; };

async function waitUntil(c, expr, ms = 15000, what = expr) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (await c.eval(expr).catch(() => false)) return Date.now() - t0; await sleep(50); }
  throw new Error("Hết giờ đợi: " + what);
}
const click = (c, sel, nth = 0) => c.eval(`(() => { const e = document.querySelectorAll(${JSON.stringify(sel)})[${nth}]; if (!e) return false; e.click(); return true; })()`);
const clickText = (c, sel, re) => c.eval(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(sel)})].find((b) => new RegExp(${JSON.stringify(re)}, "i").test(b.textContent || "")); if (!e) return false; e.click(); return true; })()`);
const step = (c) => c.eval("Number(document.querySelector('.ob-stepitem.is-cur .ob-stepnum')?.textContent)");
const shotStep = async (c, name) => { if (SHOTS) await c.screenshot(join(resolve(SHOTS), `${LANG}-${name}.png`)).catch(() => {}); };
const next = async (c, to) => { await click(c, ".ob-nav-end button:last-child"); await waitUntil(c, `Number(document.querySelector('.ob-stepitem.is-cur .ob-stepnum')?.textContent) === ${to}`, 10000, `bước ${to}`); };

async function run(pathName) {
  const app = await launchApp({
    // Tên thư mục tạm có "agent-island" để lệnh hook mang dấu nhận diện như đường dẫn thật (~/.agent-island/hook.js).
    language: LANG, prefix: "ai-agent-island-onb-",
    // Cấu hình ban đầu: CHƯA làm quen (onboarded:false) nên app tự mở onboarding.
    config: (L, port) => ({ port, onboarded: false, language: "vi", languageAuto: false, motion: "reduced", autostart: false, modules: { notifications: false },
      // Máy thử không có người thao tác nên hồ sơ "Vắng mặt" sẽ ẩn mục thử (đúng thiết kế); tắt riêng hồ sơ đó để thấy mục thử trên island.
      features: { profiles: { builtinPatch: { away: { enabled: false } } } } }),
    // Môi trường cô lập rút gọn PATH: thêm thư mục của Node đang chạy script này để hook (lệnh `node`) chạy được như trên máy người dùng.
    extraEnv: { PATH: `${dirname(process.execPath)};${join(process.env.SystemRoot || "C:\\Windows", "System32")};${process.env.SystemRoot || "C:\\Windows"}` },
    log: () => {},
  });
  const t = {};
  const mark = (k, t0) => { t[k] = Date.now() - t0; };
  try {
    const T0 = Date.now();
    const s = await app.waitPage(/settings\.html/, 30000, "settings");
    if (!s) throw new Error("Không thấy cửa sổ Cài đặt tự mở khi chưa làm quen");
    await waitUntil(s, "!!document.querySelector('.ob')", 20000, ".ob");
    mark("mở onboarding (từ lúc app chạy)", T0);
    ok(`[${pathName}] app tự mở onboarding khi chưa làm quen`, true, `${t["mở onboarding (từ lúc app chạy)"]} ms`);
    await sleep(500);

    const island = await app.waitPage(/index\.html/, 10000, "island");
    const islandText = () => island.eval("document.body.innerText || ''");
    const T = Date.now();
    let prev = T;
    const lap = (k) => { const n = Date.now(); t[k] = n - prev; prev = n; };

    // Bước 1
    ok(`[${pathName}] bước 1 hiện`, (await step(s)) === 1);
    const sys = await s.eval("JSON.stringify(navigator.languages)");
    const h1 = await s.eval("document.querySelector('.ob-h1')?.textContent || ''");
    ok(`[${pathName}] ngôn ngữ lần đầu đoán theo hệ thống ${sys}`, (/vi/i.test(sys.split(",")[0] ?? "") ? /Chào/.test(h1) : /Welcome/.test(h1)), h1);
    if (pathName === "full") {
      // Đổi ngôn ngữ sang en rồi về lại (chọn có chủ đích), kiểm ghi cấu hình.
      await clickText(s, ".ob-choice", "English");
      await waitUntil(s, "document.querySelector('.ob-h1')?.textContent?.includes('Welcome')", 8000, "chữ đổi sang English");
      await sleep(300);
      await clickText(s, ".ob-choice", "Tiếng Việt");
      await waitUntil(s, "document.querySelector('.ob-h1')?.textContent?.includes('Chào')", 8000, "chữ về tiếng Việt");
    }
    await shotStep(s, `${pathName}-step1`);
    await next(s, 2); lap("bước 1→2");

    // Bước 2
    if (pathName === "full") { await click(s, ".ob-preset", 0); await click(s, ".ob-preset", 1); } else await click(s, ".ob-preset", 0);
    await waitUntil(s, "document.querySelectorAll('.ob-preset.is-on').length >= 1", 4000);
    await shotStep(s, `${pathName}-step2`);
    await next(s, 3); lap("bước 2→3 (áp preset)");

    // Bước 3
    if (pathName === "full") {
      // bật thông báo Windows
      await click(s, ".ob-card [role=switch], .ob-card input[type=checkbox], .ob-card .ai-toggle", 0);
      await waitUntil(s, "[...document.querySelectorAll('.ob-card .ob-try button')].length >= 1", 8000, "nút Thử ngay (thông báo)");
      const before = await islandText();
      const tTry = Date.now();
      await click(s, ".ob-card .ob-try button", 0);
      if (process.env.ONB_DEBUG) for (let i = 0; i < 8; i++) { await sleep(250); console.log("  island:", JSON.stringify((await islandText()).slice(0, 80)), JSON.stringify(await s.eval("document.querySelector('.ob-card .ob-try')?.innerText")), JSON.stringify(await island.eval("document.visibilityState"))); }
      try { await waitUntil(island, "/mẫu|sample/i.test(document.body.innerText || '')", 6000, "thông báo thử hiện trên island"); t["Thử ngay thông báo → hiện trên island (ms)"] = Date.now() - tTry; ok(`[${pathName}] "Thử ngay" thông báo hiện thật trên island`, true, `${t["Thử ngay thông báo → hiện trên island (ms)"]} ms`); }
      catch { ok(`[${pathName}] "Thử ngay" thông báo hiện thật trên island`, false, "không thấy chữ mẫu trên island: " + (await islandText()).slice(0, 120)); }
      if (SHOTS) { await island.screenshot(join(resolve(SHOTS), `${LANG}-${pathName}-island-try.png`)).catch(() => {}); }
      // cài hook Claude Code, rồi "Thử ngay" cho hook (chạy hook thật với phiên giả)
      await clickText(s, ".ob-card button", "Cài hook|Install hook");
      await waitUntil(s, "/Đã cài hook|Hook installed|installed/i.test(document.body.innerText)", 10000, "đã cài hook Claude");
      const tHook = Date.now();
      await s.eval(`(() => { const card = [...document.querySelectorAll('.ob-card')].find((c) => /Claude Code/.test(c.querySelector('h3')?.textContent || '')); card?.querySelector('.ob-try button')?.click(); })()`);
      try { await waitUntil(island, "window.island.invoke('state:get').then((st) => /agent-island-test|claude-test/i.test(JSON.stringify(st)))", 12000, "phiên thử Claude có trong trạng thái island"); ok(`[${pathName}] "Thử ngay" hook Claude Code: phiên giả hiện thật trên island`, true, `${Date.now() - tHook} ms`); }
      catch { ok(`[${pathName}] "Thử ngay" hook Claude Code: phiên giả hiện thật trên island`, false, (await islandText()).slice(0, 160)); }
      if (SHOTS) await island.screenshot(join(resolve(SHOTS), `${LANG}-${pathName}-island-claude.png`)).catch(() => {});
      lap("  trong đó: bật thông báo + Thử ngay + cài hook Claude");
    }
    await shotStep(s, `${pathName}-step3`);
    await next(s, 4); lap("bước 3→4");

    // Bước 4
    if (pathName === "full") {
      await clickText(s, ".ob-choice", "Nhanh|Fast"); await sleep(150);
      await clickText(s, ".ob-choice", "Tối|Dark"); await sleep(150);
    }
    await shotStep(s, `${pathName}-step4`);
    await next(s, 5); lap("bước 4→5");

    // Bước 5
    if (pathName === "full") {
      for (const [n, re, name] of [[0, "(^|\\n)\\d+:\\d\\d", "họp giả"], [1, "mẫu|sample", "tin nhắn giả"], [2, "bài hát|song", "bài nhạc giả"]]) {
        await click(s, ".ob-trygrid .ob-try button", n);
        try { await waitUntil(island, `/${re}/i.test(document.body.innerText || '')`, 6000, name); ok(`[${pathName}] thử ${name} hiện trên island`, true); }
        catch { ok(`[${pathName}] thử ${name} hiện trên island`, false, (await islandText()).slice(0, 160)); }
        if (SHOTS) await island.screenshot(join(resolve(SHOTS), `${LANG}-${pathName}-island-try${n}.png`)).catch(() => {});
        await sleep(300);
      }
      await waitUntil(s, "/3 trên 3|3 of 3|Xong!|All done/i.test(document.body.innerText)", 8000, "đã thử đủ 3").catch(() => {});
    }
    await shotStep(s, `${pathName}-step5`);
    await click(s, ".ob-nav-end button:last-child");
    await waitUntil(s, "!document.querySelector('.ob')", 10000, "onboarding đóng"); lap("bước 5→xong");
    t["TỔNG thời gian máy từ bước 1 (ms)"] = Date.now() - T;

    // Kết quả thật
    const cfg = JSON.parse(readFileSync(join(app.home, "config.json"), "utf8"));
    ok(`[${pathName}] đã ghi onboarded:true`, cfg.onboarded === true);
    ok(`[${pathName}] preset áp dụng thật (module bật)`, pathName === "min" ? cfg.modules?.agents === true : cfg.modules?.agents === true && cfg.modules?.calendar === true, JSON.stringify(Object.entries(cfg.modules ?? {}).filter(([, v]) => v).map(([k]) => k)));
    if (pathName === "full") {
      ok(`[${pathName}] thông báo Windows bật + đã đồng ý`, cfg.modules?.notifications === true && cfg.features?.notifications?.mirrorConsent === true);
      ok(`[${pathName}] độ trễ/sáng-tối đã lưu`, cfg.features?.ui?.hotzone?.delayMs === 60 && cfg.features?.ui?.scheme === "dark", JSON.stringify(cfg.features?.ui ?? {}).slice(0, 160));
      const settingsPath = [join(app.iso.claude, "settings.json")].find(existsSync);
      ok(`[${pathName}] hook Claude Code ghi vào CLAUDE_CONFIG_DIR tạm`, !!settingsPath && /agent-island|hook\.js/i.test(readFileSync(settingsPath, "utf8")), settingsPath ?? "không thấy settings.json");
    }
    s.close(); island.close();
    return t;
  } finally { await app.close().catch(() => {}); }
}

let exit = 0;
const all = {};
for (const p of PATHS) {
  try { all[p] = await run(p); } catch (e) { console.error("Lỗi:", e?.stack ?? e); exit = 2; }
}
console.log("\n=== Thời gian máy (ms) ===");
for (const [p, t] of Object.entries(all)) { console.log(`-- đường ${p} (${LANG})`); for (const [k, v] of Object.entries(t)) console.log(`   ${k.padEnd(52)} ${v}`); }
if (results.some((r) => !r.ok)) exit = exit || 1;
console.log(`\n${results.filter((r) => r.ok).length}/${results.length} kiểm đạt`);
process.exit(exit);
