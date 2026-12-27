// E2E 13: duyệt MỌI điều khiển trong Cài đặt bằng thao tác thật (bấm, phím, gõ), với mỗi điều khiển kiểm bốn điều:
//   1. đổi giá trị → config.json đổi ĐÚNG khóa ghi trong scripts/e2e/settings-controls.json (không thiếu, không đụng khóa khác);
//   2. main đang dùng đúng giá trị đó (settings:get khớp tệp);
//   3. giao diện giữ giá trị mới (không nhảy về giá trị cũ);
//   4. đóng app rồi mở lại trên cùng thư mục dữ liệu: config và mọi điều khiển còn nguyên.
// Thêm / bỏ / đổi tên điều khiển thì kịch bản báo hỏng kèm tên: xem lại rồi sửa bảng. E2E_SETTINGS_DUMP=<tệp> ghi ra bảng đo được để đối chiếu.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startScenario, sleep } from "../lib/app.mjs";
import { pressKey, waitFor } from "../lib/cdp.mjs";

const TABLE = join(dirname(fileURLToPath(import.meta.url)), "..", "settings-controls.json");
const DUMP = process.env.E2E_SETTINGS_DUMP;
const table = (() => { try { return JSON.parse(readFileSync(TABLE, "utf8")); } catch { if (DUMP) return { boQua: {}, dieuKhien: {} }; throw new Error("Thiếu bảng " + TABLE); } })();
const MODULES = ["agents", "media", "calls", "system", "pomodoro", "notes", "clipboard", "assistant", "codex", "calendar", "controls", "peeks", "notifications", "lyrics", "inbox", "profile", "audio", "game", "chips", "study", "updater"];

/** Chạy trong trang: liệt kê điều khiển của trang đang hiện, mã ổn định = trang/mục/hàng/tên/loại (#n khi trùng). */
const LIB = `(() => {
  if (window.__dk) return;
  const cl = (s) => (s || "").replace(/\\s+/g, " ").trim();
  const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  // Nhãn bọc ngoài: chỉ lấy lời, bỏ chữ của chính ô (các lựa chọn trong danh sách) và câu gợi ý.
  const inLabel = (l) => { if (!l) return ""; const c = l.cloneNode(true); c.querySelectorAll("select,textarea,button,small,.muted").forEach((x) => x.remove()); return cl(c.querySelector("span")?.textContent || c.textContent); };
  const nameOf = (e) => {
    const by = e.getAttribute("aria-labelledby");
    return cl(e.getAttribute("aria-label")) || (by && cl(by.split(" ").map((i) => document.getElementById(i)?.textContent).join(" "))) || (e.id && cl(document.querySelector('label[for="' + CSS.escape(e.id) + '"]')?.textContent)) || inLabel(e.closest("label")) || cl(e.textContent).slice(0, 60) || cl(e.placeholder);
  };
  const els = new Map();
  const list = () => {
    const pane = document.querySelector(".pane"), out = [], seen = new Map();
    els.clear();
    const add = (e, kind, name, extra) => {
      const base = [document.querySelector("button.nav.on")?.getAttribute("aria-label"), e.closest("[data-sec]")?.dataset.sec || "-", e.closest("[data-sid]")?.dataset.sid || cl(e.closest("li")?.querySelector("b")?.textContent) || "-", name || "?", kind].join(" / ");
      const n = (seen.get(base) || 0) + 1; seen.set(base, n);
      const k = n > 1 ? base + " #" + n : base;
      els.set(k, e); out.push({ k, kind, ...extra });
    };
    const inGroup = new Set();
    for (const e of pane.querySelectorAll("[role=radiogroup],[role=group],button,input,select,textarea,.hk-box")) {
      if (e.closest(".jump-bar,.searchbox,[role=search]") || e.type === "search" || inGroup.has(e) || !shown(e)) continue;
      const role = e.getAttribute("role");
      if (role === "group" && !e.classList.contains("seg")) continue;
      if (role === "radiogroup" || role === "group") {
        const kids = role === "radiogroup" ? [...e.querySelectorAll("[role=radio],input[type=radio]")] : [...e.children].filter((x) => x.tagName === "BUTTON" && x.hasAttribute("aria-pressed"));
        const on = kids.map((x) => x.getAttribute("aria-checked") === "true" || x.getAttribute("aria-pressed") === "true" || x.checked === true);
        if (kids.length < 2) continue;
        kids.forEach((x) => inGroup.add(x));
        add(e, "chọn một", cl(e.getAttribute("aria-label")) || nameOf(e), { v: on.indexOf(true), n: kids.length, dis: kids.map((x) => !!x.disabled || x.getAttribute("aria-disabled") === "true") });
      } else if (e.classList.contains("hk-box")) add(e, "phím tắt", cl(e.getAttribute("aria-label")).split(". ")[0], { v: cl(e.textContent) });
      else if (role === "switch" || e.type === "checkbox") add(e, "công tắc", nameOf(e), { v: role === "switch" ? e.getAttribute("aria-checked") === "true" : e.checked, dis: e.disabled });
      else if (e.tagName === "SELECT") add(e, "danh sách", nameOf(e), { v: e.value, opts: [...e.options].filter((o) => !o.disabled).map((o) => o.value), dis: e.disabled });
      else if (e.type === "range") add(e, "thanh trượt", nameOf(e), { v: e.value, min: e.min, max: e.max, dis: e.disabled });
      else if (e.type === "number") add(e, "ô số", nameOf(e), { v: e.value, min: e.min, max: e.max, step: e.step, dis: e.disabled });
      else if (e.tagName === "TEXTAREA" || e.tagName === "INPUT") add(e, "ô chữ " + (e.type || ""), nameOf(e), { v: e.value, dis: e.disabled || e.readOnly });
      else if (e.hasAttribute("aria-pressed")) add(e, "nút bật", nameOf(e), { v: e.getAttribute("aria-pressed") === "true", dis: e.disabled || e.getAttribute("aria-disabled") === "true" });
    }
    return out;
  };
  window.__dk = { list, get: (k) => { list(); return els.get(k); } };
})()`;

const flat = (o, p = "", out = {}) => {
  if (o && typeof o === "object" && !Array.isArray(o)) { for (const [k, v] of Object.entries(o)) flat(v, p ? `${p}.${k}` : k, out); if (!Object.keys(o).length) out[p] = "{}"; } else out[p] = JSON.stringify(o);
  return out;
};
const diff = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]).sort();

const S = await startScenario("s13-settings-all");
await S.run(async () => {
  const t0 = Date.now();
  // Kính mặc định tắt và ba thanh trượt của nó chỉ hiện khi bật: bật sẵn như mọi tính năng khác để duyệt được cả ba.
  await S.start({ keepTmp: true, config: { glass: true, modules: Object.fromEntries(MODULES.map((m) => [m, true])) } });
  const iso = S.app.iso;
  process.on("exit", () => iso.cleanup());
  // Lần lưu đầu tiên ghi đủ mọi khóa mặc định ra tệp: làm trước để so từng điều khiển chỉ thấy khóa của nó.
  await S.inv("settings:set", { language: "vi" });
  const file = join(S.app.home, "config.json");
  const read = () => { for (let i = 0; ; i++) try { return flat(JSON.parse(readFileSync(file, "utf8"))); } catch (e) { if (i > 5) throw e; } };
  const known = (k) => table.dieuKhien[k];
  // Bản đóng gói đăng ký tự khởi động vào registry thật của máy (bản mã nguồn thì không).
  if (process.env.E2E_EXE) table.boQua["/ khoi-dong-cung-windows /"] = "ghi registry thật";
  const skip = (k) => Object.entries(table.boQua).find(([re]) => new RegExp(re).test(k))?.[1];

  const open = async () => {
    const st = await S.openSettings();
    if (!st) throw new Error("Không mở được cửa sổ Cài đặt");
    await waitFor(st, "document.querySelectorAll('button.nav').length === 8");
    await st.send("Emulation.setFocusEmulationEnabled", { enabled: true });
    await st.eval(LIB);
    return st;
  };
  const list = (st) => st.eval("window.__dk.list()");
  /** Tới trang i, mở hết phần gập, đợi danh sách điều khiển đứng yên. */
  const goPage = async (st, i) => {
    await st.eval(`document.querySelectorAll('button.nav')[${i}].click()`);
    let prev = "";
    for (let k = 0, same = 0; k < 40 && (same < 4 || !prev); k++) {
      await st.eval("[...document.querySelectorAll('.pane button[aria-expanded=false]')].filter((b) => !b.hasAttribute('aria-haspopup')).forEach((b) => b.click())");
      await sleep(120);
      const now = (await list(st)).map((x) => x.k).join("\n");
      same = now === prev && !(await st.eval("!!document.querySelector('.pane [aria-busy=true]')")) ? same + 1 : 0; prev = now;
    }
    return list(st);
  };
  const el = (k) => `window.__dk.get(${JSON.stringify(k)})`;
  const typeText = async (st, k, text) => {
    await st.eval(`(() => { const e = ${el(k)}; e.scrollIntoView({ block: "center" }); e.focus(); e.select?.(); })()`);
    await st.send("Input.insertText", { text });
    await st.eval(`${el(k)}?.blur()`);
  };
  let hkN = 0;
  /** Đổi giá trị một điều khiển. Trả false khi không có gì để đổi. */
  const change = async (st, c) => {
    const e = el(c.k);
    if (c.kind === "công tắc" || c.kind === "nút bật") { await st.eval(`${e}.click()`); return true; }
    if (c.kind === "chọn một") {
      const i = c.dis.findIndex((d, j) => !d && j !== c.v);
      if (i < 0) return false;
      await st.eval(`(() => { const g = ${e}; (g.getAttribute("role") === "radiogroup" ? [...g.querySelectorAll("[role=radio],input[type=radio]")] : [...g.children].filter((x) => x.hasAttribute("aria-pressed")))[${i}].click(); })()`);
      return true;
    }
    if (c.kind === "danh sách") {
      const to = c.opts.find((o) => o !== c.v);
      if (to === undefined) return false;
      await st.eval(`(() => { const e = ${e}; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(e, ${JSON.stringify(to)}); e.dispatchEvent(new Event("change", { bubbles: true })); })()`);
      return true;
    }
    if (c.kind === "thanh trượt") {
      await st.eval(`${e}.focus()`);
      await pressKey(st, Number(c.v) < Number(c.max) ? "ArrowRight" : "ArrowLeft");
      return true;
    }
    if (c.kind === "ô số") { const n = Number(c.v || c.min || 0), up = c.max === "" || n + 1 <= Number(c.max); await typeText(st, c.k, String(up ? n + 1 : n - 1)); return true; }
    if (c.kind === "phím tắt") {
      const code = 0x41 + hkN++; // Ctrl+Alt+Shift+A, B, C…: mỗi ô một tổ hợp, không trùng nhau
      const L = String.fromCharCode(code);
      await st.eval(`(() => { const e = ${e}; e.focus(); e.click(); })()`);
      await sleep(40);
      const ev = { modifiers: 11, key: L, code: "Key" + L, windowsVirtualKeyCode: code };
      await st.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...ev });
      await st.send("Input.dispatchKeyEvent", { type: "keyUp", ...ev });
      return true;
    }
    if (c.kind === "ô chữ time") { // ô giờ của Chromium có nhiều phần con: đặt giá trị như bộ chọn giờ rồi rời ô
      await st.eval(`(() => { const e = ${e}; e.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, ${JSON.stringify(table.chu?.[c.k] ?? (c.v === "05:15" ? "06:15" : "05:15"))}); e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); e.blur(); })()`);
      return true;
    }
    await typeText(st, c.k, (table.chu?.[c.k] ?? "thu e2e").replace("{tmp}", iso.profile));
    return true;
  };
  /** Đợi tệp cấu hình khác `before` rồi đứng yên. */
  const settled = async (before, ms = 1500) => {
    const t = Date.now();
    let cur = read();
    while (!diff(before, cur).length && Date.now() - t < ms) { await sleep(15); cur = read(); }
    if (!diff(before, cur).length) return cur;
    for (let i = 0; i < 20; i++) { await sleep(35); const n = read(); if (!diff(cur, n).length) return n; cur = n; }
    return cur;
  };

  let st = await open();
  const seen = new Map(), bad = { khoa: [], main: [], ui: [], la: [], tat: [] };
  const try1 = async (c, note = "") => {
    const before = read();
    if (!(await change(st, c))) { seen.set(c.k, []); return null; }
    // Điều khiển chỉ lưu sau một nút (Lưu, Thêm, Tôi đồng ý…): bấm nút đó, gần điều khiển nhất.
    if (table.bam?.[c.k] && !note) {
      await sleep(80);
      const hit = await st.eval(`(() => { const re = new RegExp(${JSON.stringify(table.bam[c.k])}); for (let p = ${el(c.k)}; p && !p.classList.contains("pane"); p = p.parentElement) { const b = [...p.querySelectorAll("button")].find((x) => !x.disabled && re.test(x.textContent.trim())); if (b) { b.click(); return true; } } return false; })()`);
      if (!hit) bad.tat.push(`${c.k}: không thấy nút ${table.bam[c.k]}`);
    }
    const exp = (note && table.gatLai?.[c.k]) || known(c.k); // bật lại một tính năng có thể kèm khóa đồng ý
    const after = await settled(before, exp && !exp.length ? 150 : DUMP ? 700 : 1500);
    const keys = diff(before, after);
    if (!note) seen.set(c.k, keys);
    if (!DUMP && exp && keys.join() !== [...exp].sort().join()) bad.khoa.push(`${c.k}${note}: đổi [${keys}] thay vì [${exp}]`);
    const live = flat((await st.eval("window.island.invoke('settings:get')")).settings);
    for (const k of keys) if (after[k] !== undefined && live[k] !== after[k]) bad.main.push(`${c.k}${note}: ${k} tệp=${after[k]} main=${live[k]}`);
    let now;
    for (let i = 0; i < 25; i++) { now = (await list(st)).find((x) => x.k === c.k); if (!now || now.v !== c.v) break; await sleep(40); }
    // Ô để thêm vào danh sách thì trống lại sau khi thêm.
    if (now && now.v === c.v && !(table.bam?.[c.k] && c.v === "")) bad.ui.push(`${c.k}${note}: vẫn ${JSON.stringify(c.v)}`);
    return now;
  };
  for (let i = 0; i < 8; i++) {
    const first = await goPage(st, i);
    if (DUMP) console.log(`trang ${i}: ${first.length} điều khiển, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    for (const { k } of first) {
      if (seen.has(k)) continue;
      const why = skip(k);
      if (why) { seen.set(k, null); continue; }
      if (typeof known(k) === "string") { seen.set(k, null); continue; } // ô nháp / chỉ hiển thị: có ghi lý do trong bảng
      if (!DUMP && !known(k)) { bad.la.push(k); seen.set(k, null); continue; }
      const cur = await list(st);
      const c = cur.find((x) => x.k === k);
      if (!c) { bad.tat.push(`${k}: biến mất giữa chừng`); continue; }
      if (c.dis === true) { bad.tat.push(`${k}: đang bị khóa`); continue; }
      const t1 = Date.now();
      const now = await try1(c);
      if (DUMP) { console.log(`${Date.now() - t1}ms ${k} → ${seen.get(k)}`); writeFileSync(DUMP, JSON.stringify({ dieuKhien: Object.fromEntries(seen), bad }, null, 1)); }
      // Công tắc cha làm ẩn / khóa điều khiển khác, hoặc tắt cả một tính năng: gạt lại rồi mới đi tiếp (chiều ngược cũng được kiểm). Còn lại để nguyên giá trị mới cho lượt mở lại.
      const after = new Map((await list(st)).map((x) => [x.k, x]));
      const hurt = cur.some((x) => !after.has(x.k) || (x.dis !== true && after.get(x.k).dis === true)) || seen.get(k).some((x) => x.startsWith("modules."));
      if (table.traVe?.[k]) { await st.eval(`window.island.invoke('settings:set', ${JSON.stringify(table.traVe[k])})`); await waitFor(st, `window.__dk.list().some((x) => x.k === ${JSON.stringify(k)} && x.v === ${JSON.stringify(c.v)})`, 8000, `trả ${k} về như cũ`); }
      else if (hurt && now && (c.kind === "công tắc" || c.kind === "nút bật")) {
        await try1(now, " (gạt lại)");
        for (let t = 0; t < 12; t++) { const m = new Set((await list(st)).map((x) => x.k)); if (cur.every((x) => m.has(x.k))) break; if (t === 5) await goPage(st, i); await sleep(60); }
      }
    }
  }
  S.info(`duyệt ${seen.size} điều khiển trong ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  if (DUMP) writeFileSync(DUMP, JSON.stringify({ dieuKhien: Object.fromEntries(seen), bad }, null, 1));
  for (const [loai, a] of Object.entries(bad)) for (const x of a) console.log(`  ! ${loai}: ${x}`);
  const show = (a) => a.slice(0, 6).join(" ⏐ ") + (a.length > 6 ? ` …(${a.length})` : "");
  S.ok("mỗi điều khiển ghi đúng khóa của nó vào config.json, không đụng khóa khác", !bad.khoa.length, show(bad.khoa));
  S.ok("main dùng ngay giá trị vừa lưu (settings:get khớp tệp)", !bad.main.length, show(bad.main));
  S.ok("giao diện giữ giá trị mới sau khi lưu", !bad.ui.length, show(bad.ui));
  S.ok("không có điều khiển lạ ngoài bảng settings-controls.json", !bad.la.length, show(bad.la));
  S.ok("không điều khiển nào bị khóa hay biến mất khi mọi tính năng đang bật", !bad.tat.length, show(bad.tat));
  const lost = Object.keys(table.dieuKhien).filter((k) => !seen.has(k));
  S.ok("mọi điều khiển trong bảng đều còn trên giao diện", !lost.length, show(lost));

  // Mở lại trên cùng thư mục dữ liệu.
  const ui1 = new Map();
  for (let i = 0; i < 8; i++) for (const c of await goPage(st, i)) if (!skip(c.k)) ui1.set(c.k, JSON.stringify(c.v));
  const cfg1 = read();
  S.ok("không có ngoại lệ JS ở lượt một", !S.exceptions().length, S.exceptions().join(" "));
  const closed = await S.app.close();
  S.ok("lượt một thoát êm", closed.graceful, JSON.stringify(closed));
  await S.start({ iso, keepTmp: false });
  st = await open();
  const cfg2 = read(), d = diff(cfg1, cfg2);
  S.ok("mở lại app: config.json còn nguyên từng khóa", !d.length, d.map((k) => `${k}: ${cfg1[k]} → ${cfg2[k]}`).join(" ⏐ "));
  const lac = [];
  const ui2 = new Map();
  for (let i = 0; i < 8; i++) for (const c of await goPage(st, i)) ui2.set(c.k, JSON.stringify(c.v));
  for (const [k, v] of ui1) if (ui2.get(k) !== v) lac.push(`${k}: ${v} → ${ui2.get(k)}`);
  if (DUMP) writeFileSync(DUMP, JSON.stringify({ dieuKhien: Object.fromEntries(seen), bad, moLai: { d, lac } }, null, 1));
  S.ok(`mở lại app: ${ui1.size} điều khiển hiện đúng giá trị đã đặt`, !lac.length, show(lac));
  S.ok("cả kịch bản dưới 2 phút", Date.now() - t0 < 120_000, `${((Date.now() - t0) / 1000).toFixed(1)} s`);
  S.ok("không có ngoại lệ JS trong island và Cài đặt", !S.exceptions().length, S.exceptions().join(" "));
});
