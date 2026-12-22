#!/usr/bin/env node
// Hồi quy hình ảnh (Prompt 11.8 và 15): chụp từng trạng thái island và từng trang Cài đặt của app ĐÃ BUILD (dist/) trong môi
// trường cô lập, so từng điểm ảnh với ảnh chuẩn ở docs/visual-baseline/. Không phụ thuộc npm.
//
//   npm run build && node scripts/visual/run.mjs               # so với ảnh chuẩn; thoát mã 1 nếu có ảnh vượt ngưỡng hoặc thiếu ảnh chuẩn
//   node scripts/visual/run.mjs --update                       # ghi đè ảnh chuẩn (toàn bộ, hoặc chỉ phần khớp --only)
//   node scripts/visual/run.mjs --only pill --langs vi --dprs 1
//
// Tùy chọn: --langs vi,en  --dprs 1,2  --schemes dark,light  --only <chuỗi con của mã ảnh, nhiều giá trị cách nhau dấu phẩy>
//           --scenes island,settings  --baseline <thư mục>  --out <thư mục>  --keep (giữ dữ liệu tạm)  --strict (thiếu ảnh cục bộ cũng là lỗi)
// Mã thoát: 0 đạt; 1 có ảnh khác/thiếu ảnh chuẩn; 2 lỗi hạ tầng (chưa build, app không lên, CDP lỗi).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { compareImages, decodePng, encodePng, pixelHash } from "./png.mjs";
import { storeFor } from "./rules.mjs";
import { ROOT, launchApp, pageClient, postJson, sleep, waitFor } from "./lib.mjs";

const argv = process.argv.slice(2);
const flag = (k) => argv.includes(`--${k}`);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : d; };
const list = (k, d) => opt(k, d).split(",").map((s) => s.trim()).filter(Boolean);

const UPDATE = flag("update");
const LANGS = list("langs", "vi,en");
const DPRS = list("dprs", "1,2").map(Number);
const SCHEMES = list("schemes", "dark");
const SCENES = list("scenes", "island,settings");
const ONLY = list("only", "");
const STRICT = flag("strict");
const BASELINE = resolve(opt("baseline", join(ROOT, "docs", "visual-baseline")));
const OUT = resolve(opt("out", join(BASELINE, ".out")));
const LOCAL = join(BASELINE, "_local");
const MANIFEST = join(BASELINE, "manifest.json");

const log = (...a) => console.log(...a);
const SETTLE_CSS = `
  *,*::before,*::after{animation-duration:.001s!important;animation-delay:0s!important;animation-iteration-count:1!important;animation-fill-mode:both!important;transition-duration:0s!important;transition-delay:0s!important;caret-color:transparent!important;scroll-behavior:auto!important}
  html{background:#3a3d46!important}
  /* Chế độ tiết kiệm (.eco) bật theo nguồn điện của máy (pin/cắm sạc): cố định độ sáng nền kính để ảnh không phụ thuộc đang cắm sạc hay không. */
  .stage.glass .island::after{opacity:.6!important}`;

const wanted = (id) => !ONLY.length || ONLY.some((s) => id.includes(s));

/** Đồng hồ trong trang đứng yên tại `T` (Date.now/new Date()): đồng hồ đếm và "x giây trước" không làm ảnh khác nhau giữa các lần chụp. */
const freezeClock = (T) => `(() => { if (window.__frozen) return; window.__frozen = true; const T=${T}; const RD=Date; class FD extends RD { constructor(...a){ if(a.length===0) super(T); else super(...a); } static now(){ return T; } } window.Date = FD; })()`;

async function prepare(c, T) {
  await c.send("Emulation.setTimezoneOverride", { timezoneId: "Asia/Ho_Chi_Minh" });
  await c.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await c.send("Page.addScriptToEvaluateOnNewDocument", { source: freezeClock(T) });
  await c.eval(freezeClock(T));
}

async function viewportOf(c) { return JSON.parse(await c.eval("JSON.stringify({w:innerWidth,h:innerHeight})")); }

/** Đặt DPI giả lập, đợi bố cục ổn định (kích thước phần tử không đổi trong 4 lần đo liên tiếp) rồi chụp. */
async function shoot(c, { dpr, vp, selector, margin, tmp }) {
  await c.send("Emulation.setDeviceMetricsOverride", { width: vp.w, height: vp.h, deviceScaleFactor: dpr, mobile: false });
  await c.eval(`(() => { let s = document.getElementById('__visual'); if (!s) { s = document.createElement('style'); s.id = '__visual'; document.head.appendChild(s); } s.textContent = ${JSON.stringify(SETTLE_CSS)}; })()`);
  await c.eval("document.fonts ? document.fonts.ready.then(() => true) : true");
  // Đường dẫn thư mục tạm (có tên người dùng và hậu tố ngẫu nhiên) hiện trong vài trang: thay bằng chữ cố định để ảnh không phụ thuộc máy.
  if (tmp) await c.eval(`(() => { const t = ${JSON.stringify(tmp)}, alt = t.split("\\\\").join("/"); const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let n = w.nextNode(); n; n = w.nextNode()) { const v = n.nodeValue; if (v && (v.includes(t) || v.includes(alt))) n.nodeValue = v.split(t).join("%TMP%").split(alt).join("%TMP%"); } })()`);
  let last = "", same = 0;
  for (let i = 0; i < 60 && same < 4; i++) {
    const cur = await c.eval(selector ? `(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return "none"; const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((n) => n.toFixed(2)).join(","); })()` : `document.documentElement.scrollHeight + ""`);
    if (cur === last && cur !== "none") same++; else { same = 0; last = cur; }
    await sleep(100);
  }
  let clip = { x: 0, y: 0, width: vp.w, height: vp.h, scale: 1 };
  if (selector) {
    const r = JSON.parse(await c.eval(`JSON.stringify(document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect())`));
    const x = Math.max(0, Math.floor(r.x - margin.x)), y = 0;
    const right = Math.min(vp.w, Math.ceil(r.right + margin.x)), bottom = Math.min(vp.h, Math.ceil(r.bottom + margin.bottom));
    clip = { x, y, width: right - x, height: bottom - y, scale: 1 };
  }
  const shot = await c.send("Page.captureScreenshot", { format: "png", clip, fromSurface: true });
  await c.send("Emulation.clearDeviceMetricsOverride");
  return decodePng(Buffer.from(shot.data, "base64"));
}

async function mouse(c, type, x, y) {
  await c.send("Input.dispatchMouseEvent", type === "mouseMoved" ? { type, x, y } : { type, x, y, button: "left", clickCount: 1 });
}
async function clickIsland(c) {
  const r = JSON.parse(await c.eval("JSON.stringify(document.querySelector('.island').getBoundingClientRect())"));
  const x = r.x + r.width / 2, y = r.y + r.height / 2;
  await mouse(c, "mouseMoved", x, y); await mouse(c, "mousePressed", x, y); await mouse(c, "mouseReleased", x, y);
}

const results = []; // { id, label, png, dpr, store }
function add(id, label, dpr, png) { if (wanted(id)) results.push({ id, label, dpr, png, store: storeFor(id) }); }

async function islandScenes(app, lang) {
  const c = await pageClient(app, /index\.html/);
  const T = Date.now();
  try {
    await prepare(c, T);
    await waitFor(c, "!!document.querySelector('.island')", 20_000, "island hiện ra");
    const vp = await viewportOf(c);
    const margin = { x: 24, bottom: 44 };
    const grab = async (name, label) => {
      if (!wanted(`${lang}/${name}`)) return;
      for (const dpr of DPRS) add(`${lang}/${name}@${dpr}x`, label, dpr, await shoot(c, { dpr, vp, selector: ".island", margin, tmp: app.tmp }));
      log(`  chụp ${lang}/${name}`);
    };
    const ev = (sid, cwd, p, ago) => postJson(app.port, app.token, "/event", { v: 1, ts: T - ago, env: { entrypoint: "cli" }, payload: { session_id: sid, cwd, ...p } });

    await grab("pill-idle", "Viên thuốc, không có phiên");

    // Phiên 1 đang chạy (có công cụ mở), phiên 2 đã xong lượt. Giờ sự kiện tính lùi từ đồng hồ đã đóng băng của trang.
    const A = "C:\\work\\web-app", B = "C:\\work\\api-server";
    await ev("s-done", B, { hook_event_name: "SessionStart", source: "startup" }, 90_000);
    await ev("s-done", B, { hook_event_name: "UserPromptSubmit", prompt: "Viết test cho module thanh toán" }, 80_000);
    await ev("s-done", B, { hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: { file_path: `${B}\\src\\pay.ts` }, tool_use_id: "d1" }, 70_000);
    await ev("s-done", B, { hook_event_name: "PostToolUse", tool_name: "Edit", tool_input: {}, tool_response: {}, tool_use_id: "d1", duration_ms: 2000 }, 68_000);
    await ev("s-done", B, { hook_event_name: "Stop", message: "Đã thêm 4 test" }, 60_000);
    await ev("s-run", A, { hook_event_name: "SessionStart", source: "startup" }, 45_000);
    await ev("s-run", A, { hook_event_name: "UserPromptSubmit", prompt: "Sửa lỗi đăng nhập trong auth.ts" }, 40_000);
    await ev("s-run", A, { hook_event_name: "PreToolUse", tool_name: "Read", tool_input: { file_path: `${A}\\src\\auth.ts` }, tool_use_id: "r1" }, 30_000);
    await ev("s-run", A, { hook_event_name: "PostToolUse", tool_name: "Read", tool_input: {}, tool_response: {}, tool_use_id: "r1", duration_ms: 500 }, 29_000);
    await ev("s-run", A, { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "npm test" }, tool_use_id: "r2" }, 10_000);
    // Đợi thông báo "xong lượt" (collapseSec=1) thu về viên thuốc.
    await sleep(3000);
    await waitFor(c, "!!document.querySelector('.island.pill')", 10_000, "về viên thuốc sau thông báo");
    await grab("pill-busy", "Viên thuốc, hai phiên (một đang chạy)");

    // Yêu cầu quyền (giữ kết nối mở), rồi duyệt "Từ chối" qua IPC để trả viên thuốc về.
    const held = await postJson(app.port, app.token, "/permission", { v: 1, ts: T - 1000, env: { entrypoint: "cli" }, payload: { session_id: "s-run", cwd: A, hook_event_name: "PermissionRequest", tool_name: "Bash", tool_input: { command: "npm test" } } }, { hold: true });
    await waitFor(c, "!!document.querySelector('.island.notice .notice')", 10_000, "thông báo xin quyền");
    await grab("notice-perm", "Thông báo xin quyền (Bash)");
    const perms = await c.eval("window.island.invoke('state:get').then((s) => s.permissions.map((p) => p.id))");
    for (const id of perms) await c.eval(`window.island.invoke('perm:decide', ${id}, 'deny')`);
    held.req?.destroy();
    // Claude đi tiếp sau khi bị từ chối: công cụ kết thúc, phiên về "đang chạy", thông báo quyền biến mất.
    await ev("s-run", A, { hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: {}, tool_response: {}, tool_use_id: "r2", duration_ms: 500 }, -100);
    await waitFor(c, "!document.querySelector('.island.notice')", 10_000, "thông báo quyền biến mất");
    await sleep(1500);

    // Bung ra (bấm: ghim). Chỉ bấm khi viên thuốc đã yên (>= 2 s liên tục là viên thuốc), để cú bấm không rơi vào một thông báo.
    let calm = 0;
    for (let i = 0; i < 150 && calm < 20; i++) { calm = (await c.eval("!!document.querySelector('.island.pill')")) ? calm + 1 : 0; await sleep(100); }
    // Electron >= 45: cú bấm giả lập qua CDP không được Windows cấp quyền foreground nên cửa sổ mất focus ngay và island tự thu lại.
    // Bấm thật (đã thử bằng chuột thật) vẫn ghim bình thường. Ở đây: rê chuột để bung ra, rồi bấm nút Ghim (DOM) để giữ.
    await clickIsland(c);
    await waitFor(c, "!!document.querySelector('.island.expanded .dock')", 10_000, "island bung ra");
    // Bấm viên thuốc có thể chỉ mở tạm (thu lại khi chuột rời/đổi khung nhìn): ghim hẳn bằng nút Ghim để ảnh ổn định.
    if ((await c.eval("document.querySelector('.dock [data-dock-id=pin]')?.getAttribute('aria-pressed')")) !== "true") { await c.eval("document.querySelector('.dock [data-dock-id=pin]')?.click()"); await sleep(500); }
    // Nếu mở thẳng vào một trang con (không phải trang chủ) thì quay về trang chủ.
    // Trang chi tiết phiên cần lùi HAI nấc (chi tiết → danh sách → trang chủ): bấm Quay lại tới khi hết tiêu đề phụ.
    for (let i = 0; i < 3 && await c.eval("!!document.querySelector('.island .vhead')"); i++) { await c.eval("document.querySelector('.island .vhead button')?.click()"); await sleep(700); }
    await waitFor(c, "!document.querySelector('.island .vhead')", 5000, "về trang chủ");
    await sleep(600);
    await grab("expanded-home", "Bung ra, trang chủ");
    const tabs = JSON.parse(await c.eval("JSON.stringify([...document.querySelectorAll('.dock .dock-btn')].filter((b) => !['settings', 'pin'].includes(b.dataset.dockId)).map((b) => b.getAttribute('aria-label')))"));
    const tabCount = tabs.length; // bỏ Cài đặt và Ghim
    for (let i = 0; i < tabCount; i++) {
      const id = `${lang}/tab-${String(i + 1).padStart(2, "0")}`;
      if (!wanted(id)) continue;
      await c.eval(`document.querySelectorAll('.dock .dock-btn:not([data-dock-id=settings]):not([data-dock-id=pin])')[${i}].click()`);
      await sleep(900);
      await grab(`tab-${String(i + 1).padStart(2, "0")}`, `Tab dock: ${tabs[i]}`);
      await c.eval("document.querySelector('.island .vhead button')?.click()"); // về trang chủ
      await sleep(400);
    }
    // Thu lại: bấm nút Ghim.
    await c.eval("document.querySelector('.dock [data-dock-id=pin]')?.click()");
    await mouse(c, "mouseMoved", 5, 700);
    await waitFor(c, "!document.querySelector('.island.expanded')", 10_000, "island thu lại");
  } finally { c.close(); }
}

async function settingsScenes(app, lang, T) {
  const main = await pageClient(app, /index\.html/);
  try { await main.eval("window.island.invoke('app:settings')"); } finally { main.close(); }
  let s = null;
  for (let i = 0; i < 60 && !s; i++) { s = await pageClient(app, /settings\.html/); if (!s) await sleep(250); }
  if (!s) throw new Error("Không mở được cửa sổ Cài đặt.");
  try {
    await prepare(s, T);
    await waitFor(s, "document.querySelectorAll('button.nav').length > 3 && !document.querySelector('.boot')", 20_000, "trang Cài đặt tải xong");
    const vp = await viewportOf(s);
    const labels = JSON.parse(await s.eval("JSON.stringify([...document.querySelectorAll('button.nav')].map((b) => b.getAttribute('aria-label')))"));
    // Trang có hỗ trợ giao diện sáng không? Đặt data-scheme=light rồi so ảnh với tối; giống hệt = chưa hỗ trợ, bỏ qua.
    let lightOk = false;
    if (SCHEMES.includes("light")) {
      const dark = await shoot(s, { dpr: 1, vp, tmp: app.tmp });
      await s.eval("document.documentElement.setAttribute('data-scheme','light')");
      const light = await shoot(s, { dpr: 1, vp, tmp: app.tmp });
      await s.eval("document.documentElement.removeAttribute('data-scheme')");
      lightOk = pixelHash(dark) !== pixelHash(light);
      if (!lightOk) log("  (trang Cài đặt chưa có giao diện sáng: bỏ qua --schemes light)");
    }
    for (const scheme of SCHEMES) {
      if (scheme === "light" && !lightOk) continue;
      for (let i = 0; i < labels.length; i++) {
        const name = `settings-${String(i + 1).padStart(2, "0")}${scheme === "dark" ? "" : "-" + scheme}`;
        if (!DPRS.some((d) => wanted(`${lang}/${name}@${d}x`))) continue;
        await s.eval(`document.querySelectorAll('button.nav')[${i}].click()`);
        await s.eval(scheme === "light" ? "document.documentElement.setAttribute('data-scheme','light')" : "document.documentElement.removeAttribute('data-scheme')");
        await sleep(500);
        await s.eval("document.querySelector('main, .pane, .content')?.scrollTo?.(0, 0)");
        for (const dpr of DPRS) add(`${lang}/${name}@${dpr}x`, `Cài đặt: ${labels[i]}${scheme === "dark" ? "" : " (sáng)"}`, dpr, await shoot(s, { dpr, vp, tmp: app.tmp }));
        log(`  chụp ${lang}/${name} (${labels[i]})`);
      }
    }
  } finally { s.close(); }
}

async function captureAll() {
  for (const lang of LANGS) {
    log(`Ngôn ngữ ${lang}: khởi động app cô lập …`);
    const app = await launchApp({ language: lang, keepTmp: flag("keep"), config: { collapseSec: 1, staleSec: 3600 }, log });
    try {
      const T = Date.now();
      if (SCENES.includes("island")) await islandScenes(app, lang);
      if (SCENES.includes("settings")) await settingsScenes(app, lang, T);
    } finally { await app.close(); }
  }
}

const rel = (p) => relative(ROOT, p).split("\\").join("/");
const fileOf = (dir, id) => join(dir, ...id.split("/")) + ".png";
const walkPngs = (dir) => { const o = []; if (!existsSync(dir)) return o; for (const n of readdirSync(dir)) { if (n === ".out" || n === "_local") continue; const p = join(dir, n); if (statSync(p).isDirectory()) o.push(...walkPngs(p)); else if (n.endsWith(".png")) o.push(p); } return o; };

/** Ánh sáng viền island và trạng thái hover bám theo con trỏ THẬT của máy: đưa nó về góc trên trái để ảnh không phụ thuộc vị trí chuột. */
function parkCursor() {
  if (process.platform !== "win32") return;
  try { spawnSync("powershell", ["-NoProfile", "-Command", "Add-Type -TypeDefinition 'using System.Runtime.InteropServices;public class PC{[DllImport(\"user32.dll\")]public static extern bool SetCursorPos(int x,int y);}'; [PC]::SetCursorPos(0,0) | Out-Null"], { stdio: "ignore", timeout: 15_000 }); } catch { /* không đưa được: bỏ qua */ }
}

async function main() {
  parkCursor();
  mkdirSync(BASELINE, { recursive: true });
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  await captureAll();
  if (!results.length) { console.error("Không chụp được ảnh nào (kiểm --only/--scenes)."); process.exit(2); }

  const manifest = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, "utf8")) : { version: 1, entries: {} };
  const report = [];
  let failed = 0, missing = 0, skipped = 0, bytesGit = 0;

  for (const r of results) {
    const hash = pixelHash(r.png);
    const encoded = encodePng(r.png);
    const actualFile = fileOf(join(OUT, "actual"), r.id);
    mkdirSync(dirname(actualFile), { recursive: true });
    writeFileSync(actualFile, encoded);
    const entry = { label: r.label, width: r.png.width, height: r.png.height, dpr: r.dpr, hash, bytes: encoded.length, store: r.store };

    if (UPDATE) {
      const dest = fileOf(r.store === "git" ? BASELINE : LOCAL, r.id);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, encoded);
      manifest.entries[r.id] = entry;
      report.push({ id: r.id, status: "UPDATED", ...entry });
      continue;
    }

    const base = manifest.entries[r.id];
    const baseFile = fileOf(r.store === "git" ? BASELINE : LOCAL, r.id);
    if (!base) { missing++; report.push({ id: r.id, status: "NEW", ...entry }); log(`  MỚI   ${r.id}: chưa có ảnh chuẩn`); continue; }
    if (!existsSync(baseFile)) {
      if (base.hash === hash) { report.push({ id: r.id, status: "PASS", note: "khớp băm (không có ảnh cục bộ)", ...entry }); continue; }
      skipped++;
      report.push({ id: r.id, status: STRICT ? "FAIL" : "SKIP", note: "ảnh chuẩn lớn chỉ giữ cục bộ; máy này chưa có (chạy --update để tạo), băm khác", ...entry });
      if (STRICT) failed++;
      log(`  BỎ QUA ${r.id}: ảnh chuẩn cục bộ chưa có trên máy này`);
      continue;
    }
    const expected = decodePng(readFileSync(baseFile));
    const cmp = compareImages(expected, r.png, { dpr: r.dpr });
    const rec = { id: r.id, status: cmp.ok ? "PASS" : "FAIL", reason: cmp.reason, diffPixels: cmp.diff.diffPixels === Infinity ? null : cmp.diff.diffPixels, maxDelta: cmp.diff.maxDelta, bbox: cmp.diff.bbox, limit: cmp.limit, ...entry };
    report.push(rec);
    if (!cmp.ok) {
      failed++;
      log(`  LỖI   ${r.id}: ${cmp.reason}`);
      if (cmp.diff.image) { const f = fileOf(join(OUT, "diff"), r.id); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, encodePng(cmp.diff.image)); }
    }
  }

  if (UPDATE) {
    if (!ONLY.length && LANGS.length >= 1 && SCENES.length === 2 && DPRS.length === 2 && SCHEMES.length === 1) {
      // Chạy đầy đủ: bỏ ảnh chuẩn không còn được tạo ra nữa (tab/trang đã bị xóa).
      const keep = new Set(results.map((r) => r.id));
      for (const id of Object.keys(manifest.entries)) if (!keep.has(id) && LANGS.includes(id.split("/")[0])) { delete manifest.entries[id]; for (const d of [BASELINE, LOCAL]) rmSync(fileOf(d, id), { force: true }); }
    }
    manifest.entries = Object.fromEntries(Object.entries(manifest.entries).sort(([a], [b]) => (a < b ? -1 : 1)));
    manifest.electron = JSON.parse(readFileSync(join(ROOT, "node_modules", "electron", "package.json"), "utf8")).version;
    manifest.note = "Ảnh chuẩn do scripts/visual/run.mjs --update tạo. store=git: ảnh nằm trong repo; store=local: chỉ giữ ở _local/ (bỏ qua git) và so bằng băm khi thiếu. Xem NOTES/visual-regression.md.";
    writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + "\n");
  }
  for (const p of walkPngs(BASELINE)) bytesGit += statSync(p).size;
  writeFileSync(join(OUT, "report.json"), JSON.stringify({ when: new Date().toISOString(), update: UPDATE, langs: LANGS, dprs: DPRS, results: report }, null, 2));

  const count = (s) => report.filter((x) => x.status === s).length;
  log(`\nTổng ${report.length} ảnh: đạt ${count("PASS")}, lỗi ${count("FAIL")}, mới ${count("NEW")}, bỏ qua ${count("SKIP")}, cập nhật ${count("UPDATED")}. Dung lượng ảnh chuẩn trong git: ${(bytesGit / 1048576).toFixed(2)} MB.`);
  log(`Báo cáo: ${rel(join(OUT, "report.json"))}${failed ? `; ảnh khác biệt: ${rel(join(OUT, "diff"))}` : ""}`);
  if (UPDATE) { log("Đã ghi ảnh chuẩn mới. Nhớ xem lại bằng mắt trước khi commit."); process.exit(0); }
  if (failed || missing) { log(missing ? "Có ảnh chưa có ảnh chuẩn: chạy lại với --update nếu đó là trạng thái mới." : "Có ảnh vượt ngưỡng: xem ảnh khác biệt; nếu thay đổi là chủ ý, chạy --update."); process.exit(1); }
  process.exit(0);
}

main().catch((e) => { console.error("Lỗi hạ tầng:", e?.stack ?? e); process.exit(2); });
