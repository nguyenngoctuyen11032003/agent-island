// KIỂM THẬT đường điều khiển máy trên cửa sổ Win32 thường (không phải Chromium): helper PowerShell thật + executor + người gác đã build, đích là một cửa sổ WinForms do script tự mở.
// Phủ phần tasks.mjs không chạm tới: bộ gõ tiếng Việt đang bật, cửa sổ thu nhỏ/treo, xem trước khi gửi qua UIA của Win32, Esc hai lần bằng phím thật, helper bị giết khi đang giữ phím.
// Chạy: `npm run build` rồi `node scripts/cu/native.mjs`. LÁI CHUỘT/PHÍM THẬT, chỉ trong cửa sổ của mình; người dùng đang chạm máy thì đợi. Không mở app, không đụng clipboard hay dữ liệu nào.
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url)), rq = createRequire(import.meta.url), D = (m) => rq(resolve(HERE, "../../dist/main", m));
const { CU_HELPER_SCRIPT } = D("main/cu/helper-script.js"), { openHelper } = D("main/cu/helper.js"), { createExecutor } = D("main/cu/executor.js"), { createGuard } = D("main/cu/guard.js"), { makeFastCapture } = D("main/cu/fastcap.js"), core = D("core/cu/index.js");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = mkdtempSync(join(tmpdir(), "cu-native-")), helperFile = join(tmp, "helper.ps1"); writeFileSync(helperFile, "\ufeff" + CU_HELPER_SCRIPT);
const ps = (file, ...a) => spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-STA", "-File", file, ...a], { windowsHide: true });
const lines = (p, cb) => { let b = ""; p.stdout.setEncoding("utf8"); p.stdout.on("data", (c) => { b += c; let i; while ((i = b.indexOf("\n")) >= 0) { const l = b.slice(0, i).trim(); b = b.slice(i + 1); if (l) cb(l); } }); };
const children = [];
async function helper() {
  const p = ps(helperFile); children.push(p); const ls = []; lines(p, (l) => { for (const f of ls) f(l); }); p.stdin.on("error", () => {});
  const h = await openHelper({ transport: { write: (l) => p.stdin.write(l), onLine: (f) => ls.push(f), onExit: (f) => p.on("exit", f), kill: () => p.stdin.end() }, readyTimeoutMs: 40000 });
  const init = await h.call("init", [process.pid], 20000); await h.call("warm", [], 30000); return { h: gated(h), p, init };
}
// CHỐT AN TOÀN: chuột/phím thật chỉ được đi vào cửa sổ do script này mở. Cửa sổ trước nhất (và cửa sổ dưới điểm nhấp) không phải của mình → không gửi gì và hủy cả lượt chạy.
const POINTER = new Set(["move", "click", "mbtn", "drag", "pdown", "wheel"]), INJECT = new Set([...POINTER, "hold", "kdown", "text", "keys", "uiact"]); let strayed = null;
const mine = (r) => r.ok && String(r.title).startsWith(TITLE);
const gated = (h) => Object.create(h, { call: { value: async (cmd, a = [], ms) => {
  if (INJECT.has(cmd)) {
    if (!strayed) { const fg = await h.call("fg", [], 3000); if (!mine(fg)) strayed = `${cmd}: cửa sổ trước nhất là của ${fg.exe || "?"}`; }
    if (!strayed && POINTER.has(cmd)) { const u = await h.call("at", [a[0], a[1]], 5000); if (!mine(u)) strayed = `${cmd}: dưới con trỏ là cửa sổ của ${u.exe || "?"}`; }
    if (strayed) throw new Error("CHẶN " + strayed);
  }
  return h.call(cmd, a, ms);
} } });
let failed = 0; const ok = (name, pass, note = "") => { if (!pass) failed++; console.log(`${pass ? "OK  " : "FAIL"} ${name}${note ? ` (${note})` : ""}`); };

const TITLE = `CU-NATIVE-${process.pid}`;
const t = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-STA", "-File", join(HERE, "target", "native.ps1"), TITLE], { windowsHide: true }); children.push(t);
let err = ""; t.stderr.on("data", (d) => { err += d; });
const waits = []; lines(t, (l) => waits.shift()?.(l)); const next = () => new Promise((r) => waits.push(r));
const tell = async (c) => { const w = next(); t.stdin.write(c + "\n"); const l = await w; return l === "ready" ? l : JSON.parse(l); };
try {
  await Promise.race([next(), sleep(20000).then(() => { throw new Error("cửa sổ đích không mở: " + err.slice(0, 400)); })]);
  let { h, p, init } = await helper();
  const disp = { id: 1, x: init.vx, y: init.vy, width: init.vw, height: init.vh, scaleFactor: 1, primary: true };
  const cap = makeFastCapture({ helper: h, fallback: {}, quality: 90 });
  const ex = createExecutor({ helper: h, displays: () => [disp], capture: cap.capture, captureRegion: cap.captureRegion, findApp: () => null, openShortcut: async () => "", spawnBuiltin() {}, sleep, now: Date.now, alive: () => true });
  const f = core.makeFrame(disp), img = ([x, y]) => { const q = core.screenToImage(f, x, y); return [q.x, q.y]; };
  const cards = []; let verdict = "allow"; const sess = () => new core.CuSession({ id: "native", level: "ask-high", now: Date.now(), durationMs: 600000 }); let s = sess();
  const g = createGuard({ session: () => s, executor: ex, limiter: new core.RateLimiter({ maxPerMin: 120, minGapMs: 0 }), approve: async (q) => { cards.push(q); return verdict; }, audit() {}, now: Date.now, sleep, lang: () => "vi", current() {}, userInput() { s.pause("user-input", Date.now()); }, stop: (r) => s.stop(r), accepted() {} });
  let ms = 0;
  // Người dùng chạm máy → người gác tạm dừng; ở đây đợi họ rảnh tay rồi chạy lại bước đó.
  const act = async (tool, args) => { for (let i = 0; ; i++) { const t0 = Date.now(), r = await g.handle(tool, args); ms = Date.now() - t0; if (strayed) throw new Error("CHẶN " + strayed); if (r.ok || r.code !== "paused" || i >= 20) return r; await sleep(3000); s = sess(); await tell("reset"); await h.call("mark"); } };
  const pc = (action, o = {}) => act("computer", { action, ...o });
  const front = async () => { await tell("reset"); const r = await act("focus_window", { title: TITLE }); if (!r.ok) throw new Error("không đưa được cửa sổ đích lên trước: " + r.message); cards.length = 0; };
  const st0 = await tell("state"), P = Object.fromEntries(Object.entries(st0.at).map(([k, v]) => [k, img(v)]));
  const unikey = (() => { try { return /UniKey|EVKey|OpenKey/i.test(execFileSync("tasklist", ["/nh", "/fo", "csv"]).toString()); } catch { return false; } })();
  console.log(`màn hình ${disp.width}x${disp.height}, DPI cửa sổ ${st0.dpi}, helper ${init.dpi}, bộ gõ tiếng Việt đang chạy: ${unikey}`);

  await front(); await pc("left_click", { coordinate: P.box }); const clickMs = ms;
  const vi = "Chào Lan, họp lúc 3 giờ chiều nhé 😀 đường Nguyễn Huệ", raw = "aa ow dd tieengs Vieejt w[] ddaay";
  let r = await pc("type", { text: vi }); let st = await tell("state"); ok("gõ tiếng Việt có dấu và emoji nguyên vẹn", r.ok && st.text === vi, r.ok ? `${ms} ms` : r.message);
  await front(); r = await pc("type", { text: raw }); st = await tell("state"); ok("chữ kiểu Telex không bị bộ gõ biến đổi", r.ok && st.text === raw, JSON.stringify(st.text));
  await front(); r = await pc("key", { text: "a a s" }); st = await tell("state"); ok("phím chữ đơn lẻ không bị bộ gõ ghép dấu", r.ok && st.text === "aas", JSON.stringify(st.text));

  await front(); await pc("type", { text: "Chào Lan" }); cards.length = 0; verdict = "deny"; r = await pc("left_click", { coordinate: P.send }); st = await tell("state");
  ok("nhấp Gửi: hỏi kèm đúng nội dung; từ chối thì không gửi", r.code === "denied" && st.sent === 0 && cards[0]?.preview === "Chào Lan" && cards[0]?.previewOf === "send", JSON.stringify(cards[0] ?? r).slice(0, 200));
  verdict = "allow"; r = await pc("left_click", { coordinate: P.send }); st = await tell("state"); ok("cho phép thì gửi đúng một lần", r.ok && st.sent === 1, `sent ${st.sent}`);
  // Cửa sổ đích thuộc tiến trình powershell.exe, nên đường điều khiển trực tiếp phải bị từ chối hẳn (thẻ hỏi khi ui_invoke nút Gửi ở ứng dụng thường: tests/cu/guard.test.ts).
  cards.length = 0; r = await act("ui_invoke", { name: "Gửi", role: "button" }); st = await tell("state"); ok("ui_invoke vào cửa sổ của PowerShell bị từ chối, không gửi thêm", r.code === "blocked" && st.sent === 1 && cards.length === 0, `gửi ${st.sent}, [${r.code}]`);
  cards.length = 0; r = await pc("left_click", { coordinate: P.save }); st = await tell("state"); ok("nút thường không hỏi thừa", r.ok && st.saved === 1 && cards.length === 0, `${ms} ms`);
  cards.length = 0; await pc("left_click", { coordinate: P.pw }); verdict = "deny"; r = await pc("type", { text: "hunter2" }); st = await tell("state"); verdict = "allow"; ok("ô mật khẩu Win32: hỏi, không hiện chữ, từ chối thì không gõ", r.code === "denied" && st.pw === 0 && cards.at(-1)?.preview === null, JSON.stringify(cards.at(-1)?.reasons));

  await tell("min"); await sleep(400); r = await act("focus_window", { title: TITLE }); st = await tell("state"); ok("cửa sổ thu nhỏ được bật lại và lên trước", r.ok && !st.min, r.ok ? `${ms} ms` : `[${r.code}] ${r.message}`);
  await front(); await tell("hang 9000"); await sleep(6500); // Windows coi là treo sau ~5 giây không lấy thông điệp
  r = await pc("left_click", { coordinate: P.save }); ok("cửa sổ treo: vẫn trả lời sớm và nói rõ là treo", ms < 6000 && /not responding/.test(r.ok ? r.text : r.message), `${ms} ms: ${(r.ok ? r.text : r.message).slice(0, 160)}`); await sleep(3500);

  const events = []; h.onEvent((e) => events.push(e)); const b = await helper(); await front();
  await b.h.call("keys", ["27"]); await sleep(900); const one = events.length; st = await tell("state"); ok("Esc một lần: ứng dụng vẫn nhận, phiên không dừng", one === 0 && st.esc === 1, `esc ${st.esc}`);
  const t1 = Date.now(); await b.h.call("keys", ["27"]); await sleep(60); await b.h.call("keys", ["27"]); for (let i = 0; i < 20 && !events.length; i++) await sleep(10);
  ok("Esc hai lần (phím từ tiến trình khác): helper tự dừng", events[0] === "escape" && !(await h.call("click", [...st0.at.save, "l", 1, "-"])).ok, `${Date.now() - t1} ms kể từ Esc đầu`); h.close();

  // Helper bị giết đột ngột khi đang giữ Ctrl: máy khách phải biết còn giữ gì, helper mới nhả giúp.
  const c = await helper(); await c.h.call("kdown", ["17"]); const gone = new Promise((x) => c.p.on("exit", x)); execFileSync("taskkill", ["/PID", String(c.p.pid), "/F"], { stdio: "ignore" }); await gone; await sleep(50);
  const left = c.h.leftHeld, un = await b.h.call("unstick", [(left ?? []).join(",") || "-"]), again = await b.h.call("unstick", ["17"]); ok("helper chết khi giữ Ctrl: phím được nhả", left?.includes(17) && un.n >= 1 && again.n === 0, `còn giữ ${left}, nhả ${un.n}, lần sau ${again.n}`); b.h.close();
  console.log(`một cú nhấp trọn vòng (gác + nhấp + chờ ổn định + ảnh): ${clickMs} ms`);
} catch (e) { failed++; console.log("FAIL harness:", e?.stack?.split("\n").slice(0, 3).join(" | ")); }
finally { try { t.stdin.write("quit\n"); } catch { /* đã đóng */ } await sleep(800); for (const q of children) if (q.exitCode === null) { try { q.stdin.end(); } catch { /* */ } } await sleep(2600); for (const q of children) if (q.exitCode === null) q.kill(); rmSync(tmp, { recursive: true, force: true }); }
process.exit(failed ? 1 : 0);
