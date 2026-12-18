import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { logRenderer, traceEnabled, traceFor } from "../../src/main/chat-trace";

const dirs: string[] = [];
afterEach(() => { delete process.env.AGENT_ISLAND_VOICE_TRACE; for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

describe("chat-trace: chỉ chạy khi bật biến môi trường, không telemetry", () => {
  it("tắt mặc định: không có hàm ghi mốc, không ghi gì", () => {
    delete process.env.AGENT_ISLAND_VOICE_TRACE;
    expect(traceEnabled()).toBe(false);
    expect(traceFor("m1")).toBeUndefined();
    expect(logRenderer({ id: "m1", marks: [["t0", 1]] })).toBe(false);
  });
  it("bật bằng đường dẫn: ghi JSONL cục bộ; từ chối tên/số bất thường và không ghi nội dung tùy ý", () => {
    const d = mkdtempSync(join(tmpdir(), "ai-trace-")); dirs.push(d);
    const f = join(d, "t.jsonl");
    process.env.AGENT_ISLAND_VOICE_TRACE = f;
    traceFor("m1")!("sent", { warm: true });
    expect(logRenderer({ id: "m1", marks: [["t0", 10], ["bad name!", 5], ["play", Number.NaN], ["play", 30], ["x", "chuỗi"]], extra: { synthMs: 80, secret: "abc", chars: 9 } })).toBe(true);
    expect(logRenderer({ id: "../evil", marks: [] })).toBe(false);
    const lines = readFileSync(f, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    expect(lines[0]).toMatchObject({ src: "main", id: "m1", name: "sent", warm: true });
    expect(lines[1]).toEqual({ src: "renderer", id: "m1", marks: [["t0", 10], ["play", 30]], synthMs: 80, chars: 9 });
    expect(lines).toHaveLength(2);
    expect(existsSync(f)).toBe(true);
  });
});
