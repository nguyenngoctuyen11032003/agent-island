import { describe, expect, it } from "vitest";
import { balancedCodexModel, parseCodexCache } from "../../src/main/providers/models";
import { pickAuto } from "../../src/renderer/assistant/auto-model";
import { toModelInfo } from "../../src/main/providers/models";

const cache = { models: [
  { slug: "gpt-9-astra", visibility: "list", priority: 1 },
  { slug: "gpt-9-sol", visibility: "list", priority: 2 },
  { slug: "gpt-8-sol", visibility: "list", priority: 6 },
  { slug: "gpt-9-luna", visibility: "list", priority: 9 },
] };

describe("model mặc định của trợ lý (Codex)", () => {
  it("lấy dòng sol mới nhất, không lấy model mạnh nhất; thiếu cache thì để CLI tự chọn", () => {
    expect(balancedCodexModel(parseCodexCache(cache))).toBe("gpt-9-sol");
    expect(balancedCodexModel(parseCodexCache(null))).toBe("");
  });
  it("chế độ Tự động cũng chọn sol, kể cả câu hỏi về mã", () => {
    const models = parseCodexCache(cache).map((s) => toModelInfo("codex", s));
    expect(pickAuto({ text: "phân tích kiến trúc đoạn mã này", models, prefer: "codex" }).model?.id).toBe("gpt-9-sol");
  });
});
