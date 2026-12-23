// CLI giả cho `claude -p --input-format stream-json --output-format stream-json`: đa lượt, interrupt, set_model.
// Env: FAKE_WORDS (số từ mỗi lượt, mặc định 4), FAKE_DELAY (ms giữa các từ), FAKE_LOG (tệp NDJSON ghi mọi dòng nhận được kèm pid),
//      FAKE_DIE_ON_TURN (thoát mã 3 khi nhận lượt thứ N, trước khi trả lời), FAKE_HANG_ON_TURN (nhận lượt N rồi im lặng),
//      FAKE_DIE_ONCE_FILE (tệp cờ: nếu chưa có thì tạo rồi thoát mã 3 ngay khi nhận lượt đầu — chỉ chết một lần giữa nhiều tiến trình),
//      FAKE_STARTUP_EXIT (thoát ngay với mã này, kèm stderr).
const fs = require("fs");
const argv0 = process.argv.slice(2);
if (argv0.includes("--version")) { console.log("2.1.348 (Claude Code)"); process.exit(0); }
if (argv0[0] === "auth") { console.log('{"loggedIn":true}'); process.exit(0); }
if (process.env.FAKE_STARTUP_EXIT) { process.stderr.write("error: unknown option '--input-format'\n"); process.exit(Number(process.env.FAKE_STARTUP_EXIT)); }
const log = (o) => { if (process.env.FAKE_LOG) fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ pid: process.pid, ...o }) + "\n"); };
log({ ev: "start", args: process.argv.slice(2), internal: process.env.AGENT_ISLAND_INTERNAL });
const words = Number(process.env.FAKE_WORDS || 4), delay = Number(process.env.FAKE_DELAY || 0);
let turn = 0, cur = null, model = "default";
const bootAt = Date.now();
const startup = Number(process.env.FAKE_STARTUP_MS || 0), firstTokenMs = Number(process.env.FAKE_FIRST_TOKEN_MS || 0);
const out = (o) => process.stdout.write(JSON.stringify(o) + "\n");
const delta = (t) => out({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: t } } });
function reply(n, text) {
  // "THẺ": mô hình chỉ viết khối hành động, không kèm chữ nào.
  const parts = /THẺ[^\n]*$/.test(String(text)) ? ["```island-action\n{\"type\":\"timer\",\"minutes\":5,\"label\":\"5 phút\"}\n```"] : process.env.FAKE_REPLY ? process.env.FAKE_REPLY.match(/\S+\s*/g) : Array.from({ length: words }, (_, i) => `t${n}w${i} `);
  let i = 0, acc = "";
  const job = { cancelled: false };
  cur = job;
  const step = () => {
    if (job.cancelled) return;
    if (i < parts.length) { acc += parts[i]; delta(parts[i++]); return setTimeout(step, delay); }
    out({ type: "assistant", message: { content: [{ type: "text", text: acc }] } });
    out({ type: "result", subtype: "success", is_error: false, result: acc.trim(), usage: { input_tokens: 3, output_tokens: words }, total_cost_usd: 0 });
    cur = null;
  };
  job.acc = () => acc;
  step();
}
let buf = "";
// Chế độ văn bản (`claude -p` không có --input-format): đọc hết stdin làm câu hỏi, trả lời một lượt rồi thoát.
const textMode = !argv0.includes("--input-format");
let all = "";
process.stdin.setEncoding("utf8");
if (textMode) {
  process.stdin.on("data", (d) => { all += d; });
  process.stdin.on("end", () => { log({ ev: "text", content: all }); turn = 1; setTimeout(() => { reply(1, all); const t = setInterval(() => { if (!cur) { clearInterval(t); process.exit(0); } }, 10); }, firstTokenMs + startup); });
}
if (!textMode) process.stdin.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const j = JSON.parse(line);
    log({ ev: j.type, sub: j.request && j.request.subtype, content: j.message && j.message.content, model: j.request && j.request.model });
    if (j.type === "control_request") {
      const sub = j.request.subtype;
      if (sub === "interrupt") {
        if (cur) { cur.cancelled = true; out({ type: "result", subtype: "error_during_execution", is_error: true, result: "", usage: {} }); cur = null; }
        out({ type: "control_response", response: { subtype: "success", request_id: j.request_id, response: {} } });
      } else if (sub === "set_model") {
        if (/bogus/.test(j.request.model)) out({ type: "control_response", response: { subtype: "error", request_id: j.request_id, error: "Model not found" } });
        else { model = j.request.model; out({ type: "control_response", response: { subtype: "success", request_id: j.request_id, response: { model } } }); }
      } else out({ type: "control_response", response: { subtype: "success", request_id: j.request_id, response: { commands: [] } } });
    } else if (j.type === "user") {
      turn++;
      if (process.env.FAKE_DIE_ONCE_FILE && !fs.existsSync(process.env.FAKE_DIE_ONCE_FILE)) { fs.writeFileSync(process.env.FAKE_DIE_ONCE_FILE, "1"); process.stderr.write("boom\n"); process.exit(3); }
      if (Number(process.env.FAKE_DIE_ON_TURN) === turn) { process.stderr.write("boom\n"); process.exit(3); }
      if (Number(process.env.FAKE_HANG_ON_TURN) === turn) continue;
      out({ type: "system", subtype: "init" });
      setTimeout(() => reply(turn, j.message.content), firstTokenMs + (turn === 1 ? Math.max(0, startup - (Date.now() - bootAt)) : 0));
    }
  }
});
if (!textMode) process.stdin.on("end", () => process.exit(0));
