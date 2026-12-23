// Tiện ích dùng chung cho harness điều khiển máy (scripts/cu/tasks.mjs). Cách an toàn giống scripts/cu/verify.mjs:
// app Agent Island chạy với dữ liệu TẠM (AGENT_ISLAND_HOME/--user-data-dir/CLAUDE_CONFIG_DIR/CODEX_HOME tạm, cổng CDP riêng); đích của chuột/phím là một
// cửa sổ Electron do harness dựng (scripts/cu/target), không phải ứng dụng thật của người dùng; thoát bằng CDP Browser.close.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Cdp, getJson, sleep } from "../../e2e/lib/cdp.mjs";
import { ROOT, electronExe, freePort, killOwnTree } from "../../e2e/lib/app.mjs";

export { ROOT, sleep };

/** Cửa sổ đích: `page` (tệp trong scripts/cu/target), `hash` chọn ứng dụng giả; luôn trên cùng, góc trên-trái màn hình chính. */
export async function launchTarget({ page = "index.html", hash = "", w = 520, h = 700, x = 24, y = 24, ready = "typeof window.__state==='function'" } = {}) {
  const tmp = mkdtempSync(join(tmpdir(), "ai-cutarget-"));
  const cdpPort = await freePort();
  const child = spawn(electronExe(), [join(ROOT, "scripts", "cu", "target", "main.cjs"), `--user-data-dir=${join(tmp, "ud")}`, `--remote-debugging-port=${cdpPort}`, "--remote-allow-origins=*", `--x=${x}`, `--y=${y}`, `--w=${w}`, `--h=${h}`, `--page=${page}`, `--hash=${hash}`],
    { env: Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== "ELECTRON_RUN_AS_NODE")), stdio: "ignore", windowsHide: false });
  let exited = false; child.on("exit", () => { exited = true; });
  let pg = null;
  for (let i = 0; i < 80 && !pg; i++) {
    try { const t = (await getJson(cdpPort, "/json/list")).find((q) => q.type === "page"); if (t) pg = await Cdp.connect(t.webSocketDebuggerUrl, { label: "target" }); } catch { /* chưa mở */ }
    if (!pg) await sleep(250);
  }
  if (!pg) { killOwnTree(child); throw new Error("Không mở được cửa sổ đích"); }
  await pg.send("Runtime.enable");
  for (let i = 0; i < 40; i++) { if (await pg.eval(ready)) break; await sleep(100); }
  for (let i = 0; i < 40; i++) { if (await pg.eval("!!window.__origin")) break; await sleep(100); }
  return {
    child, page: pg, tmp, cdpPort,
    eval: (code) => pg.eval(code),
    async close() { try { pg.close(); } catch { /* */ } if (!exited) killOwnTree(child); await sleep(300); try { rmSync(tmp, { recursive: true, force: true }); } catch { /* */ } },
  };
}

/** Nối inspector của main process để lấy cổng + token phiên (đường mà nhà cung cấp trợ lý dùng qua buildMcpConfig()). */
export async function connectMain(inspectPort) {
  let t = null;
  for (let i = 0; i < 60 && !t; i++) { try { t = (await getJson(inspectPort, "/json/list"))[0]; } catch { /* */ } if (!t) await sleep(250); }
  if (!t) throw new Error("Không nối được inspector của main");
  const c = await Cdp.connect(t.webSocketDebuggerUrl, { label: "main" });
  await c.send("Runtime.enable");
  const ev = async (code) => {
    const r = await c.send("Runtime.evaluate", { expression: `(async()=>{ const rq = process.mainModule.require.bind(process.mainModule); const R = (m) => (m.startsWith("./") ? rq(${JSON.stringify(ROOT.replace(/\\/g, "/"))} + "/dist/main/main/" + m.slice(2)) : rq(m)); ${code} })()`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error("main: " + (r.exceptionDetails.exception?.description ?? r.exceptionDetails.text).slice(0, 400));
    return r.result.value;
  };
  return { c, ev };
}
