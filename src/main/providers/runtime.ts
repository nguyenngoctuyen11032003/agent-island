import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { ChatStreamPayload, ProviderId } from "../../core/provider-types";
import { DATA_DIR } from "../paths";
import { fragmentOf, type FeatureSettings } from "../settings-fragments";
import assistantFragment, { type AssistantSettings } from "../settings-fragments/assistant";
import { setManagedRoot } from "./binary";
import { createClaudeProvider } from "./claude-cli";
import { createCodexProvider } from "./codex-cli";
import { createMockProvider } from "./mock";
import { ProviderRegistry } from "./registry";

/**
 * Điểm nối dùng chung của Agent A (không cần sửa index.ts):
 *  - createAssistant() gọi initProviders(getSettings) lúc khởi động → registry dùng chung;
 *  - registerChatIpc() (chat.ts) gửi ChatController vào đây → features/providers.ts dùng cho chat:regenerate / chat:set-model;
 *  - features/providers.ts gắn kênh chat:stream (ctx.send) → ChatController phát sự kiện stream qua emitStream().
 */
export interface SettingsLike { features: FeatureSettings; assistantWeb: boolean; assistantModel: string }

/** Thư mục trung lập: không có CLAUDE.md / AGENTS.md / cấu hình dự án nào bị nạp vào câu hỏi. */
export const NEUTRAL_CWD = join(DATA_DIR, "assistant-cwd");
/** Nơi ứng dụng tự tải Claude/Codex CLI cho máy chưa có (Cài đặt › Trợ lý AI › Cài và đăng nhập). */
export const MANAGED_CLI_DIR = join(DATA_DIR, "cli");

let getSettings: (() => SettingsLike) | null = null;
let reg: ProviderRegistry | null = null;

export function assistantSettings(s: SettingsLike): AssistantSettings {
  const a = fragmentOf(s, assistantFragment);
  // Tương thích: model Claude cũ (assistantModel) là mặc định khi chưa chọn model mới.
  return a.models.claude || !s.assistantModel ? a : { ...a, models: { ...a.models, claude: s.assistantModel } };
}

export function initProviders(get: () => SettingsLike, opts: { mock?: boolean; log?: (m: string) => void; registry?: ProviderRegistry } = {}): ProviderRegistry {
  getSettings = get;
  setManagedRoot(MANAGED_CLI_DIR);
  if (opts.registry) return (reg = opts.registry);
  const mock = opts.mock ?? process.env.AGENT_ISLAND_MOCK_CHAT === "1";
  const ctx = {
    settings: () => { const s = get(); return { ...assistantSettings(s), web: !!s.assistantWeb }; },
    cwd: () => { try { mkdirSync(NEUTRAL_CWD, { recursive: true }); } catch { /* spawn sẽ báo lỗi */ } return NEUTRAL_CWD; },
  };
  reg = mock
    ? new ProviderRegistry({ claude: createMockProvider("claude"), codex: createMockProvider("codex") })
    : new ProviderRegistry({ claude: createClaudeProvider(ctx, { log: opts.log }), codex: createCodexProvider(ctx, { log: opts.log }) });
  return reg;
}

export function registry(): ProviderRegistry {
  if (!reg) throw new Error("Chưa khởi tạo provider (initProviders).");
  return reg;
}

export function currentAssistantSettings(): AssistantSettings | null {
  return getSettings ? assistantSettings(getSettings()) : null;
}

/** Model mặc định của provider theo cài đặt ("" = để CLI tự chọn). */
export const defaultModel = (p: ProviderId) => currentAssistantSettings()?.models[p] ?? "";

let sink: ((p: ChatStreamPayload) => void) | null = null;
export function setStreamSink(fn: ((p: ChatStreamPayload) => void) | null) { sink = fn; }
export function emitStream(p: ChatStreamPayload) { try { sink?.(p); } catch { /* cửa sổ đã đóng */ } }

/** Phần ChatController mà feature cần (tránh import vòng). */
export interface ChatControl {
  regenerate(convId: string, opts?: unknown): unknown;
  /** Tự kiểm tra model/provider (tham số đến thẳng từ IPC). */
  setModel(convId: string, model: unknown, provider: unknown): unknown;
  /** (h-vfast) Khởi động trước / kết thúc phiên nói trực tiếp. */
  warmLive?(o: unknown): unknown;
  endLive?(): unknown;
}
let controller: ChatControl | null = null;
export function setChatController(c: ChatControl | null) { controller = c; }
export function chatController(): ChatControl | null { return controller; }
