import { describe, expect, it } from "vitest";
import type { ModelInfo, ProviderStatus } from "../../src/core/provider-types";
import { classify, pickAuto } from "../../src/renderer/assistant/auto-model";

const M: ModelInfo[] = [
  { id: "c-fast", provider: "claude", label: "C Fast", tier: "fast" },
  { id: "c-bal", provider: "claude", label: "C Bal", tier: "balanced" },
  { id: "c-deep", provider: "claude", label: "C Deep", tier: "deep" },
  { id: "x-bal", provider: "codex", label: "X Bal", tier: "balanced" },
];
const ready = (id: "claude" | "codex"): ProviderStatus => ({ id, installed: true, loggedIn: true });

describe("classify", () => {
  it("câu ngắn → short", () => {
    expect(classify("Mấy giờ rồi?")).toBe("short");
    expect(classify("hi")).toBe("short");
  });
  it("code (khối ```, từ khóa, stack trace, nhiều dòng) → code", () => {
    expect(classify("```ts\nconst a = 1\n```")).toBe("code");
    expect(classify("Sửa giúp: function foo() { return 1; }")).toBe("code");
    expect(classify("TypeError at run (C:\\a.js:10:5)")).toBe("code");
    expect(classify("a\nb\nc\nd\ne\nf\ng")).toBe("code");
  });
  it("phân tích (Việt có/không dấu, Anh, câu dài) → analysis", () => {
    expect(classify("Phân tích ưu nhược điểm của Rust")).toBe("analysis");
    expect(classify("so sanh React va Vue")).toBe("analysis");
    expect(classify("Explain why the sky is blue")).toBe("analysis");
    expect(classify("x ".repeat(200))).toBe("analysis");
  });
  it("câu vừa, thường → general", () => {
    expect(classify("Viết cho tôi một email ngắn cảm ơn khách hàng đã mua hàng tuần trước, giọng thân thiện và lịch sự nhé")).toBe("general");
  });
});

describe("pickAuto", () => {
  it("câu ngắn → model cân bằng của nhà cung cấp ưu tiên (không xuống tầng nhanh)", () => {
    const p = pickAuto({ text: "chào", models: M, providers: [ready("claude"), ready("codex")] });
    expect(p).toMatchObject({ reason: "short", tier: "balanced", model: { id: "c-bal" } });
    expect(p.switchedFrom).toBeUndefined();
  });
  it("code dài cũng ở tầng cân bằng: không tự nhảy lên model đắt", () => {
    expect(pickAuto({ text: "```py\nprint(1)\n```", models: M, providers: [ready("claude")] }).model?.id).toBe("c-bal");
  });
  it("thiếu tầng mong muốn → tầng gần nhất", () => {
    expect(pickAuto({ text: "hi", models: M, prefer: "codex", providers: [ready("claude"), ready("codex")] }).model?.id).toBe("x-bal");
  });
  it("nhà cung cấp ưu tiên chưa cài / chưa đăng nhập / vừa lỗi → đề xuất cái còn lại, đánh dấu cần xác nhận", () => {
    const miss: ProviderStatus = { id: "claude", installed: false, loggedIn: false };
    const p = pickAuto({ text: "hi", models: M, providers: [miss, ready("codex")] });
    expect(p).toMatchObject({ model: { id: "x-bal" }, switchedFrom: "claude" });
    const out: ProviderStatus = { id: "claude", installed: true, loggedIn: false };
    expect(pickAuto({ text: "hi", models: M, providers: [out, ready("codex")] }).switchedFrom).toBe("claude");
    expect(pickAuto({ text: "hi", models: M, providers: [ready("claude"), ready("codex")], failed: "claude" }).model?.provider).toBe("codex");
  });
  it("không biết trạng thái (kênh chưa có) → vẫn dùng nhà cung cấp ưu tiên", () => {
    expect(pickAuto({ text: "hi", models: M }).model?.id).toBe("c-bal");
    expect(pickAuto({ text: "hi", models: M, providers: [{ id: "claude", installed: true, loggedIn: "unknown" }] }).switchedFrom).toBeUndefined();
  });
  it("không ai sẵn sàng → vẫn trả model ưu tiên (để lỗi có hướng dẫn), không đề xuất chuyển", () => {
    const p = pickAuto({ text: "hi", models: M, providers: [{ id: "claude", installed: false, loggedIn: false }, { id: "codex", installed: false, loggedIn: false }] });
    expect(p.model?.provider).toBe("claude");
    expect(p.switchedFrom).toBeUndefined();
  });
  it("không có model nào → null", () => {
    expect(pickAuto({ text: "hi", models: [] }).model).toBeNull();
  });
  it("bỏ qua model tự thêm khi tự động chọn", () => {
    expect(pickAuto({ text: "hi", models: [{ id: "my", provider: "claude", label: "my", custom: true }, ...M] }).model?.id).toBe("c-bal");
  });
});
