import { mkdtempSync, rmSync, writeFileSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TranscriptReader } from "../../src/adapters/transcript";

let dir = "";
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "tr-")); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const line = (id: string, out: number) => JSON.stringify({ type: "assistant", message: { id, usage: { input_tokens: 1, output_tokens: out } } }) + "\n";

describe("TranscriptReader (audit A15)", () => {
  it("retain() giải phóng con trỏ của transcript không còn dùng (không rò bộ nhớ theo số phiên)", () => {
    const r = new TranscriptReader();
    const a = join(dir, "a.jsonl"), b = join(dir, "b.jsonl");
    writeFileSync(a, line("m1", 5)); writeFileSync(b, line("m2", 7));
    r.read(a); r.read(b);
    expect(r.size()).toBe(2);
    r.retain(new Set([a]));
    expect(r.size()).toBe(1);
    expect(r.read(b)?.tokens).toBe(8); // đọc lại từ đầu, kết quả vẫn đúng
  });
  it("đọc theo ngân sách mỗi lần: transcript khổng lồ không chặn main, lần sau đọc tiếp và cộng đúng", () => {
    const r = new TranscriptReader();
    const p = join(dir, "big.jsonl");
    const rows = Array.from({ length: 200 }, (_, i) => line(`m${i}`, 10)).join("");
    writeFileSync(p, rows);
    const first = r.read(p, { maxBytes: 4096 })!;
    expect(first.tokens).toBeLessThan(200 * 11);
    let last = first;
    for (let i = 0; i < 100 && last.tokens < 200 * 11; i++) last = r.read(p, { maxBytes: 4096 })!;
    expect(last.tokens).toBe(200 * 11);
    appendFileSync(p, line("m-new", 3));
    expect(r.read(p)!.tokens).toBe(200 * 11 + 4);
  });
});
