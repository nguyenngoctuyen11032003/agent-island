#!/usr/bin/env node
// Dò điều khiển "chết" ở các trang Cài đặt (UX-C): bấm thật từng nút/công tắc trong app cô lập và xem có phản ứng nào không
// (đổi DOM, đổi aria-checked, đổi hash, mở hộp xác nhận, focus chuyển). Không phản ứng = ỨNG VIÊN nút giả/không làm gì: cần người xem.
// An toàn: app cô lập (dữ liệu tạm); KHÔNG bấm nút có nhãn nguy hiểm/tốn mạng (xóa, đặt lại, tải, cài, gỡ, đăng nhập, nhập/xuất, thoát…) và
// công tắc liên quan ổ đĩa/mic/camera/khởi động cùng hệ thống; các nút đó được liệt kê ở mục "bỏ qua có chủ đích".
//   node scripts/layout/pages-probe.mjs [--langs vi] [--only 03,07] [--json tệp]
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { launchApp, sleep } from "../e2e/lib/app.mjs";

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : d; };
const LANG = opt("langs", "vi").split(",")[0];
const ONLY = opt("only", "").split(",").filter(Boolean);
const JSON_OUT = opt("json", "");

const DENY_BTN = /xóa|xoá|delete|remove|reset|đặt lại|gỡ|uninstall|thoát|quit|exit|tải|download|cài|install|cập nhật|update|kiểm tra|đăng nhập|login|sign|nhập|import|xuất|export|chọn thư mục|browse|dọn|clear|wipe|quét|scan|thử|test|ghép|pair|kết nối|connect|mở thư mục|open folder|chạy lại|restart|làm mới|refresh|gửi|send|tạo plugin|bật .*module|bật module|hướng dẫn|chọn|choose|pick|select|ảnh|image|tệp|file|nhạc|music|ghi|record|dán|paste|sao chép|copy|chép/i;
const DENY_SWITCH = /ổ đĩa|drive|mic|camera|webcam|khởi động|autostart|startup|global|toàn cục|clipboard|hộp thư|inbox|mạng|network|cổng|port|island:\/\//i;

const IN_PAGE = `(async (deny, denySw, fresh) => {
  const T0 = Date.now();
  if (fresh) { window.__pr = { out: { clicked: [], noEffect: [], skipped: [], switches: [] }, i: 0, btns: null }; }
  const P = window.__pr;
  window.confirm = () => false; window.alert = () => {}; window.prompt = () => null; window.open = () => null;
  const out = P.out;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const pane = document.querySelector('.pane');
  const label = (b) => (b.getAttribute('aria-label') || b.textContent || b.title || '').replace(/\\s+/g, ' ').trim().slice(0, 50);
  const rowOf = (b) => (b.closest('.srow')?.querySelector('.st')?.textContent || b.closest('.ai-srow')?.querySelector('.ai-srow-label')?.textContent || '').trim();
  const vis = (b) => { const r = b.getBoundingClientRect(); const c = getComputedStyle(b); return r.width > 0 && r.height > 0 && c.visibility !== 'hidden' && c.display !== 'none'; };
  const snap = () => [...document.querySelector('.pane').querySelectorAll('button, [role=button], [role=switch]')].filter((b) => vis(b) && !b.closest('.pane-top') && !b.closest('.sx-box'));
  if (!P.btns) P.btns = snap();
  const btns = P.btns;
  const re = new RegExp(deny, 'i'), reSw = new RegExp(denySw, 'i');
  for (; P.i < P.btns.length; ) {
    if (Date.now() - T0 > 12000) return { done: false };
    const b = P.btns[P.i++];
    if (!b.isConnected) continue;
    const name = label(b), row = rowOf(b);
    const isSwitch = b.getAttribute('role') === 'switch' || b.classList.contains('tg');
    if (b.disabled || b.getAttribute('aria-disabled') === 'true') { out.skipped.push({ name: name || row, why: 'đang khóa (disabled)' }); continue; }
    if (isSwitch) {
      if (reSw.test(row + ' ' + name)) { out.skipped.push({ name: row || name, why: 'công tắc nhạy cảm' }); continue; }
      const before = b.getAttribute('aria-checked');
      let smut = 0; const smo = new MutationObserver((m) => { smut += m.length; });
      smo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
      b.click(); await sleep(700); smo.disconnect();
      let cur = b; if (!b.isConnected && row) cur = [...pane.querySelectorAll('[role=switch], .tg')].find((x) => rowOf(x) === row) || b;
      const after = cur.getAttribute('aria-checked');
      out.switches.push({ name: row || name, before, after, flipped: before !== after });
      if (before === after && smut === 0) out.noEffect.push({ name: row || name, kind: 'switch', note: 'aria-checked và DOM không đổi sau 700 ms' });
      if (cur.isConnected) { cur.click(); await sleep(400); }
      continue;
    }
    if (b.getAttribute('aria-pressed') === 'true' || b.getAttribute('aria-checked') === 'true' || b.getAttribute('aria-selected') === 'true' || b.getAttribute('aria-current')) { out.skipped.push({ name: name || row, why: 'đang được chọn (bấm lại không đổi gì là đúng)' }); continue; }
    if (re.test(name) || re.test(row)) { out.skipped.push({ name: name || row, why: 'nhãn nguy hiểm/tốn mạng/mở ngoài' }); continue; }
    let muts = 0;
    const mo = new MutationObserver((m) => { muts += m.length; });
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    const nav0 = document.querySelector('button.nav.on');
    const h0 = location.hash, f0 = document.activeElement, y0 = pane.scrollTop;
    b.click(); await sleep(450);
    mo.disconnect();
    const navigated = nav0 && document.querySelector('button.nav.on') !== nav0;
    const changed = navigated || muts > 0 || location.hash !== h0 || document.activeElement !== f0 || pane.scrollTop !== y0;
    out.clicked.push(name || row);
    if (!changed) out.noEffect.push({ name: name || row, kind: 'button', note: 'không đổi DOM/hash/focus/cuộn' + (row ? ' (hàng: ' + row + ')' : '') });
    // đóng hộp thoại/xác nhận nếu mở
    const esc = document.querySelector('[role=dialog] button, .armed');
    if (esc && /hủy|huỷ|cancel|đóng|close/i.test(esc.textContent || '')) esc.click();
    if (navigated) { nav0.click(); await sleep(700); P.btns = snap(); out.clicked[out.clicked.length - 1] += ' (chuyển trang)'; }
    await sleep(150);
  }
  return { done: true, out };
})`;

const app = await launchApp({ language: LANG, minimal: true, config: { onboarded: true, language: LANG, languageAuto: false }, log: () => {} });
const report = [];
try {
  await sleep(2500);
  const main = await app.waitPage(/index\.html/, 20000);
  await main.eval("window.island.invoke('app:settings')"); main.close();
  const s = await app.waitPage(/settings\.html/, 20000);
  for (let i = 0; i < 100 && !(await s.eval("document.querySelectorAll('button.nav').length > 3 && !document.querySelector('.boot')").catch(() => false)); i++) await sleep(150);
  await s.send("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {});
  const labels = JSON.parse(await s.eval("JSON.stringify([...document.querySelectorAll('button.nav')].map((b) => b.getAttribute('aria-label')))"));
  for (let i = 0; i < labels.length; i++) {
    const num = String(i + 1).padStart(2, "0");
    if (ONLY.length && !ONLY.includes(num)) continue;
    await s.eval(`document.querySelectorAll('button.nav')[${i}].click()`);
    await sleep(700);
    let r;
    try { for (let k = 0; ; k++) { const q = await s.eval(`${IN_PAGE}(${JSON.stringify(DENY_BTN.source)}, ${JSON.stringify(DENY_SWITCH.source)}, ${k === 0})`); if (q.done) { r = q.out; break; } if (k > 12) throw new Error("quá nhiều lượt"); } } catch (e) { r = { error: String(e.message ?? e).slice(0, 200) }; }
    report.push({ page: `${num} ${labels[i]}`, ...r });
    if (process.env.PROBE_DEBUG) console.log(JSON.stringify(r));
    console.log(`== ${num} ${labels[i]}: bấm ${r.clicked?.length ?? 0} nút, ${r.switches?.length ?? 0} công tắc, bỏ qua ${r.skipped?.length ?? 0}, KHÔNG PHẢN ỨNG ${r.noEffect?.length ?? 0}${r.error ? " LỖI " + r.error : ""}`);
    for (const n of r.noEffect ?? []) console.log(`     ? ${n.kind}: «${n.name}» — ${n.note}`);
    // quay về trang đầu để trạng thái (ví dụ hộp thoại) không rò sang trang sau
    await s.eval("location.hash = ''");
  }
  console.log("\nJS exceptions:", s.exceptions.length ? s.exceptions.join(" | ").slice(0, 600) : "không có");
  s.close();
} finally { await app.close().catch(() => {}); }
if (JSON_OUT) writeFileSync(resolve(JSON_OUT), JSON.stringify(report, null, 1));
