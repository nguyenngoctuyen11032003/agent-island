#!/usr/bin/env node
// Đo phần CÒN LẠI của app (ngoài trò chuyện trực tiếp, xem perf-live.mjs) trong app đã build, môi trường cô lập:
//   khởi động, nghỉ, bão sự kiện nhiều phiên agent, Cài đặt, Launcher, bung/thu, danh sách dài, câu trả lời dài đang tuôn chữ, rò rỉ.
//   npm run build && node scripts/perf-sau.mjs [--only nghi,bao] [--throttle 3] [--affinity f] [--app <thư mục app đã build>] [--profile <thư mục>] [--out tệp.json] [--nhan tên]
// --affinity (hex): giới hạn cả cây tiến trình vào vài luồng CPU; --throttle: làm chậm luồng chính của giao diện (CDP). Cả hai chỉ GIẢ LẬP máy yếu.
// --profile: ghi hồ sơ CPU thật của main (inspector) và renderer (CDP) cho từng pha. --app: đo bản build khác (so cũ/mới xen kẽ).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, electronExe, freePort, launchApp, sleep } from "./e2e/lib/app.mjs";
import { Cdp, getJson, httpCall, waitFor } from "./e2e/lib/cdp.mjs";
import { pct } from "./visual/frame-stats.mjs";

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const THROTTLE = Number(opt("throttle", "1")), AFF = opt("affinity", ""), APP = opt("app", ROOT), TRACE = argv.includes("--trace"), PROF = opt("profile", ""), OUT = opt("out", ""), NAME = opt("nhan", "");
const ONLY = opt("only", "nghi,bao,baobung,bungthu,ds,chu,caidat,launcher").split(",");
const SECS = Number(opt("secs", "8")), CYCLES = Number(opt("vong", "30"));
const has = (k) => ONLY.includes(k);
if (AFF && process.platform === "win32") spawnSync("powershell", ["-NoProfile", "-Command", `(Get-Process -Id ${process.pid}).ProcessorAffinity=0x${AFF}`]); // tiến trình con thừa hưởng
if (PROF) mkdirSync(PROF, { recursive: true });

const f1 = (v) => Math.round(v * 10) / 10;
const HOOK = `(() => {
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = { supportsFiber: true, renderers: new Map(), isDisabled: false, checkDCE() {}, inject() { return 1; }, onCommitFiberRoot() { window.__commits = (window.__commits || 0) + 1; }, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {}, on() {}, off() {}, sub() { return () => {}; } };
  window.__long = []; window.__frames = [];
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push(Math.round(e.duration)); }).observe({ type: "longtask" }); } catch {}
  let gen = 0;
  window.__rec = (v) => { const my = ++gen; if (!v) return; window.__frames = []; window.__long = []; const loop = (t) => { if (my !== gen) return; window.__frames.push(t); requestAnimationFrame(loop); }; requestAnimationFrame(loop); };
})()`;

const N = Date.now();
const md = (i) => `### Phương án ${i}\n\nĐây là câu trả lời số ${i} với **chữ đậm**, *chữ nghiêng*, \`code nội dòng\` và [liên kết](https://example.com/${i}).\n\n- Ý thứ nhất của mục ${i}\n- Ý thứ hai, dài hơn một chút để xuống dòng khi cửa sổ hẹp lại\n- Ý thứ ba\n\n| Cột A | Cột B | Cột C |\n|---|:---:|---:|\n| ${i} | alpha | 1.${i} |\n\n\`\`\`ts\nexport function f${i}(a: number, b: string): string {\n  const r = [a, b].map((x) => String(x)).join("-");\n  return r.length > ${i} ? r : "ngắn";\n}\n\`\`\`\n\n${"Đoạn văn bổ sung để tin đủ dài và có thể cuộn được. ".repeat(4)}\n\n`;
const messages = [];
for (let i = 0; i < 30; i++) { messages.push({ id: `u${i}`, role: "user", content: `Câu hỏi số ${i}`, ts: N - 3600_000 + i * 2000 }); messages.push({ id: `a${i}`, role: "assistant", content: md(i), ts: N - 3600_000 + i * 2000 + 1000, model: "mock-fast", provider: "claude" }); }
const files = {
  "data/voice-autofetch.json": "{}", // hồ sơ mới tự tải ~200 MB nhận dạng giọng sau vài chục giây: coi như đã tải để số đo không lẫn việc tải
  "data/tasks.json": JSON.stringify({ version: 1, tasks: Array.from({ length: 100 }, (_, i) => ({ id: `l_${i}`, source: "local", title: `Việc số ${i}: gọi lại cho khách và gửi báo giá`, done: i % 4 === 0, createdAt: N - i * 60000, updatedAt: N - i * 60000, ...(i % 3 ? { due: N + i * 3600_000 } : {}) })), base: {}, hidden: [], syncedAt: {} }),
  "data/conversations.json": JSON.stringify([{ id: "long1", title: "Trò chuyện dài", createdAt: N - 3600_000, updatedAt: N - 1000, messages, model: "mock-fast", provider: "claude" }]),
};
// Hộp thư 200 mục, clipboard 500 mục: thay hàm trả lời IPC ở main (không đụng clipboard/thông báo thật của máy).
const FAKE = `(() => { const { ipcMain } = require("electron"); const N = Date.now(); const put = (ch, f) => { ipcMain.removeHandler(ch); ipcMain.handle(ch, f); };
  const list = Array.from({ length: 200 }, (_, i) => ({ id: String(i).padStart(32, "0"), kind: i % 5 ? "message" : "email", logicalSource: "zalo", sourceLabel: ["Zalo", "Gmail", "Teams"][i % 3], conversationId: "c" + (i % 40), conversationTitle: "Nhóm " + (i % 40), senderName: "Người " + (i % 40), vip: false, title: "Tin nhắn số " + i, preview: "Nội dung xem trước của tin số " + i + ", đủ dài để xuống dòng khi khung hẹp lại.", sensitive: false, receivedAt: N - i * 60000, priority: i % 4, state: i % 3 ? "read" : "unread", silenced: false, reliability: "high", actions: ["open", "mark-read", "snooze"] }));
  put("inbox:list", (_e, q) => { const off = Number(q && q.offset) || 0, lim = Number(q && q.limit) || 200; return { items: list.slice(off, off + lim), counts: { total: 200, unread: 67, urgentUnread: 1, silenced: 0, held: 0 }, query: q }; });
  const clips = Array.from({ length: 500 }, (_, i) => ({ id: i + 1, text: "Đoạn đã chép số " + i + " " + "nội dung ".repeat(i % 12), ts: N - i * 60000, pinned: i < 3, app: "chrome.exe" }));
  put("clip:list", () => clips); put("clip:status", () => ({ enabled: true, count: 500, pinned: 3, persisted: false, encrypted: false })); return 1; })()`;

const marks = join(process.env.TEMP ?? ".", `ai-sau-marks-${process.pid}.json`);
const inspect = await freePort();
const res = { nhan: NAME, app: APP, affinity: AFF, throttle: THROTTLE, phases: {} };
const app = await launchApp({
  exe: electronExe(), prefix: "ai-sau-", minimal: true, files,
  config: { language: "vi", languageAuto: false, motion: "full", sound: false, staleSec: 3600, collapseSec: 6, agentsPref: "on", hiddenTabs: [], notesDir: "", modules: { agents: true, media: true, clipboard: true, inbox: true, notes: true, system: true, pomodoro: true, assistant: true, profile: true, calls: true, calendar: false, notifications: false, updater: false }, features: { clip: { enabled: true } } },
  extraEnv: { AGENT_ISLAND_MOCK_CHAT: "1", AGENT_ISLAND_STARTUP_OUT: marks }, extraArgs: [APP, `--inspect=${inspect}`],
});
let code = 0;
try {
  const c = await app.waitPage(/index\.html/, 20000, "island");
  const main = await Cdp.connect((await getJson(inspect, "/json/list"))[0].webSocketDebuggerUrl);
  const M = async (expression) => { const r = await main.send("Runtime.evaluate", { expression, includeCommandLineAPI: true, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error("main: " + JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result.value; };
  await c.send("Page.addScriptToEvaluateOnNewDocument", { source: HOOK });
  await sleep(2500);
  await M(FAKE);
  await c.send("Page.reload"); await sleep(3000);
  await c.send("Performance.enable");
  if (PROF) { await main.send("Profiler.enable"); await c.send("Profiler.enable"); }
  const b = await Cdp.connect((await getJson(app.cdpPort, "/json/version")).webSocketDebuggerUrl);
  const cpu = async () => { const o = {}; for (const p of (await b.send("SystemInfo.getProcessInfo")).processInfo) o[p.type] = (o[p.type] ?? 0) + p.cpuTime; return o; };
  const metrics = async (t) => Object.fromEntries((await t.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));
  const ev = (s) => c.eval(s);
  // --trace: mỗi lượt tính lại style chạm bao nhiêu phần tử và vì sao (blink invalidation tracking).
  const batDauTrace = async () => {
    const evs = []; b.listeners.delete("Tracing.dataCollected"); b.on("Tracing.dataCollected", (p) => evs.push(...p.value));
    await b.send("Tracing.start", { transferMode: "ReportEvents", traceConfig: { includedCategories: ["devtools.timeline", "disabled-by-default-devtools.timeline.invalidationTracking", "disabled-by-default-devtools.timeline"], excludedCategories: ["*"] } });
    return async () => {
      await b.send("Tracing.end"); for (let n = -1; n !== evs.length;) { n = evs.length; await sleep(1200); }
      const u = evs.filter((e) => e.name === "UpdateLayoutTree" || e.name === "RecalculateStyles"), els = u.map((e) => e.args?.elementCount ?? 0), dem = new Map();
      for (const e of evs) if (/Invalidat|ScheduleStyle/.test(e.name)) { const d = e.args?.data ?? {}; const k = `${e.name.slice(0, 34)} | ${d.reason ?? ""} | ${d.nodeName ?? ""} | ${d.extraData ?? d.changedAttribute ?? d.changedClass ?? d.changedPseudo ?? ""} | ${(d.selectorPart ?? d.invalidationList?.map((x) => JSON.stringify(x)).join(";") ?? "").slice(0, 160)}`; dem.set(k, (dem.get(k) ?? 0) + 1); }
      return JSON.stringify({ luot: u.length, tongMs: f1(u.reduce((a, e) => a + (e.dur ?? 0), 0) / 1000), phanTuP50: pct(els, 0.5), phanTuMax: Math.max(0, ...els), top: [...dem].sort((a, z) => z[1] - a[1]).slice(0, 14) }, null, 1);
    };
  };
  await M(`(() => { const { monitorEventLoopDelay } = require("node:perf_hooks"); globalThis.__eld = monitorEventLoopDelay({ resolution: 10 }); __eld.enable(); return 1; })()`);
  const throttle = async (t, on = true) => { if (THROTTLE > 1) await t.send("Emulation.setCPUThrottlingRate", { rate: on ? THROTTLE : 1 }); };
  await throttle(c);
  /** Một pha: CPU từng loại tiến trình, việc của luồng giao diện, khung hình, độ trễ vòng lặp của main. */
  // khung = false (pha nghỉ): không chạy vòng requestAnimationFrame của phép đo, vì chính nó làm trang vẽ liên tục.
  const phase = async (name, act, t = c, khung = true) => {
    await t.eval(khung ? "window.__rec(true); window.__commits = 0" : "window.__rec(false); window.__frames = []; window.__long = []; window.__commits = 0"); await M("__eld.reset()");
    if (PROF) { await main.send("Profiler.start"); if (t !== c) await t.send("Profiler.enable"); await t.send("Profiler.start"); }
    const tr = TRACE ? await batDauTrace() : null;
    const c0 = await cpu(), m0 = await metrics(t), t0 = performance.now();
    const extra = (await act()) ?? {};
    const s = (performance.now() - t0) / 1000, c1 = await cpu(), m1 = await metrics(t);
    if (tr) console.log(name, "STYLE", await tr());
    if (tr) console.log(name, "HOẠT ẢNH", await t.eval(`JSON.stringify(Object.entries(document.getAnimations().filter((a) => a.playState === "running").reduce((o, a) => { const e = a.effect, k = (a.animationName || a.transitionProperty || a.id || "js") + " " + (e.target?.className?.baseVal ?? e.target?.className ?? "") + (e.pseudoElement ?? ""); o[k] = (o[k] || 0) + 1; return o; }, {})))`));
    if (PROF) { writeFileSync(join(PROF, `${name}-main.cpuprofile`), JSON.stringify((await main.send("Profiler.stop")).profile)); writeFileSync(join(PROF, `${name}-giaodien.cpuprofile`), JSON.stringify((await t.send("Profiler.stop")).profile)); }
    const r = JSON.parse(await t.eval("(()=>{window.__rec(false);return JSON.stringify({f:window.__frames,l:window.__long,n:window.__commits||0,dom:document.getElementsByTagName('*').length})})()"));
    const eld = JSON.parse(await M("JSON.stringify({p99:__eld.percentile(99)/1e6,max:__eld.max/1e6})"));
    const d = r.f.slice(1).map((x, i) => x - r.f[i]), per = (k) => f1(((m1[k] - m0[k]) * 1000) / s);
    res.phases[name] = {
      p50: f1(pct(d, 0.5)), p95: f1(pct(d, 0.95)), max: f1(Math.max(0, ...d)), over50: d.filter((x) => x > 50).length, longMax: Math.max(0, ...r.l), longSum: r.l.reduce((a, x) => a + x, 0),
      commits: r.n, script: per("ScriptDuration"), style: per("RecalcStyleDuration"), layout: per("LayoutDuration"), task: per("TaskDuration"), heapMB: f1(m1.JSHeapUsedSize / 1048576), dom: r.dom,
      cpu: Object.fromEntries(Object.keys(c1).map((k) => [k, f1(((c1[k] - (c0[k] ?? 0)) / s) * 100)])), mainP99: f1(eld.p99), mainMax: f1(eld.max), ...extra,
    };
    console.log(name, JSON.stringify(res.phases[name]));
  };
  // ---- sự kiện của nhiều phiên agent ----
  let seq = 0;
  const post = (sid, p, ago = 0) => { const t0 = performance.now(); return httpCall({ port: app.port, path: "/event", method: "POST", headers: { "x-agent-island-token": app.token }, body: { v: 1, ts: Date.now() - ago, env: { entrypoint: "cli" }, payload: { session_id: sid, cwd: `C:\\work\\du-an-${sid}`, ...p } } }).then((r) => ({ ms: performance.now() - t0, status: r.status })); };
  const seed = async (n) => { for (let i = 0; i < n; i++) { await post(`p${i}`, { hook_event_name: "SessionStart", source: "startup" }, 60000); await post(`p${i}`, { hook_event_name: "UserPromptSubmit", prompt: `Việc của phiên ${i}: sửa lỗi và chạy test` }, 50000); } };
  const storm = async (secs, perSec, n) => {
    const lat = [], bad = []; const end = performance.now() + secs * 1000, jobs = [];
    while (performance.now() < end) {
      const i = seq++, sid = `p${i % n}`, id = `t${i >> 1}`;
      const p = i % 2 ? { hook_event_name: "PostToolUse", tool_name: "Edit", tool_input: { file_path: `C:\\work\\a\\src\\tep${i % 50}.ts`, old_string: "x", new_string: "y ".repeat(200) }, tool_response: { filePath: "x", structuredPatch: [{ lines: Array(40).fill("+ dòng") }] }, tool_use_id: id } : { hook_event_name: "PreToolUse", tool_name: i % 3 ? "Edit" : "Bash", tool_input: i % 3 ? { file_path: `C:\\work\\a\\src\\tep${i % 50}.ts`, old_string: "x", new_string: "y" } : { command: `npm test -- --only ca-${i}` }, tool_use_id: id };
      jobs.push(post(sid, p).then((r) => (r.status === 200 ? lat.push(r.ms) : bad.push(r.status)), () => bad.push(0)));
      await sleep(1000 / perSec);
    }
    await Promise.all(jobs);
    return { suKien: lat.length, loi: bad.length, treP50: f1(pct(lat, 0.5)), treP95: f1(pct(lat, 0.95)), treMax: f1(Math.max(0, ...lat)) };
  };
  const openTab = (id) => ev(`window.island.invoke("open:tab", ${JSON.stringify(id)}).then(() => 1, () => 0)`);
  const expanded = () => ev("!!document.querySelector('.dock')");
  const collapse = async () => { await ev("(document.querySelector('.dock [data-dock-id=pin][aria-pressed=true]')?.click(), 1)"); for (let i = 0; i < 40 && (await expanded()); i++) await sleep(100); await sleep(700); };
  const scroll = async (sel) => { const r = JSON.parse(await ev(`JSON.stringify((() => { const all = [...document.querySelectorAll(${JSON.stringify(sel)})].filter((e) => e.scrollHeight > e.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(e).overflowY)); const b = all.sort((x, y) => y.scrollHeight - x.scrollHeight)[0]?.getBoundingClientRect(); return b ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : null; })())`)); if (!r) return { cuon: false }; for (let i = 0; i < 40; i++) { await c.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: r.x, y: r.y, deltaX: 0, deltaY: i < 25 ? 240 : -240 }); await sleep(33); } await sleep(300); return { cuon: true }; };

  if (existsSync(marks)) { res.khoiDong = JSON.parse(readFileSync(marks, "utf8")); console.log("khoi-dong", JSON.stringify(res.khoiDong)); }
  const mem = async () => { const r = spawnSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(ROOT, "scripts", "ram-ab-tree.ps1"), "-RootPid", String(app.child.pid)], { encoding: "utf8", windowsHide: true }); const o = {}; for (const p of JSON.parse(r.stdout).procs) { const k = p.type === "main" ? "main" : p.script || p.type; o[k] = f1((o[k] ?? 0) + p.priv / 1048576); } return o; };
  if (has("nghi")) { await sleep(6000); await phase("nghi", async () => { await sleep(SECS * 1000); }, c, false); res.ram = await mem(); console.log("ram", JSON.stringify(res.ram)); }
  if (has("bao") || has("baobung")) await seed(15);
  if (has("bao")) { await sleep(1500); await phase("bao", () => storm(SECS, 15, 15)); res.snapKB = f1((await ev("window.island.invoke('state:get').then((s) => JSON.stringify(s).length)")) / 1024); console.log("snapshot KB", res.snapKB); }
  if (has("baobung")) { await openTab("agents"); await sleep(1500); await phase("baobung", () => storm(SECS, 15, 15)); await collapse(); }
  // Đang phát nhạc có ảnh bìa (SMTC gửi data URL, tới 2 MB): bản chụp trạng thái vẫn được đẩy sang giao diện mỗi lần có sự kiện.
  if (has("nhac")) {
    await seed(15); await openTab("home"); await sleep(1200); await collapse();
    for (const kb of opt("bia", "0,120,600").split(",").map(Number)) {
      await M(`(() => { const { mods } = process.mainModule.require(${JSON.stringify(join(APP, "dist/main/main/app/context.js"))}); const h = mods.host; h.__goc ??= h.dataAll.bind(h); const art = ${kb} ? "data:image/jpeg;base64," + require("node:crypto").randomBytes(${kb} * 768).toString("base64") : undefined; const media = { app: "Spotify", title: "Bài hát", artist: "Ca sĩ", status: "Paused", pos: 10, dur: 200, at: Date.now(), ...(art ? { art } : {}) }; h.dataAll = () => ({ ...h.__goc(), media }); return 1; })()`);
      await sleep(400); await phase(`nhac-${kb}KB`, () => storm(SECS, 15, 15));
    }
  }
  if (has("bungthu")) await phase("bungthu", async () => { for (let i = 0; i < 6; i++) { await openTab("home"); await sleep(900); await ev("(document.querySelector('.dock [data-dock-id=pin][aria-pressed=true]')?.click(), 1)"); await sleep(1100); } });
  if (has("ds")) {
    for (const [id, name] of [["clip", "clip500"], ["inbox", "hopthu200"], ["timer", "viec100"], ["agents", "agent15"]].filter(([id]) => opt("ds", id).split(",").includes(id))) {
      await openTab("home"); await sleep(1200);
      await phase(`mo-${name}`, async () => { await openTab(id); await sleep(1200); });
      await phase(`cuon-${name}`, () => scroll(".expanded *"));
      if (id === "timer") { await ev("(document.querySelector('.tsk-add input')?.focus(), 1)"); await phase("go-viec100", async () => { for (const ch of "gửi báo giá cho khách hàng") { await c.send("Input.dispatchKeyEvent", { type: "char", text: ch }); await sleep(60); } return { go: await ev("document.querySelector('.tsk-add input')?.value ?? ''") }; }); }
    }
    await collapse();
  }
  if (has("chu")) {
    await openTab("assistant"); await sleep(1500);
    await ev("(document.querySelector('.ai-ib[aria-expanded]')?.click(), 1)"); await sleep(600); await ev("(document.querySelector('.aix-conv-main')?.click(), 1)"); await sleep(1500);
    // Phát thẳng kênh chat:stream như main (nhịp 40 ms, ~80 token/s) vào một tin ĐÃ dài ~12 000 chữ: lúc câu trả lời dài đang tuôn ra.
    const q = Array.from({ length: 16 }, (_, i) => md(i + 1)).join("");
    await M(`{ const { BrowserWindow } = require("electron"); globalThis.__tuon = (t, x) => BrowserWindow.getAllWindows().find((w) => /index\\.html/.test(w.webContents.getURL())).webContents.send("chat:stream", { convId: "long1", msgId: "tuon", model: "mock-fast", provider: "claude", t, ...x }); } 1`);
    await M(`(__tuon("start", {}), __tuon("delta", { text: ${JSON.stringify(q)} }), 1)`); await sleep(1500);
    const tuon = () => phase(tenPha, async () => { const n0 = await ev("document.querySelector('.aix-thread')?.innerText.length ?? 0"); await M(`new Promise((r) => { const s = ${JSON.stringify(q)}; let i = 0; const t = setInterval(() => { __tuon("delta", { text: s.slice(i, i + 13) }); i += 13; if (i > ${SECS * 25 * 13}) { clearInterval(t); r(1); } }, 40); })`); return { chuThem: (await ev("document.querySelector('.aix-thread')?.innerText.length ?? 0")) - n0 }; });
    let tenPha = "chu-dai"; await tuon();
    // --bo "re1@@re2": gỡ dần các luật CSS khớp từng biểu thức rồi đo lại, để biết luật nào làm tính lại kiểu cả cây.
    for (const [i, re] of opt("bo", "").split("@@").filter(Boolean).entries()) { const n = await ev(`(() => { const re = new RegExp(${JSON.stringify(re)}); let n = 0; const go = (l) => { for (let i = l.cssRules.length - 1; i >= 0; i--) { const r = l.cssRules[i]; if (r.selectorText && re.test(r.selectorText)) { l.deleteRule(i); n++; } else if (r.cssRules?.length) go(r); } }; for (const s of document.styleSheets) go(s); return n; })()`); await sleep(500); tenPha = `chu-bo${i + 1}`; console.log(tenPha, "gỡ", n, "luật khớp", re); await tuon(); }
    await M(`(__tuon("done", { text: "xong" }), 1)`);
    await ev("(document.querySelector('.aix-stop')?.click(), 1)"); await collapse();
  }
  if (has("caidat")) {
    const openS = async (label) => {
      const t0 = performance.now(); await ev("window.island.invoke('app:settings')");
      const s = await app.waitPage(/settings\.html/, 20000, "settings"); await throttle(s); await s.send("Performance.enable");
      await waitFor(s, "!!document.querySelector('nav button, .set-nav button, [role=tab]') && document.body.innerText.length > 200", 20000, "Cài đặt hiện");
      const paint = await s.eval("Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? -1)");
      res.phases[label] = { moMs: Math.round(performance.now() - t0), fcpMs: paint }; console.log(label, JSON.stringify(res.phases[label])); return s;
    };
    const s1 = await openS("caidat-lan1"); await sleep(800); await M("require('electron').BrowserWindow.getAllWindows().filter((w) => /settings/.test(w.webContents.getURL())).forEach((w) => w.close())"); s1.close(); await sleep(1200);
    const s = await openS("caidat-lan2"); await sleep(1000);
    await s.eval(HOOK); await s.eval("window.__rec ? 1 : 0");
    const tabs = await s.eval("JSON.stringify([...document.querySelectorAll('[data-sec],[role=tab],nav button')].length)"); console.log("nút trang:", tabs);
    await phase("caidat-doi-trang", async () => {
      const per = JSON.parse(await s.eval(`(async () => { const out = []; const btn = [...document.querySelectorAll('nav button, [role=tab]')].slice(0, 24); for (const b of btn) { const t = performance.now(); b.click(); await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))); out.push([b.innerText.trim().split("\\n")[0].slice(0, 18), Math.round(performance.now() - t)]); await new Promise((r) => setTimeout(r, 120)); } return JSON.stringify(out); })()`));
      const v = per.map((x) => x[1]); return { trang: per.length, trangP50: pct(v, 0.5), trangMax: Math.max(...v), cham: per.sort((a, z) => z[1] - a[1]).slice(0, 4) };
    }, s);
    await M("require('electron').BrowserWindow.getAllWindows().filter((w) => /settings/.test(w.webContents.getURL())).forEach((w) => w.close())"); s.close();
  }
  if (has("launcher")) {
    const L = `process.mainModule.require(${JSON.stringify(join(APP, "dist/main/main/launcher.js"))})`;
    const st = []; for (let i = 0; i < 4; i++) { await M(`${L}.toggleLauncher(${L}.launcherUrl?.() ?? "")`); await sleep(900); st.push(JSON.parse(await M(`JSON.stringify(${L}.openStats())`))); if (i === 0) { const l = await app.page(/launcher\.html/); if (l) { const lat = []; for (const q of ["n", "no", "not", "note", "12*7", "hẹn giờ 5p"]) lat.push(f1(await l.eval(`(async () => { const t = performance.now(); await window.island.lnc.invoke("query", ${JSON.stringify(q)}, 99); return performance.now() - t; })()`))); res.launcherQueryMs = lat; l.close(); } } await M(`${L}.hideLauncher()`); await sleep(500); }
    res.phases.launcher = { mo: st.map((x) => Math.round(x.lastMs)), lanh: st.map((x) => x.lastCold), hoiMs: res.launcherQueryMs }; console.log("launcher", JSON.stringify(res.phases.launcher));
  }
  if (has("rori")) {
    const count = async () => { await c.send("HeapProfiler.collectGarbage"); await c.send("HeapProfiler.collectGarbage"); const m = await metrics(c); return { heapMB: f1(m.JSHeapUsedSize / 1048576), listener: m.JSEventListeners, dom: m.Nodes, tl: m.Documents, main: JSON.parse(await M("(() => { const m = process.memoryUsage(); const w = require('electron').BrowserWindow.getAllWindows().length; let l = 0; const { ipcMain, app } = require('electron'); for (const e of [ipcMain, app, process]) for (const n of e.eventNames()) l += e.listenerCount(n); return JSON.stringify({ heapMB: Math.round(m.heapUsed / 104857.6) / 10, ngoaiMB: Math.round(m.external / 104857.6) / 10, cuaSo: w, nghe: l, tay: process.getActiveResourcesInfo().length }); })()")), ram: await mem() }; };
    const cyc = { bungthu: async () => { await openTab("home"); await sleep(250); await ev("(document.querySelector('.dock [data-dock-id=pin][aria-pressed=true]')?.click(), 1)"); await sleep(350); }, trangthai: async () => { for (const id of ["agents", "assistant", "clip", "timer", "inbox", "home"]) { await openTab(id); await sleep(120); } }, caidat: async () => { await ev("window.island.invoke('app:settings')"); await sleep(700); await M("require('electron').BrowserWindow.getAllWindows().filter((w) => /settings/.test(w.webContents.getURL())).forEach((w) => w.close())"); await sleep(200); }, chat: async () => { // cuộc mới → gõ → Enter → đợi mô hình giả trả lời xong
      await openTab("assistant"); await ev("(document.querySelector('.aix-head > button.ai-ib:last-of-type')?.click(), 1)"); await sleep(150); await ev("(document.querySelector('.ai-input')?.focus(), 1)");
      await c.send("Input.insertText", { text: "Chào bạn, tóm tắt giúp mình" }); await sleep(60); for (const type of ["keyDown", "keyUp"]) await c.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" ? { text: "\r" } : {}) });
      let cu = ""; for (let i = 0, yen = 0; i < 60 && yen < 3; i++) { await sleep(120); const t = await ev("String(document.querySelector('.ai-thread')?.textContent ?? '')"); yen = t === cu && t.length > 60 ? yen + 1 : 0; cu = t; } globalThis.traLoi = cu.length; }, launcher: async () => { const L = `process.mainModule.require(${JSON.stringify(join(APP, "dist/main/main/launcher.js"))})`; await M(`${L}.toggleLauncher(${L}.launcherUrl?.() ?? "")`); await sleep(250); await M(`${L}.hideLauncher()`); await sleep(150); } };
    // Lặp lại tên (trangthai,trangthai) để xem bộ nhớ có đứng lại không.
    for (const [i0, k] of opt("rori", Object.keys(cyc).join()).split(",").entries()) { const fn = cyc[k], ten = `rori-${k}${i0 && opt("rori", "").split(",").indexOf(k) < i0 ? `-${i0 + 1}` : ""}`; for (let i = 0; i < 3; i++) await fn(); const a = await count(); for (let i = 0; i < CYCLES; i++) await fn(); await sleep(1500); const z = await count(); res.phases[ten] = { vong: CYCLES, truoc: a, sau: z, ...(k === "chat" ? { chuCuoi: globalThis.traLoi } : {}) }; console.log(ten, JSON.stringify(res.phases[ten])); }
  }
  res.loiTrang = c.exceptions; if (c.exceptions.length) console.log("LỖI TRANG", c.exceptions.slice(0, 3));
  if (OUT) writeFileSync(OUT, JSON.stringify(res, null, 1));
} catch (e) { console.error("Lỗi:", e?.stack ?? e); console.error(app.getOut().slice(-1500)); code = 1; } finally { await app.close(); rmSync(marks, { force: true }); }
process.exit(code);
