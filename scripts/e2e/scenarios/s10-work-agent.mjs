// E2E 10 (h-agent): CHẾ ĐỘ LÀM VIỆC trong app thật, dùng CLI GIẢ (tests/agent-mode/fake-claude.mjs, qua AGENT_ISLAND_WORK_FAKE_CLI).
// Không gọi model thật, không điều khiển chuột/bàn phím thật. Luồng: mở Trợ lý → nút Giao việc → giao việc → thẻ quyền (cũng hiện ở island)
// → Cho phép → xong + tóm tắt; việc thứ hai: Từ chối; việc thứ ba: bấm Dừng khi đang chờ duyệt → tiến trình con biến mất.
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { ROOT, sleep, startScenario } from "../lib/app.mjs";

const S = await startScenario("s10-work-agent");
const waitFor = async (fn, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await fn()) return true; } catch { /* trang chưa sẵn sàng */ } await sleep(120); } return false; };
const FAKE = resolve(ROOT, "tests", "agent-mode", "fake-claude.mjs");
await S.run(async () => {
  const log = join(process.env.TEMP || ".", `h-agent-fake-${process.pid}.log`);
  await S.start({
    config: (L) => ({ features: { cu: { enabled: true }, work: { enabled: true, cwd: join(L.tmp, "proj"), level: "ask" } } }),
    files: { "proj/.keep": "" },
    extraEnv: { AGENT_ISLAND_WORK_FAKE_CLI: FAKE, AGENT_ISLAND_WORK_FAKE_NODE: process.execPath, FAKE_SCENARIO: "perm", FAKE_LOG: log },
  });
  const c = S.c;
  await sleep(2500);
  const st = await S.ns("work", "status");
  S.ok("work:status: bật, khả dụng (CLI giả), chưa có phiên", st.settings.enabled === true && st.availability.available === true && st.run === null, JSON.stringify({ e: st.settings.enabled, a: st.availability.available }));

  await S.inv("open:tab", "assistant");
  S.ok("Trợ lý mở ra", await waitFor(() => c.eval("!!document.querySelector('.assistant')"), 15000));
  const btn = "document.querySelector('.assistant .ai-head button[aria-label=\"Giao việc cho trợ lý\"]')";
  S.ok("nút Giao việc chỉ hiện khi bật + có CLI", await waitFor(() => c.eval(`!!${btn}`), 10000));
  await c.eval(`${btn}?.click()`);
  S.ok("mở khung Chế độ làm việc", await waitFor(() => c.eval("!!document.querySelector('.wk .wk-form')"), 8000));
  S.ok("composer chat bị ẩn khi ở chế độ làm việc", await c.eval("!document.querySelector('.assistant .aix-bottom')"));
  await S.shot("s10-1-form.png");

  const setVal = (sel, v) => c.eval(`(()=>{const t=document.querySelector(${JSON.stringify(sel)});const d=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value');d.set.call(t,${JSON.stringify(v)});t.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
  const clickText = (scope, re) => c.eval(`(()=>{const b=[...document.querySelectorAll(${JSON.stringify(scope)})].find(x=>${re}.test((x.getAttribute('aria-label')||x.textContent).trim()));if(!b)return false;b.click();return true})()`);
  const runTask = async (text) => { await setVal("#wk-task", text); return clickText(".wk-form button[type=submit]", "/./"); };

  // ---- Việc 1: Cho phép
  S.ok("bấm Bắt đầu", await runTask("tạo hello.txt"));
  S.ok("thẻ xin quyền hiện trong khung làm việc", await waitFor(() => c.eval("!!document.querySelector('.wk-perm.wk-p-pending')"), 15000));
  const sn = await S.snap();
  S.ok("cùng yêu cầu nằm trong hàng đợi quyền của island (1 mục)", sn.permissions.length === 1, JSON.stringify(sn.permissions.map((p) => p.tool)));
  S.ok("có nút Dừng luôn hiện khi đang chạy", await c.eval("!!document.querySelector('.wk-stop')"));
  await S.shot("s10-2-perm.png");
  S.ok("bấm Cho phép", await clickText(".wk-perm button", "/^(Cho phép|Allow)$/"));
  S.ok("xong: có tóm tắt kết quả", await waitFor(() => c.eval("!!document.querySelector('.wk-sum')"), 15000));
  S.ok("hàng đợi quyền island trống sau khi duyệt", (await S.snap()).permissions.length === 0);
  await S.shot("s10-3-done.png");
  const lines1 = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((x) => JSON.parse(x)) : [];
  S.ok("CLI nhận đúng control_response allow", lines1.some((l) => l.behavior === "allow" || l.response?.behavior === "allow" || JSON.stringify(l).includes('"allow"')), JSON.stringify(lines1).slice(0, 300));

  // ---- Việc 2: Từ chối
  S.ok("Việc mới", await clickText(".wk-actions button", "/^(Việc mới|New task)$/"));
  S.ok("trở lại biểu mẫu", await waitFor(() => c.eval("!!document.querySelector('.wk-form')"), 5000));
  S.ok("giao việc 2", await runTask("xóa thử"));
  S.ok("thẻ quyền 2", await waitFor(() => c.eval("!!document.querySelector('.wk-perm.wk-p-pending')"), 15000));
  S.ok("bấm Từ chối", await clickText(".wk-perm button", "/^(Từ chối|Deny)$/"));
  S.ok("sau từ chối: thẻ ghi 'đã từ chối'", await waitFor(() => c.eval("!!document.querySelector('.wk-perm.wk-p-denied')"), 10000));
  const lines2 = readFileSync(log, "utf8");
  S.ok("CLI nhận deny", lines2.includes('"deny"'), lines2.slice(-300));

  // ---- Việc 3: Dừng khi đang chờ duyệt
  await waitFor(() => c.eval("!!document.querySelector('.wk-actions') || !document.querySelector('.wk-stop')"), 15000);
  if (await c.eval("!!document.querySelector('.wk-stop')")) await c.eval("document.querySelector('.wk-stop').click()");
  await waitFor(() => c.eval("!!document.querySelector('.wk-actions')"), 10000);
  S.ok("Việc mới (3)", await clickText(".wk-actions button", "/^(Việc mới|New task)$/"));
  S.ok("giao việc 3", await waitFor(() => c.eval("!!document.querySelector('.wk-form')"), 5000) && await runTask("việc cần dừng"));
  S.ok("thẻ quyền 3", await waitFor(() => c.eval("!!document.querySelector('.wk-perm.wk-p-pending')"), 15000));
  S.ok("bấm Dừng", await clickText(".wk-stop", "/./"));
  S.ok("Dừng: phiên kết thúc, hàng đợi quyền trống", await waitFor(() => c.eval("!!document.querySelector('.wk-actions') && !document.querySelector('.wk-stop')"), 15000) && (await S.snap()).permissions.length === 0);
  const fin = await S.ns("work", "status");
  S.ok("trạng thái phiên = stopped", fin.run?.state === "stopped", String(fin.run?.state));
  await S.shot("s10-4-stopped.png");
  // ---- Việc 4: nối thật buildMcpConfig() của h-cu (phiên điều khiển máy do "người dùng" bắt đầu; KHÔNG thực hiện hành động nào trên máy)
  await waitFor(() => c.eval("!!document.querySelector('.wk-actions') || !document.querySelector('.wk-stop')"), 5000);
  const cuSt = await S.ns("work", "status");
  S.ok("availability.cu.available (h-cu bật trong cài đặt)", cuSt.availability.cu.available === true, JSON.stringify(cuSt.availability.cu));
  const started = await S.ns("cu", "session-start", { level: "ask-high", minutes: 5 });
  S.info("cu:session-start", JSON.stringify(started).slice(0, 200));
  S.ok("phiên điều khiển máy đã bắt đầu", (await S.ns("cu", "status")).session?.state !== undefined && (await S.ns("cu", "status")).session !== null, JSON.stringify((await S.ns("cu", "status")).session ?? null).slice(0, 160));
  if (await c.eval("!!document.querySelector('.wk-actions')")) await clickText(".wk-actions button", "/^(Việc mới|New task)$/");
  await waitFor(() => c.eval("!!document.querySelector('.wk-form')"), 5000);
  const cuBox = await c.eval("!!document.querySelector('.wk-check input[type=checkbox]')");
  S.ok("biểu mẫu hiện ô Điều khiển máy", cuBox === true);
  await c.eval("document.querySelector('.wk-form .wk-check input[type=checkbox]')?.click()");
  S.ok("giao việc 4 (có điều khiển máy)", await runTask("chỉ kiểm cấu hình, không làm gì"));
  S.ok("thẻ quyền 4", await waitFor(() => c.eval("!!document.querySelector('.wk-perm.wk-p-pending')"), 15000));
  const all = readFileSync(log, "utf8").trim().split("\n").map((x) => JSON.parse(x));
  const spawnLog = all.filter((l) => l.argv).at(-1);
  const argv = spawnLog?.argv ?? [];
  S.ok("CLI nhận --mcp-config + --strict-mcp-config + --allowedTools mcp__agent-island-cu", argv.includes("--mcp-config") && argv.includes("--strict-mcp-config") && argv[argv.indexOf("--allowedTools") + 1] === "mcp__agent-island-cu", argv.filter((x) => x.startsWith("--")).join(" "));
  S.ok("token CHỈ nằm trong biến môi trường (không trên dòng lệnh)", spawnLog?.tokenEnvLen >= 16 && spawnLog?.tokenInArgv === false && !argv.join(" ").includes("Bearer"), JSON.stringify({ len: spawnLog?.tokenEnvLen, inArgv: spawnLog?.tokenInArgv }));
  S.ok("không có cờ bỏ qua quyền", !argv.some((x) => /dangerously|bypassPermissions|danger-full-access/.test(x)));
  // Gói I: lời nhắc điều khiển máy mới đi vào CLI thật của app — gọi đúng tên công cụ có thật, dạy quy trình kế hoạch → làm → kiểm chứng và giữ quy tắc an toàn.
  const sysPrompt = argv[argv.indexOf("--append-system-prompt") + 1] ?? "";
  S.ok("lời nhắc điều khiển máy: đúng tên công cụ (computer, ui_elements, batch, open_app, list_windows, focus_window), không còn tên bịa", ["`computer`", "`ui_elements`", "`batch`", "`open_app`", "`list_windows`", "`focus_window`"].every((t) => sysPrompt.includes(t)) && !/type_text|`double_click`, `right_click`/.test(sysPrompt), `${sysPrompt.length} ký tự`);
  S.ok("lời nhắc: kiểm chứng + không lặp y hệt + an toàn (mật khẩu/UAC/xác nhận trước khi xóa-gửi)", /KIỂM CHỨNG/.test(sysPrompt) && /KHÔNG lặp lại y hệt/.test(sysPrompt) && /UAC/.test(sysPrompt) && /không nhập mật khẩu/.test(sysPrompt) && /khi chưa được xác nhận/.test(sysPrompt));
  await clickText(".wk-stop", "/./");
  await waitFor(() => c.eval("!!document.querySelector('.wk-actions')"), 10000);
  await S.ns("cu", "session-stop");
  S.ok("không có ngoại lệ trang", S.exceptions().length === 0, JSON.stringify(S.exceptions()).slice(0, 300));
  try { rmSync(log, { force: true }); } catch { /* bỏ qua */ }
});
