// codex app-server giả: JSON-RPC theo dòng. Ghi mọi tin nhận được (kèm pid, argv) vào FAKE_LOG.
const fs = require("node:fs");
const log = (o) => { if (process.env.FAKE_LOG) fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ pid: process.pid, ...o }) + "\n"); };
const out = (o) => process.stdout.write(JSON.stringify(o) + "\n");
const argv = process.argv.slice(2);
if (argv[0] === "exec") {
  log({ exec: true });
  out({ type: "item.completed", item: { id: "i", type: "agent_message", text: "từ exec" } });
  out({ type: "turn.completed", usage: { input_tokens: 1, output_tokens: 1 } });
  process.exit(0);
}
if (process.env.FAKE_EXIT) process.exit(2);
log({ argv });
let threads = 0, turns = 0, live = null;
const total = { inputTokens: 0, outputTokens: 0 };
require("node:readline").createInterface({ input: process.stdin }).on("line", (l) => {
  const m = JSON.parse(l);
  log(m);
  const ok = (result) => out({ id: m.id, result });
  if (m.method === "initialize") return void setTimeout(() => ok({}), Number(process.env.FAKE_SLOW ?? 0));
  if (m.method === "config/read") return ok({ config: { mcp_servers: { rieng: {} }, plugins: { "x@y": { enabled: true } } } });
  if (m.method === "thread/start") return void setTimeout(ok, Number(process.env.FAKE_THREAD_MS ?? 0), { thread: { id: `t${++threads}` }, model: "m", approvalPolicy: "never", sandbox: process.env.FAKE_WIDE ? { type: "dangerFullAccess" } : { type: "readOnly", networkAccess: false } });
  if (m.method === "turn/interrupt") {
    ok({});
    if (live) { clearInterval(live.timer); out({ method: "turn/completed", params: { threadId: live.threadId, turn: { id: live.id, status: "interrupted" } } }); live = null; }
    return;
  }
  if (m.method !== "turn/start") return m.id !== undefined && ok({});
  const id = `u${++turns}`, threadId = m.params.threadId, text = m.params.input[0].text;
  const send = (method, p) => out({ method, params: { threadId, turnId: id, ...p } });
  ok({ turn: { id } });
  send("turn/started", { turn: { id } });
  if (text.includes("CHẾT")) process.exit(1);
  // "THẺ": mô hình chỉ viết khối hành động, không kèm chữ nào.
  if (/THẺ[^\n]*$/.test(text)) { send("item/completed", { item: { type: "agentMessage", id: "a", text: "```island-action\n{\"type\":\"timer\",\"minutes\":5,\"label\":\"5 phút\"}\n```" } }); return send("turn/completed", { turn: { id, status: "completed" } }); }
  if (text.includes("HẾT HẠN MỨC")) return send("turn/completed", { turn: { id, status: "failed", error: { message: "usage limit", codexErrorInfo: "usageLimitExceeded" } } });
  if (text.includes("DÀI")) { let n = 0; live = { id, threadId, timer: setInterval(() => send("item/agentMessage/delta", { itemId: "a", delta: `w${n++} ` }), 20) }; return; }
  if (text.includes("XIN")) out({ id: "ask1", method: "item/commandExecution/requestApproval", params: { threadId, turnId: id, itemId: "c", command: "rm" } });
  const wait = Number(process.env.FAKE_FIRST_TOKEN_MS ?? 0);
  if (wait) return void setTimeout(answer, wait);
  answer();
  function answer() {
  send("item/agentMessage/delta", { itemId: "a", delta: `trả lời ` });
  send("item/completed", { item: { type: "agentMessage", id: "a", text: `trả lời ${turns}` } });
  send("item/completed", { item: { type: "agentMessage", id: "b", text: "hết" } });
  total.inputTokens += 100; total.outputTokens += 10;
  send("thread/tokenUsage/updated", { tokenUsage: { total, last: total } });
  send("turn/completed", { turn: { id, status: "completed" } });
  }
});
