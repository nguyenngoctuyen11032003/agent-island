// Khởi động app Electron ĐÃ BUILD (dist/) của chính worktree này trong môi trường cô lập và lái bằng CDP (M11).
// Thư viện chung cho scripts/e2e/scenarios/*, scripts/soak.mjs.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Cdp, browserClose, getJson, httpCall, sleep, waitFor } from "./cdp.mjs";
import { REAL_HOME_DIRS, assertIsolated, buildEnv, makeIsolation } from "./isolate.mjs";
import { envelope, ev as hookEv, sendEvent } from "./hook.mjs";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
export { sleep };

/** Cổng TCP trống do hệ điều hành chọn (cổng 0): tránh đụng bản thật (47631) và các lần chạy song song. */
export function freePort() {
  return new Promise((res, rej) => {
    const s = createServer();
    s.on("error", rej);
    s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => res(port)); });
  });
}

export function electronExe() {
  const exe = join(ROOT, "node_modules", "electron", "dist", process.platform === "win32" ? "electron.exe" : "electron");
  if (!existsSync(exe)) throw new Error("Không thấy electron (chạy npm ci).");
  return exe;
}
export function assertBuilt() {
  if (!existsSync(join(ROOT, "dist", "main", "main", "index.js")) || !existsSync(join(ROOT, "dist", "renderer", "index.html"))) throw new Error("Chưa build: chạy `npm run build` (cần dist/main và dist/renderer).");
}

export function killOwnTree(child) {
  if (!child?.pid) return;
  // Chỉ kill tiến trình do CHÍNH TA khởi động, theo PID.
  if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  else try { process.kill(child.pid, "SIGKILL"); } catch { /* đã thoát */ }
}

/**
 * @param {object} o
 * @param {object|Function} [o.config] ghi đè config.json (modules trộn vào mặc định); hàm (L, port) nhận bố cục thư mục tạm
 * @param {string} [o.language]
 * @param {Record<string,string>} [o.extraEnv]
 * @param {string[]} [o.extraArgs]
 * @param {string} [o.exe]          mặc định electron của worktree (bản đóng gói: truyền đường dẫn exe, không kèm ROOT). Biến E2E_EXE: chạy kịch bản sẵn có trên bản đóng gói.
 * @param {Record<string,string>} [o.files]  tệp tạo sẵn trong thư mục tạm (đường dẫn tương đối)
 * @param {boolean} [o.keepTmp]
 * @param {object} [o.iso]          mở LẠI app trên thư mục tạm của lượt trước (`app.iso`, lượt đó phải chạy với keepTmp): kiểm dữ liệu còn nguyên sau khi khởi động lại
 */
export async function launchApp({ config = {}, language = "vi", extraEnv = {}, extraArgs = [], exe, files = {}, keepTmp = false, prefix = "ai-e2e-", waitWindow = true, minimal = false, allowEnv = [], iso: again = null, log = () => {} } = {}) {
  exe ??= process.env.E2E_EXE || undefined;
  // Bản đóng gói tự ghi mục tự khởi động vào HKCU\…\Run của máy thật: dấu portable tắt việc đó.
  if (exe && exe !== electronExe()) extraEnv = { PORTABLE_EXECUTABLE_FILE: exe, ...extraEnv };
  const packaged = !!exe;
  if (!packaged) assertBuilt();
  const port = again?.config.port ?? await freePort();
  const cdpPort = await freePort();
  const iso = again ?? makeIsolation({ prefix, config, port, language, files, minimal });
  const env = buildEnv(process.env, iso, { extra: extraEnv });
  const args = [...(packaged ? [] : [ROOT]), `--user-data-dir=${iso.userData}`, `--remote-debugging-port=${cdpPort}`, "--remote-allow-origins=*", ...extraArgs];
  try { assertIsolated(env, args, iso.tmp, { realHome: REAL_HOME_DIRS(), allow: allowEnv }); } catch (e) { iso.cleanup(); throw e; }
  const child = spawn(exe ?? electronExe(), args, { cwd: iso.profile, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  let out = ""; const cap = (d) => { out = (out + d).slice(-8000); };
  child.stdout.on("data", cap); child.stderr.on("data", cap);
  let exited = false; child.on("exit", () => { exited = true; });
  const targets = async () => getJson(cdpPort, "/json/list");
  const app = {
    child, iso, env, args, tmp: iso.tmp, home: iso.home, port, cdpPort, token: "", targets, getOut: () => out, exited: () => exited,
    /** Mở khách CDP tới trang khớp `re` (null nếu chưa có). */
    async page(re, label) {
      const t = (await targets()).find((x) => x.type === "page" && re.test(x.url));
      if (!t) return null;
      const c = await Cdp.connect(t.webSocketDebuggerUrl, { label: label ?? String(re) });
      await c.send("Page.enable"); await c.send("Runtime.enable");
      return c;
    },
    async waitPage(re, ms = 20000, label) {
      const t0 = Date.now();
      while (Date.now() - t0 < ms) { const c = await app.page(re, label).catch(() => null); if (c) return c; await sleep(250); }
      return null;
    },
    /** Thoát êm: CDP Browser.close (không await) → đợi thoát → (chỉ nếu treo) kill đúng cây PID của mình → dọn thư mục tạm. */
    async close() {
      if (!exited) { void browserClose(cdpPort); const t = Date.now(); while (!exited && Date.now() - t < 10000) await sleep(100); }
      const graceful = exited;
      if (!exited) killOwnTree(child);
      await sleep(400);
      if (!keepTmp) iso.cleanup();
      return { graceful, exitCode: child.exitCode };
    },
  };
  if (waitWindow) {
    const t0 = Date.now();
    for (;;) {
      if (exited) { iso.cleanup(); throw new Error("App thoát sớm khi khởi động: " + out.slice(0, 400)); }
      try { if ((await targets()).some((t) => t.type === "page" && /index\.html/.test(t.url))) break; } catch { /* CDP chưa mở */ }
      if (Date.now() - t0 > 45_000) { killOwnTree(child); iso.cleanup(); throw new Error("Hết giờ đợi cửa sổ island (45 s)."); }
      await sleep(250);
    }
    for (let i = 0; i < 40 && !existsSync(join(iso.home, "token")); i++) await sleep(100);
    if (existsSync(join(iso.home, "token"))) app.token = readFileSync(join(iso.home, "token"), "utf8").trim();
  }
  log(`app chạy: hook ${port}, CDP ${cdpPort}, dữ liệu ${iso.tmp}`);
  return app;
}

// ---------------------------------------------------------------------------------------------------------------------
// Khung kịch bản: ghi kết quả ok/FAIL, giao tiếp với run.mjs qua tệp JSON (E2E_RESULT) và mã thoát.
//   0 = đạt, 1 = có ca hỏng, 2 = lỗi hạ tầng (app không lên…), 3 = bỏ qua có chủ đích (thiếu điều kiện, ghi lý do)
// ---------------------------------------------------------------------------------------------------------------------
export async function startScenario(name, opts = {}) {
  const t0 = Date.now();
  const results = [];
  const OUT = process.env.E2E_OUT ? resolve(process.env.E2E_OUT) : null;
  if (OUT) mkdirSync(OUT, { recursive: true });
  const ok = (what, cond, detail = "") => { const pass = !!cond; results.push({ ok: pass, name: what, detail: String(detail ?? "").slice(0, 600) }); console.log(pass ? "OK  " : "FAIL", what, detail ? "— " + String(detail).slice(0, 300) : ""); return pass; };
  const info = (what, detail = "") => { results.push({ ok: true, info: true, name: what, detail: String(detail).slice(0, 600) }); console.log("INFO", what, detail ? "— " + String(detail).slice(0, 300) : ""); };
  const pages = [];
  const S = { name, ok, info, results, OUT, ROOT };
  let app;
  const finish = async (extra = {}) => {
    for (const p of pages) p.close();
    let closeInfo = null;
    if (app) closeInfo = await app.close().catch((e) => ({ error: String(e) }));
    if (closeInfo) { if (!extra.skipClose) ok("thoát êm bằng CDP Browser.close (không phải kill)", closeInfo.graceful, JSON.stringify(closeInfo)); }
    const real = results.filter((r) => !r.info);
    const bad = real.filter((r) => !r.ok);
    const skipped = !!extra.skipped;
    console.log(`\nKẾT QUẢ [${name}]: ${real.length - bad.length}/${real.length} đạt${skipped ? " (BỎ QUA: " + extra.skipped + ")" : ""}`);
    if (process.env.E2E_RESULT) writeFileSync(process.env.E2E_RESULT, JSON.stringify({ name, results, skipped: skipped ? extra.skipped : null, durationMs: Date.now() - t0, infra: extra.infra ?? null }, null, 1));
    process.exit(extra.infra ? 2 : skipped ? 3 : bad.length ? 1 : 0);
  };
  S.finish = finish;
  S.skip = (why) => finish({ skipped: why, skipClose: true });
  S.run = async (body) => {
    // Chó canh: kịch bản treo thì vẫn đóng app êm rồi báo lỗi (run.mjs chỉ kill cứng sau khi chó canh đã có cơ hội).
    const limit = Math.max(Number(process.env.E2E_TIMEOUT_MS) || 0, opts.timeoutMs || 0) || 300_000; // kịch bản dài tự nâng hạn của mình
    const dog = setTimeout(() => { ok("kịch bản xong trong hạn " + limit / 1000 + " s", false, "quá hạn"); void finish(); }, limit);
    dog.unref?.();
    try { await body(S); clearTimeout(dog); await finish(); }
    catch (e) {
      const isInfra = /Chưa build|Không thấy electron|thoát sớm|Hết giờ đợi cửa sổ|Cô lập KHÔNG đạt/.test(String(e?.message));
      ok(isInfra ? "hạ tầng E2E" : "kịch bản chạy hết không ném lỗi", false, String(e?.stack ?? e).slice(0, 700));
      await finish({ infra: isInfra });
    }
  };
  S.start = async (o = {}) => {
    app = await launchApp({ ...opts, ...o, log: (m) => console.log("  ·", m) });
    S.app = app;
    const c = await app.waitPage(/index\.html/, 20000, "island");
    if (!c) throw new Error("Không mở được CDP tới island");
    pages.push(c);
    S.c = c;
    return app;
  };
  S.track = (c) => { pages.push(c); return c; };

  // ---- trợ giúp lái app ----
  S.ev = (code) => S.c.body(code);
  S.inv = (ch, ...a) => S.c.body(`return await window.island.invoke(${JSON.stringify(ch)}, ...${JSON.stringify(a)})`);
  S.ns = (n, nm, ...a) => S.c.body(`return await window.island.${n}.invoke(${JSON.stringify(nm)}, ...${JSON.stringify(a)})`);
  S.snap = () => S.inv("state:get");
  S.exceptions = () => pages.flatMap((p) => p.exceptions);
  S.shot = async (file, c = S.c) => { if (OUT) await c.screenshot(join(OUT, file)); };
  /** Gửi sự kiện hook thật tới máy chủ (đã có token). */
  S.hook = (payload, o = {}) => sendEvent({ port: app.port, token: app.token, payload, ...o });
  S.perm = (payload, o = {}) => sendEvent({ port: app.port, token: app.token, payload, path: "/permission", timeoutMs: 60000, ...o });
  /** Yêu cầu thô tới máy chủ hook (đầu đề tùy ý, vd thiếu token/Origin lạ). */
  S.raw = (headers, path = "/event", method = "POST") => httpCall({ port: app.port, path, method, headers, raw: method === "POST" ? "{}" : undefined });
  S.openSettings = async (hash = "") => {
    await S.inv("app:settings");
    const c = await app.waitPage(/settings\.html/, 20000, "settings");
    if (c) pages.push(c);
    if (c && hash) await c.eval(`location.hash=${JSON.stringify(hash)}`);
    return c;
  };
  S.waitFor = waitFor;
  S.envelope = envelope; S.hookEv = hookEv;
  return S;
}
