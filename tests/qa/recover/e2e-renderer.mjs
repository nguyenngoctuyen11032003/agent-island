// Đo THẬT khôi phục renderer trong Electron cô lập (M11 / Prompt 15.4). Không phải test Vitest: chạy tay.
//   node tests/qa/recover/e2e-renderer.mjs [--scenario crash|kill|storm|all] [--rounds 3] [--out kq.json]
// Renderer TREO (unresponsive) KHÔNG đo ở đây: Chromium chỉ phát hiện treo khi có sự kiện nhập chờ phản hồi mà CDP Input không tạo ra được
// → xem electron-hang-harness.cjs (dùng webContents.sendInputEvent trong app Electron tối giản của bài đo).
// Yêu cầu: đã `npm run build:main && npm run build:renderer` trong worktree này.
// Cô lập 100%: AGENT_ISLAND_HOME / --user-data-dir / CLAUDE_CONFIG_DIR / CODEX_HOME tạm, cổng hook + CDP ngẫu nhiên (127.0.0.1),
// chỉ kill tiến trình renderer do CHÍNH app này sinh ra (theo PID lấy từ CDP SystemInfo), thoát bằng CDP Browser.close.
// Mỗi vòng: gửi 2 yêu cầu quyền (hook giữ kết nối) → làm renderer chết → gửi thêm 1 yêu cầu NGAY khi renderer đang chết →
// đo ms tới khi cửa sổ vẽ lại → kiểm hàng đợi quyền còn đủ 3 → trả lời từng yêu cầu và kiểm hook nhận đúng câu trả lời.
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import http from "node:http";
import net from "node:net";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url)).replace(/[\\/]$/, "");
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };
const SCENARIO = opt("scenario", "all");
const ROUNDS = Number(opt("rounds", "3"));
const OUT = opt("out", "");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => performance.now();

const freePort = () => new Promise((res, rej) => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); }); s.on("error", rej); });
const getJson = (url, timeout = 400) => new Promise((res, rej) => { const q = http.get(url, { timeout }, (r) => { let b = ""; r.on("data", (c) => (b += c)); r.on("end", () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }); q.on("error", rej); q.on("timeout", () => q.destroy(new Error("timeout"))); });

/** Phiên CDP tới một đích (có hạn thời gian cho từng lệnh: renderer treo thì lệnh không bao giờ trả lời). */
async function openWs(url, timeout = 800) {
  const w = new WebSocket(url);
  await new Promise((r, j) => { const t = setTimeout(() => j(new Error("ws timeout")), timeout); w.onopen = () => { clearTimeout(t); r(); }; w.onerror = () => { clearTimeout(t); j(new Error("ws lỗi")); }; });
  let i = 0; const p = new Map();
  w.onmessage = (m) => { const d = JSON.parse(m.data); const q = p.get(d.id); if (q) { p.delete(d.id); clearTimeout(q.t); d.error ? q.rej(new Error(JSON.stringify(d.error))) : q.res(d.result); } };
  w.onclose = () => { for (const q of p.values()) { clearTimeout(q.t); q.rej(new Error("ws đóng")); } p.clear(); };
  const c = (method, params = {}, ms = timeout) => new Promise((res, rej) => { const id = ++i; const t = setTimeout(() => { p.delete(id); rej(new Error(`${method}: hết hạn`)); }, ms); p.set(id, { res, rej, t }); w.send(JSON.stringify({ id, method, params })); });
  const e = async (expr, ms = timeout) => { const r = await c("Runtime.evaluate", { expression: `(async()=>{ ${expr} })()`, awaitPromise: true, returnByValue: true }, ms); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; };
  return { w, c, e, close: () => { try { w.close(); } catch { /* */ } } };
}

async function launch() {
  const T = mkdtempSync(join(tmpdir(), "ai-e2e-recover-"));
  const HOME = join(T, "home"), UD = join(T, "ud"), CL = join(T, "claude"), CX = join(T, "codex");
  for (const d of [HOME, UD, CL, CX]) mkdirSync(d, { recursive: true });
  const PORT = await freePort(), CDP = await freePort();
  writeFileSync(join(HOME, "config.json"), JSON.stringify({ port: PORT, approveFromIsland: true, modules: { agents: true, profile: false }, onboarded: true }));
  const electron = join(ROOT, "node_modules/electron/dist/electron.exe");
  const env = { ...process.env, AGENT_ISLAND_HOME: HOME, CLAUDE_CONFIG_DIR: CL, CODEX_HOME: CX };
  delete env.ELECTRON_RUN_AS_NODE;
  const t0 = now();
  const proc = spawn(electron, [".", `--user-data-dir=${UD}`, `--remote-debugging-port=${CDP}`], { cwd: ROOT, env, stdio: "ignore" });
  let exited = false; proc.on("exit", () => { exited = true; });
  const app = { T, HOME, PORT, CDP, proc, isExited: () => exited, bootStart: t0 };
  app.island = async () => { const l = await getJson(`http://127.0.0.1:${CDP}/json/list`); return l.find((t) => t.type === "page" && /index\.html/.test(t.url)); };
  return app;
}

async function waitReady(app) {
  for (let i = 0; i < 120; i++) {
    try {
      const tg = await app.island();
      if (tg && existsSync(join(app.HOME, "token"))) {
        const s = await openWs(tg.webSocketDebuggerUrl);
        const ok = await s.e("return document.readyState==='complete' && !!window.island && (document.getElementById('root')?.childElementCount ?? 0) > 0").catch(() => false);
        s.close();
        if (ok) return;
      }
    } catch { /* chưa lên */ }
    await sleep(250);
  }
  throw new Error("app không sẵn sàng sau 30 s");
}

const tokenOf = (app) => readFileSync(join(app.HOME, "token"), "utf8").trim();
/** Gửi một yêu cầu quyền; hook GIỮ kết nối tới khi có quyết định. Trả về { done: Promise<{status, body, at}> }. */
function sendPerm(app, session, cmd) {
  const body = JSON.stringify({ v: 1, ts: Date.now(), claudePid: process.pid, payload: { hook_event_name: "PermissionRequest", session_id: session, cwd: "D:/proj-recover", tool_name: "Bash", tool_input: { command: cmd } } });
  const sentAt = now();
  const done = new Promise((res) => {
    const q = http.request({ host: "127.0.0.1", port: app.PORT, path: "/permission", method: "POST", headers: { "content-type": "application/json", "content-length": Buffer.byteLength(body), "x-agent-island-token": tokenOf(app) } }, (r) => { let b = ""; r.on("data", (c) => (b += c)); r.on("end", () => res({ status: r.statusCode, body: b, at: now() })); });
    q.on("error", (e) => res({ status: 0, body: String(e), at: now() }));
    q.end(body);
  });
  return { sentAt, done };
}

/** PID tiến trình renderer của CHÍNH app này (CDP SystemInfo.getProcessInfo trên đích trình duyệt). */
async function rendererPids(app) {
  const v = await getJson(`http://127.0.0.1:${app.CDP}/json/version`);
  const b = await openWs(v.webSocketDebuggerUrl);
  try { const r = await b.c("SystemInfo.getProcessInfo"); return r.processInfo.filter((p) => p.type === "renderer").map((p) => p.id); } finally { b.close(); }
}

async function snapshotPerms(app) {
  const tg = await app.island();
  const s = await openWs(tg.webSocketDebuggerUrl);
  try {
    return await s.e("const st = await window.island.invoke('state:get'); return { n: (st.permissions||[]).length, ids: (st.permissions||[]).map(p=>p.id) };");
  } finally { s.close(); }
}

/** Chờ tới khi renderer MỚI (không còn dấu __qaMarker) vẽ xong giao diện. Trả ms từ t0, hoặc null nếu quá hạn. */
async function waitRecovered(t0, app, limitMs) {
  let attempts = 0;
  while (now() - t0 < limitMs) {
    attempts++;
    try {
      const tg = await app.island();
      if (tg) {
        const s = await openWs(tg.webSocketDebuggerUrl, 250);
        try {
          const r = await s.e("return { rs: document.readyState, m: window.__qaMarker ?? null, root: document.getElementById('root')?.childElementCount ?? 0, api: !!window.island }", 250);
          if (r.rs === "complete" && r.m === null && r.root > 0 && r.api) { s.close(); return { ms: now() - t0, polls: attempts }; }
        } finally { s.close(); }
      }
    } catch { /* renderer đang chết/đang tải: thử lại */ }
    await sleep(10);
  }
  return null;
}

const readLog = (app) => { try { return readFileSync(join(app.HOME, "logs", "main.log"), "utf8").split("\n").filter(Boolean); } catch { return []; } };

async function closeApp(app) {
  try {
    const v = await getJson(`http://127.0.0.1:${app.CDP}/json/version`);
    const b = await openWs(v.webSocketDebuggerUrl);
    void b.c("Browser.close").catch(() => {}); // KHÔNG await: app thoát nên không có phản hồi
  } catch { /* đã thoát */ }
  for (let i = 0; i < 40 && !app.isExited(); i++) await sleep(250);
  if (!app.isExited()) { try { process.kill(app.proc.pid); } catch { /* */ } await sleep(500); } // chỉ PID do mình sinh
  for (let i = 0; i < 5; i++) { try { rmSync(app.T, { recursive: true, force: true }); break; } catch { await sleep(400); } }
}

async function oneRound(scenario) {
  const app = await launch();
  const out = { scenario, ok: false };
  try {
    await waitReady(app);
    out.bootMs = Math.round(now() - app.bootStart);
    await sleep(800);
    // 2 yêu cầu quyền trước khi làm chết renderer.
    const p1 = sendPerm(app, "qa-s1", "echo qa-recover-1"), p2 = sendPerm(app, "qa-s2", "echo qa-recover-2");
    for (let i = 0; i < 40; i++) { if ((await snapshotPerms(app)).n >= 2) break; await sleep(100); }
    out.permsBefore = (await snapshotPerms(app)).n;
    const tg = await app.island();
    const page = await openWs(tg.webSocketDebuggerUrl);
    await page.c("Runtime.enable");
    await page.e("window.__qaMarker = 'old'; return 1");
    const pids = await rendererPids(app);
    out.rendererPids = pids.length;

    let t0, p3;
    if (scenario === "crash") {
      out.t0Wall = Date.now();
      t0 = now();
      void page.c("Page.crash").catch(() => {});
      // Lần chạy đầu sau build đôi khi lệnh không có hiệu lực (log không có "dừng"): ghi nhận và thử lại một lần, không giấu.
      const goneCount = () => readLog(app).filter((l) => /renderer "island" dừng/.test(l)).length;
      const t1 = now();
      while (goneCount() === 0 && now() - t1 < 3000) await sleep(50);
      if (goneCount() === 0) {
        out.crashRetried = true;
        const tgR = await app.island(); const pr = await openWs(tgR.webSocketDebuggerUrl); await pr.c("Runtime.enable");
        out.t0Wall = Date.now(); t0 = now(); void pr.c("Page.crash").catch(() => {});
      }
    } else if (scenario === "kill") {
      if (!pids.length) throw new Error("không lấy được PID renderer");
      out.t0Wall = Date.now();
      t0 = now();
      for (const pid of pids) process.kill(pid); // chỉ renderer do app này sinh ra
    } else if (scenario === "storm") {
      t0 = now();
      void page.c("Page.crash").catch(() => {});
    }
    // yêu cầu thứ 3 gửi NGAY khi renderer đang chết/treo
    await sleep(30);
    p3 = sendPerm(app, "qa-s3", "echo qa-recover-3-during-outage");

    if (scenario === "storm") {
      // Làm chết liên tiếp (mỗi lần ngay khi renderer mới lên) 4 lần: ghi nhận quyết định của bộ chống vòng lặp, rồi chờ phục hồi nửa mở.
      const events = [];
      for (let k = 1; k <= 4; k++) {
        const rec = await waitRecovered(t0, app, k === 1 ? 6000 : 8000);
        events.push({ crash: k, recoveredMs: rec ? Math.round(rec.ms) : null });
        if (!rec) break;
        if (k === 4) break;
        const tg2 = await app.island(); const s2 = await openWs(tg2.webSocketDebuggerUrl); await s2.c("Runtime.enable");
        await s2.e("window.__qaMarker = 'old'; return 1"); t0 = now(); void s2.c("Page.crash").catch(() => {}); s2.close();
      }
      out.storm = events;
      // sau 4 crash trong 60 s: kiểm xem giao diện có tự về sau thời gian làm nguội không (đợi tới 90 s)
      const tCool = now();
      const rec = await waitRecovered(tCool, app, 90_000);
      out.stormCooldownRecoveredMs = rec ? Math.round(rec.ms) : null;
      out.ok = true;
    } else {
      const limit = 8000;
      const rec = await waitRecovered(t0, app, limit);
      out.recoveredMs = rec ? Math.round(rec.ms) : null;
      out.polls = rec?.polls;
      if (rec) {
        // Hàng đợi quyền còn nguyên (đủ 3) và hook không treo: trả lời lần lượt, hook phải nhận đúng câu trả lời.
        const st = await snapshotPerms(app);
        out.permsAfter = st.n;
        const tg2 = await app.island(); const s2 = await openWs(tg2.webSocketDebuggerUrl);
        out.domShowsRequest = await s2.e("return /Bash|echo qa-recover/i.test(document.body.innerText)");
        const t1 = now();
        const decisions = [];
        for (const [i, id] of st.ids.entries()) decisions.push(await s2.e(`return await window.island.invoke('perm:decide', ${id}, ${i === 0 ? "'deny'" : "'allow'"})`));
        s2.close();
        const resp = await Promise.race([Promise.all([p1.done, p2.done, p3.done]), sleep(3000).then(() => null)]);
        out.hookAnswered = resp ? resp.every((r) => r.status === 200) : false;
        out.hookAnswerMs = resp ? Math.round(Math.max(...resp.map((r) => r.at)) - t1) : null;
        out.decideReturned = decisions;
        out.bodies = resp ? resp.map((r) => r.body.slice(0, 80)) : null;
      }
      out.ok = !!rec;
    }
    out.log = readLog(app).filter((l) => /renderer|dừng|crash|treo|phản hồi/i.test(l)).map((l) => l.slice(0, 200));
    const gone = out.log.find((l) => /renderer "island" dừng/.test(l)), rec2 = out.log.map((l) => /đã tạo lại sau (\d+) ms/.exec(l)).find(Boolean);
    if (gone && out.t0Wall) out.goneEventAfterMs = Date.parse(gone.split(" ")[0]) - out.t0Wall;     // từ lệnh kill tới khi main nhận sự kiện
    if (rec2) out.recreatedInAppMs = Number(rec2[1]);                                                  // main: render-process-gone → did-finish-load
    page.close();
  } catch (e) {
    out.error = String(e?.message ?? e);
    out.log = readLog(app).slice(-8).map((l) => l.slice(0, 200));
  } finally {
    await closeApp(app);
  }
  return out;
}

const scenarios = SCENARIO === "all" ? ["crash", "kill", "storm"] : [SCENARIO];
const results = [];
for (const sc of scenarios) {
  const rounds = sc === "storm" ? Math.min(ROUNDS, 1) : ROUNDS;
  for (let r = 1; r <= rounds; r++) {
    const o = await oneRound(sc);
    results.push(o);
    console.log(JSON.stringify(o));
  }
}
const summary = {};
for (const sc of ["crash", "kill"]) {
  const ms = results.filter((r) => r.scenario === sc && r.recoveredMs != null).map((r) => r.recoveredMs).sort((a, b) => a - b);
  const all = results.filter((r) => r.scenario === sc);
  const inApp = all.map((r) => r.recreatedInAppMs).filter((x) => x != null).sort((a, b) => a - b);
  if (all.length) summary[sc] = { inApp: inApp.length ? { min: inApp[0], median: inApp[Math.floor(inApp.length / 2)], max: inApp[inApp.length - 1] } : null, retried: all.filter((r) => r.crashRetried).length, rounds: all.length, recovered: ms.length, min: ms[0] ?? null, median: ms[Math.floor(ms.length / 2)] ?? null, max: ms[ms.length - 1] ?? null, permsKept: all.filter((r) => r.permsAfter === 3).length, hookAnswered: all.filter((r) => r.hookAnswered).length };
}
console.log("TÓM TẮT " + JSON.stringify(summary));
if (OUT) writeFileSync(OUT, JSON.stringify({ at: new Date().toISOString(), summary, results }, null, 2));
process.exit(0);
