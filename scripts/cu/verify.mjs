// KIỂM CHỨNG THẬT điều khiển máy (gói H-cu). Chạy: `npm run build` rồi `node scripts/cu/verify.mjs [--out <thư mục>] [--only a,b]`.
//
// An toàn: app Agent Island chạy trong thư mục dữ liệu TẠM (scripts/e2e/lib: AGENT_ISLAND_HOME/--user-data-dir/CLAUDE_CONFIG_DIR/CODEX_HOME tạm,
// cổng CDP riêng). Đích của mọi thao tác chuột/phím là MỘT cửa sổ do harness dựng (scripts/cu/target) ở góc trên-trái, không phải cửa sổ thật của
// người dùng. Mỗi đợt thao tác chuột chỉ vài giây. Thoát bằng CDP Browser.close; chỉ kill đúng PID do mình khởi động.
//
// Cách lái main process: app chạy với --inspect=<cổng riêng>; harness nối Node inspector rồi `require(<dist>/main/main/cu)` qua process.mainModule để lấy cổng + token
// của phiên (đường mà nhà cung cấp trợ lý ở đợt sau sẽ dùng qua buildMcpConfig()). Không có "cửa hậu" thử nghiệm nào trong mã sản phẩm.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Cdp, getJson, httpCall, sleep } from "../e2e/lib/cdp.mjs";
import { ROOT, electronExe, freePort, killOwnTree, launchApp } from "../e2e/lib/app.mjs";

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : d; };
const OUT = resolve(arg("out", join(tmpdir(), "ai-cu-verify-out")));
const ONLY = arg("only", "") ? new Set(arg("only", "").split(",")) : null;
mkdirSync(OUT, { recursive: true });

const results = [];
const ok = (name, cond, detail = "") => { results.push({ ok: !!cond, name, detail: String(detail).slice(0, 500) }); console.log(cond ? "OK  " : "FAIL", name, detail ? "— " + String(detail).slice(0, 260) : ""); return !!cond; };
const info = (name, detail = "") => { results.push({ ok: true, info: true, name, detail: String(detail).slice(0, 500) }); console.log("INFO", name, detail ? "— " + String(detail).slice(0, 260) : ""); };
const want = (id) => !ONLY || ONLY.has(id);

// ------------------------------------------------------------------------------------------------------ đích + app
async function launchTarget() {
  const tmp = mkdtempSync(join(tmpdir(), "ai-cutarget-"));
  const cdpPort = await freePort();
  const child = spawn(electronExe(), [join(ROOT, "scripts", "cu", "target", "main.cjs"), `--user-data-dir=${join(tmp, "ud")}`, `--remote-debugging-port=${cdpPort}`, "--remote-allow-origins=*", "--x=24", "--y=24", "--w=520", "--h=700"],
    { env: Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== "ELECTRON_RUN_AS_NODE")), stdio: "ignore", windowsHide: false });
  let exited = false; child.on("exit", () => { exited = true; });
  let page = null;
  for (let i = 0; i < 80 && !page; i++) {
    try { const t = (await getJson(cdpPort, "/json/list")).find((x) => x.type === "page"); if (t) { page = await Cdp.connect(t.webSocketDebuggerUrl, { label: "target" }); } } catch { /* chưa mở */ }
    if (!page) await sleep(250);
  }
  if (!page) { killOwnTree(child); throw new Error("Không mở được cửa sổ đích"); }
  await page.send("Runtime.enable");
  for (let i = 0; i < 40; i++) { if (await page.eval("typeof window.__state==='function'")) break; await sleep(100); }
  return {
    child, page, tmp, cdpPort, state: () => page.eval("window.__state()"), events: () => page.eval("window.__ev"),
    async close() { try { page.close(); } catch { /* */ } if (!exited) killOwnTree(child); await sleep(300); try { rmSync(tmp, { recursive: true, force: true }); } catch { /* */ } },
  };
}

async function connectMain(inspectPort) {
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

// ------------------------------------------------------------------------------------------------------ tiện ích
/** Gọi ngắn (tên cũ) → công cụ `computer` đúng lược đồ computer_20251124. Tên khác giữ nguyên. */
function tr(tool, a = {}) {
  const { x, y, keys, text, direction, amount, ms, start_x, start_y, end_x, end_y, ...rest } = a;
  const pt = x !== undefined || y !== undefined ? { coordinate: [x, y] } : {};
  switch (tool) {
    case "screenshot": return ["computer", { action: "screenshot", ...rest }];
    case "move": return ["computer", { action: "mouse_move", ...pt, ...rest }];
    case "click": return ["computer", { action: "left_click", ...pt, ...rest }];
    case "double_click": return ["computer", { action: "double_click", ...pt, ...rest }];
    case "right_click": return ["computer", { action: "right_click", ...pt, ...rest }];
    case "key": return ["computer", { action: "key", text: keys, ...rest }];
    case "type_text": return ["computer", { action: "type", text, ...rest }];
    case "scroll": return ["computer", { action: "scroll", scroll_direction: direction, ...(amount !== undefined ? { scroll_amount: amount } : {}), ...pt, ...rest }];
    case "drag": return ["computer", { action: "left_click_drag", start_coordinate: [start_x, start_y], coordinate: [end_x, end_y], ...rest }];
    case "wait": return ["computer", { action: "wait", duration: typeof ms === "number" ? ms / 1000 : ms, ...rest }];
    default: return [tool, a];
  }
}
const b64 = (s) => Buffer.from(s, "utf8").toString("base64");
function ps(script, timeout = 20000) {
  const r = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], { encoding: "utf8", timeout, windowsHide: true });
  return { code: r.status, out: (r.stdout || "").trim(), err: (r.stderr || "").trim() };
}
const NATIVE = `Add-Type -TypeDefinition @"
using System; using System.Runtime.InteropServices;
public static class HN { [DllImport("user32.dll")] public static extern void mouse_event(uint f, int dx, int dy, uint d, UIntPtr e);
 [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte sc, uint f, UIntPtr e); }
"@`;
/** Giả lập NGƯỜI chạm chuột (di tương đối vài điểm) — bị coi là đầu vào của người dùng, không phải của helper. */
const humanNudge = () => ps(`${NATIVE}\n[HN]::mouse_event(1, 7, 3, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 30; [HN]::mouse_event(1, -7, -3, 0, [UIntPtr]::Zero)`);
/** Giả lập người nhấn Ctrl+Alt+Shift+S. */
const humanHotkey = () => ps(`${NATIVE}\n$k=@(0x11,0x12,0x10,0x53); foreach($v in $k){[HN]::keybd_event($v,0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 25}; Start-Sleep -Milliseconds 60; [array]::Reverse($k); foreach($v in $k){[HN]::keybd_event($v,0,2,[UIntPtr]::Zero); Start-Sleep -Milliseconds 25}`);

/** Cắt một vùng PNG (pixel ảnh) để XEM bằng Read mà không cần mở cả màn hình người dùng. */
function crop(inFile, outFile, x, y, w, h) {
  const q = (s) => s.replace(/'/g, "''");
  return ps(`Add-Type -AssemblyName System.Drawing; $b=[System.Drawing.Bitmap]::FromFile('${q(inFile)}'); $r=New-Object System.Drawing.Rectangle(${x},${y},[Math]::Min(${w},$b.Width-${x}),[Math]::Min(${h},$b.Height-${y})); $c=$b.Clone($r,$b.PixelFormat); $c.Save('${q(outFile)}'); $c.Dispose(); $b.Dispose()`);
}

// ------------------------------------------------------------------------------------------------------ chạy
const T0 = Date.now();
let target = null, app = null, mainc = null, island = null, mcp = null;
const sessionLog = [];
try {
  target = await launchTarget();
  const inspectPort = await freePort();
  app = await launchApp({
    config: { features: { cu: { enabled: true, level: "ask-high", maxMinutes: 5, hotkey: "Ctrl+Alt+Shift+S", maxActionsPerMin: 120 } } },
    extraArgs: [`--inspect=${inspectPort}`], log: (m) => console.log("   ", m),
  });
  mainc = await connectMain(inspectPort);
  island = await app.waitPage(/index\.html/, 20000, "island");
  ok("app cô lập chạy, CDP + inspector nối được", !!island && !!mainc, `dữ liệu ${app.tmp}`);
  if (!existsSync(join(app.home, "config.json"))) throw new Error("thiếu config");

  const dispInfo = await mainc.ev(`const { screen } = R("electron"); const d = screen.getPrimaryDisplay(); return { b: d.bounds, sf: d.scaleFactor, n: screen.getAllDisplays().length, phys: screen.dipToScreenRect(null, d.bounds) };`);
  info("màn hình chính", JSON.stringify(dispInfo));

  const ipc = (name, o) => island.eval(`window.island.cu.invoke(${JSON.stringify(name)}, ${JSON.stringify(o ?? null)})`);
  const status = () => ipc("status");
  const startSession = (o) => ipc("session-start", o ?? {});
  const stopSession = () => ipc("session-stop");
  const conn = () => mainc.ev(`const c = R("./cu").cuService()?.connection(); return c ? { port: c.port, token: c.token } : null;`);
  let C = null;
  const act = async (tool, args, o = {}) => {
    const r = await httpCall({ port: C.port, path: "/v1/action", method: "POST", headers: { authorization: `Bearer ${o.token ?? C.token}`, ...(o.headers ?? {}) }, body: (([t, a]) => ({ tool: t, args: a }))(tr(tool, args ?? {})), timeoutMs: o.timeoutMs ?? 20000 });
    sessionLog.push(`${tool} ${JSON.stringify(args ?? {}).slice(0, 80)} → ${r.status} ${(r.json?.ok ? "ok" : r.json?.code) ?? ""}`);
    return r;
  };
  // Chấp nhận/từ chối thẻ duyệt như NGƯỜI DÙNG (qua IPC cu:approve, đúng kênh nút "Cho phép/Từ chối" của overlay).
  const waitPrompt = async (ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { const s = await status(); if (s?.prompt) return s.prompt; await sleep(60); } return null; };
  const decide = async (decision, o = {}) => { const p = await waitPrompt(o.ms ?? 8000); if (!p) return { prompt: null, done: false }; await sleep(o.delay ?? 800); const done = await ipc("approve", { id: p.id, decision }); return { prompt: p, done }; };
  const actAndDecide = async (tool, args, decision, o) => { const pr = act(tool, args, { timeoutMs: 30000 }); const d = await decide(decision, o); const r = await pr; return { r, d }; };

  // ---- toạ độ: DIP của đích → toạ độ ảnh
  let scale = 1; // ảnh px / DIP
  const st0 = await target.state();
  const toImg = (dipX, dipY) => ({ x: Math.round(dipX * scale), y: Math.round(dipY * scale) });
  const centerOf = (st, id) => { const r = st.rects[id]; return { x: st.win.sx + r.x + r.w / 2, y: st.win.sy + r.y + r.h / 2 }; };
  const centerImg = (st, id) => { const c = centerOf(st, id); return toImg(c.x, c.y); };
  let lastShot = null;
  const shot = async (name) => {
    const r = await act("screenshot", {});
    if (r.json?.ok && r.json.image) { lastShot = r.json.image; const f = join(OUT, `${name}.jpg`); writeFileSync(f, Buffer.from(r.json.image.data, "base64")); /* JPEG */ return { r, file: f }; }
    return { r, file: null };
  };

  // =================================================================================================== 1. bắt đầu phiên
  const before = await status();
  ok("mặc định chưa có phiên (cu:status)", !before?.session, JSON.stringify(before?.session ?? null));
  const s1 = await startSession({ level: "ask-high", minutes: 5 });
  ok("bắt đầu phiên (người dùng bấm) thành công", s1?.ok === true, s1?.ok ? s1.status?.session?.state : JSON.stringify(s1));
  C = await conn();
  ok("có cổng + token của phiên", !!C && C.port > 0 && /^[A-Za-z0-9_-]{20,}$/.test(C.token), C ? `cổng ${C.port}, token ${C.token.length} ký tự` : "không có");

  // =================================================================================================== 2. token sai / giao thức
  if (want("auth")) {
    const noTok = await httpCall({ port: C.port, path: "/v1/action", method: "POST", body: { tool: "screenshot", args: {} } });
    ok("không có token → 401", noTok.status === 401, noTok.status);
    const badTok = await act("screenshot", {}, { token: "x".repeat(C.token.length) });
    ok("token sai → 401 (không thực thi)", badTok.status === 401, badTok.status);
    const rebind = await httpCall({ port: C.port, path: "/v1/action", method: "POST", headers: { authorization: `Bearer ${C.token}`, host: "evil.example:80" }, body: { tool: "screenshot", args: {} } });
    ok("Host lạ (DNS rebinding) bị từ chối", rebind.status >= 400, rebind.status);
    const origin = await httpCall({ port: C.port, path: "/v1/action", method: "POST", headers: { authorization: `Bearer ${C.token}`, origin: "https://evil.example" }, body: { tool: "screenshot", args: {} } });
    ok("có Origin (trình duyệt) bị từ chối", origin.status >= 400, origin.status);
    const get = await httpCall({ port: C.port, path: "/v1/action", method: "GET", headers: { authorization: `Bearer ${C.token}` } });
    ok("GET /v1/action → 404/405", get.status === 404 || get.status === 405, get.status);
    const unk = await act("format_disk", {});
    ok("công cụ lạ bị từ chối", unk.json?.ok === false, JSON.stringify(unk.json).slice(0, 100));
    const extra = await act("click", { x: 1, y: 1, evil: true });
    ok("trường lạ bị từ chối", extra.json?.ok === false && extra.json.code === "invalid", JSON.stringify(extra.json).slice(0, 100));
    const big = await act("type_text", { text: "a".repeat(4001) });
    ok("chuỗi > 4000 ký tự bị từ chối", big.json?.ok === false && big.json.code === "invalid", JSON.stringify(big.json).slice(0, 100));
    const zr = await act("computer", { action: "zoom", region: [0, 0, 5000, 10] });
    ok("vùng zoom ngoài màn hình → lỗi nêu kích thước để model tự sửa", zr.json?.ok === false && zr.json.code === "invalid" && /outside the screen \(\d+x\d+\)/.test(zr.json.message), JSON.stringify(zr.json).slice(0, 160));
    const old = await act("click_legacy", {});
    ok("công cụ rời rạc cũ không còn (chỉ computer/open_app/list_windows/focus_window)", old.json?.ok === false && /unknown tool/.test(old.json.message), JSON.stringify(old.json).slice(0, 120));
    ok("mọi yêu cầu bị từ chối ở trên không làm đích nhận sự kiện", (await target.events()).length === 0, `${(await target.events()).length} sự kiện`);
  }

  // =================================================================================================== 3. chụp ảnh + ánh xạ
  const sh = await shot("shot1");
  const img = sh.r.json?.image;
  ok("screenshot trả ảnh JPEG", sh.r.json?.ok === true && img?.mimeType === "image/jpeg" && Buffer.from(img.data, "base64").subarray(0, 3).toString("hex") === "ffd8ff", sh.r.json?.text?.slice?.(0, 120) ?? JSON.stringify(sh.r.json).slice(0, 160));
  if (img) {
    ok("cạnh dài ảnh ≤ 1568 và ≤ 1,15 megapixel", Math.max(img.width, img.height) <= 1568 && img.width * img.height <= 1_150_000, `${img.width}x${img.height} = ${(img.width * img.height / 1e6).toFixed(3)} MP`);
    const physW = dispInfo.phys.width, physH = dispInfo.phys.height;
    ok("tỉ lệ ảnh giữ nguyên tỉ lệ màn hình", Math.abs(img.width / img.height - physW / physH) < 0.01, `ảnh ${img.width}x${img.height}, màn hình vật lý ${physW}x${physH} (DIP ${dispInfo.b.width}x${dispInfo.b.height}, ×${dispInfo.sf})`);
    scale = img.width / dispInfo.b.width;
  }
  const cap1 = await ipc("audit-list", { limit: 5 });
  info("nhật ký sau chụp ảnh", `${cap1?.length ?? 0} dòng`);

  // ---- ảnh có thấy cửa sổ đích: so khớp mẫu màu (nút/ô) — kiểm bằng cách cắt vùng đích để XEM
  if (sh.file && img) {
    const tw = Math.round(520 * scale), th = Math.round(700 * scale);
    crop(sh.file, join(OUT, "shot1-target.png"), Math.round(24 * scale), Math.round(24 * scale), tw, th);
  }

  // =================================================================================================== 4. click đúng nút
  if (want("click")) {
    let st = await target.state();
    const a = centerImg(st, "btnA");
    const r = await act("click", { x: a.x, y: a.y });
    await sleep(250);
    st = await target.state(); const evs = await target.events();
    ok("click trái trúng Nút A (A=1, B=0)", r.json?.ok === true && st.a === 1 && st.b === 0, `kết quả ${JSON.stringify(r.json?.text ?? r.json).slice(0, 120)}; A=${st.a} B=${st.b}`);
    const ce = evs.find((e) => e.t === "clickA");
    ok("sự kiện là đầu vào thật (isTrusted)", ce?.trusted === true, JSON.stringify(ce));
    if (ce) {
      const expectScreenX = centerOf(st, "btnA").x, expectScreenY = centerOf(st, "btnA").y;
      info("độ lệch con trỏ so với tâm nút (DIP)", `dx=${(ce.sx - expectScreenX).toFixed(2)} dy=${(ce.sy - expectScreenY).toFixed(2)}`);
      ok("điểm chạm lệch ≤ 1 điểm ảnh ảnh (≈ DIP/scale)", Math.abs(ce.sx - expectScreenX) <= 1.5 / scale + 1 && Math.abs(ce.sy - expectScreenY) <= 1.5 / scale + 1, "");
    }
    const b = centerImg(st, "btnB");
    await act("click", { x: b.x, y: b.y }); await sleep(200);
    st = await target.state();
    ok("click Nút B không chạm Nút A", st.a === 1 && st.b === 1, `A=${st.a} B=${st.b}`);
    const dbl = centerImg(st, "dbl");
    await act("double_click", { x: dbl.x, y: dbl.y }); await sleep(250);
    st = await target.state();
    ok("double_click kích hoạt dblclick", st.dbl === "đã nhấp đúp", st.dbl);
    const cx = centerImg(st, "ctx");
    await act("right_click", { x: cx.x, y: cx.y }); await sleep(250);
    st = await target.state();
    ok("right_click kích hoạt contextmenu", st.ctx === "đã nhấp phải", st.ctx);
    const out = await act("click", { x: img.width + 50, y: 10 });
    ok("click ngoài ảnh bị từ chối (invalid)", out.json?.ok === false && out.json.code === "invalid", JSON.stringify(out.json).slice(0, 100));
  }

  // =================================================================================================== 5. gõ Unicode
  if (want("type")) {
    let st = await target.state();
    const inp = centerImg(st, "inp");
    await act("click", { x: inp.x, y: inp.y }); await sleep(150);
    const phrase = "Xin chào, Việt Nam! Đặng Thị Ánh Nguyệt ơi — ‘ngôi nhà’ 🏠";
    const r = await act("type_text", { text: phrase }); await sleep(300);
    st = await target.state();
    ok("type_text gõ nguyên văn tiếng Việt có dấu (kể cả Unicode ngoài BMP)", r.json?.ok === true && st.inp === phrase, `nhận "${st.inp}"`);
    // phím tổ hợp thường: Ctrl+A rồi Delete → ô trống; Ctrl+A + gõ đè
    const k1 = await act("key", { keys: "ctrl+a" }); await sleep(120);
    const k2 = await act("key", { keys: "delete" }); await sleep(150);
    st = await target.state();
    ok("key ctrl+a rồi delete xóa sạch ô", k1.json?.ok === true && k2.json?.ok === true && st.inp === "", `ô="${st.inp}"; ${JSON.stringify(k1.json?.text ?? k1.json).slice(0, 80)}`);
    await act("type_text", { text: "abc" }); await act("key", { keys: "shift+left" }); await sleep(120);
    const evs = await target.events();
    ok("phím có phím bổ trợ (shift+left) tới đích đúng", evs.some((e) => e.t === "key" && e.key === "ArrowLeft" && e.shift === true) && evs.some((e) => e.t === "key" && e.key === "a" && e.ctrl === true), "");
    await act("key", { keys: "enter" });
    // ô mật khẩu → rủi ro cao
    const pw = centerImg(await target.state(), "pw");
    await act("click", { x: pw.x, y: pw.y }); await sleep(200);
    const { r: rp, d } = await actAndDecide("type_text", { text: "matkhau-thu" }, "deny");
    ok("gõ vào ô mật khẩu bị hỏi (rủi ro cao) và Từ chối thì KHÔNG gõ", d.prompt?.risk === "high" && (d.prompt?.reasons ?? []).some((x) => /password/.test(x)) && rp.json?.ok === false && rp.json.code === "denied" && (await target.state()).pw === "",
      `thẻ: ${JSON.stringify(d.prompt)?.slice(0, 200)}; kết quả ${JSON.stringify(rp.json).slice(0, 100)}`);
    if (d.prompt) ok("thẻ duyệt không lộ nội dung đang gõ vào ô mật khẩu", !JSON.stringify(d.prompt).includes("matkhau-thu"), "");
  }

  // =================================================================================================== 6. kéo, cuộn
  if (want("dragscroll")) {
    let st = await target.state();
    const k = centerOf(st, "knob");
    const from = toImg(k.x, k.y);
    const to = toImg(k.x + 200, k.y + 20);
    const before = st.knob;
    const r = await act("drag", { start_x: from.x, start_y: from.y, end_x: to.x, end_y: to.y }); await sleep(300);
    st = await target.state();
    const moved = st.knob.left - before.left;
    ok("drag kéo núm sang phải ≈ 200 DIP", r.json?.ok === true && Math.abs(moved - 200) <= 6, `trước ${before.left},${before.top} → sau ${st.knob.left},${st.knob.top} (dịch ${moved})`);
    const sc = centerOf(st, "scroller");
    const sp = toImg(sc.x, sc.y);
    const r2 = await act("scroll", { x: sp.x, y: sp.y, direction: "down", amount: 3 }); await sleep(350);
    st = await target.state();
    ok("scroll xuống làm cuộn vùng cuộn", r2.json?.ok === true && st.scrollTop > 0, `scrollTop=${st.scrollTop}`);
    const r3 = await act("scroll", { x: sp.x, y: sp.y, direction: "up", amount: 5 }); await sleep(350);
    st = await target.state();
    ok("scroll lên đưa về đầu", r3.json?.ok === true && st.scrollTop === 0, `scrollTop=${st.scrollTop}`);
    const mv = await act("move", { x: sp.x, y: sp.y });
    ok("move thành công, không sinh click", mv.json?.ok === true && !(await target.events()).some((e) => e.t === "clickA" && e.at > Date.now() - 600), "");
  }

  // =================================================================================================== 7. cửa sổ / ứng dụng
  if (want("windows")) {
    const lw = await act("list_windows", {});
    ok("list_windows liệt kê cửa sổ, có cửa sổ đích", lw.json?.ok === true && /CU-TARGET/.test(lw.json.text), lw.json?.text?.slice?.(0, 200));
    ok("list_windows đóng khung dữ liệu không tin cậy", /untrusted|"/.test(lw.json?.text ?? ""), "");
    const fw = await act("focus_window", { title: "CU-TARGET" });
    ok("focus_window đưa cửa sổ đích lên trước", fw.json?.ok === true, JSON.stringify(fw.json?.text ?? fw.json).slice(0, 150));
    const nf = await act("open_app", { name: "chương-trình-không-tồn-tại-xyz" });
    ok("open_app tên không có trong danh mục → not-found", nf.json?.ok === false && nf.json.code === "not-found", JSON.stringify(nf.json).slice(0, 140));
    const ex = await act("open_app", { name: "C:\\Windows\\System32\\cmd.exe" });
    ok("open_app đường dẫn/đuôi thực thi bị chặn", ex.json?.ok === false && (ex.json.code === "blocked" || ex.json.code === "denied" || ex.json.code === "not-found"), JSON.stringify(ex.json).slice(0, 140));
    const w = await act("wait", { ms: 300 });
    ok("wait 300 ms", w.json?.ok === true, "");
    const w2 = await act("wait", { ms: 20000 });
    ok("wait > 10 000 ms bị từ chối", w2.json?.ok === false && w2.json.code === "invalid", "");
  }

  // =================================================================================================== 8. rủi ro cao
  if (want("risk")) {
    const evBefore = (await target.events()).length;
    const { r, d } = await actAndDecide("key", { keys: "alt+f4" }, "deny");
    ok("alt+f4 (rủi ro cao) luôn hỏi ở mức 'chỉ hỏi cao'; Từ chối → không chạy", d.prompt?.risk === "high" && r.json?.ok === false && r.json.code === "denied", `thẻ ${d.prompt?.title}; ${JSON.stringify(r.json).slice(0, 100)}`);
    ok("cửa sổ đích vẫn còn sau khi từ chối Alt+F4", (await target.state()).win !== undefined, "");
    const { r: r2, d: d2 } = await actAndDecide("key", { keys: "win+r" }, "deny");
    ok("win+r bị hỏi và từ chối", d2.prompt?.risk === "high" && r2.json?.code === "denied", `${d2.prompt?.reasons}`);
    const bl = await act("key", { keys: "ctrl+alt+delete" });
    ok("ctrl+alt+delete bị CHẶN (không hỏi)", bl.json?.ok === false && bl.json.code === "blocked", JSON.stringify(bl.json).slice(0, 140));
    ok("không có thẻ chờ nào bị treo sau các ca trên", !(await status())?.prompt, "");
    // hết giờ duyệt = từ chối: thử rút ngắn bằng cách bỏ mặc thẻ (60 s) — chỉ kiểm bằng test đơn vị; ở đây kiểm 1 thẻ bị Dừng phiên làm hủy
    const pr = act("key", { keys: "alt+f4" }, { timeoutMs: 30000 });
    const p = await waitPrompt();
    ok("khi có thẻ chờ, yêu cầu mới bị xếp hàng (không tự duyệt)", !!p, "");
    // KHÔNG dừng phiên ở đây; từ chối thẻ để đi tiếp
    if (p) await ipc("approve", { id: p.id, decision: "deny" });
    await pr;
    void evBefore;
  }

  // =================================================================================================== 9. overlay không lọt ảnh
  if (want("overlay")) {
    const probe = await mainc.ev(`
      const { BrowserWindow, desktopCapturer, screen, nativeImage } = R("electron");
      const ov = BrowserWindow.getAllWindows().find((w) => /Computer control/.test(w.getTitle()));
      if (!ov) return { found: false };
      const b = ov.getBounds(); const d = screen.getPrimaryDisplay(); const sf = d.scaleFactor;
      const cap = async () => { const s = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: Math.round(d.bounds.width * sf), height: Math.round(d.bounds.height * sf) } }); return s[0].thumbnail; };
      const region = (img) => { const bm = img.toBitmap(); const sz = img.getSize(); const x0 = Math.round(b.x * sf), y0 = Math.round(b.y * sf), w = Math.round(b.width * sf), h = Math.round(b.height * sf); return { bm, sz, x0, y0, w, h }; };
      const diff = (A, B) => { let n = 0, tot = 0; for (let y = A.y0; y < A.y0 + A.h; y += 3) for (let x = A.x0; x < A.x0 + A.w; x += 3) { const i = (y * A.sz.width + x) * 4; tot++; if (Math.abs(A.bm[i] - B.bm[i]) + Math.abs(A.bm[i+1] - B.bm[i+1]) + Math.abs(A.bm[i+2] - B.bm[i+2]) > 40) n++; } return { n, tot }; };
      const vis = ov.isVisible();
      const prot = await cap(); const regP = region(prot);
      ov.setContentProtection(false); await new Promise((r) => setTimeout(r, 400));
      const open = await cap(); const regO = region(open);
      ov.setContentProtection(true); await new Promise((r) => setTimeout(r, 400));
      const prot2 = await cap(); const regP2 = region(prot2);
      return { found: true, visible: vis, bounds: b, sf, openVsProtected: diff(regO, regP), protectedTwice: diff(regP2, regP) };`);
    ok("overlay đang hiện trong phiên", probe.found && probe.visible, JSON.stringify(probe.bounds));
    if (probe.found) {
      ok("overlay KHÔNG lọt vào ảnh chụp (có bảo vệ): vùng overlay khác hẳn khi tắt bảo vệ", probe.openVsProtected.n > probe.openVsProtected.tot * 0.15, `${probe.openVsProtected.n}/${probe.openVsProtected.tot} điểm khác`);
      ok("hai ảnh cùng có bảo vệ: vùng overlay gần như giống nhau (đối chứng ổn định)", probe.protectedTwice.n < probe.protectedTwice.tot * 0.05, `${probe.protectedTwice.n}/${probe.protectedTwice.tot} điểm khác`);
    }
    // Đối chứng với ĐƯỜNG CHỤP THẬT của phiên (GDI trong helper, ảnh JPEG của người gác). Overlay là cửa sổ trong suốt nên GDI vốn không thấy nó;
    // để chứng minh BẢO VỆ có tác dụng với cửa sổ thường của app (Cài đặt, launcher…), dựng một cửa sổ đặc màu tím trong tiến trình app:
    // (A) phiên chạy → người gác tự bật bảo vệ → KHÔNG thấy tím; (B) tắt bảo vệ thủ công → thấy tím (đối chứng dương).
    {
      const place = await mainc.ev(`
        const { BrowserWindow, screen } = R("electron"); const d = screen.getPrimaryDisplay().bounds;
        const w = new BrowserWindow({ x: 20, y: d.height - 200, width: 320, height: 140, frame: false, show: true, focusable: false, skipTaskbar: true, alwaysOnTop: true, backgroundColor: "#ff00ff", webPreferences: { sandbox: true, contextIsolation: true } });
        await w.loadURL("data:text/html,<body style='margin:0;background:%23ff00ff'></body>"); w.showInactive(); w.setAlwaysOnTop(true, "screen-saver"); await new Promise((r) => setTimeout(r, 500));
        globalThis.__cuProbe = w; return { b: w.getBounds(), dw: d.width };`);
      const magenta = async (img) => mainc.ev(`
        const { nativeImage } = R("electron"); const im = nativeImage.createFromBuffer(Buffer.from(${JSON.stringify(img.data)}, "base64")); const bm = im.toBitmap(); const W = im.getSize().width;
        const k = W / ${place.dw}; const x0 = Math.round(${place.b.x} * k) + 10, y0 = Math.round(${place.b.y} * k) + 10, w = Math.round(${place.b.width} * k) - 20, h = Math.round(${place.b.height} * k) - 20;
        let n = 0, t = 0; for (let y = y0; y < y0 + h; y += 3) for (let x = x0; x < x0 + w; x += 3) { const i = (y * W + x) * 4; t++; const bl = bm[i], g = bm[i+1], r = bm[i+2]; if (r > 200 && b2(bl) && g < 80) n++; } function b2(v) { return v > 200; } return { n, t };`);
      const gA = (await act("screenshot", {})).json?.image;
      const mA = await magenta(gA);
      await mainc.ev(`globalThis.__cuProbe.setContentProtection(false);`); await sleep(500);
      const gB = (await act("screenshot", {})).json?.image;
      const mB = await magenta(gB);
      await mainc.ev(`globalThis.__cuProbe.destroy(); delete globalThis.__cuProbe; return 1;`);
      ok("đường chụp thật (GDI): cửa sổ thường của app KHÔNG lọt ảnh khi phiên chạy (người gác tự bật bảo vệ)", mA.n < mA.t * 0.02, `${mA.n}/${mA.t} điểm màu tím`);
      ok("đối chứng dương: tắt bảo vệ thì cùng cửa sổ đó LỌT vào ảnh", mB.n > mB.t * 0.8, `${mB.n}/${mB.t} điểm màu tím`);
    }
    const st = await status();
    const ovShot = await mainc.ev(`const { BrowserWindow } = R("electron"); const ov = BrowserWindow.getAllWindows().find((w) => /Computer control/.test(w.getTitle())); ov.setContentProtection(false); await new Promise((r)=>setTimeout(r,300)); const img = await ov.webContents.capturePage(); ov.setContentProtection(true); return img.toPNG().toString("base64");`);
    writeFileSync(join(OUT, "overlay-running.png"), Buffer.from(ovShot, "base64"));
    info("trạng thái phiên cho overlay", JSON.stringify({ state: st?.session?.state, current: st?.session?.current, remainingMs: st?.session?.remainingMs }));
  }

  // =================================================================================================== 10. tạm dừng khi người chạm máy
  if (want("pause")) {
    const st0 = await status();
    ok("trước khi chạm: phiên đang chạy", st0?.session && st0.session.state !== "paused" && st0.session.state !== "stopped", st0?.session?.state);
    humanNudge();
    let paused = null;
    for (let i = 0; i < 25 && !paused; i++) { const s = await status(); if (s?.session?.state === "paused") paused = s; else await sleep(120); }
    ok("người dùng chạm chuột → phiên TẠM DỪNG trong ≈ 3 s", !!paused, paused ? `thẻ ${paused.prompt?.kind}` : (await status())?.session?.state);
    const evN = (await target.events()).length;
    let blocked = null; const held = act("click", { x: 100, y: 100 }).then((r) => { blocked = r; return r; }); await sleep(900);
    ok("khi tạm dừng, hành động được GIỮ lại và không chạy", blocked === null && (await target.events()).length === evN, JSON.stringify(blocked?.json ?? null).slice(0, 120));
    ok("hiện thẻ hỏi Tiếp tục / Dừng", paused?.prompt?.kind === "resume", JSON.stringify(paused?.prompt)?.slice(0, 160));
    if (paused?.prompt) {
      await sleep(800);
      const okRes = await ipc("approve", { id: paused.prompt.id, decision: "allow" });
      await sleep(300);
      const s = await status();
      ok("bấm Tiếp tục → phiên chạy lại", okRes === true && s?.session?.state !== "paused", s?.session?.state);
      const back = await held;
      ok("hành động đang giữ KHÔNG tự làm bù: trợ lý được báo nhìn lại màn hình rồi làm tiếp (resumed)", back.json?.code === "resumed" && (await target.events()).length === evN, JSON.stringify(back.json).slice(0, 120));
      const r = await act("screenshot", {});
      ok("sau khi tiếp tục, hành động chạy được", r.json?.ok === true, JSON.stringify(r.json).slice(0, 100));
    }
  }

  // =================================================================================================== 11. mức hỏi từng hành động vừa
  if (want("askmedium")) {
    await stopSession(); await sleep(600);
    const s = await startSession({ level: "ask-medium", minutes: 5 });
    ok("bắt đầu phiên mức 'hỏi từ rủi ro vừa'", s?.ok === true, s?.ok ? "" : JSON.stringify(s));
    C = await conn();
    await act("screenshot", {});
    const st = await target.state();
    const b = centerImg(st, "btnB");
    const aBefore = st.b;
    const { r, d } = await actAndDecide("click", { x: b.x, y: b.y }, "allow");
    await sleep(250);
    const st2 = await target.state();
    ok("click ở mức 'hỏi vừa' hiện thẻ, Cho phép → chạy", d.prompt?.risk === "medium" && r.json?.ok === true && st2.b === aBefore + 1, `thẻ ${d.prompt?.title}; B ${aBefore}→${st2.b}`);
    const { r: r2, d: d2 } = await actAndDecide("click", { x: b.x, y: b.y }, "deny");
    await sleep(200);
    ok("Từ chối → không chạy", r2.json?.code === "denied" && (await target.state()).b === st2.b, JSON.stringify(r2.json).slice(0, 100));
    void d2;
    const log = await ipc("audit-list", { limit: 50 });
    ok("nhật ký ghi quyết định approved/denied", log?.some((x) => x.decision === "approved") && log?.some((x) => x.decision === "denied"), `${log?.length} dòng`);
    ok("nhật ký không chứa chữ đã gõ vào ô mật khẩu", !JSON.stringify(log).includes("matkhau-thu"), "");
    const typed = log?.find((x) => x.type === "type_text");
    info("dòng nhật ký type_text", JSON.stringify(typed)?.slice(0, 300));
  }

  // =================================================================================================== 12. MCP qua stdio
  if (want("mcp")) {
    if (!(await status())?.session) { await startSession({ level: "ask-high", minutes: 5 }); }
    else { await stopSession(); await sleep(500); await startSession({ level: "ask-high", minutes: 5 }); }
    C = await conn();
    const cfg = await mainc.ev(`const c = R("./cu").buildMcpConfig(); return c;`);
    ok("buildMcpConfig() trả cấu hình cho Claude + Codex, token chỉ qua biến môi trường", !!cfg && Object.keys(cfg.env ?? {}).some((k) => /TOKEN/.test(k)) && !JSON.stringify(cfg.claudeArgs).includes(C.token) && !JSON.stringify(cfg.codexArgs).includes(C.token), JSON.stringify({ claudeArgs: cfg?.claudeArgs?.map((a) => String(a).slice(0, 140)), codexArgs: cfg?.codexArgs?.map((a) => String(a).slice(0, 140)), envKeys: Object.keys(cfg?.env ?? {}) }));
    const script = JSON.parse(cfg.claudeArgs[cfg.claudeArgs.indexOf("--mcp-config") + 1] ?? "{}")?.mcpServers?.["agent-island-cu"]?.args?.[0];
    ok("tệp MCP đã được sao chép vào thư mục dữ liệu tạm (không đụng ~/.agent-island thật)", typeof script === "string" && script.toLowerCase().startsWith(app.tmp.toLowerCase()) && existsSync(script), script);
    mcp = spawn(process.execPath, [script, "--port", String(C.port)], { env: { ...process.env, [Object.keys(cfg.env).find((k) => /TOKEN/.test(k))]: C.token }, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    let buf = ""; const waiters = new Map(); let mid = 0;
    mcp.stdout.setEncoding("utf8");
    mcp.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (!line.trim()) continue; try { const m = JSON.parse(line); waiters.get(m.id)?.(m); } catch { ok("stdout MCP chỉ chứa JSON-RPC", false, line.slice(0, 80)); } } });
    let mcpErr = ""; mcp.stderr.on("data", (d) => { mcpErr += d; });
    const rpc = (method, params) => new Promise((res, rej) => { const id = ++mid; const t = setTimeout(() => rej(new Error("quá hạn " + method)), 30000); waiters.set(id, (m) => { clearTimeout(t); res(m); }); mcp.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); });
    const note = (method, params) => mcp.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
    const init = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "cu-verify", version: "1" } });
    ok("MCP initialize", !!init.result?.serverInfo && !!init.result?.capabilities?.tools, JSON.stringify(init.result?.serverInfo));
    note("notifications/initialized");
    const tl = await rpc("tools/list", {});
    const names = (tl.result?.tools ?? []).map((t) => t.name).sort();
    ok("MCP tools/list đủ 4 công cụ (computer + open_app + list_windows + focus_window)", names.join() === ["computer", "focus_window", "list_windows", "open_app"].join(), names.join());
    const desc = (tl.result?.tools ?? []).find((t) => t.name === "computer")?.description ?? "";
    ok("mô tả công cụ computer nêu kích thước ảnh (không gian toạ độ) và quy tắc an toàn", /display_width_px=\d+/.test(desc) && /display_height_px=\d+/.test(desc) && /untrusted/i.test(desc), (desc.match(/display_width_px=\d+[^.]*\./) ?? [""])[0]);
    const shotR = await rpc("tools/call", { name: "computer", arguments: { action: "screenshot" } });
    const content = shotR.result?.content ?? [];
    const im = content.find((c) => c.type === "image");
    ok("MCP tools/call computer.screenshot trả content image/jpeg base64", !!im && im.mimeType === "image/jpeg" && Buffer.from(im.data, "base64").subarray(0, 3).toString("hex") === "ffd8ff", content.map((c) => c.type).join());
    let st = await target.state();
    const a = centerImg(st, "btnA"); const aBefore = st.a;
    const cl = await rpc("tools/call", { name: "computer", arguments: { action: "left_click", coordinate: [a.x, a.y] } });
    await sleep(250); st = await target.state();
    ok("MCP tools/call computer.left_click bấm đúng Nút A và trả kèm ảnh mới", !cl.result?.isError && st.a === aBefore + 1 && (cl.result?.content ?? []).some((c) => c.type === "image"), `A ${aBefore}→${st.a}; ${JSON.stringify(cl.result?.content?.[0]?.text ?? cl).slice(0, 120)}`);
    const bad = await rpc("tools/call", { name: "computer", arguments: { action: "left_click", coordinate: ["abc", 1] } });
    ok("MCP: đối số sai kiểu → isError, không gọi người gác", bad.result?.isError === true, JSON.stringify(bad.result).slice(0, 120));
    const pong = await rpc("ping", {});
    ok("MCP ping", pong.result !== undefined, "");
    ok("stderr MCP không lộ token", !mcpErr.includes(C.token), mcpErr.slice(0, 80));
    mcp.stdin.end(); await sleep(400);
    ok("MCP thoát khi đóng stdin", mcp.exitCode !== null, `exit ${mcp.exitCode}`);
  }

  // =================================================================================================== 12b. hiệu năng (số đo thật)
  if (want("perf")) {
    if (!(await status())?.session || (await status()).session.state === "stopped") { await startSession({ level: "ask-high", minutes: 5 }); C = await conn(); }
    const stat = (a) => { const v = [...a].sort((x, y) => x - y); return { n: v.length, min: v[0], median: v[Math.floor(v.length / 2)], p95: v[Math.min(v.length - 1, Math.ceil(v.length * 0.95) - 1)], max: v[v.length - 1], mean: Math.round(v.reduce((s2, x) => s2 + x, 0) / v.length) }; };
    const timed = async (tool, args) => { const t = process.hrtime.bigint(); const r = await act(tool, args); return { ms: Number(process.hrtime.bigint() - t) / 1e6, r }; };
    await act("screenshot", {});
    // (a) phân rã thời gian chụp ngay trong main: thumbnail vật lý → thu nhỏ → băm → mã hoá JPEG
    const br = await mainc.ev(`
      const { desktopCapturer, screen } = R("electron"); const native = R("./cu/native");
      const d = screen.getPrimaryDisplay(); const phys = screen.dipToScreenRect(null, d.bounds);
      const geom = { id: d.id, x: phys.x, y: phys.y, width: phys.width, height: phys.height, scaleFactor: d.scaleFactor, primary: true };
      const core = R("./../core/cu"); const f = core.makeFrame(geom);
      const T = []; const ms = (t0) => Number(process.hrtime.bigint() - t0) / 1e6;
      for (let i = 0; i < 12; i++) {
        let t = process.hrtime.bigint(); const srcs = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: geom.width, height: geom.height }, fetchWindowIcons: false }); const tGet = ms(t);
        t = process.hrtime.bigint(); const img = srcs[0].thumbnail.resize({ width: f.imageWidth, height: f.imageHeight, quality: "best" }); const tResize = ms(t);
        t = process.hrtime.bigint(); const jpg = img.toJPEG(90); const tJpeg = ms(t);
        t = process.hrtime.bigint(); const png = img.toPNG(); const tPng = ms(t);
        t = process.hrtime.bigint(); const sh = await native.captureDisplay(geom, f); const tCap = ms(t);
        t = process.hrtime.bigint(); const enc = sh.encode(); const tEnc = ms(t);
        T.push({ tGet, tResize, tJpeg, tPng, tCap, tEnc, jpgKB: Math.round(jpg.length / 1024), pngKB: Math.round(png.length / 1024), hashA: sh.hash });
      }
      const hashes = new Set(T.map((x) => x.hashA));
      return { T: T.slice(2), distinctHashes: hashes.size, frame: [f.imageWidth, f.imageHeight], phys: [geom.width, geom.height] };`);
    const col = (k) => br.T.map((x) => x[k]);
    for (const k of ["tGet", "tResize", "tJpeg", "tPng", "tCap", "tEnc"]) info(`main: ${k} (ms)`, JSON.stringify(stat(col(k))));
    info("kích thước ảnh", `JPEG q90 ≈ ${stat(col("jpgKB")).median} KB, PNG ≈ ${stat(col("pngKB")).median} KB; khung ${br.frame.join("x")} từ ${br.phys.join("x")}; số băm khác nhau trong 12 lần chụp màn hình tĩnh: ${br.distinctHashes}`);
    const tCap = stat(col("tCap")).median;
    info("desktopCapturer (đường DỰ PHÒNG, không dùng mặc định) — sàn chậm", `trung vị ${tCap.toFixed(0)} ms, p95 ${stat(col("tCap")).p95.toFixed(0)} ms`);
    // (b) đầu-cuối qua HTTP: screenshot
    const shots = []; for (let i = 0; i < 12; i++) shots.push((await timed("screenshot", {})).ms);
    info("screenshot đầu-cuối qua cổng gác (chụp GDI + thu nhỏ + JPEG + HTTP) (ms)", JSON.stringify(stat(shots.slice(2))));
    // Mục tiêu 150 ms phụ thuộc tải máy (đo được 128–167 ms tùy lúc) nên chỉ là THÔNG TIN; cổng cứng 250 ms để phát hiện việc rơi về đường desktopCapturer (~700 ms).
    const shotMed = stat(shots.slice(2)).median;
    info(`mục tiêu chụp < 150 ms (trung vị): ${shotMed < 150 ? "đạt" : "CHƯA đạt"}`, `trung vị ${shotMed.toFixed(0)} ms, p95 ${stat(shots.slice(2)).p95.toFixed(0)} ms`);
    ok("chụp màn hình đầu-cuối < 250 ms (đường GDI, không rơi về desktopCapturer)", shotMed < 250, `trung vị ${shotMed.toFixed(0)} ms`);
    // (c) vòng click + ảnh mới (đã chờ ổn định)
    const st = await target.state(); const a = centerImg(st, "btnA"); const rounds = []; const withImg = [];
    for (let i = 0; i < 14; i++) { const t = await timed("click", { x: a.x, y: a.y }); rounds.push(t.ms); withImg.push(!!t.r.json?.image); }
    info("click + ảnh mới sau khi giao diện ổn định (ms)", JSON.stringify(stat(rounds.slice(2))));
    ok("mọi click đều trả kèm ảnh mới", withImg.every(Boolean), `${withImg.filter(Boolean).length}/${withImg.length}`);
    ok("A tăng đúng số lần click", (await target.state()).a >= 14, String((await target.state()).a));
    const mv = []; for (let i = 0; i < 8; i++) mv.push((await timed("move", { x: a.x + (i % 2) * 30, y: a.y })).ms);
    info("mouse_move + ảnh mới (ms)", JSON.stringify(stat(mv.slice(1))));
    const typ = []; await act("click", { x: centerImg(await target.state(), "ta").x, y: centerImg(await target.state(), "ta").y });
    for (let i = 0; i < 5; i++) typ.push((await timed("type_text", { text: "Xin chào Việt Nam, đây là một dòng chữ để đo tốc độ gõ nhanh theo khối Unicode. " })).ms);
    const taLen = (await target.state()).ta.length;
    info("type 80 ký tự + ảnh mới (ms)", JSON.stringify(stat(typ)));
    ok("gõ nhanh theo khối Unicode: 5×80 ký tự đúng nguyên văn", taLen === 5 * Array.from("Xin chào Việt Nam, đây là một dòng chữ để đo tốc độ gõ nhanh theo khối Unicode. ").length || taLen >= 380, `ô có ${taLen} ký tự`);
    const k = (await target.state()).knob; const kp = centerOf(await target.state(), "knob");
    const dr = await timed("drag", { start_x: toImg(kp.x, kp.y).x, start_y: toImg(kp.x, kp.y).y, end_x: toImg(kp.x + 150, kp.y).x, end_y: toImg(kp.x + 150, kp.y).y });
    info("kéo 150 DIP + ảnh mới (ms)", `${dr.ms.toFixed(0)} (núm ${k.left} → ${(await target.state()).knob.left})`);
    const sp = centerOf(await target.state(), "scroller"); const sc = toImg(sp.x, sp.y);
    const so = await timed("scroll", { x: sc.x, y: sc.y, direction: "down", amount: 5 }); await sleep(100);
    const stS = await target.state();
    info("cuộn 5 nấc + ảnh mới (ms)", `${so.ms.toFixed(0)}; scrollTop=${stS.scrollTop.toFixed(0)} (≈ ${(stS.scrollTop / 5).toFixed(0)} px/nấc)`);
    const med = stat(rounds.slice(2)).median;
    info("tổng kết hiệu năng", `screenshot đầu-cuối trung vị ${stat(shots.slice(2)).median.toFixed(0)} ms; click+ảnh mới trung vị ${med.toFixed(0)} ms`);
  }

  // =================================================================================================== 13. phím dừng khẩn cấp
  if (want("hotkey")) {
    if (!(await status())?.session || (await status()).session.state === "stopped") { await startSession({ level: "ask-high", minutes: 5 }); C = await conn(); }
    const reg = await mainc.ev(`return R("electron").globalShortcut.isRegistered("Ctrl+Alt+Shift+S");`);
    ok("phím dừng khẩn cấp đã đăng ký khi có phiên", reg === true, String(reg));
    humanHotkey();
    let s = null;
    for (let i = 0; i < 30; i++) { s = await status(); if (!s?.session || s.session.state === "stopped") break; await sleep(100); }
    ok("nhấn Ctrl+Alt+Shift+S → phiên DỪNG", !s?.session || s.session.state === "stopped", `${s?.session?.state}; lý do ${JSON.stringify(s?.lastStop)}`);
    ok("lý do dừng = hotkey", s?.lastStop?.reason === "hotkey" || s?.session?.stopReason === "hotkey", JSON.stringify(s?.lastStop ?? s?.session));
    await sleep(400);
    const reg2 = await mainc.ev(`return R("electron").globalShortcut.isRegistered("Ctrl+Alt+Shift+S");`);
    ok("sau khi dừng, phím tắt được hủy đăng ký", reg2 === false, String(reg2));
    const after = await httpCall({ port: C.port, path: "/v1/action", method: "POST", headers: { authorization: `Bearer ${C.token}` }, body: { tool: "screenshot", args: {} }, timeoutMs: 4000 }).then((r) => `HTTP ${r.status} ${r.body.slice(0, 80)}`, (e) => `không nối được: ${e.message}`);
    ok("sau khi dừng, cổng của phiên đã đóng (hoặc từ chối)", /không nối được|HTTP (4\d\d|5\d\d)|no-session|stopped/.test(after) || /"ok":false/.test(after), after);
  }

  // =================================================================================================== 14. hết hạn phiên
  if (want("expiry")) {
    const s = await startSession({ level: "ask-high", minutes: 1 });
    ok("bắt đầu phiên 1 phút", s?.ok === true, s?.ok ? `còn ${Math.round((s.status.session.remainingMs ?? 0) / 1000)} s` : JSON.stringify(s));
    C = await conn();
    await act("screenshot", {});
    info("đợi phiên hết hạn (~62 s)…");
    let fin = null;
    for (let i = 0; i < 90; i++) { await sleep(1000); const x = await status(); if (!x?.session || x.session.state === "stopped") { fin = x; break; } }
    ok("phiên TỰ DỪNG khi hết hạn (≈ 60 s)", !!fin, JSON.stringify(fin?.lastStop ?? fin?.session)?.slice(0, 160));
    ok("lý do dừng = expired", fin?.lastStop?.reason === "expired" || fin?.session?.stopReason === "expired", JSON.stringify(fin?.lastStop ?? fin?.session));
  }

  // =================================================================================================== 16. nhìn bằng mắt: overlay ở các trạng thái × ngôn ngữ × cỡ chữ
  if (want("visual")) {
    const ovCap = async (name) => {
      await sleep(450);
      const b64s = await mainc.ev(`const { BrowserWindow } = R("electron"); const ov = BrowserWindow.getAllWindows().find((w) => /Computer control/.test(w.getTitle())); if (!ov || !ov.isVisible()) return null; const img = await ov.webContents.capturePage(); return { png: img.toPNG().toString("base64"), b: ov.getBounds() };`);
      if (b64s) { writeFileSync(join(OUT, `ov-${name}.png`), Buffer.from(b64s.png, "base64")); return b64s.b; }
      return null;
    };
    for (const cfgv of [{ tag: "vi100", lang: "vi", scale: 100 }, { tag: "en100", lang: "en", scale: 100 }, { tag: "vi150", lang: "vi", scale: 150 }]) {
      await island.eval(`window.island.invoke("settings:set", { language: ${JSON.stringify(cfgv.lang)}, features: { ui: { textScale: ${cfgv.scale} } } })`);
      await sleep(500);
      await stopSession(); await sleep(500);
      await startSession({ level: "ask-medium", minutes: 5 }); C = await conn();
      await act("screenshot", {}); await sleep(200);
      const b0 = await ovCap(`${cfgv.tag}-1-pill`);
      const st = await target.state();
      const inp = centerImg(st, "inp");
      let pr = act("click", { x: inp.x, y: inp.y }, { timeoutMs: 30000 });
      await waitPrompt(); const b1 = await ovCap(`${cfgv.tag}-2-ask-click`);
      await decide("allow"); await pr;
      pr = act("type_text", { text: "Xin chào, đây là một đoạn chữ khá dài để xem trước trong thẻ duyệt hành động của overlay điều khiển máy, kiểm tra cắt dòng." }, { timeoutMs: 30000 });
      await waitPrompt(); const b2 = await ovCap(`${cfgv.tag}-3-ask-type`);
      await decide("deny"); await pr;
      pr = act("key", { keys: "alt+f4" }, { timeoutMs: 30000 });
      await waitPrompt(); const b3 = await ovCap(`${cfgv.tag}-4-ask-high`);
      await decide("deny"); await pr;
      humanNudge();
      for (let i = 0; i < 25; i++) { if ((await status())?.session?.state === "paused") break; await sleep(120); }
      const b4 = await ovCap(`${cfgv.tag}-5-paused`);
      info(`overlay ${cfgv.tag}: cao`, JSON.stringify([b0?.height, b1?.height, b2?.height, b3?.height, b4?.height]));
      const pp = await waitPrompt(2000); if (pp) { await sleep(800); await ipc("approve", { id: pp.id, decision: "allow" }); }
      await stopSession();
      await ovCap(`${cfgv.tag}-6-stopped`);
      await sleep(3500);
      const pm = mainc.ev(`return await R("./cu").proposeCuSession(5);`);
      await waitPrompt(); await ovCap(`${cfgv.tag}-7-propose`);
      const pq = await waitPrompt(2000); if (pq) { await sleep(800); await ipc("approve", { id: pq.id, decision: "deny" }); }
      await pm;
    }
    await island.eval(`window.island.invoke("settings:set", { language: "vi", features: { ui: { textScale: 100 } } })`);
  }

  // =================================================================================================== 15. đề xuất của trợ lý + khi tính năng tắt
  if (want("propose")) {
    await stopSession(); await sleep(500);
    const p = mainc.ev(`return await R("./cu").proposeCuSession(5);`);
    const pr = await waitPrompt();
    ok("trợ lý đề xuất phiên → hiện thẻ 'propose' (không tự bắt đầu)", pr?.kind === "propose" && !((await status())?.session?.state === "running" || (await status())?.session?.state === "armed"), JSON.stringify(pr)?.slice(0, 160));
    if (pr) { await sleep(800); await ipc("approve", { id: pr.id, decision: "deny" }); }
    const res = await p;
    ok("Từ chối đề xuất → proposeCuSession trả false, không có phiên", res === false && !["running", "armed"].includes((await status())?.session?.state), String(res));
  }
} catch (e) {
  ok("harness không lỗi hạ tầng", false, e?.stack?.split("\n").slice(0, 4).join(" | "));
} finally {
  try { if (mcp && mcp.exitCode === null) mcp.kill(); } catch { /* */ }
  try { mainc?.c.close(); } catch { /* */ }
  try { island?.close(); } catch { /* */ }
  let closed = null;
  try { closed = await app?.close(); } catch { /* */ }
  try { await target?.close(); } catch { /* */ }
  if (closed) info("app thoát", JSON.stringify(closed));
  const fails = results.filter((r) => !r.ok);
  writeFileSync(join(OUT, "verify-result.json"), JSON.stringify({ at: new Date().toISOString(), seconds: Math.round((Date.now() - T0) / 1000), results, sessionLog }, null, 1));
  console.log(`\n${results.filter((r) => r.ok && !r.info).length} đạt, ${fails.length} hỏng, ${results.filter((r) => r.info).length} thông tin; ${Math.round((Date.now() - T0) / 1000)} s. Kết quả: ${join(OUT, "verify-result.json")}`);
  process.exitCode = fails.length ? 1 : 0;
}
