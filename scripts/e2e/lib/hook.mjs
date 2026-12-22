// Sự kiện hook GIẢ theo ĐÚNG định dạng thật của hook/hook.js (phong bì { v, agent, ts, claudePid, ppid, env, payload }) và
// payload của Claude Code ({ hook_event_name, session_id, cwd, … }). Phần dựng sự kiện là THUẦN (có test); gửi qua máy chủ hook
// thật bằng http.request (không dùng fetch: xem cdp.mjs).
import { spawn } from "node:child_process";
import { join } from "node:path";
import { httpCall } from "./cdp.mjs";

/** Phong bì như hook.js dựng. `claudePid` mặc định là tiến trình kiểm thử (đang sống, để app không coi phiên là đã chết). */
export function envelope(payload, { ts = Date.now(), claudePid = process.pid, agent = "claude", extra = {} } = {}) {
  return { v: 1, agent, ts, claudePid, ppid: claudePid, env: { entrypoint: "cli", termProgram: "e2e", wtSession: false, vscode: false, attended: true }, payload, ...extra };
}

/** Bộ dựng payload theo từng loại hook (mọi trường đúng tên thật). */
export const ev = {
  sessionStart: (sid, cwd, source = "startup") => ({ hook_event_name: "SessionStart", session_id: sid, cwd, source }),
  prompt: (sid, cwd, prompt) => ({ hook_event_name: "UserPromptSubmit", session_id: sid, cwd, prompt }),
  preTool: (sid, cwd, tool, input, id) => ({ hook_event_name: "PreToolUse", session_id: sid, cwd, tool_name: tool, tool_input: input, tool_use_id: id }),
  postTool: (sid, cwd, tool, id, durationMs = 400) => ({ hook_event_name: "PostToolUse", session_id: sid, cwd, tool_name: tool, tool_input: {}, tool_response: {}, tool_use_id: id, duration_ms: durationMs }),
  /** `type` = notification_type: "idle_prompt" (chỉ nhắc) hoặc "permission_prompt"/"agent_needs_input" (cần người dùng ⇒ phiên chuyển waiting). */
  notification: (sid, cwd, message, type = "idle_prompt") => ({ hook_event_name: "Notification", session_id: sid, cwd, message, notification_type: type }),
  stop: (sid, cwd, message = "Xong", backgroundTasks) => ({ hook_event_name: "Stop", session_id: sid, cwd, last_assistant_message: message, ...(backgroundTasks ? { background_tasks: backgroundTasks } : {}) }),
  subagentStart: (sid, cwd, agentId, agentType = "general-purpose") => ({ hook_event_name: "SubagentStart", session_id: sid, cwd, agent_id: agentId, agent_type: agentType }),
  subagentStop: (sid, cwd, agentId, agentType = "general-purpose") => ({ hook_event_name: "SubagentStop", session_id: sid, cwd, agent_id: agentId, agent_type: agentType }),
  sessionEnd: (sid, cwd) => ({ hook_event_name: "SessionEnd", session_id: sid, cwd, reason: "other" }),
  permission: (sid, cwd, tool, input) => ({ hook_event_name: "PermissionRequest", session_id: sid, cwd, tool_name: tool, tool_input: input }),
};

/**
 * Một "lượt làm việc" ngắn của một phiên (dùng cho tải mô phỏng của soak): trả danh sách payload theo thứ tự.
 * `r` là hàm ngẫu nhiên trong [0,1) (truyền vào để xác định được).
 */
export function turnScript(sid, cwd, n, r = Math.random) {
  const tools = [["Read", { file_path: cwd + "\\src\\a.ts" }], ["Edit", { file_path: cwd + "\\src\\b.ts" }], ["Bash", { command: "npm test" }], ["Grep", { pattern: "TODO" }]];
  const out = [ev.prompt(sid, cwd, `Việc số ${n}: sửa lỗi và chạy test`)];
  const k = 1 + Math.floor(r() * 3);
  for (let i = 0; i < k; i++) {
    const [name, input] = tools[Math.floor(r() * tools.length)];
    const id = `t${n}-${i}`;
    out.push(ev.preTool(sid, cwd, name, input, id), ev.postTool(sid, cwd, name, id, 100 + Math.floor(r() * 900)));
  }
  if (r() < 0.2) out.push(ev.notification(sid, cwd, "Đang chờ bạn"));
  out.push(ev.stop(sid, cwd, `Đã xong việc ${n}`));
  return out;
}

/** Gửi một sự kiện tới máy chủ hook thật. Trả { status, body }. `hold`: không đợi phản hồi (dùng cho /permission). */
export function sendEvent({ port, token, payload, path = "/event", headers = {}, extra = {}, timeoutMs = 15000 }) {
  return httpCall({ port, path, method: "POST", body: envelope(payload, { extra }), headers: { "x-agent-island-token": token, ...headers }, timeoutMs });
}

/** Chạy hook/hook.js THẬT (tiến trình Node con) với payload qua stdin; trả mã thoát. `home` = AGENT_ISLAND_HOME của lần chạy. */
export function runRealHook({ root, home, payload, env = {}, timeoutMs = 10000 }) {
  return new Promise((res) => {
    const child = spawn(process.execPath, [join(root, "hook", "hook.js")], { env: { ...process.env, AGENT_ISLAND_HOME: home, ...env }, stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    const t = setTimeout(() => { try { child.kill(); } catch { /* đã thoát */ } }, timeoutMs);
    child.on("exit", (code) => { clearTimeout(t); res({ code, out }); });
    child.stdin.end(JSON.stringify(payload));
  });
}
