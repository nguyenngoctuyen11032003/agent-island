// Kiểu IPC renderer cho "assistant" — thuộc Agent B (xem OWNERSHIP.md). Kênh chat:* theo hợp đồng src/core/provider-types.ts.
// Kênh do Agent A cài đặt; khi chưa có handler, invoke bị từ chối với "No handler registered" (xem assistant/transport.ts).
import type { ChatSendOptions, ChatStreamPayload, CliSetupEvent, ModelInfo, ProviderId, ProviderStatus } from "../../core/provider-types";
import type { Conversation, ConversationSummary } from "../../core/chat-types";

export {};
declare global {
  interface IslandApi {
    chat: {
      methods: {
        providers(): Promise<ProviderStatus[]>;
        models(provider?: ProviderId): Promise<ModelInfo[]>;
        send(convId: string | null, text: string, mode: "text" | "voice", opts?: ChatSendOptions): Promise<{ ok: boolean; message?: string }>;
        stop(): Promise<boolean>;
        regenerate(convId: string, opts?: ChatSendOptions & { text?: string }): Promise<{ ok: boolean; message?: string }>;
        "set-model"(convId: string, model: string, provider: ProviderId): Promise<unknown>;
        list(): Promise<ConversationSummary[]>;
        get(id: string): Promise<Conversation | null>;
        delete(id: string): Promise<ConversationSummary[]>;
        rename(id: string, title: string): Promise<ConversationSummary[]>;
        status(): Promise<{ busy: boolean; convId: string | null }>;
        action(convId: string, msgId: string, index: number, decision: "confirm" | "dismiss"): Promise<{ ok: boolean; message?: string }>;
        link(url: string): Promise<boolean>;
        /** Chỉ có khi chạy với AGENT_ISLAND_MOCK_CHAT=1 (src/main/features/providers.ts). */
        "mock-run"(text: string, model: string, provider: ProviderId): Promise<boolean>;
        "mock-stop"(): Promise<boolean>;
      };
      events: { stream: ChatStreamPayload; event: unknown };
    };
    providers: {
      methods: {
        setup(id: ProviderId, opts?: { device?: boolean }): Promise<{ ok: boolean; message?: string }>;
        install(id: ProviderId): Promise<{ ok: boolean; message?: string }>;
        login(id: ProviderId, opts?: { device?: boolean }): Promise<{ ok: boolean; message?: string }>;
        logout(id: ProviderId): Promise<{ ok: boolean; message?: string }>;
        cancel(id: ProviderId): Promise<boolean>;
        code(id: ProviderId, code: string): Promise<boolean>;
        "open-url"(id: ProviderId): Promise<boolean>;
        state(): Promise<CliSetupEvent[]>;
        refresh(): Promise<ProviderStatus[]>;
      };
      events: { setup: CliSetupEvent };
    };
  }
}
