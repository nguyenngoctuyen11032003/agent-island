// E2E 10 (Gói H, h-vfast): đường ống trả lời của chế độ nói trực tiếp trong APP THẬT (Electron cô lập) với Claude CLI GIẢ (stream-json):
//  - khởi động trước (chat:live-warm) chỉ dựng tiến trình, KHÔNG gửi lời nhắn nào;
//  - nhiều lượt "voice" dùng CÙNG MỘT tiến trình, lượt sau chỉ gửi câu mới;
//  - dừng giữa chừng (chat:stop) = interrupt, tiến trình sống tiếp, lượt kế vẫn trả lời;
//  - chat:live-end tắt tiến trình; mốc đo độ trễ chỉ ghi khi bật AGENT_ISLAND_VOICE_TRACE.
// Không cần micro/loa/mạng/model thật (CLI giả). Mic và loa thật: xem NOTES/h-vfast.md.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT, startScenario, sleep } from "../lib/app.mjs";

const S = await startScenario("s10-live-fast");
const W = mkdtempSync(join(tmpdir(), "ai-vfast-"));
const LOG = join(W, "fake.ndjson"), TRACE = join(W, "trace.jsonl");
await S.run(async () => {
  const fake = readFileSync(join(ROOT, "tests", "providers", "fake-live-cli.cjs"), "utf8");
  await S.start({
    config: (L) => ({ features: { assistant: { claudePath: join(L.tmp, "fakebin", "claude.cmd") } } }),
    files: { "fakebin/claude.cmd": "", "fakebin/node_modules/@anthropic-ai/claude-code/cli.js": fake },
    extraEnv: { FAKE_LOG: LOG, FAKE_WORDS: "6", FAKE_DELAY: "20", AGENT_ISLAND_VOICE_TRACE: TRACE },
  });
  await sleep(3000);
  const lines = () => (existsSync(LOG) ? readFileSync(LOG, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  const idle = async (ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const s = await S.ns("chat", "status"); if (!s.busy) return true; await sleep(60); } return false; };
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

  const w = await S.ns("chat", "live-warm", {});
  S.ok("chat:live-warm trả ok", w?.ok === true, JSON.stringify(w));
  await sleep(1500);
  const starts = lines().filter((l) => l.ev === "start" && l.args?.includes("--input-format"));
  S.ok("khởi động trước đã dựng đúng MỘT tiến trình claude stream-json", starts.length === 1, JSON.stringify(starts.map((s) => s.pid)));
  S.ok("khởi động trước KHÔNG gửi lời nhắn nào cho model", lines().filter((l) => l.ev === "user").length === 0);
  const a = starts[0]?.args ?? [];
  S.ok("rào an toàn giữ nguyên: --tools \"\" , --strict-mcp-config, không --mcp-config, không --dangerously-*", a[a.indexOf("--tools") + 1] === "" && a.includes("--strict-mcp-config") && !a.includes("--mcp-config") && !a.some((x) => x.startsWith("--dangerously")));
  const pid = starts[0]?.pid;

  const r1 = await S.ns("chat", "send", null, "xin chào", "voice");
  S.ok("chat:send (voice) nhận", r1?.ok === true, JSON.stringify(r1).slice(0, 120));
  S.ok("lượt 1 xong", await idle());
  const r2 = await S.ns("chat", "send", r1.convId, "còn gì nữa", "voice");
  S.ok("lượt 2 nhận", r2?.ok === true);
  S.ok("lượt 2 xong", await idle());
  const users = lines().filter((l) => l.ev === "user");
  S.ok("hai lượt chạy trong CÙNG tiến trình đã khởi động trước", users.length === 2 && users.every((u) => u.pid === pid) && lines().filter((l) => l.ev === "start" && l.args?.includes("--input-format")).length === 1, JSON.stringify(users.map((u) => u.pid)));
  S.ok("lượt 2 chỉ gửi câu mới (ngữ cảnh do CLI giữ)", /còn gì nữa/.test(users[1]?.content ?? "") && !/xin chào/.test(users[1]?.content ?? ""), String(users[1]?.content).slice(0, 120));
  S.ok("tin của lượt giọng nói có dòng giờ hiện tại đầu tin", /^\(Bây giờ là \d{4}-\d\d-\d\d \d\d:\d\d/.test(users[0]?.content ?? ""), String(users[0]?.content).slice(0, 80));
  const conv = await S.ns("chat", "get", r1.convId);
  S.ok("câu trả lời được lưu vào hội thoại", conv?.messages?.at(-1)?.role === "assistant" && /t2w0/.test(conv.messages.at(-1).content), JSON.stringify(conv?.messages?.at(-1)?.content));

  // Nói chen: dừng giữa chừng bằng chat:stop (interrupt), tiến trình sống tiếp.
  const r3 = await S.ns("chat", "send", r1.convId, "kể dài thôi", "voice");
  await sleep(40);
  const t0 = Date.now();
  await S.ns("chat", "stop");
  S.ok("dừng giữa chừng xong gọn", await idle(5000), `${Date.now() - t0} ms`);
  S.ok("dừng bằng interrupt (không giết tiến trình)", lines().some((l) => l.sub === "interrupt") && alive(pid));
  const r4 = await S.ns("chat", "send", r1.convId, "tiếp tục nhé", "voice");
  S.ok("lượt sau khi nói chen vẫn trả lời, vẫn cùng tiến trình", r4?.ok === true && (await idle()) && lines().filter((l) => l.ev === "user").every((u) => u.pid === pid));
  void r3;

  S.info("nhật ký CLI giả", lines().map((l) => `${l.pid}:${l.ev}${l.sub ? "/" + l.sub : ""}`).join(" "));

  // Hết Live: tắt tiến trình.
  const e = await S.ns("chat", "live-end");
  S.ok("chat:live-end trả ok", e?.ok === true);
  let gone = false;
  for (let i = 0; i < 40 && !gone; i++) { gone = !alive(pid); if (!gone) await sleep(100); }
  S.ok("tiến trình claude bền vững đã tắt sau live-end", gone);

  // Mốc đo chỉ có khi bật biến môi trường; không có nội dung hội thoại trong đó.
  const tr = existsSync(TRACE) ? readFileSync(TRACE, "utf8") : "";
  S.ok("có mốc đo phía main (sent, firstDelta, streamOut)", /"name":"sent"/.test(tr) && /"name":"firstDelta"/.test(tr) && /"name":"streamOut"/.test(tr), tr.slice(0, 200));
  S.ok("mốc đo không chứa nội dung hội thoại", !/xin chào|còn gì nữa|t1w0/.test(tr));
  const on = await S.ns("chat", "trace-on");
  S.ok("chat:trace-on = true khi bật biến môi trường", on === true);
  S.ok("không có lỗi JS ở renderer", S.exceptions().length === 0, JSON.stringify(S.exceptions()).slice(0, 300));
});
try { rmSync(W, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* Windows còn giữ */ }
