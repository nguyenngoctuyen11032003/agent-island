// E2E 12 (Gói I, i-hover): độ trễ RÊ/NHẤP chuột bằng con trỏ THẬT (SendInput) — "con trỏ vào nút → cửa sổ nhận chuột → nút có hover".
// Móc main (--inspect loopback) vào BrowserWindow.prototype.setIgnoreMouseEvents: từ lúc ignore=false cú bấm trúng cửa sổ island.
//   T1 trạng thái tĩnh: viên thuốc, nút dock, nút Trò chuyện (Live), mép trong của nút.
//   T2 đang hoạt ảnh bung: lướt vào viên thuốc, bung (FLIP lò xo), lướt tiếp tới nút dock và DỪNG; đo "vùng hit nhận chuột" so với lúc
//      phần vẽ thật sự phủ tới con trỏ.
//   T3 con trỏ ĐỨNG YÊN dưới vùng sắp bung (mở bằng phím tắt/IPC): bấm lần đầu có trúng không.
// Chỉ DI con trỏ (không bấm) để không lỡ bấm trúng cửa sổ của người dùng. Windows. Bật bằng E2E_OS_MOUSE=1 (mặc định bỏ qua). JSON: E2E_HOVER_JSON. Ngưỡng: ghi ở THRESH.
import { writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { Cdp, getJson } from "../lib/cdp.mjs";
import { startOsMouse, osMouseSupported } from "../lib/os-mouse.mjs";
import { mouse, waitPillCalm } from "../lib/ui.mjs";
import { freePort, startScenario, sleep } from "../lib/app.mjs";

const q = (a, p) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))]; };
const fmt = (a) => (a.length ? `n=${a.length} p50=${q(a, 0.5).toFixed(1)} p95=${q(a, 0.95).toFixed(1)} max=${Math.max(...a).toFixed(1)} ms` : "n=0");
const N = Number(process.env.HOVER_N ?? 12);
// Ngưỡng cổng: hit nhận chuột ≤ 1 khung hình (16 ms) sau khi nút ĐÃ nằm dưới con trỏ; hover ≤ 32 ms (1 khung hình + dung sai CSS).
const THRESH = { captureP95: Number(process.env.HOVER_CAPTURE_P95 ?? 16), enterP50: Number(process.env.HOVER_ENTER_P50 ?? 16), enterP95: Number(process.env.HOVER_ENTER_P95 ?? 64), dynLagP95: Number(process.env.HOVER_LAG_P95 ?? 32) };

/** Tải CPU toàn máy (0..1) trong `ms` ms. Đo độ trễ chuột khi máy đang bận (agent khác chạy vitest/build) cho số đo vô nghĩa. */
async function cpuLoad(ms = 1000) {
  const snap = () => cpus().reduce((a, c) => { const t = Object.values(c.times).reduce((x, y) => x + y, 0); return { idle: a.idle + c.times.idle, total: a.total + t }; }, { idle: 0, total: 0 });
  const a = snap(); await sleep(ms); const b = snap();
  return 1 - (b.idle - a.idle) / Math.max(1, b.total - a.total);
}
/** Đợi máy yên (tải < `max` liên tiếp `need` lần); hết hạn thì đi tiếp và ghi nhận. Trả tải lớn nhất đã thấy trong lúc đợi. */
async function waitQuiet({ max = 0.35, need = 4, limitMs = 60_000 } = {}) {
  const t0 = Date.now(); let calm = 0, worst = 0;
  while (Date.now() - t0 < limitMs && calm < need) { const l = await cpuLoad(1000); worst = Math.max(worst, l); calm = l < max ? calm + 1 : 0; }
  return { quiet: calm >= need, worst, waitedMs: Date.now() - t0 };
}
const S = await startScenario("s12-hover", { timeoutMs: 900_000 });
await S.run(async () => {
  if (!osMouseSupported()) return S.skip("chuột mức hệ điều hành chỉ hỗ trợ Windows");
  // Kịch bản này DI CON TRỎ THẬT của máy (vài phút): chỉ chạy khi chủ động bật, để `npm run e2e` không giật chuột người đang làm việc.
  if (process.env.E2E_OS_MOUSE !== "1") return S.skip("di con trỏ thật: bật bằng E2E_OS_MOUSE=1 (vd `E2E_OS_MOUSE=1 node scripts/e2e/run.mjs --only s12`)");
  const inspectPort = await freePort();
  // motion "full": phải có hoạt ảnh bung/thu thật (mặc định E2E là "reduced" nên FLIP bị tắt).
  await S.start({ extraArgs: [`--inspect=${inspectPort}`], config: { motion: "full" } });
  await sleep(3500);
  const c = S.c;
  const os = await startOsMouse();
  S.info("os-mouse", `màn hình ${os.screenW}x${os.screenH}, hiệu chỉnh đồng hồ RTT ${os.rttMs.toFixed(2)} ms`);

  // ---- móc main ----
  const tg = (await getJson(inspectPort, "/json/list")).find((t) => t.webSocketDebuggerUrl);
  const dpr = Number(await c.eval("window.devicePixelRatio"));
  const m = S.track(await Cdp.connect(tg.webSocketDebuggerUrl, { label: "main" }));
  await m.send("Runtime.enable");
  await m.eval(`(()=>{
    const { BrowserWindow } = process.mainModule.require('electron');
    globalThis.__ign = []; const P = BrowserWindow.prototype; const orig = P.setIgnoreMouseEvents;
    P.setIgnoreMouseEvents = function (v, o) { globalThis.__ign.push([performance.timeOrigin + performance.now(), !!v]); return orig.call(this, v, o); };
    globalThis.__win = BrowserWindow.getAllWindows().find(x => x.getBounds().width >= 600); return !!__win; })()`);
  // Dời cửa sổ thử sang phải: không chồng lên island thật của người dùng (đang chạy giữa màn hình), hai cửa sổ chồng nhau sẽ tranh chuột.
  const wb0 = JSON.parse(await m.eval("JSON.stringify(__win.getBounds())"));
  await m.eval(`__win.setBounds({ x: ${Math.max(0, Math.round(os.screenW / dpr - wb0.width))}, y: ${wb0.y}, width: ${wb0.width}, height: ${wb0.height} })`);
  S.info("cửa sổ island", (await m.eval("JSON.stringify(__win.getBounds())")) + ` dpr=${dpr}`);

  // ---- ghi nhận trong renderer ----
  await c.eval(`(()=>{
    const now = () => performance.timeOrigin + performance.now();
    window.__ev = []; window.__box = []; window.__rec = false;
    window.addEventListener('mousemove', (e) => window.__ev.push(['move', now(), e.clientX, e.clientY]), true);
    document.addEventListener('mouseout', (e) => window.__ev.push(['out', now(), e.relatedTarget === null ? 'null' : 'el', e.clientX, e.clientY]), true);
    document.addEventListener('mouseleave', (e) => window.__ev.push(['leave', now(), 0, 0]), true);
    // Gắn nghe pointerenter cho phần tử (thử lại mỗi 1 ms tới khi nó xuất hiện: nút dock chỉ có sau khi bung).
    // Hover = mouseover vào trong phần tử khớp __sel từ ngoài phần tử đó (phần tử có thể xuất hiện sau, không cần gắn nghe riêng).
    window.__sel = ''; window.__watch = (sel) => { window.__sel = sel; return true; };
    document.addEventListener('mouseover', (e) => { const sel = window.__sel; if (!sel) return; const t = e.target && e.target.closest && e.target.closest(sel); if (t && !(e.relatedTarget && t.contains(e.relatedTarget))) window.__ev.push(['enter', now()]); }, true);
    // Vùng VẼ thật của island (.iv-clip đang scale): lấy mẫu mỗi khung hình khi __rec.
    const loop = () => { if (window.__rec) { const e = document.querySelector('.iv-clip'); if (e) { const r = e.getBoundingClientRect(); window.__box.push([now(), r.left, r.top, r.right, r.bottom]); } } requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  })()`);
  const rectOf = async (sel) => JSON.parse(await c.eval(`JSON.stringify((()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})())`));
  const winOrigin = async () => JSON.parse(await c.eval("JSON.stringify({x:window.screenX,y:window.screenY})"));
  const FAR = { x: 40, y: os.screenH - 60 };
  const jitter = () => (Math.random() - 0.5) * 6; // tránh trùng đúng điểm cũ (Chromium bỏ mousemove cùng toạ độ)
  const now = () => performance.timeOrigin + performance.now();

  /** Lướt con trỏ qua các điểm (toạ độ cửa sổ DIP, hoặc {screen} px vật lý) ~3 ms/bước. Trả mốc thời gian từng bước. */
  async function glide(points, { step = 14 } = {}) {
    const o = await winOrigin();
    const P = points.map((p) => (p.screen ? p.screen : { x: (o.x + p.x) * dpr, y: (o.y + p.y) * dpr }));
    const log = [];
    let cur = P[0];
    log.push({ t: await os.move(cur.x, cur.y), x: cur.x, y: cur.y });
    for (let k = 1; k < P.length; k++) {
      const a = cur, b = P[k], dist = Math.hypot(b.x - a.x, b.y - a.y), n = Math.max(1, Math.round(dist / step));
      for (let i = 1; i <= n; i++) { const x = a.x + (b.x - a.x) * i / n, y = a.y + (b.y - a.y) * i / n; log.push({ t: await os.move(x, y), x, y }); await sleep(2); }
      cur = b;
    }
    return log;
  }
  const inside = (pt, r, o) => pt.x >= (o.x + r.x) * dpr && pt.x <= (o.x + r.x + r.w) * dpr && pt.y >= (o.y + r.y) * dpr && pt.y <= (o.y + r.y + r.h) * dpr;

  async function reset(sel, { pill = false } = {}) {
    await os.move(FAR.x, FAR.y);
    await sleep(500);
    if (pill) { await toPill(); await waitPillCalm(c, 40); await sleep(300); }
    await c.eval("window.__ev.length = 0; window.__box.length = 0; window.__watch(" + JSON.stringify(sel) + ")");
    await m.eval("__ign.length = 0");
  }
  async function harvest() {
    return { ev: JSON.parse(await c.eval("JSON.stringify(window.__ev)")), ign: JSON.parse(await m.eval("JSON.stringify(__ign)")), box: JSON.parse(await c.eval("JSON.stringify(window.__box)")) };
  }
  /** Lần cuối chuyển sang "bắt chuột" (ignore=false) mà giữ nguyên tới hết; null nếu cuối cùng vẫn xuyên chuột. */
  const finalCapture = (ign) => { if (!ign.length || ign[ign.length - 1][1] !== false) return null; let i = ign.length - 1; while (i > 0 && ign[i - 1][1] === false) i--; return ign[i][0]; };
  const toPill = () => S.waitFor(c, "!!document.querySelector('.island.pill, .island.notice')", 15000).catch(() => undefined);

  // ---------- T1: trạng thái tĩnh ----------
  const report = {};
  const loads = [];
  async function staticSuite(name, sel, point, n = N, { pill = false } = {}) {
    const rows = [];
    { const q0 = loads.length && !loads.at(-1).quiet ? { quiet: false, worst: loads.at(-1).worst, waitedMs: 0 } : await waitQuiet(); loads.push(q0); if (!q0.quiet && q0.waitedMs) S.info("máy bận trước " + name, `tải CPU tối đa ${(q0.worst * 100).toFixed(0)}% sau ${(q0.waitedMs / 1000).toFixed(0)} s: số đo có thể lệch`); }
    for (let i = 0; i < n; i++) {
      await reset(sel, { pill });
      const r = await rectOf(sel), o = await winOrigin(), pt = point(r);
      const path = [{ screen: FAR }, { x: pt.x - 60 + jitter(), y: pt.y + 80 + jitter() }, { x: pt.x + jitter() / 3, y: pt.y + jitter() / 3 }];
      const log = await glide(path);
      const t0 = (log.find((s) => inside(s, r, o)) ?? log[log.length - 1]).t;
      await sleep(250);
      const { ev, ign } = await harvest();
      const en = ev.find((e) => e[0] === "enter"), cap = finalCapture(ign);
      if (process.env.HOVER_DEBUG && cap === null) console.log("  miss", name, "ign", JSON.stringify(ign.map((e) => [+(e[0] - t0).toFixed(1), e[1]])), "ev", ev.length, JSON.stringify(ev.filter((e) => e[0] !== "enter").slice(-14).map((e) => [e[0], +(e[1] - t0).toFixed(1), e[2], e[3]])), "cls", await c.eval("document.querySelector('.island')?.className"));
      if (process.env.HOVER_DEBUG === "pill" && en && en[1] - t0 > 50) console.log("  slow-hover", name, "t0", 0, "ev", JSON.stringify(ev.filter((e) => e[1] >= t0 - 60).slice(0, 14).map((e) => [e[0], +(e[1] - t0).toFixed(0), e[2], e[3]])), "ign", JSON.stringify(ign.map((e) => [+(e[0] - t0).toFixed(0), e[1]])), "rect", JSON.stringify(r));
      rows.push({ flips: ign.length, capture: cap === null ? null : Math.max(0, cap - t0), enter: en ? Math.max(0, en[1] - t0) : null, early: cap !== null && cap <= t0 });
    }
    const ok = (k) => rows.map((x) => x[k]).filter((v) => v !== null);
    const miss = rows.filter((x) => x.capture === null).length;
    const flips = rows.map((x) => x.flips);
    report[name] = { capture: ok("capture"), enter: ok("enter"), miss, n, early: rows.filter((x) => x.early).length, flips };
    S.info(name, `bắt chuột (sau khi nút dưới con trỏ) ${fmt(ok("capture"))} | hover ${fmt(ok("enter"))} | bắt sẵn trước khi tới nút ${report[name].early}/${n} | số lần đổi xuyên/bắt chuột mỗi lượt p50=${q(flips, 0.5)} max=${Math.max(...flips)} | trượt ${miss}/${n}`);
    return rows;
  }
  const mid = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
  await waitPillCalm(c);
  await staticSuite("T1 viên thuốc thu gọn", ".iv-clip", mid, N, { pill: true });

  // ---------- chuẩn bị mở rộng ghim ----------
  await mouse(c, "mouseMoved", 5, 700); await sleep(300);
  const r0 = await rectOf(".iv-clip");
  await mouse(c, "mouseMoved", r0.x + r0.w / 2, r0.y + r0.h / 2); await mouse(c, "mousePressed", r0.x + r0.w / 2, r0.y + r0.h / 2); await mouse(c, "mouseReleased", r0.x + r0.w / 2, r0.y + r0.h / 2);
  await S.waitFor(c, "!!document.querySelector('.island.expanded .dock')", 10000);
  await c.eval("document.querySelector('.dock [data-dock-id=pin][aria-pressed=false]')?.click()");
  await sleep(700);
  S.ok("đã bung island", await c.eval("!!document.querySelector('.island.expanded .dock')"));
  const dockR = await rectOf(".dock [data-dock-id=assistant]");
  const boxFull = await rectOf(".iv-clip");
  await staticSuite("T1 dock: nút Trợ lý", ".dock [data-dock-id=assistant]", mid);
  await c.eval("document.querySelector('.dock [data-dock-id=assistant]')?.click()");
  await S.waitFor(c, "!!document.querySelector('.ai-tool.live')", 8000);
  await sleep(700);
  const liveR = await rectOf(".ai-tool.live");
  S.info("nút Live", `${liveR.w.toFixed(0)}x${liveR.h.toFixed(0)} px tại (${liveR.x.toFixed(0)},${liveR.y.toFixed(0)}) trong island ${boxFull.w.toFixed(0)}x${boxFull.h.toFixed(0)}`);
  await staticSuite("T1 nút Trò chuyện (Live)", ".ai-tool.live", mid);
  await staticSuite("T1 nút Live: mép trong 3 px", ".ai-tool.live", (r) => ({ x: r.x + 3, y: r.y + r.h / 2 }));

  // ---------- thu về viên thuốc ----------
  await c.eval("document.querySelector('.dock [data-dock-id=pin][aria-pressed=true]')?.click()");
  await os.move(FAR.x, FAR.y);
  await toPill();
  await waitPillCalm(c);
  await sleep(600);
  const pillR = await rectOf(".iv-clip");
  S.info("viên thuốc / bung", `viên thuốc ${pillR.w.toFixed(0)}x${pillR.h.toFixed(0)}, bung ${boxFull.w.toFixed(0)}x${boxFull.h.toFixed(0)}`);

  // ---------- T2: lướt vào viên thuốc, đợi bung (đang FLIP), lướt tới nút dock rồi dừng ----------
  { const q0 = await waitQuiet(); loads.push(q0); if (!q0.quiet) S.info("máy bận trước T2", `tải CPU tối đa ${(q0.worst * 100).toFixed(0)}%`); }
  const lags = [], enters = [], T2miss = [];
  for (let i = 0; i < N; i++) {
    await reset(".dock [data-dock-id=assistant]");
    await c.eval("window.__rec = true");
    const pc = { x: pillR.x + pillR.w / 2 + jitter(), y: pillR.y + pillR.h / 2 };
    const tgt = { x: dockR.x + dockR.w / 2 + jitter() / 2, y: dockR.y + dockR.h / 2 + jitter() / 2 };
    await glide([{ screen: FAR }, { x: pc.x - 50, y: pc.y + 60 }, pc]);
    await sleep(135); // quá hạn 120 ms: bắt đầu bung
    const tStart = now();
    const o = await winOrigin();
    const log = await glide([{ x: pc.x, y: pc.y }, tgt], { step: 18 });
    const tArrive = (log.find((s) => inside(s, dockR, o)) ?? log[log.length - 1]).t;
    await sleep(900);
    const { ev, ign, box } = await harvest();
    await c.eval("window.__rec = false");
    // lúc phần VẼ phủ tới điểm đích (điểm nằm trong .iv-clip đang scale), không sớm hơn lúc con trỏ tới
    const cover = box.find((b) => b[0] >= tStart && tgt.x >= b[1] && tgt.x <= b[3] && tgt.y >= b[2] && tgt.y <= b[4]);
    const tCover = cover ? Math.max(cover[0], tArrive) : null;
    const cap = finalCapture(ign), en = ev.filter((e) => e[0] === "enter").pop();
    if (process.env.HOVER_DEBUG === "tl") { const tl = [...ev.filter((e) => e[0] !== "enter").map((e) => [e[1], e[0] + (e[2] ?? "") + ((e[0] === "move" || e[0] === "out") ? `(${e[e[0] === "out" ? 3 : 2]},${e[e[0] === "out" ? 4 : 3]})` : "")]), ...ign.map((e) => [e[0], e[1] ? "IGN" : "CAPTURE"])].sort((a, b) => a[0] - b[0]); const f0 = ign.length ? ign[0][0] : 0; console.log("  TL", tl.filter((x) => x[0] >= f0 - 40 && x[0] <= f0 + 300).slice(0, 40).map((x) => `${(x[0] - f0).toFixed(0)}:${x[1]}`).join(" ")); }
    if (process.env.HOVER_DEBUG) console.log("  T2", "tgt", JSON.stringify(tgt), "dock", JSON.stringify(dockR), "box n", box.length, "last", JSON.stringify(box.at(-1)?.map((v, j) => (j ? +v.toFixed(0) : +(v - tArrive).toFixed(0)))), "ign", JSON.stringify(ign.map((e) => [+(e[0] - tArrive).toFixed(0), e[1]])), "cls", await c.eval("document.querySelector('.island')?.className"));
    if (!cap || tCover === null) { T2miss.push({ cap: cap && +(cap - tArrive).toFixed(0), tCover: tCover && +(tCover - tArrive).toFixed(0) }); continue; }
    lags.push(Math.max(0, cap - tCover)); if (en) enters.push(Math.max(0, en[1] - tCover));
  }
  report["T2 đang bung"] = { lag: lags, enter: enters, miss: T2miss.length, n: N };
  S.info("T2 đang bung → nút dock", `trễ hit sau khi phần vẽ phủ con trỏ ${fmt(lags)} | hover ${fmt(enters)} | trượt ${T2miss.length}/${N} ${T2miss.length ? JSON.stringify(T2miss.slice(0, 3)) : ""}`);

  // ---------- T3: con trỏ đứng yên, island bung ra phủ lên nó (mở bằng phím tắt/IPC) ----------
  { const q0 = await waitQuiet(); loads.push(q0); if (!q0.quiet) S.info("máy bận trước T3", `tải CPU tối đa ${(q0.worst * 100).toFixed(0)}%`); }
  const stat = [];
  for (let i = 0; i < Math.min(N, 8); i++) {
    await os.move(FAR.x, FAR.y); await toPill(); await sleep(500); await waitPillCalm(c, 40);
    await c.eval("window.__ev.length = 0; window.__box.length = 0; window.__rec = true");
    const pt = { x: liveR.x + liveR.w / 2 + jitter() / 2, y: liveR.y + liveR.h / 2 + jitter() / 2 };
    const o = await winOrigin();
    await glide([{ screen: FAR }, { x: pt.x - 40, y: pt.y + 60 }, pt]);
    await sleep(200);
    await m.eval("__ign.length = 0");
    const tOpen = now();
    await S.inv("open:tab", "assistant");
    // Đợi tới 2,5 s xem cửa sổ có tự bắt chuột (con trỏ KHÔNG nhúc nhích).
    let cap = null;
    for (let k = 0; k < 125 && cap === null; k++) { await sleep(20); cap = finalCapture(JSON.parse(await m.eval("JSON.stringify(__ign)"))); }
    await sleep(300);
    const { box, ign } = await harvest();
    await c.eval("window.__rec = false");
    const cover = box.find((b) => b[0] >= tOpen && pt.x >= b[1] && pt.x <= b[3] && pt.y >= b[2] && pt.y <= b[4]);
    const stillCap = finalCapture(ign);
    stat.push({ idleCapture: stillCap !== null, afterCover: stillCap !== null && cover ? Math.max(0, stillCap - cover[0]) : null, afterOpen: stillCap === null ? null : stillCap - tOpen });
    if (stillCap === null) { // nhích 1 px để lần sau không bị kẹt
      await os.move((o.x + pt.x) * dpr + 1, (o.y + pt.y) * dpr); await sleep(120);
    }
    await c.eval("document.querySelector('.dock [data-dock-id=pin][aria-pressed=true]')?.click()");
  }
  const idleOk = stat.filter((x) => x.idleCapture).length;
  report["T3 đứng yên"] = { idleOk, n: stat.length, afterCover: stat.map((x) => x.afterCover).filter((v) => v !== null), afterOpen: stat.map((x) => x.afterOpen).filter((v) => v !== null) };
  S.info("T3 đứng yên dưới island vừa bung", `bắt chuột KHÔNG cần nhúc nhích: ${idleOk}/${stat.length} | sau khi phần vẽ phủ tới con trỏ ${fmt(report["T3 đứng yên"].afterCover)} | từ lúc ra lệnh mở ${fmt(report["T3 đứng yên"].afterOpen)}`);

  // ---------- ghi + cổng ----------
  report.load = loads;
  if (process.env.E2E_HOVER_JSON) writeFileSync(process.env.E2E_HOVER_JSON, JSON.stringify(report, null, 1));
  for (const [k, v] of Object.entries(report)) {
    if (!k.startsWith("T1")) continue;
    S.ok(`${k}: bắt chuột p95 ≤ ${THRESH.captureP95} ms`, v.capture.length === v.n && q(v.capture, 0.95) <= THRESH.captureP95, fmt(v.capture));
    if (k.includes("viên thuốc")) S.info(`${k}: hover (chỉ ghi nhận)`, fmt(v.enter)); else S.ok(`${k}: hover p50 ≤ ${THRESH.enterP50} ms, p95 ≤ ${THRESH.enterP95} ms`, v.enter.length >= v.n * 0.9 && q(v.enter, 0.5) <= THRESH.enterP50 && q(v.enter, 0.95) <= THRESH.enterP95, fmt(v.enter));
    S.ok(`${k}: không trượt lần nào (dừng trên nút mà cửa sổ vẫn xuyên chuột)`, v.miss === 0, `${v.miss}/${v.n}`);
    S.ok(`${k}: không chớp bắt/xuyên chuột (≤ 2 lần đổi mỗi lượt rê vào)`, Math.max(...v.flips) <= 2, `max ${Math.max(...v.flips)}`);
  }
  const t2 = report["T2 đang bung"];
  S.ok("T2 đang bung: không trượt lần nào", t2.miss === 0, `${t2.miss}/${t2.n}`);
  S.ok(`T2 đang bung: hover p50 ≤ 32 ms, p95 ≤ 100 ms sau khi phần vẽ phủ tới con trỏ`, t2.enter.length >= t2.n * 0.9 && q(t2.enter, 0.5) <= 32 && q(t2.enter, 0.95) <= 100, fmt(t2.enter));
  S.ok(`T2 đang bung: trễ hit p95 ≤ ${THRESH.dynLagP95} ms`, t2.lag.length > 0 && q(t2.lag, 0.95) <= THRESH.dynLagP95, fmt(t2.lag));
  const t3 = report["T3 đứng yên"];
  S.ok("T3 con trỏ đứng yên: island vừa bung bắt được chuột (không cần nhúc nhích)", t3.idleOk === t3.n, `${t3.idleOk}/${t3.n}`);
  S.ok("T3 con trỏ đứng yên: bắt chuột p95 ≤ 160 ms sau khi phần vẽ phủ tới con trỏ", t3.afterCover.length > 0 && q(t3.afterCover, 0.95) <= 160, fmt(t3.afterCover));
  os.close();
});
