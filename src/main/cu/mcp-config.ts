/**
 * Cấu hình để một CLI (Claude Code `claude -p`, Codex `codex exec`) chạy máy chủ MCP của Agent Island.
 * Token KHÔNG nằm trên dòng lệnh: cấu hình chỉ chứa `${AGENT_ISLAND_CU_TOKEN}` (Claude tự mở rộng) / tên biến cần chuyển tiếp (Codex);
 * giá trị thật được truyền qua BIẾN MÔI TRƯỜNG của tiến trình CLI (`env` trong kết quả) — bên gọi đặt nó vào `spawn(..., { env })`.
 * Đường CLI dùng máy chủ MCP này (công cụ `computer`); đường API (khóa Anthropic) dùng công cụ gốc `computer_20251124` với CÙNG backend người gác (nối ở đợt sau).
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DATA_DIR } from "../paths";

/**
 * Kiểu này kéo src/mcp/cu-server/index.ts vào chương trình biên dịch của tsconfig.main.json (include chỉ có src/main, src/core, …) nên tsc PHÁT RA
 * dist/main/mcp/cu-server/index.js — chính tệp được sao chép ra ~/.agent-island/cu-mcp.js. (Cách sạch hơn: thêm "src/mcp" vào include; xem NOTES/h-cu.md.)
 */
export type CuMcpToolName = (typeof import("../../mcp/cu-server/index").TOOLS)[number]["name"];

export const MCP_SERVER_NAME = "agent-island-cu";
export const MCP_TOKEN_ENV = "AGENT_ISLAND_CU_TOKEN";
export const MCP_FILE_NAME = "cu-mcp.js";
/**
 * Hạn chót một lời gọi công cụ ở phía CLI. Lời gọi được giữ suốt lúc trợ lý nhường người dùng nên phải dài (24 giờ, không ngắn hơn CALL_TIMEOUT_MS của máy chủ MCP).
 * Claude: trường `timeout` của máy chủ (ms) — không đặt thì lời gọi stdio im quá 30 phút bị coi là chết. Codex: tool_timeout_sec (mặc định chỉ 60 s).
 */
export const CLAUDE_TOOL_TIMEOUT_MS = 86_400_000;
export const CODEX_TOOL_TIMEOUT_SEC = 86_500;

export interface McpBuildInput {
  /** Đường dẫn tuyệt đối tới cu-mcp.js đã cài. */
  script: string;
  port: number;
  token: string;
  /** Lệnh chạy node; mặc định "node" (node hệ thống như hook.js). */
  node?: string;
}

export interface McpConfig {
  /** Chuỗi JSON cho `claude --mcp-config <json>` (không chứa token). */
  claudeJson: string;
  /** Đối số dòng lệnh đầy đủ cho claude: ["--mcp-config", json, "--strict-mcp-config", "--allowedTools", "mcp__agent-island-cu"]. */
  claudeArgs: string[];
  /** Đối số `-c` cho `codex exec` (TOML nội tuyến, không chứa token). */
  codexArgs: string[];
  /** Biến môi trường PHẢI đặt cho tiến trình CLI (chứa token). */
  env: Record<string, string>;
  /** Tên công cụ dạng Claude để cho phép trước (không hỏi quyền công cụ). */
  allowedTools: string[];
}

/** Chuỗi TOML cơ bản (có thoát); chỉ dùng cho đường dẫn/ký tự an toàn do ta dựng. */
const toml = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

export function buildMcpConfigFor(i: McpBuildInput): McpConfig {
  const node = i.node ?? "node";
  const args = [i.script, "--port", String(i.port)];
  const json = JSON.stringify({ mcpServers: { [MCP_SERVER_NAME]: { command: node, args, env: { [MCP_TOKEN_ENV]: `\${${MCP_TOKEN_ENV}}` }, timeout: CLAUDE_TOOL_TIMEOUT_MS } } });
  const key = `mcp_servers.${MCP_SERVER_NAME}`;
  return {
    claudeJson: json,
    claudeArgs: ["--mcp-config", json, "--strict-mcp-config", "--allowedTools", `mcp__${MCP_SERVER_NAME}`],
    codexArgs: ["-c", `${key}.command=${toml(node)}`, "-c", `${key}.args=[${args.map(toml).join(", ")}]`, "-c", `${key}.env_vars=[${toml(MCP_TOKEN_ENV)}]`,
      // Codex với approval_policy="never" TỪ CHỐI mọi công cụ MCP ("requires approval, but approval policy is never") → phải duyệt trước CHO RIÊNG máy chủ này.
      // An toàn: máy chủ là của app, mọi hành động vẫn đi qua guard (phiên, rủi ro, hỏi người dùng, giới hạn, nhật ký).
      "-c", `${key}.default_tools_approval_mode="approve"`,
      // Mặc định Codex bỏ một lời gọi sau 60 giây: ngắn hơn cả thời gian chờ thẻ duyệt, chưa kể lúc nhường người dùng.
      "-c", `${key}.tool_timeout_sec=${CODEX_TOOL_TIMEOUT_SEC}`],
    env: { [MCP_TOKEN_ENV]: i.token },
    allowedTools: [`mcp__${MCP_SERVER_NAME}`],
  };
}

/** Nơi tệp MCP đã biên dịch nằm khi chạy từ dist (dist/main/main/cu → dist/main/mcp/cu-server/index.js). Cũng đúng trong app.asar (Electron đọc được). */
export function bundledMcpPath(dir: string = __dirname): string {
  return resolve(dir, "../../mcp/cu-server/index.js");
}

export const installedMcpPath = (): string => join(DATA_DIR, MCP_FILE_NAME);

/** Sao chép máy chủ MCP ra ~/.agent-island/cu-mcp.js (giống cách hook.js được cài). Chỉ ghi khi nội dung đổi. Trả đường dẫn đã cài. */
export function installMcpServer(src: string = bundledMcpPath(), dest: string = installedMcpPath()): string {
  if (!existsSync(src)) throw new Error(`Không tìm thấy máy chủ MCP đã biên dịch: ${src}`);
  mkdirSync(dirname(dest), { recursive: true });
  const next = readFileSync(src);
  let same = false;
  try { same = existsSync(dest) && readFileSync(dest).equals(next); } catch { same = false; }
  if (!same) { try { writeFileSync(dest, next); } catch { copyFileSync(src, dest); } }
  return dest;
}
