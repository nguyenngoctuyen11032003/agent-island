import { ClaudeAgentParser, CodexAgentParser, type AgentWire } from "../../../core/agent-mode-parse";
import { CodexServerSession, type CodexServerCfg } from "../../../core/agent-mode-codex";
import type { Verdict } from "./bridge";
import type { AgentProc } from "./process";

/**
 * Cách nói chuyện với từng CLI (service không cần biết giao thức): giao việc, chen thêm yêu cầu vào việc ĐANG chạy, nối tiếp, trả lời duyệt quyền.
 *  - Claude: stream-json hai chiều; tin gửi giữa lượt được CLI đưa vào ngay sau bước công cụ đang chạy (hoặc thành lượt kế nếu tới sát lúc xong);
 *  - Codex: app-server (turn/steer); `codex exec` chỉ còn là đường lùi khi app-server không mở được (một lượt, không chen, không nhớ).
 */
export interface Driver {
  readonly kind: "claude" | "codex-server" | "codex-exec";
  /** Nhận tin giữa lượt / sau khi xong lượt. */
  readonly live: boolean;
  attach(p: AgentProc): void;
  begin(task: string): void;
  feed(line: string): AgentWire[];
  steer(text: string): boolean;
  followUp(text: string): boolean;
  respond(w: Extract<AgentWire, { w: "perm" }>, v: Verdict): void;
  /** Bảo CLI ngừng lượt đang chạy (lệnh trong sandbox của Codex không nằm trong cây tiến trình của app nên phải ngắt trước khi giết). */
  interrupt?(): void;
  /** CLI thoát sau khi đã báo xong lượt. */
  finished(): boolean;
  lastError(): string;
}

export function claudeDriver(): Driver {
  const parser = new ClaudeAgentParser();
  let proc: AgentProc | undefined;
  const say = (text: string) => { const ok = proc?.writeLine({ type: "user", message: { role: "user", content: text } }) ?? false; if (ok) parser.sent(); return ok; };
  return {
    kind: "claude", live: true, attach(p) { proc = p; }, begin(t) { say(t); }, feed: (l) => parser.feed(l), steer: say, followUp: say,
    respond(w, v) {
      const response = v.behavior === "allow" ? { behavior: "allow", updatedInput: v.updatedInput ?? w.input } : { behavior: "deny", message: v.message };
      proc?.writeLine({ type: "control_response", response: { subtype: "success", request_id: w.requestId, response } });
    },
    finished: () => false, lastError: () => "",
  };
}

export function codexServerDriver(cfg: CodexServerCfg): Driver & { ready(): boolean } {
  let proc: AgentProc | undefined;
  const s = new CodexServerSession(cfg, (o) => proc?.writeLine(o) ?? false);
  return {
    kind: "codex-server", live: true, attach(p) { proc = p; }, begin(t) { s.begin(t); }, feed: (l) => s.feed(l), steer: (t) => s.steer(t), followUp: (t) => s.followUp(t),
    respond(w, v) { s.answer(w.requestId, v.behavior === "allow"); }, interrupt() { s.interrupt(); }, finished: () => false, lastError: () => s.lastErrorText(), ready: () => s.ready,
  };
}

export function codexExecDriver(system: string): Driver {
  const parser = new CodexAgentParser();
  let proc: AgentProc | undefined;
  return {
    kind: "codex-exec", live: false, attach(p) { proc = p; },
    begin(t) { proc?.writeText(`<instructions>\n${system}\n</instructions>\n\n${t}`); proc?.endInput(); },
    feed: (l) => parser.feed(l), steer: () => false, followUp: () => false, respond: () => undefined, finished: () => parser.finished(), lastError: () => parser.lastErrorText(),
  };
}
