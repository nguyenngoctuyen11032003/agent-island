// CLI giả bám đúng định dạng stream-json THẬT của `claude -p --input-format stream-json --output-format stream-json --permission-prompt-tool stdio`
// (định dạng đã kiểm trên claude 2.1.348). Kịch bản chọn bằng biến môi trường FAKE_SCENARIO: perm (mặc định) | hang | many | auto | err.
// Ghi vào tệp FAKE_LOG (nếu có) mỗi control_response nhận được và mỗi tin người dùng, để test kiểm.
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";

const scenario = process.env.FAKE_SCENARIO || "perm";
const log = (o) => { if (process.env.FAKE_LOG) appendFileSync(process.env.FAKE_LOG, JSON.stringify(o) + "\n"); };
const out = (o) => process.stdout.write(JSON.stringify(o) + "\n");
const sid = "11111111-2222-3333-4444-555555555555";
let n = 0;
const msgId = () => `msg_${++n}`;
const waiting = new Map();

const init = () => out({ type: "system", subtype: "init", cwd: process.cwd(), session_id: sid, tools: ["Bash", "Write"], model: "claude-fake" });
const streamText = (text) => {
  const id = msgId();
  out({ type: "stream_event", event: { type: "message_start", message: { id } }, session_id: sid });
  out({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } }, session_id: sid });
  out({ type: "assistant", message: { id, role: "assistant", content: [{ type: "text", text }] }, session_id: sid });
};
const toolUse = (id, name, input) => out({ type: "assistant", message: { id: msgId(), role: "assistant", content: [{ type: "tool_use", id, name, input }] }, parent_tool_use_id: null, session_id: sid });
const toolResult = (id, content, isError = false) => out({ type: "user", message: { role: "user", content: [{ tool_use_id: id, type: "tool_result", content, is_error: isError }] }, parent_tool_use_id: null, session_id: sid });
const result = (text, extra = {}) => out({ type: "result", subtype: "success", is_error: false, result: text, num_turns: 2, total_cost_usd: 0.01, usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100 }, stop_reason: "end_turn", session_id: sid, ...extra });
const ask = (requestId, tool, input, toolUseId) => out({ type: "control_request", request_id: requestId, request: { subtype: "can_use_tool", tool_name: tool, input, tool_use_id: toolUseId, permission_suggestions: [] } });

async function firstTurn(text) {
  init();
  if (scenario === "hang") { streamText("working"); return; }
  if (scenario === "err") { out({ type: "assistant", message: { id: msgId(), content: [] }, error: "authentication_failed", session_id: sid }); out({ type: "result", subtype: "error", is_error: true, result: "Invalid API key", session_id: sid, api_error_status: 401 }); return; }
  if (scenario === "many") {
    for (let i = 0; i < 30; i++) { toolUse(`t${i}`, "Read", { file_path: `f${i}.txt` }); toolResult(`t${i}`, "ok"); }
    result("done");
    return;
  }
  streamText("Bắt đầu.");
  if (scenario === "auto") { toolUse("tool_a", "Read", { file_path: "a.txt" }); toolResult("tool_a", "x"); result("xong"); return; }
  toolUse("tool_1", "Bash", { command: process.env.FAKE_CMD || "echo hi > hello.txt" });
  ask("req_1", "Bash", { command: process.env.FAKE_CMD || "echo hi > hello.txt" }, "tool_1");
  await new Promise((res) => waiting.set("req_1", res));
}

// Ghi lại dòng lệnh + dấu hiệu token (KHÔNG ghi giá trị token) để test kiểm: token chỉ đi qua biến môi trường.
{
  const tok = process.env.AGENT_ISLAND_CU_TOKEN || "";
  log({ cwd: process.cwd(), argv: process.argv.slice(2), tokenEnvLen: tok.length, tokenInArgv: tok.length > 0 && process.argv.join(" ").includes(tok) });
}
const rl = createInterface({ input: process.stdin });
let first = true;
rl.on("line", async (line) => {
  let m; try { m = JSON.parse(line); } catch { return; }
  if (m.type === "user") {
    log({ user: m.message.content });
    if (first) { first = false; await firstTurn(m.message.content); }
    else { streamText("tiếp tục"); result("lượt hai"); }
  } else if (m.type === "control_response") {
    const r = m.response.response;
    log({ control: m.response.request_id, behavior: r.behavior, message: r.message });
    const w = waiting.get(m.response.request_id);
    waiting.delete(m.response.request_id);
    if (r.behavior === "allow") { toolResult("tool_1", "(Bash completed with no output)"); streamText("Đã chạy xong."); result("Đã chạy xong."); }
    else { toolResult("tool_1", "Permission denied: " + r.message, true); streamText("Bị từ chối."); result("Bị từ chối."); }
    w?.();
  }
});
rl.on("close", () => process.exit(0));
