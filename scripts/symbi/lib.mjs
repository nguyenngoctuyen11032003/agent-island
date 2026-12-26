// Đồ nghề chung cho công cụ dev của thú cưng: gộp mã nguồn bằng esbuild và chạy một trang ẩn trong Electron.
import { build } from "esbuild";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = resolve(HERE, "..", "..");
/** nơi để ảnh và số đo: ngoài git */
export const LOOK = process.env.SYMBI_OUT ? resolve(process.env.SYMBI_OUT) : resolve(ROOT, "..", "symbi-xem");
export const args = (argv = process.argv.slice(2)) => ({ flag: (k) => argv.includes(`--${k}`), opt: (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; } });

/** gộp `code` với mã thú cưng ở thư mục nguồn `src` (mặc định: bản đang sửa); "@pet/…" trỏ vào src/ của bản đó */
export async function bundle(code, { src = ROOT, format = "iife", platform = "browser" } = {}) {
  const r = await build({
    stdin: { contents: code, resolveDir: HERE, loader: "ts" }, bundle: true, write: false, format, platform, target: "es2023", logLevel: "error",
    plugins: [{ name: "pet", setup(b) { b.onResolve({ filter: /^@pet\// }, (a) => ({ path: join(resolve(src), "src", `${a.path.slice(5)}.ts`) })); } }],
    loader: { ".wav": "dataurl" },
  });
  return r.outputFiles[0].text;
}
/** nạp mã lõi vào chính tiến trình node này */
export async function load(code, o = {}) {
  const dir = mkdtempSync(join(tmpdir(), "symbi-")), f = join(dir, "m.mjs");
  try { writeFileSync(f, await bundle(code, { ...o, format: "esm", platform: "node" })); return await import(pathToFileURL(f).href); } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** chạy `code` trong một cửa sổ ẩn; trang gọi `out(tên, dataURL|chuỗi)` để ghi tệp và `done()` khi xong */
export async function page(code, { outDir, src, dpr = 1, args: extra = [], timeout = 600_000 }) {
  const dir = mkdtempSync(join(tmpdir(), "symbi-page-"));
  try {
    writeFileSync(join(dir, "page.js"), await bundle(code, { src }));
    writeFileSync(join(dir, "page.html"), `<!doctype html><meta charset="utf-8"><body><script src="page.js"></script>`);
    writeFileSync(join(dir, "pre.cjs"), `const { contextBridge, ipcRenderer } = require("electron"); contextBridge.exposeInMainWorld("host", { out: (n, d) => ipcRenderer.invoke("out", n, d), done: (e) => ipcRenderer.send("done", e) });`);
    writeFileSync(join(dir, "main.cjs"), `const { app, BrowserWindow, ipcMain } = require("electron"), fs = require("fs"), path = require("path"); app.setPath("userData", ${JSON.stringify(join(dir, "u"))});
app.commandLine.appendSwitch("force-device-scale-factor", "${dpr}"); const OUT = ${JSON.stringify(outDir)};
ipcMain.handle("out", (_e, n, d) => { const f = path.join(OUT, n); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, String(d).startsWith("data:") ? Buffer.from(d.split(",")[1], "base64") : d); });
ipcMain.on("done", (_e, m) => { if (m) console.error(m); app.exit(m ? 1 : 0); });
app.whenReady().then(() => { const w = new BrowserWindow({ width: 900, height: 700, show: false, webPreferences: { preload: ${JSON.stringify(join(dir, "pre.cjs"))}, backgroundThrottling: false } }); w.webContents.on("console-message", (e) => console.log(e.message)); w.loadFile(${JSON.stringify(join(dir, "page.html"))}); });`);
    const exe = join(ROOT, "node_modules", "electron", "dist", process.platform === "win32" ? "electron.exe" : "electron"), env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    await new Promise((ok, bad) => { const p = spawn(exe, [join(dir, "main.cjs"), ...extra], { env, stdio: ["ignore", "inherit", "inherit"], windowsHide: true }), t = setTimeout(() => { p.kill(); bad(new Error("quá hạn")); }, timeout); p.on("exit", (c) => { clearTimeout(t); if (c) bad(new Error(`mã ${c}`)); else ok(); }); });
  } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
}
export const read = (f) => readFileSync(join(HERE, f), "utf8");
