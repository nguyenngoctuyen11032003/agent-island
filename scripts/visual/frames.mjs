#!/usr/bin/env node
// Đo khung hình khi island chuyển trạng thái (Prompt 11.8, ngân sách ở mục 3.3). CHỈ ĐO VÀ BÁO, không bắt buộc đạt.
//   npm run build && node scripts/visual/frames.mjs [--cycles 8] [--lang vi] [--json out.json] [--enforce]
// Cách đo: chạy app đã build trong môi trường cô lập (như run.mjs), KHÔNG tắt hoạt ảnh. Trong trang island, một vòng
// requestAnimationFrame ghi mốc thời gian từng khung hình; PerformanceObserver ghi tác vụ dài (longtask) và dịch bố cục
// (layout-shift); CDP Performance.getMetrics cho số lần dàn trang/tính lại kiểu. Mỗi chu kỳ gồm pill -> bung ra -> pill.
// Khung "đúng hạn" = khoảng cách tới khung trước <= 1,5 x chu kỳ làm tươi (chu kỳ làm tươi = trung vị khoảng cách khi nhàn rỗi).
// Số liệu phụ thuộc máy (GPU, tần số quét, chế độ tiết kiệm pin); app tắt tăng tốc phần cứng nên đây là đường vẽ phần mềm.
import { writeFileSync } from "node:fs";
import { launchApp, pageClient, postJson, sleep, waitFor } from "./lib.mjs";
import { budgetOnTimePct, frameStats, median, refreshInterval } from "./frame-stats.mjs";

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : d; };
const CYCLES = Math.max(1, Number(opt("cycles", "8")));
const LANG = opt("lang", "vi");
const JSON_OUT = opt("json", "");
const ENFORCE = argv.includes("--enforce");

/** Chạy trong trang: bộ ghi khung hình. */
const RECORDER = `(() => {
  if (window.__fr) return;
  const fr = window.__fr = { frames: [], long: [], shifts: [], on: false, raf: 0 };
  const loop = (t) => { if (!fr.on) return; fr.frames.push(t); fr.raf = requestAnimationFrame(loop); };
  fr.start = () => { fr.frames = []; fr.long = []; fr.shifts = []; fr.on = true; fr.raf = requestAnimationFrame(loop); };
  fr.stop = () => { fr.on = false; cancelAnimationFrame(fr.raf); return { frames: fr.frames, long: fr.long, shifts: fr.shifts }; };
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) fr.long.push(e.duration); }).observe({ type: "longtask", buffered: false }); } catch {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) fr.shifts.push(e.value); }).observe({ type: "layout-shift", buffered: false }); } catch {}
})()`;

const metricsOf = async (c) => Object.fromEntries((await c.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));
const delta = (a, b, k) => (b[k] ?? 0) - (a[k] ?? 0);

async function mouse(c, type, x, y) { await c.send("Input.dispatchMouseEvent", type === "mouseMoved" ? { type, x, y } : { type, x, y, button: "left", clickCount: 1 }); }
async function islandCenter(c) { const r = JSON.parse(await c.eval("JSON.stringify(document.querySelector('.island').getBoundingClientRect())")); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }

async function main() {
  const app = await launchApp({ language: LANG, config: { motion: "full", collapseSec: 1, staleSec: 3600 } });
  let out;
  try {
    const c = await pageClient(app, /index\.html/);
    await c.send("Performance.enable");
    await waitFor(c, "!!document.querySelector('.island')", 20_000, "island hiện ra");
    // Một phiên đang chạy để trang bung có nội dung thật.
    const T0 = Date.now();
    const ev = (p, ago) => postJson(app.port, app.token, "/event", { v: 1, ts: T0 - ago, env: { entrypoint: "cli" }, payload: { session_id: "f1", cwd: "C:\\work\\web-app", ...p } });
    await ev({ hook_event_name: "SessionStart", source: "startup" }, 5000);
    await ev({ hook_event_name: "UserPromptSubmit", prompt: "Sửa lỗi đăng nhập" }, 4000);
    await ev({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "npm test" }, tool_use_id: "t1" }, 2000);
    await sleep(4000); // đợi thông báo ban đầu thu về viên thuốc
    await c.eval(RECORDER);

    // Chu kỳ làm tươi: trung vị khoảng cách khung khi nhàn rỗi.
    await c.eval("window.__fr.start()");
    await sleep(1000);
    const idle = await c.eval("JSON.stringify(window.__fr.stop())").then(JSON.parse);
    const T = refreshInterval(idle.frames);
    const hz = 1000 / T;

    const runs = [];
    const { x, y } = await islandCenter(c);
    for (let i = 0; i < CYCLES; i++) {
      for (const phase of ["pill->expanded", "expanded->pill"]) {
        const m0 = await metricsOf(c);
        await c.eval("window.__fr.start()");
        if (phase === "pill->expanded") {
          await mouse(c, "mouseMoved", x, y); await mouse(c, "mousePressed", x, y); await mouse(c, "mouseReleased", x, y);
          // Con trỏ CDP không phải con trỏ thật nên tiến trình chính báo "chuột rời" và island tự thu: ghim cứng bằng nút Ghim ngay khi dock hiện.
          await waitFor(c, "!!document.querySelector('.dock [data-dock-id=pin]')", 5000, "dock hiện");
          await c.eval("document.querySelector('.dock [data-dock-id=pin]')?.getAttribute('aria-pressed') !== 'true' && document.querySelector('.dock [data-dock-id=pin]').click()");
        } else {
          await c.eval("document.querySelector('.dock [data-dock-id=pin]')?.click()"); // bỏ ghim
          await mouse(c, "mouseMoved", 5, 780);
        }
        await sleep(phase === "pill->expanded" ? 1300 : 1700);
        const rec = JSON.parse(await c.eval("JSON.stringify(window.__fr.stop())"));
        const m1 = await metricsOf(c);
        runs.push({
          phase, ...frameStats(rec.frames, T),
          longTasks: rec.long.length, longestTaskMs: rec.long.length ? Math.max(...rec.long) : 0,
          layoutShift: rec.shifts.reduce((s, v) => s + v, 0),
          layouts: delta(m0, m1, "LayoutCount"), recalcStyles: delta(m0, m1, "RecalcStyleCount"),
          layoutMs: delta(m0, m1, "LayoutDuration") * 1000, styleMs: delta(m0, m1, "RecalcStyleDuration") * 1000, scriptMs: delta(m0, m1, "ScriptDuration") * 1000,
        });
        if (phase === "pill->expanded") await waitFor(c, "!!document.querySelector('.island.expanded')", 5000, "island bung ra");
        else await sleep(300);
        // Sau pha thu lại, đảm bảo đã về viên thuốc trước chu kỳ sau.
        if (phase === "expanded->pill") await waitFor(c, "!!document.querySelector('.island.pill, .island.notice')", 5000, "island thu lại");
      }
    }
    const agg = (phase) => {
      const rs = runs.filter((r) => r.phase === phase);
      const sum = (k) => rs.reduce((s, r) => s + r[k], 0);
      const intervals = sum("intervals"), late = sum("lateFrames");
      return {
        phase, runs: rs.length, intervals, lateFrames: late, droppedFrames: sum("droppedFrames"),
        onTimePct: intervals ? (100 * (intervals - late)) / intervals : null,
        longestFrameMs: Math.max(...rs.map((r) => r.longestFrameMs)), p95FrameMs: median(rs.map((r) => r.p95FrameMs)),
        longestTaskMs: Math.max(...rs.map((r) => r.longestTaskMs)), layoutShiftMax: Math.max(...rs.map((r) => r.layoutShift)),
        layoutsPerTransition: sum("layouts") / rs.length, recalcStylesPerTransition: sum("recalcStyles") / rs.length,
        layoutMsPerTransition: sum("layoutMs") / rs.length, scriptMsPerTransition: sum("scriptMs") / rs.length,
      };
    };
    const budget = budgetOnTimePct(hz);
    out = { when: new Date().toISOString(), electron: process.versions.electron ?? null, platform: `${process.platform}/${process.arch}`, lang: LANG, cycles: CYCLES, refreshMs: T, refreshHz: hz, budgetOnTimePct: budget, phases: [agg("pill->expanded"), agg("expanded->pill")], runs };
  } finally { await app.close(); }

  const f = (v, d = 1) => (v === null || v === undefined ? "n/a" : Number(v).toFixed(d));
  console.log(`\nĐo khung hình: ${CYCLES} chu kỳ, màn hình ~${f(out.refreshHz, 0)} Hz (khung ${f(out.refreshMs, 2)} ms). Ngân sách: >= ${out.budgetOnTimePct}% khung đúng hạn (khung đúng hạn = khoảng cách <= 1,5 chu kỳ).`);
  console.log("Pha              Khung   Trễ  Rớt   Đúng hạn  Khung dài nhất  p95    Tác vụ dài nhất  Dịch bố cục  Dàn trang/lần  Script ms/lần");
  for (const p of out.phases) console.log(`${p.phase.padEnd(16)} ${String(p.intervals).padStart(5)} ${String(p.lateFrames).padStart(5)} ${String(p.droppedFrames).padStart(4)}   ${(f(p.onTimePct, 2) + "%").padStart(8)}   ${(f(p.longestFrameMs) + " ms").padStart(13)}  ${(f(p.p95FrameMs) + " ms").padStart(8)}  ${(f(p.longestTaskMs) + " ms").padStart(14)}  ${f(p.layoutShiftMax, 4).padStart(11)}  ${f(p.layoutsPerTransition).padStart(13)}  ${f(p.scriptMsPerTransition).padStart(13)}`);
  const bad = out.phases.filter((p) => p.onTimePct !== null && p.onTimePct < out.budgetOnTimePct);
  console.log(bad.length ? `\nKHÔNG ĐẠT ngân sách ở: ${bad.map((p) => p.phase).join(", ")} (chỉ báo, không bắt buộc).` : "\nĐạt ngân sách khung hình ở cả hai pha.");
  if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify(out, null, 2));
  process.exit(ENFORCE && bad.length ? 1 : 0);
}

main().catch((e) => { console.error("Lỗi hạ tầng:", e?.stack ?? e); process.exit(2); });
