import type { FeatureContext } from "../ipc-registry";
import { CHAT_CHANNELS, PROVIDER_IDS, type ChatStreamPayload, type ProviderId } from "../../core/provider-types";
import { createMockProvider } from "../providers/mock";

/**
 * Feature "providers" — thuộc Agent A (xem OWNERSHIP.md). Tiền tố IPC được cấp: chat:, providers:
 * Kênh chat:* CŨ (chat:list, chat:send, chat:stop…) nằm trong src/main/chat.ts (cũng thuộc A), không đăng ký lại ở đây.
 *
 * Stub Phase 0: mặc định KHÔNG đăng ký gì (không đổi hành vi). Đặt biến môi trường AGENT_ISLAND_MOCK_CHAT=1
 * khi chạy dev để có chat:providers, chat:models và chat:mock-run (phát chat:stream giả) từ MockProvider —
 * giúp Agent B làm giao diện trước khi Agent A xong. Agent A thay toàn bộ file này bằng bản thật.
 */
export function register(ctx: FeatureContext): void {
  if (process.env.AGENT_ISLAND_MOCK_CHAT !== "1") return;
  const providers = PROVIDER_IDS.map((id) => createMockProvider(id));
  const pick = (id: unknown) => providers.find((p) => p.id === id);
  ctx.handle(CHAT_CHANNELS.providers, () => Promise.all(providers.map((p) => p.detect())));
  ctx.handle(CHAT_CHANNELS.models, async (_e, id) => (await Promise.all((pick(id) ? [pick(id)!] : providers).map((p) => p.listModels()))).flat());
  let running: AbortController | null = null;
  ctx.handle("chat:mock-run", async (_e, text, model, provider) => {
    const p = pick(provider) ?? providers[0]!;
    running?.abort();
    const ctl = new AbortController();
    running = ctl;
    const base = { convId: "mock", msgId: `mock-${Date.now()}`, model: typeof model === "string" ? model.slice(0, 100) : "mock-fast", provider: p.id as ProviderId };
    for await (const ev of p.run({ convId: base.convId, messages: [{ role: "user", content: typeof text === "string" ? text.slice(0, 8000) : "" }], model: base.model, signal: ctl.signal })) {
      ctx.send(CHAT_CHANNELS.stream, { ...ev, ...base } satisfies ChatStreamPayload);
    }
    if (running === ctl) running = null;
    return true;
  });
  ctx.handle("chat:mock-stop", () => { running?.abort(); return true; });
}
