import { describe, expect, it } from "vitest";
import { normalizeCursor } from "../../src/adapters/cursor";
import type { HookEnvelope } from "../../src/adapters/hooks";
import { reduce } from "../../src/core/reducer";

const env = (payload: Record<string, unknown>, ts: number): HookEnvelope => ({ v: 1, ts, agent: "cursor", payload: { conversation_id: "c-1", workspace_roots: ["D:\\w\\demo"], ...payload } });

describe("rv1: Cursor stop status=error phải thành lượt LỖI (failure), không phải 'xong' thường", () => {
  it("normalize đặt ok=false; reducer gắn failure kèm lời nhắn", () => {
    const now = Date.now();
    const start = normalizeCursor(env({ hook_event_name: "beforeSubmitPrompt", prompt: "làm" }, now - 2000))!;
    const stop = normalizeCursor(env({ hook_event_name: "stop", status: "error" }, now - 1000))!;
    expect(stop.ok).toBe(false);
    const s = reduce(reduce(undefined, start), stop);
    expect(s.state).toBe("done");
    expect(s.failure).toMatchObject({ message: expect.stringContaining("Lỗi") });
  });
  it("stop completed không có failure", () => {
    const now = Date.now();
    const stop = normalizeCursor(env({ hook_event_name: "stop", status: "completed" }, now))!;
    expect(stop.ok).toBeUndefined();
    expect(reduce(undefined, stop).failure).toBeUndefined();
  });
});
