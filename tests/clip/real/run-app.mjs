// Thử nghiệm THẬT trên chính ứng dụng Agent Island (Electron 38, bản build từ mã nguồn) ở hồ sơ CÔ LẬP, dữ liệu GIẢ:
//   AGENT_ISLAND_HOME + --user-data-dir tạm, cổng hook riêng, CDP cổng riêng; thoát bằng CDP Browser.close (không await).
// Điều kiện: đã `npx tsc -p tsconfig.main.json` và `npx vite build`. Để mô phỏng việc người tích hợp gỡ 2 dòng h("clip:copy"/"clip:clear")
// khỏi ipc-core (xem NOTES/tools-clip.md), script TỰ vá bản build trong dist/ (không đụng mã nguồn).
// Chạy: node tests/clip/real/run-app.mjs   (khoảng 1–2 phút; đừng copy gì trong lúc chạy; script lưu/khôi phục văn bản clipboard của bạn)
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";

const root = resolve(import.meta.dirname, "..", "..", "..");
const electron = createRequire(import.meta.url)(join(root, "node_modules", "electron"));
const work = mkdtempSync(join(tmpdir(), "clip-app-"));
const setter = join(import.meta.dirname, "set-clipboard.ps1");
const CDP = 9347, PORT = 47893;
const results = [];
const rec = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "OK  " : "FAIL"} ${name}${detail ? " :: " + detail : ""}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms, step = 250) { const t0 = Date.now(); for (;;) { const v = await fn().catch(() => null); if (v) return v; if (Date.now() - t0 > ms) return null; await sleep(step); } }

// ---- vá dist (mô phỏng người tích hợp gỡ 2 dòng cũ trong ipc-core)
const core = join(root, "dist", "main", "main", "app", "ipc-core.js");
const src = readFileSync(core, "utf8");
if (/h\("clip:copy"/.test(src)) writeFileSync(core, src.split("\n").filter((l) => !/h\("clip:(copy|clear)"/.test(l)).join("\n"));

// ---- hồ sơ cô lập: bật module + clip
mkdirSync(join(work, "home"), { recursive: true });
writeFileSync(join(work, "home", "config.json"), JSON.stringify({ port: PORT, onboarded: true, modules: { clipboard: true }, features: { clip: { enabled: true } } }));

// ---- lưu văn bản clipboard của người dùng
const saved = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-STA", "-Command", "[Console]::OutputEncoding=[Text.Encoding]::UTF8; $t = Get-Clipboard -Raw; if ($null -ne $t) { [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($t)) }"], { encoding: "utf8", windowsHide: true }).stdout.trim();
const put = (text, mode = "none") => {
  const f = join(work, "t.txt"); writeFileSync(f, text, "utf8");
  const r = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-STA", "-ExecutionPolicy", "Bypass", "-File", setter, "-TextFile", f, "-Mode", mode], { encoding: "utf8", windowsHide: true });
  if (r.status !== 0) throw new Error("setter lỗi: " + r.stderr);
};

const env = { ...process.env, AGENT_ISLAND_HOME: join(work, "home") };
delete env.ELECTRON_RUN_AS_NODE; delete env.AGENT_ISLAND_DEV;
const app = spawn(electron, [root, `--user-data-dir=${join(work, "ud")}`, `--remote-debugging-port=${CDP}`], { env, stdio: "ignore", windowsHide: true });
let exited = false; app.on("exit", () => { exited = true; });

let ws, id = 0; const waiters = new Map();
async function connect() {
  const list = await until(async () => { const r = await fetch(`http://127.0.0.1:${CDP}/json/list`, { signal: AbortSignal.timeout(3000) }); const j = await r.json(); return j.filter((t) => t.type === "page"); }, 40000);
  if (!list?.length) throw new Error("không thấy cửa sổ nào qua CDP");
  // Cửa sổ island: trang index.html (không phải settings/launcher).
  const isl = list.find((t) => /index\.html/.test(t.url)) ?? list[0];
  ws = new WebSocket(isl.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; setTimeout(() => rej(new Error("WebSocket CDP quá hạn")), 10000); });
  ws.onmessage = (m) => { const j = JSON.parse(m.data); const w = waiters.get(j.id); if (w) { waiters.delete(j.id); w(j); } };
}
const cdp = (method, params = {}) => new Promise((res, rej) => { const i = ++id; waiters.set(i, res); setTimeout(() => { if (waiters.delete(i)) rej(new Error("CDP quá hạn: " + method)); }, 20000); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => { const r = await cdp("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "lỗi evaluate"); return r.result?.result?.value; };
const state = async () => (await ev(`window.island.invoke("state:get").then(s => JSON.stringify(s.data && s.data.clipboard || null))`).then((v) => (v ? JSON.parse(v) : null)));
const call = (name, ...a) => ev(`window.island.clip.invoke(${JSON.stringify(name)}, ...${JSON.stringify(a)}).then(v => JSON.stringify(v), e => JSON.stringify({ __error: String(e && e.message || e) })).then(s => s)`).then((s) => JSON.parse(s));

try {
  await connect();
  const st0 = await until(async () => { const s = await state(); return s && s.enabled === true ? s : null; }, 30000);
  rec("0. app cô lập khởi động, module clipboard chạy với clip.enabled=true", !!st0, st0 ? `watching=${st0.watching}` : "không có data.clipboard");

  const texts = async () => ((await state())?.items ?? []).map((i) => i.text);
  const stored = (t) => until(async () => ((await texts()).includes(t) ? true : null), 30000);
  const skipped = (why) => until(async () => ((await state())?.lastSkip === why ? true : null), 30000);

  put("AI-APP-TEST bản copy thường alpha");
  rec("1. bản copy thường → vào lịch sử (snapshot data.clipboard.items)", !!(await stored("AI-APP-TEST bản copy thường alpha")));
  const cases = [["2. Exclude… (KeePass/Bitwarden/1Password)", "AI-APP-TEST giả-lập exclude", "exclude", "482913"], ["3. Clipboard Viewer Ignore", "AI-APP-TEST giả-lập viewer-ignore", "viewerignore", "571204"], ["4. CanIncludeInClipboardHistory=0", "AI-APP-TEST giả-lập can-zero", "canzero", "630517"]];
  for (const [name, text, mode, otp] of cases) {
    put(otp); await skipped("otp");            // đổi lastSkip sang "otp" để biết chắc nhịp dò kế tiếp là bản riêng tư
    put(text, mode);
    const saw = await skipped("private-format");
    rec(name + " → bộ theo dõi thấy và BỎ QUA", !!saw && !(await texts()).includes(text));
  }
  put("AI-APP-TEST bản copy thường beta");
  rec("5. sau đó bản thường vẫn được lưu", !!(await stored("AI-APP-TEST bản copy thường beta")));
  const finalTexts = await texts();
  rec("6. danh sách cuối chỉ có 2 mục thường, không mục nào của trình quản lý mật khẩu/OTP", JSON.stringify(finalTexts) === JSON.stringify(["AI-APP-TEST bản copy thường beta", "AI-APP-TEST bản copy thường alpha"]), JSON.stringify(finalTexts));

  // ---- Feature clip:* qua cầu preload thật (window.island.clip)
  const list = await call("list");
  rec("7. clip:list trả 2 mục có id/text/ts/pinned", Array.isArray(list) && list.length === 2 && list.every((i) => i.id && typeof i.text === "string" && typeof i.pinned === "boolean"), JSON.stringify(list.map((i) => i.id)));
  const s1 = await call("status");
  rec("8. clip:status: enabled, watching, count=2, chỉ RAM (persisted=false)", s1.enabled === true && s1.watching === true && s1.count === 2 && s1.persisted === false, JSON.stringify(s1));
  const found = await call("search", "ALPHA");
  rec("9. clip:search không phân biệt hoa thường", Array.isArray(found) && found.length === 1 && found[0].text.includes("alpha"));
  const alpha = list.find((i) => i.text.includes("alpha"));
  rec("10. clip:pin ghim mục và list đưa lên đầu", (await call("pin", alpha.id, true)).ok === true && (await call("list"))[0].id === alpha.id);
  const bad = await call("pin", "x", true);
  rec("11. tham số sai bị từ chối (kiểm chặt)", typeof bad.__error === "string", bad.__error);
  const pp = await call("pastePlain", alpha.id);
  rec("12. clip:pastePlain khi chưa có sendPaste: ghi clipboard và nói rõ message=copied", pp.ok === true && pp.pasted === false && pp.message === "copied", JSON.stringify(pp));
  const clipNow = Buffer.from(spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-STA", "-Command", "$t = Get-Clipboard -Raw; if ($null -ne $t) { [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($t)) }"], { encoding: "utf8", windowsHide: true }).stdout.trim(), "base64").toString("utf8").trim();
  rec("13. clipboard Windows thật đã chứa chữ thuần của mục", clipNow === alpha.text, "");
  await sleep(6000);
  rec("14. island tự ghi không bị nhận lại thành mục mới (vẫn 2 mục)", (await call("status")).count === 2);
  rec("15. clip:remove xóa một mục", (await call("remove", alpha.id)).ok === true && (await call("status")).count === 1);
  await call("clear");
  rec("16. clip:clear xóa hết", (await call("status")).count === 0 && (await call("list")).length === 0);
} catch (e) {
  rec("script không văng lỗi", false, String(e?.stack ?? e).split("\n").slice(0, 3).join(" | "));
} finally {
  // thoát sạch bằng CDP Browser.close, KHÔNG await trả lời (kết nối đóng ngay)
  try { ws?.send(JSON.stringify({ id: 9999, method: "Browser.close" })); } catch { /* bỏ qua */ }
  await until(async () => (exited ? true : null), 15000);
  if (!exited) app.kill();
  // khôi phục clipboard của người dùng
  try {
    const f = join(work, "restore.txt");
    writeFileSync(f, saved ? Buffer.from(saved, "base64").toString("utf8") : "", "utf8");
    if (saved) put(Buffer.from(saved, "base64").toString("utf8"), "none");
  } catch { /* bỏ qua */ }
  await sleep(500);
  rmSync(work, { recursive: true, force: true });
  const ok = results.filter((r) => r.ok).length;
  console.log(`\n${ok}/${results.length} bước đạt`);
  process.exit(ok === results.length && results.length > 0 ? 0 : 1);
}
