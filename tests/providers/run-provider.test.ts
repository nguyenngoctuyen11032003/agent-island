import { describe, expect, it } from "vitest";
import type { StreamEvent } from "../../src/core/provider-types";
import { runProvider } from "../../src/main/modules/assistant";
import { ProviderError } from "../../src/main/providers/errors";
import { createMockProvider } from "../../src/main/providers/mock";
import { ProviderRegistry } from "../../src/main/providers/registry";
import { initProviders } from "../../src/main/providers/runtime";

const settings = (models = { claude: "sonnet", codex: "" }) => () => ({ assistantWeb: false, assistantModel: "", features: { assistant: { models } } as never });
const msg = [{ role: "user" as const, content: "xin chào" }];

describe("runProvider (assistant → registry → provider)", () => {
  it("gom delta/thinking/usage; onEvent nhận mọi sự kiện; tokens = vào + ra", async () => {
    initProviders(settings(), { registry: new ProviderRegistry({ claude: createMockProvider("claude", { delayMs: 0, reply: "chào bạn" }), codex: createMockProvider("codex", { delayMs: 0 }) }) });
    const seen: StreamEvent["t"][] = [];
    let streamed = "";
    const r = await runProvider("claude", { system: "s", messages: msg, model: "mock-fast", signal: new AbortController().signal, onDelta: (t) => (streamed += t), onEvent: (e) => seen.push(e.t) });
    expect(r.text).toBe("chào bạn");
    expect(streamed).toBe("chào bạn");
    expect(r.thinking).toBe("…");
    expect(r.usage).toEqual({ input: 8, output: 8, costUsd: 0 });
    expect(r.tokens).toBe(16);
    expect(seen).toEqual(["start", "thinking", "delta", "delta", "usage", "done"]);
  });

  it("lỗi → ProviderError có mã; provider kia sẵn sàng → gợi ý chuyển (kèm model mặc định), không tự chạy provider kia", async () => {
    initProviders(settings(), { registry: new ProviderRegistry({ claude: createMockProvider("claude", { delayMs: 0 }), codex: createMockProvider("codex", { failWith: "not_logged_in" }) }) });
    const e = await runProvider("codex", { system: "s", messages: msg, signal: new AbortController().signal }).catch((x) => x);
    expect(e).toBeInstanceOf(ProviderError);
    expect(e).toMatchObject({ code: "not_logged_in", suggest: { provider: "claude", model: "sonnet" } });
  });

  it("lỗi không thuộc loại 'không dùng được' (failed) → không gợi ý", async () => {
    initProviders(settings(), { registry: new ProviderRegistry({ claude: createMockProvider("claude", { failWith: "failed" }), codex: createMockProvider("codex") }) });
    const e = await runProvider("claude", { system: "s", messages: msg, signal: new AbortController().signal }).catch((x) => x);
    expect(e).toMatchObject({ code: "failed" });
    expect(e.suggest).toBeUndefined();
  });

  it("hủy → AbortError (không phải lỗi provider)", async () => {
    initProviders(settings(), { registry: new ProviderRegistry({ claude: createMockProvider("claude", { delayMs: 30 }), codex: createMockProvider("codex") }) });
    const ctl = new AbortController();
    setTimeout(() => ctl.abort(), 10);
    const e = await runProvider("claude", { system: "s", messages: msg, signal: ctl.signal }).catch((x) => x);
    expect(e.name).toBe("AbortError");
  });
});
