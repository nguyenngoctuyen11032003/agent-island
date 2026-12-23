// E2E 12 (Gói I): khối "Hạn mức" của tab Agent với nhật ký GIẢ (Claude Code jsonl + Codex rollout) và settings.json GIẢ.
// Cô lập 100% (lib/isolate.mjs: ~/.claude → <tmp>/claude, ~/.codex → <tmp>/codex). Không mạng ngoài 127.0.0.1, không chạm dữ liệu thật.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { startScenario, sleep } from "../lib/app.mjs";

// Thư mục tạm phải chứa "agent-island" thì lệnh status line của app mới nhận ra được mục của mình để gỡ.
const S = await startScenario("s12-quota", { prefix: "agent-island-e2e-" });
const CANARY = "BI-MAT-NOI-DUNG-E2E-7c1d";
const now = Date.now();
const ago = (ms) => new Date(now - ms).toISOString();
const sec = (ms) => Math.floor(ms / 1000);
const d = new Date(now);
const pad = (n) => String(n).padStart(2, "0");

const claudeLine = (id, atMs, input, output) => JSON.stringify({ type: "assistant", message: { id, role: "assistant", content: [{ type: "text", text: `bí mật ${CANARY}` }], usage: { input_tokens: input, cache_creation_input_tokens: 0, cache_read_input_tokens: 500, output_tokens: output } }, timestamp: new Date(atMs).toISOString() });
const codexLine = (atMs, total, five, week) => JSON.stringify({ timestamp: new Date(atMs).toISOString(), type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { total_tokens: total }, last_token_usage: { total_tokens: 100 }, model_context_window: 200000 }, rate_limits: { primary: { used_percent: five, window_minutes: 300, resets_at: sec(now + 130 * 60_000) }, secondary: { used_percent: week, window_minutes: 10080, resets_at: sec(now + 3 * 86_400_000) } } } });

const USER_SL = { type: "command", command: `"${process.execPath}" -e "let s='';process.stdin.on('data',c=>s+=c).on('end',()=>process.stdout.write('USERSL:'+JSON.parse(s).session_id))"` };
const SETTINGS = { model: "opus", statusLine: USER_SL };

const files = {
  "claude/projects/D--proj/s1.jsonl": [claudeLine("msg_e2e00001", now - 60 * 60_000, 1000, 200), claudeLine("msg_e2e00002", now - 30 * 60_000, 2000, 300), claudeLine("msg_e2e00002", now - 30 * 60_000, 2000, 300), JSON.stringify({ type: "user", message: { content: `hỏi ${CANARY}` }, timestamp: ago(1000) })].join("\n") + "\n",
  [`codex/sessions/${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}/rollout-e2e.jsonl`]: [codexLine(now - 3_000_000, 10_000, 40, 20), codexLine(now - 2_999_000, 10_000, 40, 20), codexLine(now - 600_000, 25_000, 83, 31), JSON.stringify({ timestamp: ago(500), type: "response_item", payload: { type: "message", content: [{ type: "output_text", text: CANARY }] } })].join("\n") + "\n",
  "claude/settings.json": JSON.stringify(SETTINGS, null, 2),
};

await S.run(async () => {
  await S.start({ files });
  await sleep(1500);
  const settingsFile = join(S.app.tmp, "claude", "settings.json");
  const text = async () => (await S.ev("return (document.querySelector('.qa')?.innerText ?? '')")).replace(/\s+/g, " ");
  const click = (label) => S.ev(`const b=[...document.querySelectorAll('.qa button')].find(x=>x.textContent.trim()===${JSON.stringify(label)}); if(!b) return false; b.click(); return true;`);
  const waitText = async (re, ms = 8000) => { const t0 = Date.now(); let t = ""; while (Date.now() - t0 < ms) { t = await text(); if (re.test(t)) return t; await sleep(250); } return t; };

  // 1) IPC: số ước tính từ nhật ký giả (khử trùng lặp; chỉ số)
  await S.ns("quota", "get"); // kích hoạt quét nền
  await sleep(2500);
  const q = await S.ns("quota", "get");
  S.ok("Claude: token ước tính đúng (khử trùng lặp theo id thông điệp)", q.claude.local?.h5 === 1200 + 2300, JSON.stringify(q.claude.local));
  S.ok("Codex: token hôm nay đúng (chỉ phần tăng, bỏ bản ghi phát lại)", q.codex.local?.h5 === 25_000, JSON.stringify(q.codex.local));
  S.ok("Codex: có 2 cửa sổ 5 giờ + tuần", q.codex.windows.map((w) => w.minutes).sort((a, b) => a - b).join() === "300,10080", JSON.stringify(q.codex.windows));
  S.ok("trạng thái status line: riêng của người dùng (foreign)", q.claude.statusline.state === "foreign", JSON.stringify(q.claude.statusline));
  S.ok("KHÔNG lộ nội dung hội thoại qua IPC", !JSON.stringify(q).includes(CANARY));

  // 2) Giao diện tab Agent
  await S.inv("open:tab", "agents");
  // Mặc định chỉ là một nút tròn nhỏ ở thanh giao việc; con số nằm trong nhãn đọc/tooltip (Claude chưa có % thật nên chưa có trong nhãn).
  const btn = () => S.ev("return document.querySelector('.qa-toggle')?.getAttribute('aria-label') ?? ''");
  let t1 = await btn(); for (let i = 0; i < 20 && !/83%/.test(t1); i++) { await sleep(300); t1 = await btn(); }
  S.ok("mặc định thu gọn: nút tròn nói Codex đã dùng 83%, chưa hiện thanh", /Codex đã dùng 83%/.test(t1) && (await S.ev("return document.querySelectorAll('.qa [role=meter]').length")) === 0, t1.slice(0, 200));
  S.ok("bấm nút Hạn mức để mở khối", (await S.ev("const b=document.querySelector('.qa-toggle'); if(!b) return false; b.click(); return true")) === true);
  await waitText(/Claude[\s\S]*Codex/);
  await sleep(500);
  const t2 = await text();
  S.ok("khối 'Hạn mức' có cả Claude và Codex", /Hạn mức/.test(t2) && /Claude/.test(t2) && /Codex/.test(t2), t2.slice(0, 200));
  const meters = await S.ev("return [...document.querySelectorAll('.qa [role=meter]')].map(m=>({n:m.getAttribute('aria-label'),v:m.getAttribute('aria-valuenow'),t:m.getAttribute('aria-valuetext')}))");
  S.ok("Codex có thanh 5 giờ (83%) và Tuần (31%) với role=meter + tên", meters.length === 2 && meters.some((m) => /Codex, hạn mức 5 giờ: đã dùng 83%/.test(m.n) && m.v === "83") && meters.some((m) => /Codex, hạn mức Tuần: đã dùng 31%/.test(m.n)), JSON.stringify(meters));
  S.ok("hiện 'Sắp hết' khi > 80%", /Sắp hết/.test(t2), t2.slice(0, 400));
  S.ok("giờ còn lại nằm trong aria-valuetext của thanh (giao diện gọn không in ra chữ)", meters.some((m) => /còn 2 giờ/.test(m.t ?? "")), JSON.stringify(meters));
  S.ok("giao diện gọn: không còn hàng token Hôm nay / 5 giờ qua / 7 ngày qua (chủ ý, #120)", !/5 giờ qua/.test(t2) && !/7 ngày qua/.test(t2));
  S.ok("Claude chưa có % thật: có hướng dẫn nối status line + nút 'Nối status line của bạn…'", /Nối status line của bạn/.test(t2) && /status line riêng/.test(t2), t2.slice(0, 500));
  S.ok("giao diện không lộ nội dung hội thoại", !t2.includes(CANARY));
  await S.shot("s12-quota-before.png");

  // 3) Nối status line (có xác nhận, sao lưu, giữ nguyên lệnh cũ)
  S.ok("bấm 'Nối status line của bạn…' mở hộp xác nhận (chưa ghi gì)", (await click("Nối status line của bạn…")) === true);
  await sleep(400);
  S.ok("hộp xác nhận giải thích và CHƯA ghi settings.json", /NỐI vào status line hiện tại/.test(await text()) && readFileSync(settingsFile, "utf8") === JSON.stringify(SETTINGS, null, 2));
  S.ok("Hủy không ghi gì", (await click("Hủy")) === true && readFileSync(settingsFile, "utf8") === JSON.stringify(SETTINGS, null, 2));
  await sleep(300);
  await click("Nối status line của bạn…"); await sleep(300);
  S.ok("xác nhận → đã nối", (await click("Đồng ý")) === true);
  await waitText(/Xong\./, 6000);
  const after = await waitText(/Tắt \/ hoàn tác/, 6000);
  const st = JSON.parse(readFileSync(settingsFile, "utf8"));
  S.ok("settings.json: statusLine là lệnh của app kèm --chain, các mục khác giữ nguyên", st.model === "opus" && /--status --chain /.test(st.statusLine.command) && /agent-island/i.test(st.statusLine.command), st.statusLine.command.slice(0, 160));
  S.ok("có bản sao lưu nguyên văn", readdirSync(join(S.app.tmp, "claude")).some((n) => n.endsWith(".agent-island.bak")));
  S.ok("giao diện báo xong + nút Tắt / hoàn tác", /Xong\./.test(after) && /Tắt \/ hoàn tác/.test(after), after.slice(0, 300));
  S.ok("hook.js được chép vào thư mục dữ liệu", existsSync(join(S.app.home, "hook.js")));

  // 4) Chạy ĐÚNG lệnh status line đã ghi (như Claude Code): in lại đầu ra của lệnh cũ VÀ đẩy % hạn mức vào app
  const payload = JSON.stringify({ session_id: "e2e-s1", rate_limits: { five_hour: { used_percentage: 42, resets_at: sec(now + 90 * 60_000) }, seven_day: { used_percentage: 12, resets_at: sec(now + 5 * 86_400_000) } }, context_window: { used_percentage: 9 } });
  const out = await new Promise((res) => {
    const p = spawn(st.statusLine.command, { shell: true, windowsHide: true, env: { ...process.env, AGENT_ISLAND_HOME: S.app.home, USERPROFILE: S.app.iso.profile, HOME: S.app.iso.profile } });
    let o = ""; p.stdout.on("data", (c) => (o += c)); p.on("close", () => res(o)); p.stdin.end(payload);
  });
  S.ok("status line đã nối vẫn in đúng đầu ra của status line cũ", out === "USERSL:e2e-s1", JSON.stringify(out));
  await sleep(800);
  const snap = await S.snap();
  S.ok("app nhận % hạn mức Claude từ status line đã nối", snap.usage?.some((u) => u.agent === "claude" && u.windows.some((w) => w.minutes === 300 && Math.round(w.used) === 42)), JSON.stringify(snap.usage));
  const t3 = await waitText(/Claude, hạn mức|42%/, 6000);
  const meters2 = await S.ev("return [...document.querySelectorAll('.qa [role=meter]')].map(m=>m.getAttribute('aria-label'))");
  S.ok("giao diện: Claude có thanh 5 giờ 42% và Tuần 12% (số thật, không còn nhãn Ước tính ở Claude)", meters2.some((n) => /Claude, hạn mức 5 giờ: đã dùng 42%/.test(n)) && meters2.some((n) => /Claude, hạn mức Tuần: đã dùng 12%/.test(n)), JSON.stringify(meters2));
  await S.shot("s12-quota-after.png");
  S.ok("số % thật được lưu để còn sau khi mở lại app (usage-last.json, chỉ số)", await (async () => { for (let i = 0; i < 30; i++) { if (existsSync(join(S.app.home, "usage-last.json"))) return !readFileSync(join(S.app.home, "usage-last.json"), "utf8").includes(CANARY); await sleep(300); } return false; })());

  // 5) Hoàn tác
  S.ok("bấm Tắt / hoàn tác", (await click("Tắt / hoàn tác")) === true);
  await sleep(300);
  S.ok("xác nhận hoàn tác", (await click("Đồng ý")) === true);
  await waitText(/Xong\./, 6000);
  S.ok("settings.json khôi phục NGUYÊN status line cũ", JSON.stringify(JSON.parse(readFileSync(settingsFile, "utf8"))) === JSON.stringify(SETTINGS), readFileSync(settingsFile, "utf8").slice(0, 200));

  // 6) Không lỗi giao diện
  S.ok("không có ngoại lệ ở trang island", S.exceptions().length === 0, JSON.stringify(S.exceptions().slice(0, 2)).slice(0, 300));
});
