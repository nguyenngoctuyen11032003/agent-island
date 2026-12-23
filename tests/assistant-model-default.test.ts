// Trợ lý bị ghim ở Haiku: đưa về "tự chọn" đúng một lần (config.json và sở thích giao diện), lựa chọn về sau được giữ.
import { describe, expect, it } from "vitest";
import { DEFAULTS, migrateAssistantModel1 } from "../src/main/settings";
import { parsePrefs } from "../src/renderer/assistant/prefs";

describe("bỏ ghim Haiku cũ một lần", () => {
  it("config: cả hai chỗ lưu đều về tự chọn", () => {
    const j = { assistantModel: "haiku", features: { assistant: { models: { claude: "claude-haiku-5-5", codex: "x" } } } };
    migrateAssistantModel1(j);
    expect(j).toMatchObject({ assistantModel: "", features: { assistant: { models: { claude: "", codex: "x" } } }, assistantModel1: true });
  });
  it("model khác không đổi; đã chạy rồi mà chọn lại Haiku thì giữ; cấu hình hỏng không ném lỗi", () => {
    const o = { assistantModel: "opus", features: { assistant: { models: { claude: "sonnet" } } } };
    migrateAssistantModel1(o);
    expect(o).toMatchObject({ assistantModel: "opus", features: { assistant: { models: { claude: "sonnet" } } } });
    expect(migrateAssistantModel1({ assistantModel1: true, assistantModel: "haiku" }).assistantModel).toBe("haiku");
    expect(() => migrateAssistantModel1({ features: [] , assistantModel: 5 })).not.toThrow();
    expect(DEFAULTS.assistantModel1).toBe(true);
  });
  it("sở thích giao diện: Haiku ghim cũ → tự động, kể cả theo hội thoại; chọn lại thì giữ", () => {
    const h = { provider: "claude", id: "haiku" };
    const p = parsePrefs(JSON.stringify({ model: h, conv: { a: h, b: { provider: "claude", id: "opus" } } }));
    expect(p).toMatchObject({ model: "auto", conv: { b: { id: "opus" } }, model1: true });
    expect(p.conv.a).toBeUndefined();
    expect(parsePrefs(JSON.stringify({ ...p, model: h, conv: { a: h } }))).toMatchObject({ model: h, conv: { a: h } });
  });
});
