// Cửa sổ ĐÍCH để kiểm chứng điều khiển máy (gói H-cu): một Electron riêng, nhỏ, đặt ở góc trên-trái màn hình chính, luôn trên cùng.
// KHÔNG phải một phần của app: chỉ harness scripts/cu/verify.mjs dựng ra. Trạng thái đọc qua CDP (window.__ev, window.__state()).
const { app, BrowserWindow } = require("electron");
const path = require("node:path");
const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : d; };
const x = Number(arg("x", 24)), y = Number(arg("y", 24)), w = Number(arg("w", 520)), h = Number(arg("h", 640));
app.whenReady().then(() => {
  const win = new BrowserWindow({
    x, y, width: w, height: h, frame: false, useContentSize: true, resizable: false, minimizable: false, maximizable: false, alwaysOnTop: true, skipTaskbar: true,
    title: "CU-TARGET (harness)", backgroundColor: "#ffffff",
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
  });
  win.setAlwaysOnTop(true, "floating");
  const page = arg("page", "index.html"); // tasks.html = ứng dụng giả của bộ tác vụ (scripts/cu/tasks.mjs), chọn ứng dụng bằng --hash=<id>
  if (!/^[a-z-]+\.html$/.test(page)) { app.quit(); return; }
  win.loadFile(path.join(__dirname, page), { hash: arg("hash", "") });
  win.once("ready-to-show", () => { win.showInactive(); win.focus(); });
});
app.on("window-all-closed", () => app.quit());
