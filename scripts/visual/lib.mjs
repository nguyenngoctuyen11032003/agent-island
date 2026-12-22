// Phần dùng chung của scripts/visual/run.mjs và frames.mjs: chạy app Electron trong môi trường cô lập và lái bằng CDP.
// Không phụ thuộc npm (WebSocket có sẵn từ Node 22). Không động dữ liệu thật: AGENT_ISLAND_HOME, USERPROFILE, HOME, APPDATA,
// LOCALAPPDATA, CLAUDE_CONFIG_DIR, CODEX_HOME và --user-data-dir đều trỏ vào thư mục tạm.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Cổng TCP trống do hệ điều hành chọn (tránh đụng bản Agent Island thật ở 47631 và các lần chạy khác). */
export function freePort() {
  return new Promise((res, rej) => {
    const s = createServer();
    s.on("error", rej);
    s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => res(port)); });
  });
}

export function electronPath() {
  const exe = join(ROOT, "node_modules", "electron", "dist", process.platform === "win32" ? "electron.exe" : "electron");
  if (!existsSync(exe)) throw new Error("Không thấy electron (chạy npm install).");
  if (!existsSync(join(ROOT, "dist", "main", "main", "index.js")) || !existsSync(join(ROOT, "dist", "renderer", "index.html"))) throw new Error("Chưa build: chạy `npm run build` (cần dist/main và dist/renderer).");
  return exe;
}

/** Cấu hình tối thiểu, xác định (không phụ thuộc máy): bỏ hướng dẫn làm quen, tắt module đọc trạng thái máy thật. */
export function baseConfig({ port, language = "vi" }) {
  return {
    port,
    onboarded: true,
    language,
    languageAuto: false,
    approveFromIsland: true,
    motion: "reduced",
    sound: false,
    autostart: false,
    theme: "classic",
    // Module đọc trạng thái máy thật (CPU, nhạc đang phát, mic/camera, hồ sơ theo ứng dụng đang mở) làm ảnh khác nhau giữa các lần chạy.
    modules: { agents: true, media: false, calls: false, system: false, pomodoro: true, notes: true, clipboard: false, assistant: true, codex: false, calendar: false, controls: false, peeks: false, notifications: false, lyrics: false, updater: false, inbox: true, profile: false, audio: false, game: false, chips: false, study: false },
  };
}

/**
 * Khởi động app đã build trong môi trường cô lập.
 * @returns {Promise<{ child: import("node:child_process").ChildProcess, tmp: string, home: string, port: number, cdpPort: number, token: string, targets(): Promise<any[]>, close(): Promise<void> }>}
 */
export async function launchApp({ config = {}, language = "vi", keepTmp = false, log = () => {}, seed = null, extraArgs = [] } = {}) {
  const exe = electronPath();
  const tmp = mkdtempSync(join(tmpdir(), "agent-island-visual-"));
  const home = join(tmp, "data");
  const port = await freePort();
  const cdpPort = await freePort();
  for (const d of ["data", "userdata", "profile", "claude", "codex", "appdata", "local"]) mkdirSync(join(tmp, d), { recursive: true });
  writeFileSync(join(home, "config.json"), JSON.stringify({ ...baseConfig({ port, language }), ...config }));
  if (seed) seed(home); // ghi dữ liệu mồi (ví dụ conversations.json) trước khi app khởi động
  const env = {
    ...process.env,
    AGENT_ISLAND_HOME: home,
    USERPROFILE: join(tmp, "profile"), HOME: join(tmp, "profile"), APPDATA: join(tmp, "appdata"), LOCALAPPDATA: join(tmp, "local"),
    CLAUDE_CONFIG_DIR: join(tmp, "claude"), CODEX_HOME: join(tmp, "codex"),
  };
  // PATH tối thiểu: không để app thấy `claude`, `codex`, `node` của máy này (trang Cài đặt hiện trạng CLI; ảnh sẽ phụ thuộc máy).
  if (process.platform === "win32") { const sr = process.env.SystemRoot || "C:\\Windows"; env.PATH = [join(sr, "System32"), sr, join(sr, "System32", "WindowsPowerShell", "v1.0")].join(";"); }
  // Tránh nhãn "VS Code" khi chạy từ terminal của VS Code và các cờ đo hiệu năng/dev.
  for (const k of ["AGENT_ISLAND_DEV", "AGENT_ISLAND_PERF_OUT", "CLAUDE_CODE_ENTRYPOINT", "VSCODE_PID", "ELECTRON_RUN_AS_NODE"]) delete env[k];
  const child = spawn(exe, [ROOT, `--user-data-dir=${join(tmp, "userdata")}`, `--remote-debugging-port=${cdpPort}`, "--remote-allow-origins=*", ...extraArgs], { cwd: join(tmp, "profile"), env, stdio: "ignore", windowsHide: true });
  let exited = false;
  child.on("exit", () => { exited = true; });
  const targets = async () => JSON.parse(await httpGet(cdpPort, "/json/list"));
  // Đợi CDP và cửa sổ island.
  const t0 = Date.now();
  for (;;) {
    if (exited) throw new Error("App thoát sớm khi khởi động.");
    try { if ((await targets()).some((t) => t.type === "page" && /index\.html/.test(t.url))) break; } catch { /* chưa mở */ }
    if (Date.now() - t0 > 45_000) { await killTree(child); throw new Error("Hết giờ đợi cửa sổ island (45 s)."); }
    await sleep(250);
  }
  const token = readFileSync(join(home, "token"), "utf8").trim();
  log(`app chạy: cổng /event ${port}, CDP ${cdpPort}, dữ liệu ${tmp}`);
  const close = async () => {
    // Thoát êm bằng CDP Browser.close; KHÔNG await phản hồi (Electron đóng kết nối ngay).
    try {
      const v = JSON.parse(await httpGet(cdpPort, "/json/version"));
      const ws = new WebSocket(v.webSocketDebuggerUrl);
      await new Promise((r) => { ws.onopen = () => { ws.send(JSON.stringify({ id: 1, method: "Browser.close" })); r(); }; ws.onerror = () => r(); setTimeout(r, 3000); });
    } catch { /* đã thoát */ }
    const t = Date.now();
    while (!exited && Date.now() - t < 8000) await sleep(100);
    if (!exited) await killTree(child);
    if (!keepTmp) { try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* tệp còn bị giữ: bỏ qua */ } }
  };
  return { child, tmp, home, port, cdpPort, token, targets, close };
}

export async function killTree(child) {
  if (!child.pid) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  else try { process.kill(child.pid, "SIGKILL"); } catch { /* đã thoát */ }
}

export function httpGet(port, path) {
  return new Promise((res, rej) => {
    const r = httpRequest({ host: "127.0.0.1", port, path, method: "GET" }, (m) => { let b = ""; m.setEncoding("utf8"); m.on("data", (c) => (b += c)); m.on("end", () => res(b)); });
    r.on("error", rej);
    r.setTimeout(5000, () => r.destroy(new Error("timeout")));
    r.end();
  });
}

/**
 * Gửi JSON tới app. `hold=true`: không đợi phản hồi (yêu cầu quyền được treo tới khi có quyết định); trả { req } để hủy.
 */
export function postJson(port, token, path, body, { hold = false } = {}) {
  const data = JSON.stringify(body);
  return new Promise((res, rej) => {
    const req = httpRequest({ host: "127.0.0.1", port, path, method: "POST", headers: { "x-agent-island-token": token, "content-type": "application/json", "content-length": Buffer.byteLength(data) } }, (m) => { m.resume(); m.on("end", () => res({ status: m.statusCode })); });
    req.on("error", (e) => { if (hold) res({ error: e.message }); else rej(e); });
    req.end(data);
    if (hold) setTimeout(() => res({ req }), 50);
  });
}

/** Khách CDP tối giản trên WebSocket có sẵn của Node. */
export class Cdp {
  static async connect(wsUrl) {
    const c = new Cdp(wsUrl);
    await new Promise((res, rej) => { c.ws.onopen = res; c.ws.onerror = () => rej(new Error("Không nối được CDP: " + wsUrl)); });
    return c;
  }
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
    this.ws.onmessage = (ev) => {
      const m = JSON.parse(String(ev.data));
      if (m.id && this.pending.has(m.id)) {
        const { res, rej, method } = this.pending.get(m.id);
        this.pending.delete(m.id);
        if (m.error) rej(new Error(`${method}: ${m.error.message}`)); else res(m.result);
      } else if (m.method) for (const f of this.listeners.get(m.method) ?? []) f(m.params);
    };
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej, method });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => { if (this.pending.delete(id)) rej(new Error(`${method}: quá hạn 30 s`)); }, 30_000);
    });
  }
  on(method, f) { (this.listeners.get(method) ?? this.listeners.set(method, []).get(method)).push(f); }
  /** Chạy biểu thức trong trang, trả giá trị (JSON). */
  async eval(expression, { awaitPromise = true } = {}) {
    const r = await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise });
    if (r.exceptionDetails) throw new Error("Lỗi trong trang: " + (r.exceptionDetails.exception?.description ?? r.exceptionDetails.text));
    return r.result.value;
  }
  close() { try { this.ws.close(); } catch { /* đã đóng */ } }
}

/** Đợi biểu thức trong trang đúng (thăm dò từ Node, có hạn giờ; không dùng Promise treo trong trang). */
export async function waitFor(c, expr, ms = 15_000, what = expr) {
  const t = Date.now();
  while (Date.now() - t < ms) { try { if (await c.eval(expr)) return; } catch { /* trang chưa sẵn sàng */ } await sleep(100); }
  throw new Error(`Hết giờ đợi: ${what}`);
}

export async function pageClient(app, match) {
  const t = (await app.targets()).find((x) => x.type === "page" && match.test(x.url));
  if (!t) return null;
  const c = await Cdp.connect(t.webSocketDebuggerUrl);
  await c.send("Page.enable");
  await c.send("Runtime.enable");
  return c;
}
