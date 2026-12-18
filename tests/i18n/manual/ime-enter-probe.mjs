#!/usr/bin/env node
// ĐO THẬT (Gói H, h-ime): Enter lúc đang soạn chữ bằng bộ gõ KHÔNG được kích hoạt hành động của ô nhập; Enter thật sau khi chốt thì có.
// Mô phỏng qua CDP: Input.imeSetComposition (đang soạn) → Input.dispatchKeyEvent Enter (Blink gắn isComposing=true) → Input.insertText (chốt,
// compositionend) → Enter thật. Ba ô: khung chat trợ lý, ô tác vụ của Tập trung, ô tìm kiếm Cài đặt. Môi trường cô lập (scripts/e2e/lib/app.mjs).
//
//   npm run build && node tests/i18n/manual/ime-enter-probe.mjs [--lang vi|en]
import { launchApp, sleep } from "../../../scripts/e2e/lib/app.mjs";

const argv = process.argv.slice(2);
const LANG = argv.includes("--lang") ? argv[argv.indexOf("--lang") + 1] : "vi";
const results = [];
const ok = (what, cond, detail = "") => { results.push(!!cond); console.log(cond ? "OK  " : "FAIL", what, detail ? "— " + detail : ""); };

const enter = async (c, { vk = 13 } = {}) => {
  const base = { key: vk === 229 ? "Process" : "Enter", code: "Enter", windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
  await c.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...base });
  if (vk !== 229) await c.send("Input.dispatchKeyEvent", { type: "char", ...base, text: "\r" });
  await c.send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
  await sleep(350);
};
const watch = (c) => c.eval("window.__k = []; window.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'Process') window.__k.push({ key: e.key, isComposing: e.isComposing, keyCode: e.keyCode }); }, true); 1");
const seen = async (c) => JSON.stringify(await c.eval("window.__k"));

/** Một ô: soạn → Enter (vk) → [kỳ vọng chưa kích hoạt] → chốt → Enter thật → [kỳ vọng kích hoạt]. */
async function field(name, c, sel, composing, committed, probe, vk = 13) {
  await c.eval(`document.querySelector(${JSON.stringify(sel)}).focus()`);
  await watch(c);
  const before = await c.eval(probe);
  await c.send("Input.imeSetComposition", { text: composing, selectionStart: composing.length, selectionEnd: composing.length });
  await sleep(300);
  await enter(c, { vk });
  const duringEnter = await c.eval(probe);
  const evs = await seen(c);
  ok(`${name} [Enter VK ${vk}]: Enter lúc đang soạn KHÔNG kích hoạt`, duringEnter === before, `trước ${before} | sau Enter đang soạn ${duringEnter} | sự kiện ${evs}`);
  await c.send("Input.insertText", { text: committed });
  await sleep(500);
  const afterCommit = await c.eval(probe);
  console.log(`INFO ${name} [VK ${vk}]: sau khi chốt chữ (chưa Enter): ${afterCommit}`);
  await enter(c);
  await sleep(500);
  const afterReal = await c.eval(probe);
  ok(`${name} [VK ${vk}]: Enter thật sau khi chốt thì KÍCH HOẠT`, afterReal !== afterCommit, `sau Enter thật ${afterReal} | sự kiện ${await seen(c)}`);
}

const cfg = { onboarded: true, motion: "reduced", language: LANG, languageAuto: false, modules: { notes: true } };
const app = await launchApp({ language: LANG, minimal: true, prefix: "ai-agent-island-imeenter-", config: cfg, log: () => {} });
let exit = 0;
try {
  await sleep(2500);
  const main = await app.waitPage(/index\.html/, 20000, "island");
  await main.send("Emulation.setFocusEmulationEnabled", { enabled: true });

  // ---- 1) Khung chat trợ lý
  await main.eval("window.island.invoke('open:tab','assistant')");
  let hasChat = false;
  for (let i = 0; i < 40 && !hasChat; i++) { await sleep(250); hasChat = await main.eval("!!document.querySelector('textarea.ai-input')"); }
  ok("tìm thấy khung chat trợ lý (textarea.ai-input)", hasChat, hasChat ? "" : String(await main.eval("document.querySelector('.island')?.className + ' | ' + document.body.innerText.slice(0, 160)")));
  if (hasChat) {
    // Gửi thành công → xuất hiện bong bóng tin của người dùng.
    await field("Trợ lý chat", main, "textarea.ai-input", "xin chao", "xin chào", "'tin của người dùng: ' + document.querySelectorAll('.bubble.user').length", 13);
  }

  // ---- 2) Tập trung: ô tác vụ (Enter bắt đầu phiên tập trung); kiểm trạng thái chạy qua nút trong cây DOM
  await main.eval("window.island.invoke('open:tab','timer')"); await sleep(1500);
  const hasTask = await main.eval("!!document.querySelector('#fcs-task-input')");
  ok("tìm thấy ô tác vụ Tập trung (#fcs-task-input)", hasTask);
  if (hasTask) {
    const run = "(() => { const t = document.querySelector('.fcs-now, .fcs-task')?.closest('section,div')?.innerText ?? document.body.innerText; return String(t).replace(/\\s+/g,' ').slice(0,160) + '|' + document.querySelectorAll('.fcs-now-task').length + '|' + (document.querySelector('.fcs-primary,.fcs-start,[data-fcs=primary]')?.textContent ?? ''); })()";
    await field("Tập trung › tác vụ", main, "#fcs-task-input", "viet bao cao", "viết báo cáo", run, 13);
  }
  main.close();

  // ---- 3) Cài đặt › tìm kiếm: Enter mở kết quả đầu (đổi trang)
  const m2 = await app.waitPage(/index\.html/, 5000, "island");
  try { await m2.eval("window.island.invoke('app:settings')"); } finally { m2.close(); }
  const s = await app.waitPage(/settings\.html/, 20000, "settings");
  await s.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await sleep(1500);
  await field("Cài đặt › tìm kiếm", s, ".sx-in", "thong bao", "thông báo", "(document.querySelector('.pane h1, .pane h2')?.textContent ?? '') + '|' + document.querySelectorAll('button.sx-hit').length", 13);
  s.close();
} catch (e) { console.error("Lỗi:", e?.stack ?? e); exit = 2; }
finally { await app.close().catch(() => {}); }
console.log(`\n${results.filter(Boolean).length}/${results.length} kiểm đạt`);
process.exit(exit || (results.every(Boolean) ? 0 : 1));
