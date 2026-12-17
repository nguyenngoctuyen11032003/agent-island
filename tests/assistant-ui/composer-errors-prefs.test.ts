import { describe, expect, it } from "vitest";
import { fitHeight, shouldSubmit } from "../../src/renderer/assistant/compose-keys";
import { classifyError, errorActions, isUnavailable } from "../../src/renderer/assistant/errors";
import { DEFAULT_PREFS, parsePrefs } from "../../src/renderer/assistant/prefs";

describe("composer", () => {
  it("Enter gửi, Shift+Enter xuống dòng", () => {
    expect(shouldSubmit({ key: "Enter", shiftKey: false })).toBe(true);
    expect(shouldSubmit({ key: "Enter", shiftKey: true })).toBe(false);
    expect(shouldSubmit({ key: "a", shiftKey: false })).toBe(false);
  });
  it("không gửi khi bộ gõ tiếng Việt đang ghép chữ (isComposing / keyCode 229)", () => {
    expect(shouldSubmit({ key: "Enter", shiftKey: false, isComposing: true })).toBe(false);
    expect(shouldSubmit({ key: "Enter", shiftKey: false, keyCode: 229 })).toBe(false);
  });
  it("chiều cao tự giãn bị kẹp", () => {
    expect(fitHeight(10, 36, 160)).toBe(36);
    expect(fitHeight(500, 36, 160)).toBe(160);
    expect(fitHeight(80, 36, 160)).toBe(80);
  });
});

describe("errors", () => {
  it("giữ mã của hợp đồng, đoán mã từ thông điệp cũ (Việt/Anh)", () => {
    expect(classifyError("x", "rate_limited")).toBe("rate_limited");
    expect(classifyError("Chưa thấy Claude CLI. Cài Claude Code")).toBe("not_installed");
    expect(classifyError("spawn claude ENOENT")).toBe("not_installed");
    expect(classifyError("TypeError: fetch failed")).toBe("offline");
    expect(classifyError("Đã chạm giới hạn token hôm nay (đổi ở Cài đặt).")).toBe("failed");
    expect(classifyError("usage limit reached")).toBe("rate_limited");
    expect(classifyError("Invalid API key · Please run /login")).toBe("not_logged_in");
    expect(classifyError("429 Too Many Requests")).toBe("rate_limited");
    expect(classifyError("Request timed out")).toBe("timeout");
    expect(classifyError("getaddrinfo ENOTFOUND api.anthropic.com")).toBe("offline");
    expect(classifyError("điều gì đó lạ")).toBe("failed");
  });
  it("hành động theo mã; chỉ đề xuất chuyển khi có nhà cung cấp khác", () => {
    expect(errorActions("not_installed", false)).toEqual(["settings", "recheck"]);
    expect(errorActions("rate_limited", true)[0]).toBe("switch");
    expect(errorActions("timeout", false)).toEqual(["retry"]);
  });
  it("nhận ra kênh chưa có handler", () => {
    expect(isUnavailable(new Error("Error invoking remote method 'chat:regenerate': Error: No handler registered for 'chat:regenerate'"))).toBe(true);
    expect(isUnavailable(new Error("boom"))).toBe(false);
  });
});

describe("prefs", () => {
  it("chuỗi hỏng / rỗng → mặc định", () => {
    expect(parsePrefs(null)).toEqual(DEFAULT_PREFS);
    expect(parsePrefs("{not json")).toEqual(DEFAULT_PREFS);
    expect(parsePrefs("[1,2]")).toEqual(DEFAULT_PREFS);
  });
  it("lọc giá trị sai kiểu / id nguy hiểm", () => {
    const p = parsePrefs(JSON.stringify({ model: { provider: "evil", id: "x" }, effort: "max", auto: false, showCost: "yes", pins: ["claude/a", 3], custom: [{ provider: "codex", id: "ok-1" }, { provider: "codex", id: "--rm" }], conv: { c1: { provider: "claude", id: "m" }, c2: { provider: "claude", id: "a b" } } }));
    expect(p.model).toBe("auto");
    expect(p.effort).toBeUndefined();
    expect(p.auto).toBe(false);
    expect(p.showCost).toBe(false);
    expect(p.pins).toEqual(["claude/a"]);
    expect(p.custom).toEqual([{ provider: "codex", id: "ok-1" }]);
    expect(p.conv).toEqual({ c1: { provider: "claude", id: "m" } });
  });
  it("giữ model hợp lệ + effort", () => {
    expect(parsePrefs(JSON.stringify({ model: { provider: "codex", id: "gpt-5" }, effort: "high" }))).toMatchObject({ model: { provider: "codex", id: "gpt-5" }, effort: "high" });
  });
});
