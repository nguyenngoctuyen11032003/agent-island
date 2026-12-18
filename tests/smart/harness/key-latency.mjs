// Chạy TRONG Electron (qua key-latency-run.mjs). Đo độ trễ từ phím chụp tới lúc island vắng khỏi ảnh chụp, dùng chính mã thật
// dist/main/main/smart/capture-keys.js (hook phím + ack). Phím thử: F24 (0x87, không ứng dụng nào dùng) đi qua CÙNG đường mã như Print Screen.
//   deliveredAtMs = lúc phím thật sự được thả đi (một hook quan sát cài TRƯỚC hook của app nên được gọi SAU nó; gốc: ngay trước khi bấm)
//   goneAtMs = lúc mẫu chụp đầu tiên thấy island đã vắng (gốc: ngay trước khi bấm)
//   lead     = deliveredAtMs - goneAtMs: dương = island đã vắng TRƯỚC khi phím tới hệ thống (ảnh chụp do phím gây ra sẽ không có island)
import { app, BrowserWindow, screen } from "electron";
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { startSampler } from "./sampler.mjs";

const require = createRequire(import.meta.url);
const { createCaptureKeys } = require("../../../dist/main/main/smart/capture-keys.js");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { at: new Date().toISOString(), trials: {} };
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };

async function main() {
  await app.whenReady();
  const sf = screen.getPrimaryDisplay().scaleFactor;
  const win = new BrowserWindow({ x: 400, y: 0, width: 420, height: 130, frame: false, transparent: true, alwaysOnTop: true, focusable: false, skipTaskbar: true, show: false, resizable: false, hasShadow: false });
  win.setAlwaysOnTop(true, "screen-saver");
  await win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent('<body style="margin:0;background:transparent"><div style="margin:16px 30px;height:96px;border-radius:48px;background:#00c853"></div></body>'));
  win.showInactive();
  await sleep(800);
  const b = win.getBounds();
  // Vùng chụp NHỎ (40x16 px ở giữa viên thuốc) để mỗi lần chụp chỉ ~1 ms: độ phân giải thời gian tốt hơn chụp cả cửa sổ (~7 ms).
  const R = { x: Math.round((b.x + b.width / 2) * sf) - 20, y: Math.round((b.y + b.height / 2) * sf) - 8, w: 40, h: 16 };
  out.scaleFactor = sf; out.rect = R;

  const sampler = await startSampler();
  if ((await sampler.observe(0x87)) !== "ok") throw new Error("không cài được hook quan sát");
  win.setContentProtection(false); await sleep(400);
  await sampler.ref(R.x, R.y, R.w, R.h);
  const noise = []; for (let i = 0; i < 5; i++) { noise.push((await sampler.diff()).n); await sleep(50); }
  win.setContentProtection(true); await sleep(500);
  const island = (await sampler.diff()).n; // điểm ảnh khác tham chiếu khi island vắng = kích thước island trong ảnh
  win.setContentProtection(false); await sleep(500);
  out.control = { noiseMax: Math.max(...noise), islandPixels: island, visibleAgain: (await sampler.diff()).n };
  const GONE = island * 0.6;

  let lastApply = 0;
  async function trials(label, ackMs, count, slowMs = 0, settleMs = 12) {
    let on = null;
    const keys = createCaptureKeys({ ackMs, settleMs, testVk: 0x87, onKey: () => { const t = performance.now(); win.setContentProtection(true); if (slowMs) { const e = performance.now() + slowMs; while (performance.now() < e) { /* chặn vòng lặp sự kiện: mô phỏng main bận */ } } lastApply = performance.now() - t; }, log: (m) => console.log("keys:", m) });
    keys.start();
    await sleep(6000); // PowerShell biên dịch C# (Add-Type) rồi cài hook
    const rows = [];
    for (let i = 0; i < count; i++) {
      win.setContentProtection(false); await sleep(600);
      const r = await sampler.key(0x87, 150, 400);
      const first = r.samples.find(([t, n]) => t >= 0 && n >= GONE);
      const goneAtMs = first ? first[0] : null;
      const delivered = r.asyncDownAtMs >= 0 ? r.asyncDownAtMs : null; // lúc trạng thái phím (GetAsyncKeyState) thành 'đang nhấn' = phím đã qua mọi hook
      const prePresent = r.samples.filter(([t]) => t < 0).every(([, n]) => n < island * 0.25);
      rows.push({ holdMs: r.holdMs, goneAtMs, deliveredAtMs: delivered, observerAtMs: r.downAtMs, lead: goneAtMs === null || delivered === null ? null : +(delivered - goneAtMs).toFixed(1), applyCallMs: +lastApply.toFixed(2), samplesPerMs: +(r.samples.length / 590).toFixed(2), prePresent, ...(i < 3 ? { samples: r.samples.filter(([t]) => t > -40 && t < 60).map(([t, n]) => `${t.toFixed(0)}:${n}`).join(" ") } : {}) });
    }
    keys.stop();
    await sleep(500);
    const ok = rows.filter((r) => r.goneAtMs !== null && r.lead !== null);
    out.trials[label] = {
      ackMs, n: rows.length, valid: ok.length, prePresentAll: rows.every((r) => r.prePresent),
      deliveredAtMs: ok.length ? { median: pct(ok.map((r) => r.deliveredAtMs), 0.5), p95: pct(ok.map((r) => r.deliveredAtMs), 0.95), max: Math.max(...ok.map((r) => r.deliveredAtMs)) } : null,
      goneAtMs: ok.length ? { median: pct(ok.map((r) => r.goneAtMs), 0.5), p95: pct(ok.map((r) => r.goneAtMs), 0.95), max: Math.max(...ok.map((r) => r.goneAtMs)) } : null,
      leadMs: ok.length ? { min: Math.min(...ok.map((r) => r.lead)), median: pct(ok.map((r) => r.lead), 0.5) } : null,
      protectedBeforeDelivery: ok.filter((r) => r.lead >= 0).length,
      applyCallMs: { median: pct(rows.map((r) => r.applyCallMs), 0.5), max: Math.max(...rows.map((r) => r.applyCallMs)) },
      samplesPerMs: pct(rows.map((r) => r.samplesPerMs), 0.5),
      rows,
    };
    console.log(label, JSON.stringify({ ...out.trials[label], rows: undefined }));
  }
  try {
    await trials("mac-dinh: ack 60ms + settle 12ms", 60, 20, 0, 12);
    await trials("ack 60ms, khong settle", 60, 12, 0, 0);
    await trials("khong ack (doi chung)", 0, 12, 0, 0);
    await trials("main ban 100ms (ack toi da 250ms)", 250, 4, 100, 12);
  } catch (e) { out.error = String(e?.stack ?? e); console.log("LỖI", out.error); }
  sampler.stop();
  writeFileSync(process.env.SMART_MEASURE_OUT, JSON.stringify(out, null, 1));
  app.exit(0);
}
main().catch((e) => { console.log("LỖI main:", String(e?.stack ?? e)); app.exit(1); });
