// Đo THẬT renderer TREO trong Electron (M11 / 15.4): app Electron tối giản của riêng bài đo, dùng attachRendererRecovery đã biên dịch.
//   electron tests/qa/recover/electron-hang-harness.cjs            (đã `npm run build:main`)
// Biến môi trường: QA_CRASH_RECOVERY_JS (mặc định dist/main/main/crash-recovery.js), QA_WAIT_MS (mặc định 60000), QA_MODE=hang|hang-force
// Cô lập: userData + thư mục log tạm; không đọc/ghi dữ liệu app thật. Treo renderer bằng vòng lặp vô hạn trong CỬA SỔ CỦA MÌNH,
// rồi gửi sự kiện chuột GIẢ bằng webContents.sendInputEvent (không phải input hệ điều hành) để Chromium tự phát hiện "unresponsive".
const { app, BrowserWindow } = require("electron");
const { mkdtempSync, rmSync, readFileSync, existsSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");

const T = mkdtempSync(path.join(tmpdir(), "ai-e2e-hang-"));
app.setPath("userData", path.join(T, "ud"));
const modPath = process.env.QA_CRASH_RECOVERY_JS || path.join(__dirname, "../../../dist/main/main/crash-recovery.js");
const WAIT = Number(process.env.QA_WAIT_MS || 60000);
const done = (r) => { console.log("RESULT " + JSON.stringify(r)); try { rmSync(T, { recursive: true, force: true }); } catch {} app.exit(0); };

app.whenReady().then(async () => {
  const { attachRendererRecovery, RotatingLog } = require(modPath);
  const log = new RotatingLog(path.join(T, "logs"));
  const win = new BrowserWindow({ width: 400, height: 300, show: true, webPreferences: { contextIsolation: true, sandbox: true } });
  const wc = win.webContents;
  const ev = [];
  const t = () => Math.round(performance.now());
  wc.on("unresponsive", () => ev.push(["unresponsive", t()]));
  wc.on("responsive", () => ev.push(["responsive", t()]));
  wc.on("render-process-gone", (_e, d) => ev.push(["gone:" + d.reason, t()]));
  wc.on("did-start-loading", () => ev.push(["start-loading", t()]));
  wc.on("did-finish-load", () => ev.push(["finish-load", t()]));
  const states = [];
  attachRendererRecovery(wc, { name: "harness", log, onState: (s) => states.push([s.phase, t()]) });
  const html = "<!doctype html><title>t</title><body><div id=root>xin chào</div>";
  await wc.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html));
  await new Promise((r) => setTimeout(r, 500));
  await wc.executeJavaScript("window.__old = 'renderer-cu'"); // dấu riêng của renderer cũ: biến mất khi renderer mới nạp lại trang
  ev.length = 0; // chỉ đếm từ lúc bắt đầu treo
  const t0 = t();
  wc.executeJavaScript("while(true){}").catch(() => {});
  const ping = setInterval(() => { try { wc.sendInputEvent({ type: "mouseMove", x: 10 + ((Math.random() * 30) | 0), y: 10 }); } catch {} }, 300);
  let recovered = null;
  const deadline = Date.now() + WAIT;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 25));
    const fin = ev.filter((e) => e[0] === "finish-load").map((e) => e[1]);
    if (fin.length) { recovered = fin[0]; break; }
  }
  clearInterval(ping);
  // xác nhận renderer mới thật sự sống (không còn dấu __old)
  let alive = null;
  if (recovered !== null) { try { alive = await Promise.race([wc.executeJavaScript("typeof window.__old"), new Promise((r) => setTimeout(() => r("timeout"), 2000))]); } catch (e) { alive = "lỗi " + e.message; } }
  const un = ev.find((e) => e[0] === "unresponsive");
  const logText = existsSync(path.join(T, "logs", "main.log")) ? readFileSync(path.join(T, "logs", "main.log"), "utf8").split("\n").filter(Boolean).map((l) => l.slice(0, 160)) : [];
  done({
    mode: path.basename(path.dirname(modPath)), recovered: recovered !== null,
    unresponsiveAfterMs: un ? un[1] - t0 : null,
    recoveredAfterMs: recovered !== null ? recovered - t0 : null,
    recoveredFromUnresponsiveMs: un && recovered !== null ? recovered - un[1] : null,
    newRendererAlive: alive === "undefined", aliveProbe: alive,
    events: ev.map((e) => [e[0], e[1] - t0]), states: states.map((s) => [s[0], s[1] - t0]), log: logText,
  });
});
