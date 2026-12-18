#!/usr/bin/env node
// Lần chạy đầu của BẢN ĐÓNG GÓI THẬT (release/win-unpacked/Agent Island.exe), môi trường cô lập (AGENT_ISLAND_HOME + --user-data-dir + CLAUDE_CONFIG_DIR +
// CODEX_HOME + APPDATA… đều trong thư mục tạm). KHÔNG chạy trình cài, KHÔNG đụng bản đã cài hay dữ liệu thật.
//   1. Hồ sơ mới + ~/.agent-island còn config cũ (onboarded:true, Agent ẩn) ⇒ Hướng dẫn TỰ MỞ, có focus, trong màn hình; Agent ẩn.
//   2. Thoát ⇒ dấu 'done'; hook Claude thật ⇒ Agent tự hiện (agentsPref=auto).
//   3. Hồ sơ đã có dấu 'done' (cài đè/cập nhật) ⇒ KHÔNG mở lại.
// Chạy: npx electron-builder --dir  rồi  node scripts/e2e/packaged-first-run.mjs [đường-dẫn-exe]
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { launchApp, ROOT, sleep, startScenario } from "./lib/app.mjs";

const exe = process.argv[2] || join(ROOT, "release", "win-unpacked", "Agent Island.exe");
if (!existsSync(exe)) { console.error(`Chưa có ${exe}: chạy \`npx electron-builder --dir\` trước.`); process.exit(3); }
const S = await startScenario("packaged-first-run", { language: "vi", exe });
const LEFTOVER = { onboarded: true, language: "vi", languageAuto: false, agentsPref: "unset", modules: { agents: false } };
const readJson = (f) => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return null; } };
const marker = (app) => readJson(join(app.iso.userData, "first-run.json"));
const cfg = (app) => readJson(join(app.home, "config.json"));
const click = (c, sel) => c.body(`const b = document.querySelector(${JSON.stringify(sel)}); if (!b) return false; b.click(); return true`);
async function waitCfg(app, pred, ms = 8000) { const t = Date.now(); while (Date.now() - t < ms) { const c = cfg(app); if (c && pred(c)) return c; await sleep(150); } return cfg(app); }

await S.run(async () => {
  const app = await S.start({ config: LEFTOVER });
  S.info("P0 bản đóng gói thật", exe);
  const t0 = Date.now();
  const st = await app.waitPage(/settings\.html/, 20000, "settings");
  S.ok("P1 hồ sơ mới + dữ liệu cũ onboarded:true ⇒ Hướng dẫn TỰ MỞ", !!st, `sau ${Date.now() - t0} ms`);
  if (!st) return;
  S.track(st);
  await S.waitFor(st, "!!document.querySelector('.ob')", 15000);
  await sleep(2200); // chờ các lượt lấy lại focus (ensureFocus)
  const g = await st.body(`return { focus: document.hasFocus(), vis: document.visibilityState, x: window.screenX, y: window.screenY, w: window.outerWidth, h: window.outerHeight, sw: screen.width, sh: screen.height }`);
  S.ok("P2 có focus, hiển thị", g.focus && g.vis === "visible", JSON.stringify(g));
  S.ok("P3 nằm trọn trong màn hình", g.x >= -8 && g.y >= -8 && g.x + g.w <= g.sw + 8 && g.y + g.h <= g.sh + 8, JSON.stringify(g));
  S.ok("P4 dấu hồ sơ 'pending' ở userData", marker(app)?.state === "pending", JSON.stringify(marker(app)));
  const snap = await S.snap();
  S.ok("P5 Agent ẩn khi cài mới", snap.settings.modules.agents === false);
  await S.shot("packaged-onboarding.png", st);
  await click(st, ".ob-head-row button");
  await S.waitFor(st, "!document.querySelector('.ob')", 10000);
  const c2 = await waitCfg(app, (c) => c.onboarded === true);
  S.ok("P6 thoát ⇒ dấu 'done' + onboarded:true", marker(app)?.state === "done" && c2?.onboarded === true);
  const cwd = join(app.tmp, "work", "du-an");
  await S.hook(S.hookEv.sessionStart("33333333-aaaa-bbbb-cccc-000000000003", cwd));
  await S.hook(S.hookEv.prompt("33333333-aaaa-bbbb-cccc-000000000003", cwd, "thử"));
  const c3 = await waitCfg(app, (c) => c.modules?.agents === true);
  S.ok("P7 hook Claude thật tới ⇒ Agent tự hiện (agentsPref=auto)", c3?.modules?.agents === true && c3?.agentsPref === "auto", JSON.stringify({ a: c3?.modules?.agents, p: c3?.agentsPref }));

  const done = JSON.stringify({ v: 1, state: "done", at: Date.now(), version: "0.0.9" });
  const b = await launchApp({ exe, config: { ...LEFTOVER }, files: { "userdata/first-run.json": done }, log: () => undefined });
  try {
    const sb = await b.waitPage(/settings\.html/, 8000, "settings-b");
    S.ok("P8 cài đè/cập nhật (đã có dấu 'done') ⇒ KHÔNG mở lại", sb === null);
    sb?.close();
  } finally { await b.close().catch(() => undefined); }
});
