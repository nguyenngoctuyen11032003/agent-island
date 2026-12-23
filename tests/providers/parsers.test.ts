import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { StreamEvent } from "../../src/core/provider-types";
import { ClaudeStreamParser } from "../../src/main/providers/parse-claude";
import { CodexStreamParser } from "../../src/main/providers/parse-codex";
import { classifyError } from "../../src/main/providers/errors";
import { classifyError as uiError } from "../../src/renderer/assistant/errors";

const fx = (name: string) => readFileSync(join(__dirname, "fixtures", name), "utf8").split(/\r?\n/);

function runParser(p: { feed(l: string): StreamEvent[]; end(x: { code: number | null; stderr: string }): StreamEvent[] }, lines: string[], code: number | null = 0, stderr = "") {
  const out: StreamEvent[] = [];
  for (const l of lines) out.push(...p.feed(l));
  out.push(...p.end({ code, stderr }));
  return out;
}
const terminals = (evs: StreamEvent[]) => evs.filter((e) => e.t === "done" || e.t === "error");
const text = (evs: StreamEvent[]) => evs.filter((e): e is Extract<StreamEvent, { t: "delta" }> => e.t === "delta").map((e) => e.text).join("");

describe("classifyError", () => {
  it("mất mạng: nói rõ là không kết nối được, giữ chi tiết; giao diện nhận ra là offline", () => {
    for (const text of ["API Error: Unable to connect to API. Check your internet connection", "API Error: Connection error.", "stream disconnected before completion: error sending request for url (https://chatgpt.com/backend-api/codex/responses)", "getaddrinfo ENOTFOUND api.anthropic.com", "TypeError: fetch failed"]) {
      const c = classifyError("claude", { text });
      expect(c.code, text).toBe("failed");
      expect(c.message, text).toMatch(/^Không kết nối được tới Claude\. Kiểm tra mạng/);
      expect(c.message).toContain(text.slice(0, 40));
      expect(uiError(c.message, c.code), text).toBe("offline");
    }
    expect(classifyError("claude", { text: "model x missing" }).message).toBe("model x missing");
  });
  it("chưa đăng nhập (tag, HTTP 401, câu chữ) → not_logged_in kèm lệnh hướng dẫn", () => {
    expect(classifyError("claude", { tag: "authentication_failed", text: "Not logged in · Please run /login" })).toMatchObject({ code: "not_logged_in", hint: "claude auth login" });
    expect(classifyError("codex", { text: "unexpected status 401 Unauthorized: Missing bearer" })).toMatchObject({ code: "not_logged_in", hint: "codex login" });
  });
  it("hết hạn mức / 429 → rate_limited", () => {
    expect(classifyError("codex", { text: "Your workspace is out of credits. Ask your workspace owner to refill" }).code).toBe("rate_limited");
    expect(classifyError("claude", { status: 429, text: "x" }).code).toBe("rate_limited");
    expect(classifyError("claude", { tag: "rate_limit" }).code).toBe("rate_limited");
    // Câu thật của Claude Code 2.1.354 / Codex 0.166.0, khi CLI không gắn nhãn lỗi.
    for (const text of ["You've hit your 5-hour limit · resets 11:50pm (Asia/Bangkok)", "You've hit your session limit", "You've hit your monthly spend limit", "You're out of extra usage", "Credit balance is too low", "You've hit your usage limit. Upgrade to Pro"]) expect(classifyError("claude", { text }).code, text).toBe("rate_limited");
  });
  it("lỗi khác → failed; chi tiết được che secret và rút gọn", () => {
    const r = classifyError("claude", { tag: "model_not_found", text: "model x missing sk-ant-api03-" + "a".repeat(40) });
    expect(r.code).toBe("failed");
    expect(r.message).not.toMatch(/sk-ant-api03-a{10}/);
    expect(classifyError("codex", { text: "y".repeat(2000) }).message.length).toBeLessThan(400);
  });
});

describe("ClaudeStreamParser (fixture chạy thật)", () => {
  it("trả lời thường: delta → usage → done, đúng một kết thúc", () => {
    const evs = runParser(new ClaudeStreamParser(), fx("claude-ok.ndjson"));
    expect(text(evs)).toBe("4");
    expect(terminals(evs)).toEqual([{ t: "done", text: "4" }]);
    const u = evs.find((e) => e.t === "usage");
    expect(u).toMatchObject({ t: "usage", output: 3 });
    expect((u as { input: number }).input).toBe(1002); // input + cache tạo + cache đọc
    expect((u as { costUsd: number }).costUsd).toBeGreaterThan(0);
    expect(evs.indexOf(u!)).toBeLessThan(evs.indexOf(terminals(evs)[0]!));
  });
  it("nhiều delta ghép đúng văn bản", () => {
    const evs = runParser(new ClaudeStreamParser(), fx("claude-multi-delta.ndjson"));
    expect(text(evs)).toBe("Số đó là **5**, vì 5 × 7 = 35 và 35 − 5 = 30.");
    expect(terminals(evs)[0]).toMatchObject({ t: "done" });
  });
  it("model sai → error failed (không thành câu trả lời)", () => {
    const evs = runParser(new ClaudeStreamParser(), fx("claude-bad-model.ndjson"), 1);
    expect(text(evs)).toBe("");
    expect(terminals(evs)).toHaveLength(1);
    expect(terminals(evs)[0]).toMatchObject({ t: "error", code: "failed" });
  });
  it("chưa đăng nhập → not_logged_in", () => {
    const evs = runParser(new ClaudeStreamParser(), fx("claude-not-logged-in.ndjson"), 1);
    expect(terminals(evs)).toEqual([expect.objectContaining({ t: "error", code: "not_logged_in", hint: "claude auth login" })]);
  });
  it("thinking_delta → thinking (fixture tổng hợp)", () => {
    const evs = runParser(new ClaudeStreamParser(), fx("claude-thinking.synthetic.ndjson"));
    expect(evs.filter((e) => e.t === "thinking")).toEqual([{ t: "thinking", text: "Gọi số là x: 7x - 5 = 30" }]);
    expect(text(evs)).toBe("Số đó là 5.");
  });
  it("hết hạn mức → rate_limited (fixture tổng hợp)", () => {
    const evs = runParser(new ClaudeStreamParser(), fx("claude-rate-limited.synthetic.ndjson"), 1);
    expect(terminals(evs)[0]).toMatchObject({ t: "error", code: "rate_limited" });
  });
  it("dòng rác/không phải JSON bị bỏ qua; tiến trình chết không có result → error từ stderr", () => {
    const evs = runParser(new ClaudeStreamParser(), ["not json", "{\"type\":\"unknown\"}", ""], 3, "boom: crashed");
    expect(terminals(evs)).toEqual([expect.objectContaining({ t: "error", code: "failed" })]);
    expect((terminals(evs)[0] as { message: string }).message).toMatch(/boom/);
  });
  it("không có partial: chỉ có tin assistant đầy đủ → vẫn có văn bản", () => {
    const lines = fx("claude-ok.ndjson").filter((l) => !l.includes("\"stream_event\""));
    expect(text(runParser(new ClaudeStreamParser(), lines))).toBe("4");
  });
  it("sau kết thúc không phát thêm sự kiện", () => {
    const p = new ClaudeStreamParser();
    runParser(p, fx("claude-ok.ndjson"));
    expect(p.feed(fx("claude-ok.ndjson").find((l) => l.includes("text_delta"))!)).toEqual([]);
    expect(p.end({ code: 0, stderr: "" })).toEqual([]);
  });
});

describe("CodexStreamParser", () => {
  it("thành công (tổng hợp theo docs): reasoning → thinking, agent_message cập nhật dần → delta, usage, done", () => {
    const evs = runParser(new CodexStreamParser(), fx("codex-success.synthetic.jsonl"));
    expect(evs.filter((e) => e.t === "thinking")).toEqual([{ t: "thinking", text: "**Tính nhẩm** 2 + 2" }]);
    expect(evs.filter((e) => e.t === "delta").map((e) => (e as { text: string }).text)).toEqual(["2 + 2", " bằng 4."]);
    expect(evs.find((e) => e.t === "usage")).toEqual({ t: "usage", input: 24763, output: 122 });
    expect(terminals(evs)).toEqual([{ t: "done", text: "2 + 2 bằng 4." }]);
  });
  it("hết credit (thật) → rate_limited", () => {
    const evs = runParser(new CodexStreamParser(), fx("codex-out-of-credits.jsonl"), 1);
    expect(terminals(evs)).toEqual([expect.objectContaining({ t: "error", code: "rate_limited" })]);
  });
  it("chưa đăng nhập (thật, có nhiều lỗi 'Reconnecting' không kết thúc) → một not_logged_in", () => {
    const evs = runParser(new CodexStreamParser(), fx("codex-not-logged-in.jsonl"), 1);
    expect(terminals(evs)).toEqual([expect.objectContaining({ t: "error", code: "not_logged_in", hint: "codex login" })]);
  });
  it("model không hỗ trợ (thật) → failed; item lỗi cảnh báo không làm dừng", () => {
    const evs = runParser(new CodexStreamParser(), fx("codex-unsupported-model.jsonl"), 1);
    expect(terminals(evs)).toEqual([expect.objectContaining({ t: "error", code: "failed" })]);
    expect((terminals(evs)[0] as { message: string }).message).toMatch(/not supported/);
  });
  it("hai agent_message liên tiếp được ngăn cách; thoát 0 không có turn.completed → done", () => {
    const lines = [
      '{"type":"item.completed","item":{"id":"a","type":"agent_message","text":"Một"}}',
      '{"type":"item.completed","item":{"id":"b","type":"agent_message","text":"Hai"}}',
    ];
    const evs = runParser(new CodexStreamParser(), lines, 0);
    expect(terminals(evs)).toEqual([{ t: "done", text: "Một\n\nHai" }]);
  });
  it("thoát mã ≠ 0 không có sự kiện → lỗi lấy từ lỗi cuối hoặc stderr", () => {
    const evs = runParser(new CodexStreamParser(), ['{"type":"error","message":"stream disconnected"}'], 1, "");
    expect(terminals(evs)[0]).toMatchObject({ t: "error", code: "failed", message: expect.stringMatching(/stream disconnected/) });
  });
});
