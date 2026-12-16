import type { ChatProvider, ModelInfo, ProviderId, RunRequest, StreamErrorCode, StreamEvent } from "../../core/provider-types";

export interface MockOptions {
  /** Câu trả lời giả; được chia theo từ thành nhiều delta. */
  reply?: string;
  /** Độ trễ giữa các sự kiện (ms). 0 = không chờ. */
  delayMs?: number;
  /** Giả lập lỗi có mã thay vì trả lời. */
  failWith?: StreamErrorCode;
}

const MODELS: Record<ProviderId, ModelInfo[]> = {
  claude: [
    { id: "mock-fast", provider: "claude", label: "Mock Fast", description: "Trả lời nhanh (giả lập)", tier: "fast" },
    { id: "mock-deep", provider: "claude", label: "Mock Deep", description: "Suy nghĩ sâu (giả lập)", tier: "deep", efforts: ["low", "medium", "high"] },
  ],
  codex: [
    { id: "mock-codex", provider: "codex", label: "Mock Codex", description: "Codex giả lập", tier: "balanced", efforts: ["low", "medium", "high"] },
  ],
};

const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((res) => {
  if (ms <= 0 || signal.aborted) return res();
  const t = setTimeout(done, ms);
  function done() { clearTimeout(t); signal.removeEventListener("abort", done); res(); }
  signal.addEventListener("abort", done, { once: true });
});

/** Provider giả cho phát triển UI/test: không chạy tiến trình, không gọi mạng. */
export function createMockProvider(id: ProviderId = "claude", opts: MockOptions = {}): ChatProvider {
  const delay = opts.delayMs ?? 40;
  return {
    id,
    detect: async () => ({ id, installed: true, loggedIn: true, version: "mock" }),
    listModels: async () => MODELS[id].map((m) => ({ ...m })),
    async *run(req: RunRequest): AsyncIterable<StreamEvent> {
      const cancelled: StreamEvent = { t: "error", code: "cancelled", message: "Đã dừng" };
      if (req.signal.aborted) { yield cancelled; return; }
      yield { t: "start" };
      if (opts.failWith) { yield { t: "error", code: opts.failWith, message: `mock: ${opts.failWith}` }; return; }
      yield { t: "thinking", text: "…" };
      const last = req.messages.at(-1)?.content ?? "";
      const reply = opts.reply ?? `(${req.model}) Bạn vừa nói: ${last}`;
      const parts = reply.match(/\S+\s*/g) ?? [];
      for (const p of parts) {
        await sleep(delay, req.signal);
        if (req.signal.aborted) { yield cancelled; return; }
        yield { t: "delta", text: p };
      }
      yield { t: "usage", input: last.length, output: reply.length, costUsd: 0 };
      yield { t: "done", text: reply };
    },
  };
}
