import type { FeatureContext } from "../ipc-registry";
import { CHAT_CHANNELS, type ChatStreamPayload, type ProviderId } from "../../core/provider-types";
import { fragmentOf } from "../settings-fragments";
import assistantFragment from "../settings-fragments/assistant";
import { isProviderId } from "../providers/registry";
import { chatController, registry, setStreamSink } from "../providers/runtime";

/**
 * Feature "providers" — thuộc Agent A (xem OWNERSHIP.md). Tiền tố IPC được cấp: chat:, providers:
 * Kênh chat:* CŨ (chat:list, chat:send, chat:stop…) nằm trong src/main/chat.ts (cũng thuộc A), không đăng ký lại ở đây.
 *
 *  chat:providers            → ProviderStatus[]   (kiểm tra cài đặt/đăng nhập, KHÔNG tốn token; cache 60 s)
 *  chat:models (provider?)   → ModelInfo[]        (mặc định + ~/.codex cache + model tự thêm trong Cài đặt)
 *  chat:regenerate (convId, opts?)                → chạy lại câu hỏi cuối
 *  chat:set-model (convId, model, provider)      → nhớ model cho hội thoại
 *  providers:refresh         → ProviderStatus[]   (bỏ cache, kiểm tra lại — nút "Kiểm tra lại" trong Cài đặt)
 *  chat:stream (main → island) ChatStreamPayload  (ChatController phát, gộp delta mỗi ~40 ms)
 *
 * AGENT_ISLAND_MOCK_CHAT=1: provider giả (runtime.initProviders) + chat:mock-run / chat:mock-stop cho người làm giao diện.
 * register() đồng bộ: mọi việc chậm (dò CLI) chỉ chạy khi renderer gọi.
 */
export function register(ctx: FeatureContext): void {
  setStreamSink((p) => ctx.send(CHAT_CHANNELS.stream, p));

  ctx.handle(CHAT_CHANNELS.providers, () => registry().statuses());
  ctx.handle("providers:refresh", () => { registry().refresh(); return registry().statuses(); });
  ctx.handle(CHAT_CHANNELS.models, (_e, id) => registry().models(isProviderId(id) ? id : undefined));
  ctx.handle(CHAT_CHANNELS.regenerate, (_e, convId, opts) => {
    const c = chatController();
    if (!c) return { ok: false, message: "Khung Chat chưa sẵn sàng." };
    return c.regenerate(typeof convId === "string" ? convId.slice(0, 200) : "", opts);
  });
  ctx.handle(CHAT_CHANNELS.setModel, (_e, convId, model, provider) => {
    const c = chatController();
    if (!c) return { ok: false, message: "Khung Chat chưa sẵn sàng." };
    return c.setModel(typeof convId === "string" ? convId.slice(0, 200) : "", model, provider);
  });

  // Đổi đường dẫn CLI trong Cài đặt → dò lại ngay (không đợi hết cache 60 s).
  ctx.onSettings((next, prev) => {
    const a = fragmentOf(next, assistantFragment), b = fragmentOf(prev, assistantFragment);
    if (a.claudePath !== b.claudePath || a.codexPath !== b.codexPath) { try { registry().refresh(); } catch { /* chưa khởi tạo */ } }
  });

  if (process.env.AGENT_ISLAND_MOCK_CHAT === "1") registerMock(ctx);
}

/** Chạy thử luồng stream mà không cần hội thoại (chỉ khi AGENT_ISLAND_MOCK_CHAT=1). */
function registerMock(ctx: FeatureContext) {
  let running: AbortController | null = null;
  ctx.handle("chat:mock-run", async (_e, text, model, provider) => {
    const id: ProviderId = isProviderId(provider) ? provider : "claude";
    running?.abort();
    const ctl = new AbortController();
    running = ctl;
    const base = { convId: "mock", msgId: `mock-${Date.now()}`, model: typeof model === "string" ? model.slice(0, 100) : "mock-fast", provider: id };
    for await (const ev of registry().get(id).run({ convId: base.convId, messages: [{ role: "user", content: typeof text === "string" ? text.slice(0, 8000) : "" }], model: base.model, signal: ctl.signal })) {
      ctx.send(CHAT_CHANNELS.stream, { ...ev, ...base } satisfies ChatStreamPayload);
    }
    if (running === ctl) running = null;
    return true;
  });
  ctx.handle("chat:mock-stop", () => { running?.abort(); return true; });
}
