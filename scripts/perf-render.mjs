#!/usr/bin/env node
// Đo hiệu năng RENDERER (React + CSS + hoạt ảnh) trên app đã build, môi trường cô lập (dùng scripts/visual/lib.mjs).
//   npm run build && node scripts/perf-render.mjs [--secs 8] [--json out.json]
// Mỗi pha ghi: số lần React commit/giây (móc DevTools giả), số MutationRecord/giây, số hoạt ảnh CSS đang chạy, số node DOM, JS heap,
// tác vụ dài (longtask), khung hình (p95, khung dài nhất), thời gian script/layout/style. Pha: nghỉ-viên thuốc, nghỉ-bung, đổi tab, thông báo, ẩn cửa sổ.
import { writeFileSync } from "node:fs";
import { launchApp, pageClient, postJson, sleep, waitFor } from "./visual/lib.mjs";
import { pct } from "./visual/frame-stats.mjs";

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : d; };
const SECS = Number(opt("secs", "8"));
const JSON_OUT = opt("json", "");

const HOOK = `(() => {
  const h = window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = { supportsFiber: true, renderers: new Map(), isDisabled: false, checkDCE() {}, inject(r) { return 1; }, onCommitFiberRoot() { window.__commits = (window.__commits || 0) + 1; }, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {}, on() {}, off() {}, sub() { return () => {}; } };
  window.__mut = 0;
  addEventListener("DOMContentLoaded", () => { new MutationObserver((l) => { window.__mut += l.length; }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true }); });
  window.__long = []; window.__frames = [];
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push(e.duration); }).observe({ type: "longtask" }); } catch {}
  let on = false; const loop = (t) => { if (on) window.__frames.push(t); requestAnimationFrame(loop); };
  window.__rec = (v) => { on = v; if (v) window.__frames = []; };
  requestAnimationFrame(loop);
})()`;

const metricsOf = async (c) => Object.fromEntries((await c.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));

async function phase(c, name, secs, action) {
  await c.eval("window.__commits = 0; window.__mut = 0; window.__long = []; window.__rec(true)");
  const m0 = await metricsOf(c);
  if (action) await action();
  else await sleep(secs * 1000);
  const m1 = await metricsOf(c);
  const r = JSON.parse(await c.eval(`(() => { window.__rec(false); const f = window.__frames; const d = []; for (let i = 1; i < f.length; i++) d.push(f[i] - f[i-1]);
    return JSON.stringify({ commits: window.__commits, mut: window.__mut, long: window.__long, d, anims: document.getAnimations().filter((a) => a.playState === "running").length, animNames: document.getAnimations().filter((a) => a.playState === "running").map((a) => (a.animationName || a.transitionProperty || "web-anim") + "@" + ((a.effect && a.effect.target && (a.effect.target.className && a.effect.target.className.baseVal === undefined ? String(a.effect.target.className) : a.effect.target.tagName)) || "?").slice(0, 40)), nodes: document.getElementsByTagName("*").length }); })()`));
  const dt = ((m1.Timestamp ?? 0) - (m0.Timestamp ?? 0)) || secs;
  const k = (n) => (m1[n] - m0[n]);
  return {
    name, secs: +dt.toFixed(1), commitsPerSec: +(r.commits / dt).toFixed(2), mutPerSec: +(r.mut / dt).toFixed(1), runningAnims: r.anims, animNames: r.animNames, nodes: r.nodes,
    heapMB: +(m1.JSHeapUsedSize / 1048576).toFixed(1), longTasks: r.long.length, longestMs: r.long.length ? +Math.max(...r.long).toFixed(0) : 0,
    frames: r.d.length, p95FrameMs: +pct(r.d, 0.95).toFixed(1), maxFrameMs: r.d.length ? +Math.max(...r.d).toFixed(1) : 0,
    scriptMsPerSec: +(k("ScriptDuration") * 1000 / dt).toFixed(1), layoutMsPerSec: +(k("LayoutDuration") * 1000 / dt).toFixed(1), styleMsPerSec: +(k("RecalcStyleDuration") * 1000 / dt).toFixed(1),
    taskMsPerSec: +(k("TaskDuration") * 1000 / dt).toFixed(1), layoutsPerSec: +(k("LayoutCount") / dt).toFixed(1), recalcsPerSec: +(k("RecalcStyleCount") / dt).toFixed(1),
  };
}

async function main() {
  const app = await launchApp({ language: "vi", config: { motion: "full", collapseSec: 3600, staleSec: 3600 } });
  const out = { when: new Date().toISOString(), electron: process.versions.electron ?? null, phases: [] };
  try {
    const c = await pageClient(app, /index\.html/);
    await c.send("Performance.enable");
    await c.send("Page.addScriptToEvaluateOnNewDocument", { source: HOOK });
    await c.send("Page.reload");
    await sleep(1500);
    await waitFor(c, "!!document.querySelector('.island')", 20_000, "island hiện ra");
    const T0 = Date.now();
    const ev = (p, ago) => postJson(app.port, app.token, "/event", { v: 1, ts: T0 - ago, env: { entrypoint: "cli" }, payload: { session_id: "f1", cwd: "C:\\work\\web-app", ...p } });
    await ev({ hook_event_name: "SessionStart", source: "startup" }, 5000);
    await ev({ hook_event_name: "UserPromptSubmit", prompt: "Sửa lỗi đăng nhập" }, 4000);
    await ev({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "npm test" }, tool_use_id: "t1" }, 2000);
    await sleep(6000);
    const P = (n, s, a) => phase(c, n, s, a).then((r) => { out.phases.push(r); return r; });
    await P("nghi-vien-thuoc", SECS);
    // bung + ghim
    const rect = JSON.parse(await c.eval("JSON.stringify(document.querySelector('.island').getBoundingClientRect())"));
    const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
    const mouse = (type, px, py) => c.send("Input.dispatchMouseEvent", type === "mouseMoved" ? { type, x: px, y: py } : { type, x: px, y: py, button: "left", clickCount: 1 });
    await P("bung-ra", 0, async () => {
      await mouse("mouseMoved", x, y); await mouse("mousePressed", x, y); await mouse("mouseReleased", x, y);
      await waitFor(c, "!!document.querySelector('.dock [data-dock-id=pin]')", 8000, "dock hiện");
      await c.eval("document.querySelector('.dock [data-dock-id=pin]')?.getAttribute('aria-pressed') !== 'true' && document.querySelector('.dock [data-dock-id=pin]').click()");
      await sleep(1500);
    });
    await sleep(800);
    await P("nghi-bung-trang-chu", SECS);
    const ids = JSON.parse(await c.eval("JSON.stringify(Array.from(document.querySelectorAll('.dock [data-dock-id]')).map((b) => b.dataset.dockId).filter((i) => i !== 'pin' && i !== 'settings'))"));
    out.tabs = ids;
    const per = [];
    await P("doi-tab(tong)", 0, async () => {
      for (const id of ids) {
        await c.eval("window.__long = []; window.__rec(true)");
        await c.eval(`document.querySelector('.dock [data-dock-id="${id}"]')?.click()`);
        await sleep(900);
        const nodes = await c.eval("document.getElementsByTagName('*').length");
        const fr = JSON.parse(await c.eval("JSON.stringify({ long: window.__long, f: window.__frames })"));
        const d = []; for (let i = 1; i < fr.f.length; i++) d.push(fr.f[i] - fr.f[i - 1]);
        per.push({ id, nodes, longTasks: fr.long.map((x) => Math.round(x)), maxFrameMs: d.length ? Math.round(Math.max(...d)) : 0 });
      }
      await c.eval(`document.querySelector('.dock [data-dock-id="${ids[0]}"]')?.click()`); await sleep(500);
    });
    out.perTab = per;
    // nghỉ ở từng tab (đo CPU nghỉ của tab)
    out.idleByTab = [];
    for (const id of ids) {
      await c.eval(`document.querySelector('.dock [data-dock-id="${id}"]')?.click()`); await sleep(1200);
      const r = await phase(c, `nghi-tab-${id}`, 3);
      out.idleByTab.push({ id: r.name, commitsPerSec: r.commitsPerSec, mutPerSec: r.mutPerSec, runningAnims: r.runningAnims, nodes: r.nodes, taskMsPerSec: r.taskMsPerSec, styleMsPerSec: r.styleMsPerSec });
    }
    await c.eval(`document.querySelector('.dock [data-dock-id="${ids[0]}"]')?.click()`); await sleep(500);
    // thông báo quyền (cần island không bung: bỏ ghim)
    await c.eval("document.querySelector('.dock [data-dock-id=pin]')?.click()");
    await mouse("mouseMoved", 5, 760);
    await waitFor(c, "!document.querySelector('.island.expanded')", 8000, "thu lại");
    await sleep(1000);
    await P("thong-bao-quyen", 0, async () => {
      void postJson(app.port, app.token, "/permission", { v: 1, ts: Date.now(), env: { entrypoint: "cli" }, payload: { session_id: "f1", cwd: "C:\\work\\web-app", hook_event_name: "PermissionRequest", tool_name: "Bash", tool_input: { command: "npm test" }, tool_use_id: "t9" } }, { hold: true }).catch(() => {});
      await sleep(3000);
    });
    await P("nghi-vien-thuoc-2", SECS);
  } finally { await app.close(); }
  const cols = ["name", "commitsPerSec", "mutPerSec", "runningAnims", "nodes", "heapMB", "longTasks", "longestMs", "p95FrameMs", "maxFrameMs", "taskMsPerSec", "scriptMsPerSec", "layoutMsPerSec", "styleMsPerSec"];
  console.log(cols.join("\t"));
  for (const p of out.phases) { console.log(cols.map((k) => p[k]).join("\t")); if (p.animNames?.length) console.log("    anims: " + p.animNames.join(" | ")); }
  console.log("\nTab:", out.tabs?.join(","));
  for (const t of out.perTab ?? []) console.log(`  chuyen-tab ${t.id}\tnodes=${t.nodes}\tlong=${JSON.stringify(t.longTasks)}\tmaxFrame=${t.maxFrameMs}ms`);
  for (const t of out.idleByTab ?? []) console.log(`  ${t.id}\tcommit/s=${t.commitsPerSec}\tmut/s=${t.mutPerSec}\tanims=${t.runningAnims}\tnodes=${t.nodes}\ttask ms/s=${t.taskMsPerSec}\tstyle ms/s=${t.styleMsPerSec}`);
  if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify(out, null, 2));
  process.exit(0);
}
main().catch((e) => { console.error("Lỗi:", e?.stack ?? e); process.exit(2); });
