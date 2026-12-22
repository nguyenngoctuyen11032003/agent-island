import type { AgentId } from "./agent-types";
import type { AgentSource, HostInfo } from "./types";

/**
 * Nhận diện một phiên agent để HIỂN THỊ: tên sản phẩm chuẩn ("Claude Code", "Codex"…), nơi chạy (Terminal, VS Code, ứng dụng)
 * và phiên có phải chạy NỀN (không có người ngồi trước nó) hay không. Hàm thuần, dùng chung main + renderer.
 *
 * Căn cứ đã quan sát thật (Claude Code 2.1.354, xem NOTES/agent-board.md):
 * - `CLAUDE_CODE_SESSION_ATTENDED` = "1" ở phiên tương tác (terminal, VS Code), "0" ở `claude -p` — kể cả khi `claude -p` được một
 *   phiên khác sinh ra. Phiên con KẾ THỪA `CLAUDE_CODE_ENTRYPOINT` của phiên cha ("claude-vscode") nên entrypoint không đủ để nhận ra.
 * - `claude -p` chạy thẳng có entrypoint "sdk-cli"; extension VS Code "claude-vscode"; terminal "cli".
 * - Codex: `originator` của rollout (codex_exec = chạy nền không tương tác; codex_vscode; codex_cli_rs) → host.entrypoint "codex-<nơi>".
 */

/** Nơi agent chạy, dạng khóa (giao diện tự dịch). */
export type AgentPlace = "terminal" | "windowsTerminal" | "vscode" | "vscodeTerminal" | "app" | "background" | "unknown";

export interface AgentIdentity {
  agent: AgentId;
  /** Tên sản phẩm chuẩn, không dịch. */
  product: string;
  place: AgentPlace;
  /** Phiên không có người tương tác (claude -p, codex exec, SDK): thường do agent/công cụ khác sinh ra. */
  background: boolean;
}

export const PRODUCT_NAMES: Record<AgentId, string> = {
  claude: "Claude Code", codex: "Codex", gemini: "Gemini CLI", cursor: "Cursor", copilot: "Copilot", opencode: "OpenCode", aider: "Aider",
};

/** Tối thiểu của phiên mà phần nhận diện cần. */
export interface IdentityInput { agent?: AgentId; source: AgentSource; host?: HostInfo }

/** Agent của phiên: trường `agent` (M6) nếu có, không thì suy từ nguồn. */
export function agentIdOf(s: IdentityInput): AgentId {
  if (s.agent) return s.agent;
  return s.source === "codex" ? "codex" : "claude";
}

/** Phiên chạy nền không có người tương tác. Không chắc chắn → false (thà hiện thừa còn hơn giấu mất phiên thật). */
export function isBackgroundSession(s: IdentityInput): boolean {
  const h = s.host;
  if (!h) return false;
  if (h.attended === false) return true;
  if (h.attended === true) return false;
  const ep = (h.entrypoint ?? "").toLowerCase();
  // Bản Claude Code cũ chưa có biến ATTENDED: `claude -p`/SDK chạy thẳng có entrypoint "sdk-*".
  if (ep.startsWith("sdk-") || ep === "sdk") return true;
  if (ep === "codex-exec") return true;
  return false;
}

export function placeOf(s: IdentityInput): AgentPlace {
  if (isBackgroundSession(s)) return "background";
  const h = s.host ?? {};
  const ep = (h.entrypoint ?? "").toLowerCase();
  const term = (h.termProgram ?? "").toLowerCase();
  if (ep.includes("desktop") || ep === "codex-app") return "app";
  if (ep.includes("vscode") || s.source === "vscode") return "vscode";
  if (s.source === "desktop") return "app";
  // CLI trong terminal tích hợp của VS Code (TERM_PROGRAM=vscode) khác với panel extension.
  if (term === "vscode") return "vscodeTerminal";
  if (h.wtSession) return "windowsTerminal";
  if (ep === "cli" || ep.endsWith("-cli") || term || s.source === "cli") return "terminal";
  return "unknown";
}

export function identify(s: IdentityInput): AgentIdentity {
  const agent = agentIdOf(s);
  return { agent, product: PRODUCT_NAMES[agent] ?? agent, place: placeOf(s), background: isBackgroundSession(s) };
}

export const PLACE_LABELS: Record<"vi" | "en", Record<AgentPlace, string>> = {
  vi: { terminal: "Terminal", windowsTerminal: "Windows Terminal", vscode: "VS Code", vscodeTerminal: "Terminal VS Code", app: "Ứng dụng", background: "Chạy nền", unknown: "" },
  en: { terminal: "Terminal", windowsTerminal: "Windows Terminal", vscode: "VS Code", vscodeTerminal: "VS Code terminal", app: "Desktop app", background: "Background", unknown: "" },
};

/** "Claude Code · VS Code", "Codex · Terminal", "Claude Code · Ứng dụng" → với ứng dụng dùng tên app thật ("Claude", "Codex"). */
export function identityLabel(id: AgentIdentity, lang: "vi" | "en" = "vi"): string {
  if (id.place === "app") return id.agent === "claude" ? "Claude app" : `${id.product} app`;
  const place = PLACE_LABELS[lang][id.place];
  return place ? `${id.product} · ${place}` : id.product;
}
