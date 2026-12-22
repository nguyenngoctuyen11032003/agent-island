// E2E 12 (i-first): lần chạy đầu của BẢN CÀI/hồ sơ mới.
//  A. Hồ sơ mới + config.json CŨ còn onboarded:true ⇒ Hướng dẫn làm quen vẫn TỰ MỞ (có focus, nằm trong màn hình); không có chức năng Agent;
//     thoát hướng dẫn ⇒ dấu hồ sơ 'done'; gửi hook Claude THẬT ⇒ Agent tự hiện (agentsPref=auto); tắt tay ⇒ không tự bật lại.
//  B. Cài đè/cập nhật (hồ sơ đã có dấu 'done') ⇒ KHÔNG mở lại.
//  C. Chọn "Có, hiện chức năng Agent" ở bước 2 ⇒ module agents bật, agentsPref=on.
// Chạy: node scripts/e2e/scenarios/s12-first-run.mjs (cần npm run build). AGENT_ISLAND_FIRST_RUN=1 bật quy tắc theo hồ sơ khi chạy từ mã nguồn
// (bản đóng gói luôn bật): xem scripts/e2e/packaged-first-run.mjs cho bản đóng gói thật.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { launchApp, sleep, startScenario } from "../lib/app.mjs";

const S = await startScenario("s12-first-run", { language: "vi" });
const FIRST = { AGENT_ISLAND_FIRST_RUN: "1" };
// Dữ liệu cũ còn sót: đã làm quen, ngôn ngữ riêng, chưa ai quyết định chức năng Agent (ẩn).
const LEFTOVER = { onboarded: true, language: "vi", languageAuto: false, agentsPref: "unset", modules: { agents: false } };
const readJson = (f) => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return null; } };
const marker = (app) => readJson(join(app.iso.userData, "first-run.json"));
const cfg = (app) => readJson(join(app.home, "config.json"));
const click = (c, sel) => c.body(`const b = document.querySelector(${JSON.stringify(sel)}); if (!b) return false; b.click(); return true`);

async function waitCfg(app, pred, ms = 8000) {
  const t = Date.now();
  while (Date.now() - t < ms) { const c = cfg(app); if (c && pred(c)) return c; await sleep(150); }
  return cfg(app);
}

/** Mở trang Trợ lý & Agent rồi xem phần Agent có được vẽ không. */
const agentBlock = async (page) => {
  await page.body(`[...document.querySelectorAll('button.nav')].find((b) => /Trợ lý|Assistant/.test(b.textContent))?.click(); return true`);
  await sleep(900);
  return page.body(`return { pages: document.querySelectorAll('button.nav').length, agents: !!document.querySelector('[data-sec=chung]') }`);
};

await S.run(async () => {
  // ------------------------------------------------------------------ A
  const app = await S.start({ config: LEFTOVER, extraEnv: FIRST });
  const st = await app.waitPage(/settings\.html/, 20000, "settings");
  S.ok("A1 hồ sơ mới + config cũ onboarded:true ⇒ cửa sổ Hướng dẫn TỰ MỞ", !!st);
  if (!st) return;
  S.track(st);
  await S.waitFor(st, "!!document.querySelector('.ob')", 15000, "onboarding hiện").then(() => S.ok("A2 nội dung là Hướng dẫn làm quen (.ob)", true), () => S.ok("A2 nội dung là Hướng dẫn làm quen (.ob)", false));
  const geo = await st.body(`const sw = screen.width, sh = screen.height; return { focus: document.hasFocus(), vis: document.visibilityState, x: window.screenX, y: window.screenY, w: window.outerWidth, h: window.outerHeight, sw, sh }`);
  S.ok("A3 cửa sổ có focus và đang hiển thị", geo.focus && geo.vis === "visible", JSON.stringify(geo));
  S.ok("A4 cửa sổ nằm trọn trong màn hình (không ngoài/lệch)", geo.x >= -8 && geo.y >= -8 && geo.x + geo.w <= geo.sw + 8 && geo.y + geo.h <= geo.sh + 8, JSON.stringify(geo));
  const m1 = marker(app);
  S.ok("A5 dấu hồ sơ ghi 'pending' ngay khi mở", m1?.state === "pending", JSON.stringify(m1));
  const c1 = cfg(app);
  S.ok("A6 cờ cũ onboarded được đặt lại, dữ liệu khác giữ nguyên (ngôn ngữ, modules)", c1?.onboarded === false && c1?.language === "vi" && c1?.languageAuto === false, JSON.stringify({ o: c1?.onboarded, l: c1?.language }));
  const snap0 = await S.snap();
  S.ok("A7 cài mới: KHÔNG có chức năng Agent (module tắt, không phiên)", snap0.settings.modules.agents === false && snap0.sessions.length === 0, `agents=${snap0.settings.modules.agents}`);
  await S.shot("s12-A-onboarding.png", st);

  // Bước 2 có câu hỏi agent lập trình, mặc định 'Không'.
  await click(st, ".ob-nav-end button:last-child"); // Tiếp tục: chào → bạn làm gì
  await S.waitFor(st, "document.querySelectorAll('button[data-agents]').length === 2", 8000, "câu hỏi agent").then(() => S.ok("A8 bước 2 có câu hỏi 'dùng agent lập trình?' (2 lựa chọn)", true), () => S.ok("A8 bước 2 có câu hỏi 'dùng agent lập trình?' (2 lựa chọn)", false));
  const pressed = await st.body(`return { yes: document.querySelector('button[data-agents=yes]')?.getAttribute('aria-pressed'), no: document.querySelector('button[data-agents=no]')?.getAttribute('aria-pressed') }`);
  S.ok("A9 mặc định chọn 'Không'", pressed.yes === "false" && pressed.no === "true", JSON.stringify(pressed));
  await S.shot("s12-A-role-question.png", st);
  // Thoát (X) ở bước 2 mà không chọn Có.
  await click(st, ".ob-head-row button");
  await S.waitFor(st, "!document.querySelector('.ob') && !!document.querySelector('.shell')", 10000, "về Cài đặt").then(() => S.ok("A10 thoát hướng dẫn ⇒ về trang Cài đặt", true), () => S.ok("A10 thoát hướng dẫn ⇒ về trang Cài đặt", false));
  const m2 = marker(app);
  const c2 = await waitCfg(app, (c) => c.onboarded === true);
  S.ok("A11 thoát ⇒ dấu hồ sơ 'done' + onboarded:true", m2?.state === "done" && c2?.onboarded === true, JSON.stringify({ m: m2?.state, o: c2?.onboarded }));
  S.ok("A12 không chọn Có ⇒ Agent vẫn ẩn", c2?.modules?.agents === false && c2?.agentsPref === "unset", JSON.stringify({ a: c2?.modules?.agents, p: c2?.agentsPref }));
  const nav = await agentBlock(st);
  S.ok("A13 trang Trợ lý & Agent KHÔNG có phần Agent khi chức năng tắt (đủ 8 trang)", !nav.agents && nav.pages === 8, JSON.stringify(nav));

  // Phiên Claude thật tới ⇒ tự bật.
  const sid = "11111111-aaaa-bbbb-cccc-000000000001";
  const cwd = join(app.tmp, "work", "du-an");
  const r1 = await S.hook(S.hookEv.sessionStart(sid, cwd));
  S.ok("A14 máy chủ hook nhận sự kiện (200)", r1.status === 200, String(r1.status));
  await S.hook(S.hookEv.prompt(sid, cwd, "làm thử"));
  const c3 = await waitCfg(app, (c) => c.modules?.agents === true);
  S.ok("A15 phiên Claude thật ⇒ TỰ BẬT Agent, agentsPref='auto'", c3?.modules?.agents === true && c3?.agentsPref === "auto", JSON.stringify({ a: c3?.modules?.agents, p: c3?.agentsPref }));
  await S.waitFor(S.c, `(async () => (await window.island.invoke('state:get')).sessions.some((s) => s.id === ${JSON.stringify(sid)}))()`, 8000, "phiên hiện").then(() => S.ok("A16 phiên đầu tiên KHÔNG bị mất (hiện ngay sau khi tự bật)", true), () => S.ok("A16 phiên đầu tiên KHÔNG bị mất (hiện ngay sau khi tự bật)", false));
  await st.eval("location.reload()", { awaitPromise: false }).catch(() => undefined);
  await sleep(1500);
  const nav2 = await agentBlock(st).catch(() => ({}));
  S.ok("A17 sau khi tự bật, phần Agent xuất hiện ở Cài đặt", nav2.agents === true, JSON.stringify(nav2));

  // Người dùng tắt tay ⇒ không tự bật lại.
  await S.inv("settings:set", { modules: { agents: false } });
  const c4 = await waitCfg(app, (c) => c.modules?.agents === false);
  S.ok("A18 người dùng tắt tay ⇒ agentsPref='off'", c4?.modules?.agents === false && c4?.agentsPref === "off", JSON.stringify({ a: c4?.modules?.agents, p: c4?.agentsPref }));
  const sid2 = "22222222-aaaa-bbbb-cccc-000000000002";
  await S.hook(S.hookEv.sessionStart(sid2, cwd));
  await S.hook(S.hookEv.prompt(sid2, cwd, "lại"));
  await sleep(1500);
  const c5 = cfg(app); const snap5 = await S.snap();
  S.ok("A19 sự kiện agent sau đó KHÔNG tự bật lại (tôn trọng lựa chọn tắt)", c5?.modules?.agents === false && snap5.sessions.length === 0, JSON.stringify({ a: c5?.modules?.agents, n: snap5.sessions.length }));

  // ------------------------------------------------------------------ B: cài đè — hồ sơ đã có dấu 'done'
  const done = JSON.stringify({ v: 1, state: "done", at: Date.now(), version: "0.0.9" });
  const b = await launchApp({ config: { ...LEFTOVER }, extraEnv: FIRST, files: { "userdata/first-run.json": done }, log: () => undefined });
  try {
    const sb = await b.waitPage(/settings\.html/, 7000, "settings-b");
    S.ok("B1 cài đè/cập nhật (đã có dấu 'done') ⇒ Hướng dẫn KHÔNG tự mở lại", sb === null);
    sb?.close();
    S.ok("B2 dấu vẫn là 'done'", marker(b)?.state === "done");
  } finally { await b.close().catch(() => undefined); }

  // ------------------------------------------------------------------ C: chọn "Có" ⇒ bật Agent
  const cApp = await launchApp({ config: { ...LEFTOVER }, extraEnv: FIRST, log: () => undefined });
  try {
    const sc = await cApp.waitPage(/settings\.html/, 20000, "settings-c");
    S.ok("C1 hồ sơ mới ⇒ Hướng dẫn mở", !!sc);
    if (sc) {
      await S.waitFor(sc, "!!document.querySelector('.ob')", 15000);
      await click(sc, ".ob-nav-end button:last-child");
      await S.waitFor(sc, "document.querySelectorAll('button[data-agents]').length === 2", 8000);
      await click(sc, "button[data-agents=yes]");
      await click(sc, ".ob-nav-end button:last-child"); // Tiếp tục ⇒ ghi lựa chọn
      const cc = await waitCfg(cApp, (c) => c.modules?.agents === true);
      S.ok("C2 chọn 'Có' rồi Tiếp tục ⇒ module agents bật, agentsPref='on'", cc?.modules?.agents === true && cc?.agentsPref === "on", JSON.stringify({ a: cc?.modules?.agents, p: cc?.agentsPref }));
      await S.waitFor(sc, "!!document.querySelector('.ob')", 3000);
      await click(sc, ".ob-head-row button");
      await S.waitFor(sc, "!document.querySelector('.ob')", 10000);
      const navc = await agentBlock(sc);
      S.ok("C3 sau khi chọn Có, phần Agent có ở Cài đặt", navc.agents === true, JSON.stringify(navc));
      sc.close();
    }
  } finally { await cApp.close().catch(() => undefined); }
  if (!existsSync(app.home)) S.info("thư mục tạm A đã dọn");
});
