import { describe, expect, it } from "vitest";
import { agentEventToRaw, createAgentSource } from "../../src/main/inbox/sources/agent";
import type { RawInboxItem } from "../../src/core/inbox-types";
import type { SourceContext } from "../../src/main/inbox/source";

const ctxOf = (out: RawInboxItem[]): SourceContext => ({
  sourceId: "agent", now: () => 1, cursor: undefined, signal: new AbortController().signal,
  emit: async (r) => { out.push(r); return { durable: true, outcome: "stored" }; },
  emitBatch: async () => [], markReadAtSource: async () => {}, reportHealth: () => {}, touchSuccess: () => {}, log: () => {},
});

describe("nguồn agent", () => {
  it("yêu cầu quyền có mức gợi ý cao nhất và id riêng theo yêu cầu", () => {
    const a = agentEventToRaw({ type: "permission", sessionId: "s1", project: "demo", agent: "claude", tool: "Bash", at: 10, requestId: 3 });
    const b = agentEventToRaw({ type: "permission", sessionId: "s1", project: "demo", agent: "claude", tool: "Bash", at: 10, requestId: 4 });
    expect(a.hintPriority).toBe(4);
    expect(a.externalId).not.toBe(b.externalId);
    expect(a.title).toBe("Claude xin quyền: Bash");
    expect(agentEventToRaw({ type: "done", sessionId: "s1", project: "demo", agent: "codex", at: 11 }).title).toBe("Codex đã xong việc");
  });
  it("tin đến trước khi start được giữ và phát đủ sau khi start (không mất lúc khởi động)", async () => {
    const out: RawInboxItem[] = []; const s = createAgentSource();
    s.push({ type: "waiting", sessionId: "s1", project: "p", at: 1 });
    s.push({ type: "done", sessionId: "s2", project: "p", at: 2 });
    expect(out).toHaveLength(0);
    await s.start(ctxOf(out)); await s.start(ctxOf(out));
    expect(out.map((r) => r.externalId)).toEqual(["waiting|s1|1", "done|s2|2"]);
    s.push({ type: "done", sessionId: "s3", project: "p", at: 3 });
    expect(out).toHaveLength(3);
    await s.stop("app-quit"); s.push({ type: "done", sessionId: "s4", project: "p", at: 4 });
    expect(out).toHaveLength(3); // sau stop, giữ trong hàng đợi, không phát
  });
});
