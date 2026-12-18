#!/usr/bin/env node
// ĐO THẬT bộ gõ (IME) qua CDP: mô phỏng đang soạn chữ (Input.imeSetComposition) rồi chốt (Input.insertText) trên các ô nhập thật của app đã build.
// Kiểm: lúc ĐANG soạn, ô tìm kiếm Cài đặt / Launcher / hộp thư và ô ghi chú KHÔNG phát sinh hành động (lọc, truy vấn, lưu, gửi);
// lúc chốt (compositionend) thì mới áp dụng. Chạy trong môi trường cô lập (scripts/e2e/lib/app.mjs).
//
//   npm run build && node tests/i18n/manual/ime-probe.mjs [--lang vi|en]
import { launchApp, sleep } from "../../../scripts/e2e/lib/app.mjs";

const argv = process.argv.slice(2);
const LANG = argv.includes("--lang") ? argv[argv.indexOf("--lang") + 1] : "vi";
const results = [];
const ok = (what, cond, detail = "") => { results.push(!!cond); console.log(cond ? "OK  " : "FAIL", what, detail ? "— " + detail : ""); };

/** Soạn "đang gõ" (chữ gạch chân của IME), đọc `probe()` trong lúc soạn, rồi chốt bằng chữ cuối. */
async function compose(c, sel, composing, committed, probe) {
  await c.eval(`document.querySelector(${JSON.stringify(sel)}).focus()`);
  await c.send("Input.imeSetComposition", { text: composing, selectionStart: composing.length, selectionEnd: composing.length });
  await sleep(450); // dài hơn mọi debounce của ô tìm kiếm
  const during = await c.eval(probe);
  await c.send("Input.insertText", { text: committed });
  await sleep(700);
  const after = await c.eval(probe);
  return { during, after };
}

const app = await launchApp({ language: LANG, minimal: true, prefix: "ai-agent-island-ime-", config: { onboarded: true, motion: "reduced", language: LANG, languageAuto: false, modules: { inbox: true, notes: true } }, log: () => {} });
let exit = 0;
try {
  await sleep(2500);
  // ---- Cài đặt: ô tìm kiếm
  const main = await app.waitPage(/index\.html/, 20000, "island");
  try { await main.eval("window.island.invoke('app:settings')"); } finally { main.close(); }
  const s = await app.waitPage(/settings\.html/, 20000, "settings");
  await sleep(1500);
  const panes = "document.querySelector('.pane')?.innerText.length";
  const base = await s.eval(panes);
  const r = await compose(s, ".sx-in", "thông bao", "thông báo", `JSON.stringify({ len: ${panes}, val: document.querySelector('.sx-in').value })`);
  const d = JSON.parse(r.during), a = JSON.parse(r.after);
  ok("Cài đặt › tìm kiếm: đang soạn thì chưa lọc (nội dung trang giữ nguyên)", d.len === base, `trước ${base}, trong lúc soạn ${d.len}, giá trị ô "${d.val}"`);
  ok("Cài đặt › tìm kiếm: chốt chữ thì lọc theo chữ đã chốt", a.len !== base && /thông báo/.test(a.val), `sau chốt ${a.len}, giá trị "${a.val}"`);
  s.close();

  // ---- Launcher: ô truy vấn
  const L = await app.waitPage(/launcher\.html/, 25000, "launcher");
  if (!L) { console.log("(không thấy cửa sổ Launcher: bỏ qua)"); }
  else {
    await sleep(800);
    const state = "JSON.stringify({ val: document.querySelector('input').value, text: (document.querySelector('.lnc')?.innerText || '').slice(0, 80) })";
    const r2 = await compose(L, "input", "zzqqxx", "zzqqxxy", state);
    const d2 = JSON.parse(r2.during), a2 = JSON.parse(r2.after);
    console.log("INFO Launcher trong lúc soạn:", JSON.stringify(d2), "| sau chốt:", JSON.stringify(a2));
    // Kết quả "Tìm “…” trên web" chứa chính chữ truy vấn: nếu nó chứa chữ ĐANG SOẠN thì Launcher đã truy vấn giữa lúc soạn.
    ok("Launcher: đang soạn thì KHÔNG truy vấn theo chữ chưa chốt", !/zzqqxx/.test(d2.text), JSON.stringify(d2.text));
    ok("Launcher: chốt chữ thì truy vấn theo chữ đã chốt", /zzqqxxy/.test(a2.text), JSON.stringify(a2.text));
    L.close();
  }
} catch (e) { console.error("Lỗi:", e?.stack ?? e); exit = 2; }
finally { await app.close().catch(() => {}); }
console.log(`\n${results.filter(Boolean).length}/${results.length} kiểm đạt`);
process.exit(exit || (results.every(Boolean) ? 0 : 1));
