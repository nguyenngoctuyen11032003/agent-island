#!/usr/bin/env node
// Thông báo: rê chuột chỉ nở chi tiết của chính nó (không bung island), giữ tới khi chuột rời; nhấp mở đúng phiên agent đã báo.
//   npm run build && node scripts/visual/notice-probe.mjs [thư mục ảnh]
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Cdp, freePort, httpGet, launchApp, pageClient, postJson, sleep, waitFor } from "./lib.mjs";
const out = process.argv[2]; if (out) mkdirSync(out, { recursive: true });
const inspect = await freePort();
const app = await launchApp({ extraArgs: [`--inspect=${inspect}`], config: { staleSec: 3600, collapseSec: 5, features: { agents: { notify: { onDone: true } } } } });
let bad = 0; const check = (name, ok, extra = "") => { if (!ok) bad++; console.log(`${ok ? "ĐẠT " : "SAI "} ${name} ${extra}`); };
try {
  const c = await pageClient(app, /index\.html/);
  // Con trỏ giả ở tiến trình chính (nó dò con trỏ thật để biết lúc rời island): không dịch chuột thật của người dùng.
  const main = await Cdp.connect(JSON.parse(await httpGet(inspect, "/json/list"))[0].webSocketDebuggerUrl);
  const inMain = (e) => main.send("Runtime.evaluate", { expression: e, includeCommandLineAPI: true });
  await inMain("globalThis.__cur = { x: 5, y: 900 }; require('electron').screen.getCursorScreenPoint = () => globalThis.__cur;");
  // Chuột thật của người đang dùng máy lướt qua cửa sổ thử: bỏ qua, chỉ nhận con trỏ giả.
  await c.eval("window.__cur = [5, 900]; for (const t of ['mousemove', 'mouseout', 'pointermove', 'mousedown', 'pointerdown', 'mouseup', 'pointerup', 'click']) window.addEventListener(t, (e) => { if (Math.hypot(e.clientX - __cur[0], e.clientY - __cur[1]) > 2) e.stopImmediatePropagation(); }, true); 1");
  const off = JSON.parse(await c.eval("JSON.stringify([window.screenX, window.screenY])"));
  await waitFor(c, "!!document.querySelector('.island')", 20000, "island");
  const ev = (id, p) => postJson(app.port, app.token, "/event", { v: 1, ts: Date.now(), env: { entrypoint: "cli" }, payload: { session_id: id, cwd: "C:\\work\\" + id, ...p } });
  const mouse = async (x, y, type = "mouseMoved", o = {}) => { await inMain(`globalThis.__cur = { x: ${Math.round(off[0] + x)}, y: ${Math.round(off[1] + y)} }`); await c.eval(`window.__cur = [${x}, ${y}]; 1`); await c.send("Input.dispatchMouseEvent", { type, x, y, ...o }); };
  const st = async () => JSON.parse(await c.eval("(() => { const i = document.querySelector('.island'), r = i.getBoundingClientRect(); const n = document.querySelector('.content .notice'); const over = n ? [...n.children].some((k) => k.getBoundingClientRect().bottom > r.bottom + 1 || k.getBoundingClientRect().top < r.top - 1) : false; return JSON.stringify({ cls: i.className, w: Math.round(r.width), h: Math.round(r.height), cx: r.x + r.width / 2, cy: r.y + 20, nd: !!document.querySelector('.nd'), text: i.innerText, over, dock: !!document.querySelector('.dock') }); })()"));
  const shot = async (n) => { if (out) writeFileSync(join(out, n + ".png"), Buffer.from((await c.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  for (const id of ["web-app", "api-server"]) { await ev(id, { hook_event_name: "SessionStart", source: "startup" }); await ev(id, { hook_event_name: "UserPromptSubmit", prompt: `Sửa lỗi đăng nhập của ${id}` });
    for (const f of ["auth.ts", "login.tsx"]) { const t = { tool_name: "Edit", tool_input: { file_path: `C:\\work\\${id}\\${f}`, old_string: "a", new_string: "b" }, tool_use_id: id + f }; await ev(id, { hook_event_name: "PreToolUse", ...t }); await ev(id, { hook_event_name: "PostToolUse", ...t, tool_response: {} }); } }
  const round = async (name, id, last) => {
    await mouse(5, 500); await sleep(900);
    await ev(id, { hook_event_name: "Stop", last_assistant_message: last });
    await waitFor(c, "!!document.querySelector('.island.notice')", 8000, "thông báo"); await sleep(500);
    const a = await st(); await shot(`${name}-1`);
    await mouse(a.cx, a.cy); await mouse(a.cx + 1, a.cy); await sleep(1000);
    const b = await st(); await shot(`${name}-2`);
    check(`${name}: rê chuột nở chi tiết tại chỗ`, b.cls.includes("notice") && b.nd && !b.dock && !b.over, `${a.w}x${a.h} → ${b.w}x${b.h}${b.over ? " TRÀN " : ""}`);
    await sleep(name === "xong" ? 6500 : 300);
    const d = await st(); check(`${name}: còn nguyên dưới con trỏ`, d.nd && !d.dock);
    await mouse(d.cx, d.cy, "mousePressed", { button: "left", clickCount: 1 }); await mouse(d.cx, d.cy, "mouseReleased", { button: "left", clickCount: 1 });
    await waitFor(c, "!!document.querySelector('.timeline')", 5000, "chi tiết phiên").catch(() => {}); await sleep(700);
    const e = await st(); await shot(`${name}-3`);
    check(`${name}: nhấp mở đúng phiên`, await c.eval(`document.querySelector('.timeline .title')?.textContent.includes("${id}") ?? false`), JSON.stringify(e.text.slice(0, 60)));
    await mouse(5, 500); await mouse(4, 500);
    check(`${name}: chuột rời thì thu lại`, await waitFor(c, "!document.querySelector('.dock')", 6000, "thu").then(() => true, () => false)); await sleep(1200);
  };
  await round("xong", "web-app", "Đã sửa lỗi đăng nhập: token hết hạn giờ được làm mới tự động. Toàn bộ 42 test đều đạt.");
  await round("hoi-tiep", "api-server", "Tôi đã sửa xong phần đăng nhập. Bạn có muốn tôi viết thêm test cho phần làm mới token không?");
  // Rê rồi rời, không nhấp: về lại viên thuốc/thông báo, không bung island.
  await ev("web-app", { hook_event_name: "UserPromptSubmit", prompt: "Tiếp" }); await sleep(500); await ev("web-app", { hook_event_name: "Stop", last_assistant_message: "Xong." });
  await waitFor(c, "!!document.querySelector('.island.notice')", 8000, "thông báo"); await sleep(500);
  const s = await st(); await mouse(s.cx, s.cy); await sleep(700); await mouse(5, 500); await mouse(4, 500); await sleep(1400);
  const f = await st(); check("rời chuột thì gọn lại, không bung", !f.nd && !f.dock, f.cls);
} finally { await app.close(); }
console.log(bad ? `${bad} mục sai` : "Đạt"); process.exit(bad ? 1 : 0);
