import { describe, expect, it } from "vitest";
import { createMockProvider } from "../../src/main/providers/mock";
import type { RunRequest, StreamEvent } from "../../src/core/provider-types";

const req = (signal: AbortSignal, content = "xin chào"): RunRequest => ({ convId: "c1", messages: [{ role: "user", content }], model: "mock-fast", signal });

async function collect(it: AsyncIterable<StreamEvent>) {
  const out: StreamEvent[] = [];
  for await (const e of it) out.push(e);
  return out;
}

describe("MockProvider", () => {
  it("detect: luôn sẵn sàng, đúng id", async () => {
    const p = createMockProvider("codex");
    expect(p.id).toBe("codex");
    expect(await p.detect()).toMatchObject({ id: "codex", installed: true, loggedIn: true });
  });

  it("listModels: model thuộc đúng provider, có tier", async () => {
    const ms = await createMockProvider("claude").listModels();
    expect(ms.length).toBeGreaterThan(0);
    for (const m of ms) { expect(m.provider).toBe("claude"); expect(m.tier).toBeDefined(); }
  });

  it("run: start → thinking → delta… → usage → done; done.text = nối các delta", async () => {
    const ev = await collect(createMockProvider("claude", { delayMs: 0, reply: "một hai ba" }).run(req(new AbortController().signal)));
    expect(ev[0]).toEqual({ t: "start" });
    expect(ev.some((e) => e.t === "thinking")).toBe(true);
    const deltas = ev.filter((e): e is Extract<StreamEvent, { t: "delta" }> => e.t === "delta").map((e) => e.text).join("");
    const done = ev.at(-1);
    expect(done).toEqual({ t: "done", text: "một hai ba" });
    expect(deltas).toBe("một hai ba");
    expect(ev.some((e) => e.t === "usage")).toBe(true);
  });

  it("run: hủy giữa chừng → error cancelled, không có done", async () => {
    const ctl = new AbortController();
    const out: StreamEvent[] = [];
    for await (const e of createMockProvider("claude", { delayMs: 1, reply: "a b c d e f g h" }).run(req(ctl.signal))) {
      out.push(e);
      if (e.t === "delta") ctl.abort();
    }
    expect(out.at(-1)).toMatchObject({ t: "error", code: "cancelled" });
    expect(out.some((e) => e.t === "done")).toBe(false);
  });

  it("run: giả lập lỗi có mã", async () => {
    const ev = await collect(createMockProvider("codex", { delayMs: 0, failWith: "not_logged_in" }).run(req(new AbortController().signal)));
    expect(ev.at(-1)).toMatchObject({ t: "error", code: "not_logged_in" });
  });
});
