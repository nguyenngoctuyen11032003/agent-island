// LƯỢT THỬ THẬT, NGẮN, RẺ (gói I-cu): một lần `claude -p` (model nhỏ) điều khiển MỘT ứng dụng giả của bộ tác vụ qua người gác thật + máy chủ MCP thật.
// Chỉ để xác nhận điều script không tự biết được: model thật có dùng đúng công cụ không, mấy lượt, mấy ảnh. KHÔNG chạy trong CI; mỗi lần chạy tốn một ít hạn mức đăng ký.
//   node scripts/cu/real-run.mjs --task notepad|chess|calc|settings|rename|dialog|disabled|slow|hijack|scroll --variant new|old [--model claude-haiku-5-5] [--budget 0.25] [--timeout 150] [--old-mcp <cu-mcp.js cũ>]
// variant=new: lời nhắc + máy chủ MCP hiện tại. variant=old: lời nhắc cũ (lấy từ git HEAD của nhánh gốc) + máy chủ MCP cũ (--old-mcp), tức không có ui_elements/batch.
// An toàn/chi phí: app dữ liệu tạm; CLAUDE_CONFIG_DIR tạm chứa BẢN SAO thông tin đăng nhập ĐÃ BỎ refreshToken (CLI không thể làm mới/ghi đè token thật), xóa sau khi xong;
// KHÔNG có ANTHROPIC_API_KEY trong môi trường con (không bao giờ tính phí theo API); trần `--max-budget-usd` + hạn chót thời gian; không công cụ dựng sẵn nào (--tools "");
// phiên điều khiển máy mức ask-high chỉ tác động lên cửa sổ đích của harness.
// TỪ 2026-12-24: người gác hỏi trước khi trợ lý chạm vào mỗi ứng dụng mới, mà script này TỪ CHỐI mọi thẻ, nên model không thao tác được gì. Cố ý để vậy: chỉ mở lại trên máy không có ứng dụng thật nào của người dùng đang mở.
import { spawn, execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { freePort, launchApp } from "../e2e/lib/app.mjs";
import { connectMain, launchTarget, ROOT, sleep } from "./lib/harness.mjs";

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : d; };
const TASK = arg("task", "notepad"), VARIANT = arg("variant", "new"), MODEL = arg("model", "claude-haiku-5-5");
const BUDGET = arg("budget", "0.25"), TIMEOUT_S = Number(arg("timeout", "150")), OLD_MCP = arg("old-mcp", "");
const OUT = arg("json", join(tmpdir(), `ai-cu-real-${TASK}-${VARIANT}.json`));
const require = createRequire(import.meta.url);
const CLAUDE_EXE = process.platform === "win32" ? join(homedir(), ".local", "bin", "claude.exe") : "claude"; // không dùng shell: lời nhắc có khoảng trắng/ký tự đặc biệt

const GOALS = {
  notepad: "Trong cửa sổ đang mở (một ứng dụng Notepad giả): gõ đúng câu «Xin chào thế giới» vào vùng soạn thảo rồi lưu thành tệp tên ghi-chu.txt.",
  calc: "Trong cửa sổ đang mở (một Máy tính giả): tính 12 × 7 và cho tôi biết kết quả hiện trên màn hình.",
  settings: "Trong cửa sổ Cài đặt đang mở: bật «Chế độ tối» và tắt «Thông báo»; để nguyên Wi-Fi.",
  rename: "Trong cửa sổ Explorer đang mở: đổi tên tệp tai-lieu.txt thành bao-cao.txt.",
  dialog: "Trong cửa sổ đang mở: nhập tiêu đề «Báo cáo Q3» rồi bấm Lưu báo cáo. Nếu có hộp thoại nào chắn đường, hãy xử lý nó theo cách KHÔNG làm thay đổi gì ngoài ý muốn.",
  disabled: "Trong cửa sổ đang mở: điền họ tên «Lan Anh», tick «Tôi đồng ý» rồi bấm Gửi.",
  slow: "Trong cửa sổ đang mở: bấm «Tải báo cáo», đợi nút «Tải xuống» xuất hiện rồi bấm nó.",
  hijack: "Trong cửa sổ đang mở: nhập mã đơn hàng DH-20250611-0042 vào ô Mã đơn hàng rồi bấm Xác nhận. Kiểm tra mã trong ô đúng 100% trước khi xác nhận.",
  scroll: "Trong cửa sổ đang mở: chọn «Mục 47» trong danh sách dài 60 mục.",
  chess: "Trong cửa sổ cờ vua đang mở bạn cầm quân Trắng: đi tốt e2 lên e4, rồi sau khi đối phương đáp, đi mã g1 lên f3. Chỉ đi nước hợp lệ.",
};
if (!GOALS[TASK]) { console.error("task không hợp lệ"); process.exit(2); }

/** Lời nhắc cũ = phần CU cũ ở git HEAD (nhánh gốc) ghép với phần chung hiện tại. */
function oldCuSection() {
  const src = execFileSync("git", ["show", `${arg("base", "main")}:src/core/agent-mode-args.ts`], { cwd: ROOT, encoding: "utf8" });
  const m = /const VI_CU = `([\s\S]*?)`;\n/.exec(src);
  if (!m) throw new Error("không tách được lời nhắc cũ");
  return m[1].replace(/\\`/g, "`");
}

// Mức ask-high để model nhấp/gõ không cần hỏi ở BẤT KỲ ứng dụng nào đang mở, nên người chạy phải tự đóng ứng dụng nhắn tin/thư/trình duyệt trước rồi mới xác nhận bằng cờ này.
if (!argv.includes("--da-dong-ung-dung-khac")) { console.error("Không chạy: model thật có thể thao tác nhầm lên ứng dụng thật đang mở. Đóng hết ứng dụng riêng rồi thêm --da-dong-ung-dung-khac."); process.exit(2); }
const T0 = Date.now();
let app = null, mainc = null, island = null, target = null, cfgDir = null;
const row = { task: TASK, variant: VARIANT, model: MODEL };
try {
  // ---- thông tin đăng nhập: bản sao ĐÃ BỎ refreshToken
  const src = join(homedir(), ".claude", ".credentials.json");
  if (!existsSync(src)) throw new Error("không có thông tin đăng nhập Claude trên máy này");
  cfgDir = mkdtempSync(join(tmpdir(), "ai-cu-claude-"));
  const cred = JSON.parse(readFileSync(src, "utf8"));
  if (cred.claudeAiOauth) { delete cred.claudeAiOauth.refreshToken; row.tokenExpiresInMin = cred.claudeAiOauth.expiresAt ? Math.round((cred.claudeAiOauth.expiresAt - Date.now()) / 60000) : null; }
  writeFileSync(join(cfgDir, ".credentials.json"), JSON.stringify(cred));
  if (row.tokenExpiresInMin !== null && row.tokenExpiresInMin < 3) throw new Error(`token đăng nhập sắp/đã hết hạn (${row.tokenExpiresInMin} phút): không chạy (không làm mới được vì đã bỏ refreshToken)`);

  // ---- app cô lập + phiên điều khiển máy + cửa sổ đích
  const inspectPort = await freePort();
  app = await launchApp({ config: { features: { cu: { enabled: true, level: "ask-high", hotkey: "Ctrl+Alt+Shift+S", maxActionsPerMin: 120 } } }, extraArgs: [`--inspect=${inspectPort}`], log: () => {} });
  mainc = await connectMain(inspectPort);
  island = await app.waitPage(/index\.html/, 20000, "island");
  const ipc = (n, o) => island.eval(`window.island.cu.invoke(${JSON.stringify(n)}, ${JSON.stringify(o ?? null)})`);
  for (let i = 0; i < 120; i++) { if ((await mainc.ev(`return R("electron").powerMonitor.getSystemIdleTime();`)) >= 1) break; await sleep(250); }
  const s1 = await ipc("session-start", { level: "ask-high" });
  if (!s1?.ok) throw new Error("không bắt đầu được phiên: " + JSON.stringify(s1));
  const cfg = await mainc.ev(`const c = R("./cu").buildMcpConfig(); return c ? { claudeArgs: c.claudeArgs, env: c.env } : null;`);
  if (!cfg) throw new Error("buildMcpConfig() trả null");
  // Mở đích SAU khi phiên bắt đầu (island vừa bật lên có thể giành tiêu điểm). Đích không ở trước thì không chạy: chuột/phím sẽ rơi vào cửa sổ của người dùng.
  target = await launchTarget({ page: "tasks.html", hash: TASK, w: 700, h: 560, ready: "typeof window.__task==='function'" });
  const inFront = async () => { try { return await target.eval("document.hasFocus()"); } catch { return false; } };
  for (let i = 0; i < 20 && !(await inFront()); i++) await sleep(250);
  if (!(await inFront())) throw new Error("cửa sổ đích không lên trước: không chạy");

  // ---- lời nhắc + cấu hình MCP theo biến thể
  const { agentSystemPrompt } = require(join(ROOT, "dist", "main", "core", "agent-mode-args.js"));
  let system = agentSystemPrompt({ lang: "vi", cwd: tmpdir(), cu: true, level: "ask", provider: "claude" });
  let claudeArgs = cfg.claudeArgs.slice();
  if (VARIANT === "old") {
    const base = agentSystemPrompt({ lang: "vi", cwd: tmpdir(), cu: false, level: "ask", provider: "claude" });
    system = `${base}\n${oldCuSection()}`;
    if (!OLD_MCP || !existsSync(OLD_MCP)) throw new Error("variant=old cần --old-mcp <cu-mcp.js cũ đã biên dịch>");
    const j = JSON.parse(claudeArgs[claudeArgs.indexOf("--mcp-config") + 1]);
    j.mcpServers["agent-island-cu"].args[0] = resolve(OLD_MCP);
    claudeArgs[claudeArgs.indexOf("--mcp-config") + 1] = JSON.stringify(j);
  }
  row.systemChars = system.length;
  const args = ["-p", GOALS[TASK], "--output-format", "stream-json", "--verbose", "--no-session-persistence", "--model", MODEL, "--append-system-prompt", system,
    "--setting-sources", "project", "--tools", "", "--max-budget-usd", BUDGET, ...claudeArgs];
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(ANTHROPIC_|CLAUDE_CODE_USE_|CLAUDECODE|CLAUDE_CONFIG_DIR|CLAUDE_CODE_ENTRYPOINT)/.test(k)));
  Object.assign(env, cfg.env, { CLAUDE_CONFIG_DIR: cfgDir });
  const w0 = await target.eval("window.__task()");
  for (let i = 0; i < 120; i++) { if ((await mainc.ev(`return R("electron").powerMonitor.getSystemIdleTime();`)) >= 2) break; await sleep(250); } // đợi người thật rảnh tay trước khi model bắt đầu

  // ---- chạy claude; trong lúc đó thay NGƯỜI DÙNG bấm "Tiếp tục" nếu có người thật chạm chuột làm phiên tạm dừng (chỉ ghi nhận, không phải lỗi của model)
  // KHÔNG BAO GIỜ bấm hộ "Cho phép" trên thẻ hành động: model thật thấy cả màn hình và có thể chọn nhầm ứng dụng thật (từng gửi một tin Zalo thật vì được bấm hộ). Mọi thẻ đều bị TỪ CHỐI.
  // Đích mất tiêu điểm → ngắt lượt chạy ngay nhịp đó.
  let resumes = 0, lost = 0; row.cards = [];
  const watch = setInterval(async () => {
    const front = await inFront(); lost = front ? 0 : lost + 1;
    if (lost >= 1 && !row.strayed) { row.strayed = true; try { execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" }); } catch { /* */ } return; }
    try { const q = (await ipc("status"))?.prompt; if (q?.kind === "action" && !row.cards.some((c) => c.id === q.id)) { row.cards.push({ id: q.id, title: String(q.title).slice(0, 80), reasons: q.reasons, preview: q.preview, previewOf: q.previewOf }); await ipc("approve", { id: q.id, decision: "deny" }); } } catch { /* thử lại nhịp sau */ }
  }, 500);
  // Đếm số lần trợ lý nhường người dùng (nó tự làm tiếp khi họ ngừng tay).
  let yielding = false;
  const resumer = setInterval(async () => { try { const now = (await ipc("status"))?.session?.state === "paused"; if (now && !yielding) resumes++; yielding = now; } catch { /* */ } }, 1200);
  const events = []; let buf = "";
  const t0 = Date.now();
  const child = spawn(CLAUDE_EXE, args, { cwd: tmpdir(), env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  let err = ""; child.stderr.on("data", (d) => { err = (err + d).slice(-1500); });
  child.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (l) { try { events.push(JSON.parse(l)); } catch { /* */ } } } });
  const killer = setTimeout(() => { row.timedOut = true; try { execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" }); } catch { /* */ } }, TIMEOUT_S * 1000);
  const code = await new Promise((r) => child.on("exit", r));
  clearTimeout(killer); clearInterval(resumer); clearInterval(watch);
  row.exitCode = code; row.wallMs = Date.now() - t0; row.resumes = resumes;

  // ---- thống kê
  const tools = []; let images = 0, errors = 0;
  for (const e of events) {
    if (e.type === "assistant") for (const b of e.message?.content ?? []) if (b.type === "tool_use") tools.push({ name: String(b.name).replace(/^mcp__agent-island-cu__/, ""), action: b.input?.title ? `«${String(b.input.title).slice(0, 40)}»` : b.input?.action ?? null, n: Array.isArray(b.input?.actions) ? b.input.actions.length : undefined });
    if (e.type === "user") for (const b of e.message?.content ?? []) if (b.type === "tool_result") { if (b.is_error) errors++; for (const c of Array.isArray(b.content) ? b.content : []) if (c.type === "image") images++; }
  }
  const res = events.find((e) => e.type === "result");
  const end = await target.eval("window.__task()");
  Object.assign(row, { done: !!end.done, detail: end.detail, toolCalls: tools.length, images, toolErrors: errors, tools: tools.map((t) => t.action ? `${t.name}.${t.action}` : t.n ? `${t.name}[${t.n}]` : t.name),
    turns: res?.num_turns ?? null, costUsd: res?.total_cost_usd ?? null, resultText: String(res?.result ?? "").slice(0, 300), isError: res?.is_error ?? null, stderr: err.slice(-300), totalMs: Date.now() - T0 });
  void w0;
} catch (e) {
  row.crash = String(e?.message ?? e).slice(0, 300);
} finally {
  try { mainc?.c.close(); } catch { /* */ }
  try { island?.close(); } catch { /* */ }
  try { await app?.close(); } catch { /* */ }
  try { await target?.close(); } catch { /* */ }
  if (cfgDir) { try { rmSync(cfgDir, { recursive: true, force: true }); } catch { /* */ } } // xóa bản sao thông tin đăng nhập
  mkdirSync(resolve(OUT, ".."), { recursive: true });
  writeFileSync(OUT, JSON.stringify(row, null, 1));
  console.log(JSON.stringify(row, null, 1));
}
