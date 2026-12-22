import { mkdtempSync, writeFileSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TranscriptReader } from "../../src/adapters/transcript";
import { codexThreadNames, parseThreadIndex } from "../../src/adapters/codex-titles";

describe("tên phiên đúng như Claude Code / Codex hiển thị", () => {
  it("transcript: ai-title mới nhất; tên tự đặt (/rename) luôn thắng", () => {
    const dir = mkdtempSync(join(tmpdir(), "ai-title-"));
    const f = join(dir, "s.jsonl");
    writeFileSync(f, `{"type":"user","message":{}}\n{"type":"ai-title","aiTitle":"Layout thu gọn","sessionId":"x"}\n`);
    const r = new TranscriptReader();
    expect(r.read(f)?.title).toBe("Layout thu gọn");
    appendFileSync(f, `{"type":"ai-title","aiTitle":"Layout thu gọn Dynamic Island","sessionId":"x"}\n`);
    expect(r.read(f)?.title).toBe("Layout thu gọn Dynamic Island");
    appendFileSync(f, `{"type":"custom-title","customTitle":"Sửa island","sessionId":"x"}\n{"type":"ai-title","aiTitle":"Khác","sessionId":"x"}\n`);
    expect(r.read(f)?.title).toBe("Sửa island");
  });
  it("Codex: session_index.jsonl, dòng sau ghi đè, dòng hỏng bị bỏ", () => {
    const m = parseThreadIndex(`ad","thread_name":"cắt dở"}\n{"id":"a","thread_name":"Tạo migration"}\n{"id":"b","thread_name":"Xóa nhánh"}\n{"id":"a","thread_name":"Tạo migration đồng bộ schema"}\n`);
    expect(m.get("a")).toBe("Tạo migration đồng bộ schema");
    expect(m.get("b")).toBe("Xóa nhánh");
    const dir = mkdtempSync(join(tmpdir(), "codex-home-"));
    writeFileSync(join(dir, "session_index.jsonl"), `{"id":"z","thread_name":"Chạy dự án"}\n`);
    expect(codexThreadNames(dir).get("z")).toBe("Chạy dự án");
    expect(codexThreadNames(join(dir, "missing")).size).toBe(0);
  });
});
