// E2E 7 (mới, M11 Prompt 15.1 "Truy cập"): quét trợ năng trên DOM THẬT qua CDP — vai trò, tên truy cập, thuộc tính ARIA, tương phản ĐÃ TÍNH,
// thứ tự Tab, dấu hiệu focus, kẹt bàn phím, kích hoạt bằng Enter/Space — cho island (mọi trạng thái + mọi tab dock) và Cài đặt (mọi trang, tối + sáng).
// island luôn tối đặc (11.3) nên chỉ có một giao diện; Cài đặt có cả tối và sáng.
// Đường cơ sở (NỢ ĐÃ BIẾT): scripts/e2e/a11y-baseline.json. Phát hiện "critical" hoặc "serious" MỚI (chưa có trong đường cơ sở) làm hỏng ca; phát hiện đã biết
// được liệt kê (mục "nợ") chứ không bị che. Mỗi nợ mức critical phải có dòng trong NOTES/qa-e2e.md. Cập nhật có chủ đích: E2E_UPDATE_A11Y=1 npm run e2e -- --only s7.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pressKey } from "../lib/cdp.mjs";
import { startScenario, sleep, ROOT } from "../lib/app.mjs";
import { DESCRIBE_FOCUS, collectSource, diffBaseline, evaluate, evaluateTabs, findingKey, stats, tabSequence } from "../lib/a11y.mjs";

const BASELINE_FILE = join(ROOT, "scripts", "e2e", "a11y-baseline.json");
const UPDATE = process.env.E2E_UPDATE_A11Y === "1";
const baseline = existsSync(BASELINE_FILE) ? JSON.parse(readFileSync(BASELINE_FILE, "utf8")) : { version: 1, entries: {} };
const collected = {}; // ctx -> phát hiện (để ghi đường cơ sở/báo cáo)
const summary = [];

const S = await startScenario("s7-a11y");
await S.run(async () => {
  await S.start({ language: "vi" });
  await sleep(2000);

  /** Quét một bề mặt và ghi nhận. `blocking` = phát hiện nào làm hỏng ca. */
  async function scan(c, ctx, { document: checkDocument = true } = {}) {
    const raw = await c.eval(collectSource());
    const st = stats(raw);
    const findings = evaluate(raw, { checkDocument });
    collected[ctx] = findings;
    const { fresh, old } = diffBaseline(ctx, findings, baseline.entries[ctx]);
    const freshCrit = fresh.filter((f) => f.severity === "critical");
    const freshSerious = fresh.filter((f) => f.severity === "serious");
    const knownCrit = old.filter((f) => f.severity === "critical");
    summary.push({ ctx, scheme: raw.scheme, ...st, findings: findings.length, critical: findings.filter((f) => f.severity === "critical").length, serious: findings.filter((f) => f.severity === "serious").length, minor: findings.filter((f) => f.severity === "minor").length, fresh: freshSerious.length + freshCrit.length, known: old.length });
    if (!UPDATE) {
      S.ok(`[${ctx}] không có lỗi mức chặn MỚI (tên truy cập/id/vai trò/tham chiếu ARIA/lang)`, freshCrit.length === 0, freshCrit.slice(0, 4).map((f) => `${f.rule}:${f.sel} ${f.detail}`).join(" | "));
      S.ok(`[${ctx}] không có phát hiện nghiêm trọng MỚI so với đường cơ sở`, freshSerious.length === 0, freshSerious.slice(0, 4).map((f) => `${f.rule}:${f.sel} ${f.detail}`).join(" | "));
    }
    for (const f of knownCrit) S.info(`NỢ CHẶN đã biết [${ctx}]`, `${f.rule}:${f.sel} — ${f.detail}`);
    S.ok(`[${ctx}] phần tử tương tác có tên: ${st.named}/${st.interactive} (tương phản đo ${st.measured} đoạn chữ, thấp nhất ${st.minRatio?.toFixed(2) ?? "—"}:1; ${st.unmeasured} đoạn nền ảnh/gradient không đo được)`, st.named === st.interactive || old.some((f) => f.rule === "no-name") || UPDATE, "");
    return { raw, findings };
  }
  const pressOn = (c) => (name, o) => pressKey(c, name, o);
  /** Đi Tab trên trang `c`, trả {seq, findings}. */
  async function tabs(c, ctx, { minStops = 2, max = 60 } = {}) {
    await c.send("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {});
    await c.eval("document.activeElement && document.activeElement.blur && document.activeElement.blur(); window.focus(); true");
    const seq = await tabSequence({ press: pressOn(c), describe: () => c.eval(DESCRIBE_FOCUS), max, settle: () => sleep(60) });
    const fs = evaluateTabs(seq, { minStops });
    collected[ctx + "|tab"] = fs;
    const { fresh } = diffBaseline(ctx + "|tab", fs, baseline.entries[ctx + "|tab"]);
    const crit = fresh.filter((f) => f.severity === "critical");
    const freshS = fresh.filter((f) => f.severity === "serious");
    S.ok(`[${ctx}] Tab: ${seq.stops.length} điểm dừng, kết thúc "${seq.end}"; không kẹt, mọi điểm dừng có tên`, UPDATE || (crit.length === 0 && seq.end !== "trap"), crit.slice(0, 3).map((f) => f.rule + ":" + f.sel).join(" | "));
    if (!UPDATE) S.ok(`[${ctx}] Tab: dấu hiệu focus + trong khung nhìn (không phát hiện mới)`, freshS.length === 0, freshS.slice(0, 4).map((f) => f.rule + ":" + f.sel).join(" | "));
    summary.push({ ctx: ctx + "|tab", stops: seq.stops.length, end: seq.end, noRing: fs.filter((f) => f.rule === "no-focus-indicator").length });
    return { seq, fs };
  }

  // ------------------------------------------------------------------ island: dựng các trạng thái
  const cwd = "C:\\work\\web-app", hk = S.hookEv;
  await scan(S.c, "island/pill-idle");

  await S.hook(hk.sessionStart("a1", cwd));
  await S.hook(hk.prompt("a1", cwd, "Sửa lỗi đăng nhập"));
  await S.hook(hk.preTool("a1", cwd, "Bash", { command: "npm test" }, "t1"));
  await S.hook(hk.sessionStart("a2", "C:\\work\\api"));
  await sleep(1500);
  await scan(S.c, "island/pill-busy");

  const held = S.perm(hk.permission("a1", cwd, "Bash", { command: "npm run build" }));
  await S.waitFor(S.c, "!!document.querySelector('.island.notice .notice')", 10000, "thông báo xin quyền").catch(() => {});
  await sleep(600);
  await scan(S.c, "island/notice-perm");
  await tabs(S.c, "island/notice-perm", { minStops: 2 });
  const perms = await S.ev("return (await window.island.invoke('state:get')).permissions.map((p) => p.id)");
  for (const id of perms) await S.inv("perm:decide", id, "deny");
  await held.catch(() => {});
  await S.hook(hk.postTool("a1", cwd, "Bash", "t1"));
  await sleep(4500);

  // Bung ra + ghim (cùng cách scripts/visual/run.mjs: rê chuột để bung rồi bấm nút Ghim; cú bấm CDP giả lập không ghim được trên Electron 45).
  await S.waitFor(S.c, "!!document.querySelector('.island.pill')", 15000, "về viên thuốc").catch(() => {});
  const r = JSON.parse(await S.ev("return JSON.stringify(document.querySelector('.island').getBoundingClientRect())"));
  const cx = r.x + r.width / 2, cy = r.y + r.height / 2;
  const mouse = (type, x, y) => S.c.send("Input.dispatchMouseEvent", type === "mouseMoved" ? { type, x, y } : { type, x, y, button: "left", clickCount: 1 });
  await mouse("mouseMoved", cx, cy); await mouse("mousePressed", cx, cy); await mouse("mouseReleased", cx, cy);
  const expanded = await S.waitFor(S.c, "!!document.querySelector('.island.expanded .dock')", 10000, "island bung ra").catch(() => false);
  S.ok("island bung ra được (rê/bấm chuột)", !!expanded);
  if (expanded) {
    if ((await S.ev("return document.querySelector('.dock [data-dock-id=pin]')?.getAttribute('aria-pressed')")) !== "true") { await S.ev("document.querySelector('.dock [data-dock-id=pin]')?.click(); return true"); await sleep(500); }
    if (await S.ev("return !!document.querySelector('.island .vhead')")) { await S.ev("document.querySelector('.island .vhead button')?.click(); return true"); await sleep(500); }
    await sleep(600);
    await scan(S.c, "island/expanded-home");
    const home = await tabs(S.c, "island/expanded-home", { minStops: 3 });

    // Kích hoạt bằng bàn phím: đưa focus vào một nút dock (không phải Ghim/Cài đặt) rồi nhấn Enter ⇒ khung nhìn đổi.
    const before = await S.ev("return document.querySelector('.island').innerText");
    const idx = await S.ev(`const bs=[...document.querySelectorAll('.dock .dock-btn')].filter(b=>!['settings','pin'].includes(b.dataset.dockId)); const b=bs[1]||bs[0]; if(!b) return -1; b.focus(); return bs.indexOf(b)`);
    await pressKey(S.c, "Enter"); await sleep(900);
    const after = await S.ev("return document.querySelector('.island').innerText");
    S.ok("Enter trên nút dock (bàn phím) chuyển khung nhìn", idx >= 0 && before !== after, `nút #${idx}`);
    await S.ev("document.querySelector('.island .vhead button')?.click(); return true"); await sleep(500);
    const sp = await S.ev(`const bs=[...document.querySelectorAll('.dock .dock-btn')].filter(b=>!['settings','pin'].includes(b.dataset.dockId)); const b=bs[bs.length>2?2:0]; if(!b) return false; b.focus(); return true`);
    await pressKey(S.c, "Space"); await sleep(900);
    S.ok("Space trên nút dock cũng kích hoạt", sp && (await S.ev("return !!document.querySelector('.island .vhead')")) === true);
    await S.ev("document.querySelector('.island .vhead button')?.click(); return true"); await sleep(500);

    // Mỗi tab dock
    const tabLabels = JSON.parse(await S.ev("return JSON.stringify([...document.querySelectorAll('.dock .dock-btn')].filter((b) => !['settings', 'pin'].includes(b.dataset.dockId)).map((b) => b.dataset.dockId + ':' + b.getAttribute('aria-label')))"));
    S.info("island: tab dock quét", tabLabels.join(", "));
    for (let i = 0; i < tabLabels.length; i++) {
      await S.ev(`document.querySelectorAll('.dock .dock-btn:not([data-dock-id=settings]):not([data-dock-id=pin])')[${i}].click(); return true`);
      await sleep(1100);
      await scan(S.c, `island/tab-${tabLabels[i].split(":")[0]}`);
      await S.ev("document.querySelector('.island .vhead button')?.click(); return true"); await sleep(400);
    }
    // Các tab không nằm trên dock mặc định (mở bằng IPC open:tab, như kịch bản M8): quét nếu khung nhìn thật sự đổi.
    const homeText = await S.ev("return document.querySelector('.island').innerText");
    for (const id of ["quick", "clip", "shelf", "system", "liveact", "calendar", "media", "controls"]) {
      await S.inv("open:tab", id); await sleep(1300);
      const hasHead = await S.ev("return !!document.querySelector('.island .vhead')");
      const txt = await S.ev("return document.querySelector('.island').innerText");
      if (hasHead && txt !== homeText) await scan(S.c, `island/tab-${id}`); else S.info(`tab ${id} không mở được trong cấu hình này (module tắt)`, "bỏ qua");
      await S.ev("document.querySelector('.island .vhead button')?.click(); return true"); await sleep(400);
    }
    await S.ev("document.querySelector('.dock [data-dock-id=pin]')?.click(); return true");
    await mouse("mouseMoved", 5, 700);
  }

  // ------------------------------------------------------------------ Cài đặt: mọi trang × (tối, sáng)
  const st = await S.openSettings();
  S.ok("cửa sổ Cài đặt mở", !!st);
  if (st) {
    await S.waitFor(st, "document.querySelectorAll('button.nav').length > 3 && !document.querySelector('.boot')", 20000, "Cài đặt tải xong").catch(() => {});
    const labels = JSON.parse(await st.eval("JSON.stringify([...document.querySelectorAll('button.nav')].map((b) => b.getAttribute('aria-label') || b.textContent.trim()))"));
    S.info("Cài đặt: số trang quét", String(labels.length));
    for (const scheme of ["dark", "light"]) {
      await S.inv("settings:set", { features: { ui: { scheme } } });
      await S.waitFor(st, `document.documentElement.dataset.scheme === ${JSON.stringify(scheme)}`, 15000, "đổi giao diện " + scheme).catch(() => {});
      await sleep(500);
      S.ok(`Cài đặt áp giao diện ${scheme} lên <html data-scheme>`, (await st.eval("document.documentElement.dataset.scheme")) === scheme);
      for (let i = 0; i < labels.length; i++) {
        await st.eval(`document.querySelectorAll('button.nav')[${i}].click(); true`);
        await sleep(450);
        await scan(st, `settings/${scheme}/${String(i + 1).padStart(2, "0")}`);
      }
      // Thứ tự Tab + kích hoạt bằng bàn phím ở trang đầu
      await st.eval(`document.querySelectorAll('button.nav')[0].click(); true`); await sleep(400);
      await tabs(st, `settings/${scheme}/tab-trang-1`, { minStops: 5, max: 100 });
      if (scheme === "dark") {
        const paneText = () => st.body("return document.querySelector('main, .pane, .content')?.innerText?.slice(0, 200) ?? ''");
        const beforeT = await paneText();
        await st.eval("document.querySelectorAll('button.nav')[3].focus(); true");
        await pressKey(st, "Enter"); await sleep(600);
        const afterT = await paneText();
        S.ok("Cài đặt: Enter trên mục điều hướng đổi trang", beforeT !== afterT);
      }
    }
    await S.inv("settings:set", { features: { ui: { scheme: "dark" } } });
  }
  S.ok("không ngoại lệ JS trong lúc quét", S.exceptions().length === 0, S.exceptions().join(" | ").slice(0, 300));

  // ------------------------------------------------------------------ báo cáo + đường cơ sở
  const rows = summary.filter((s) => !String(s.ctx).endsWith("|tab"));
  console.log("\n---- TỔNG HỢP TRỢ NĂNG ----");
  console.log("bề mặt".padEnd(34) + "phần tử".padStart(8) + "tương tác".padStart(10) + "chữ đo".padStart(8) + "min tương phản".padStart(16) + "chặn".padStart(6) + "nghiêm trọng".padStart(14) + "mới".padStart(5));
  for (const s of rows) console.log(String(s.ctx).padEnd(34) + String(s.visible).padStart(8) + `${s.named}/${s.interactive}`.padStart(10) + String(s.measured).padStart(8) + (s.minRatio?.toFixed(2) ?? "—").padStart(16) + String(s.critical).padStart(6) + String(s.serious).padStart(14) + String(s.fresh).padStart(5));
  const byRule = {};
  for (const [ctx, fs] of Object.entries(collected)) for (const f of fs) { const k = f.rule; (byRule[k] ??= { n: 0, sev: f.severity, ctxs: new Set() }); byRule[k].n++; byRule[k].ctxs.add(ctx.split("/").slice(0, 2).join("/")); }
  console.log("\nPhát hiện theo luật:", Object.entries(byRule).map(([k, v]) => `${k}(${v.sev}) ×${v.n}`).join(", ") || "không có");
  S.info("tổng hợp trợ năng", JSON.stringify(Object.fromEntries(Object.entries(byRule).map(([k, v]) => [k, v.n]))));
  if (S.OUT) writeFileSync(join(S.OUT, "a11y-report.json"), JSON.stringify({ summary, findings: collected }, null, 1));
  if (UPDATE) {
    const entries = {};
    for (const [ctx, fs] of Object.entries(collected)) { const keys = [...new Set(fs.map((f) => findingKey(ctx, f)))].sort(); if (keys.length) entries[ctx] = keys; }
    writeFileSync(BASELINE_FILE, JSON.stringify({ version: 1, note: "Phát hiện trợ năng ĐÃ BIẾT (nợ). Mọi phát hiện còn tồn tại khi ghi (kể cả mức critical) là NỢ phải sửa ở mã sản phẩm — xem NOTES/qa-e2e.md. Cập nhật: E2E_UPDATE_A11Y=1 npm run e2e -- --only s7. Xem NOTES/qa-e2e.md.", entries }, null, 1) + "\n");
    S.info("đã ghi đường cơ sở trợ năng", BASELINE_FILE);
  }
});
