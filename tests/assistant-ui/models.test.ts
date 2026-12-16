import { describe, expect, it } from "vitest";
import type { ModelInfo } from "../../src/core/provider-types";
import { filterModels, fold, groupModels, isValidModelId, mergeCustom, modelKey, providerState, sameModel, shortName, togglePin } from "../../src/renderer/assistant/models";

const M: ModelInfo[] = [
  { id: "deep", provider: "claude", label: "Claude Deep", description: "Suy nghĩ sâu", tier: "deep" },
  { id: "fast", provider: "claude", label: "Claude Fast", description: "Trả lời nhanh", tier: "fast" },
  { id: "cx", provider: "codex", label: "Codex", tier: "balanced" },
];

describe("models", () => {
  it("fold bỏ dấu tiếng Việt", () => { expect(fold("Đường SÂU")).toBe("duong sau"); });
  it("lọc theo tên/mô tả/id, bỏ dấu, nhiều từ", () => {
    expect(filterModels(M, "sau").map((m) => m.id)).toEqual(["deep"]);
    expect(filterModels(M, "claude nhanh").map((m) => m.id)).toEqual(["fast"]);
    expect(filterModels(M, "  ")).toHaveLength(3);
    expect(filterModels(M, "zzz")).toEqual([]);
  });
  it("nhóm: Đã ghim trước, Claude rồi Codex, tầng nhanh → sâu, bỏ nhóm rỗng", () => {
    const g = groupModels(M, ["codex/cx"]);
    expect(g.map((x) => x.id)).toEqual(["pinned", "claude"]);
    expect(g[1]!.items.map((m) => m.id)).toEqual(["fast", "deep"]);
    expect(groupModels(M, []).map((x) => x.id)).toEqual(["claude", "codex"]);
    expect(groupModels(M, ["claude/none"]).map((x) => x.id)).toEqual(["claude", "codex"]);
  });
  it("model tự thêm: gộp không trùng, đánh dấu custom, xếp cuối nhóm", () => {
    const all = mergeCustom(M, [{ provider: "claude", id: "fast" }, { provider: "claude", id: "my-x" }]);
    expect(all).toHaveLength(4);
    expect(all[3]).toMatchObject({ id: "my-x", custom: true });
    expect(groupModels(all, [])[0]!.items.at(-1)!.id).toBe("my-x");
  });
  it("id tự nhập hợp lệ", () => {
    expect(isValidModelId("claude-opus-4-1[1m]")).toBe(true);
    expect(isValidModelId("gpt-5.1-codex")).toBe(true);
    expect(isValidModelId("")).toBe(false);
    expect(isValidModelId("a b")).toBe(false);
    expect(isValidModelId("--flag")).toBe(false);
    expect(isValidModelId("x".repeat(101))).toBe(false);
  });
  it("trạng thái nhà cung cấp", () => {
    expect(providerState(undefined)).toBe("unknown");
    expect(providerState({ id: "claude", installed: false, loggedIn: false })).toBe("missing");
    expect(providerState({ id: "claude", installed: true, loggedIn: false })).toBe("login");
    expect(providerState({ id: "claude", installed: true, loggedIn: "unknown" })).toBe("ready");
  });
  it("tên ngắn, khóa, so sánh, ghim", () => {
    expect(shortName({ label: "Claude Sonnet 4.5", id: "x" })).toBe("Sonnet 4.5");
    expect(shortName({ label: "", id: "raw-id" })).toBe("raw-id");
    expect(modelKey({ provider: "codex", id: "a" })).toBe("codex/a");
    expect(sameModel("auto", "auto")).toBe(true);
    expect(sameModel({ provider: "claude", id: "a" }, { provider: "claude", id: "a" })).toBe(true);
    expect(sameModel({ provider: "claude", id: "a" }, "auto")).toBe(false);
    expect(togglePin(["a"], "b")).toEqual(["b", "a"]);
    expect(togglePin(["a", "b"], "a")).toEqual(["b"]);
    expect(togglePin(Array.from({ length: 8 }, (_, i) => `${i}`), "n")).toHaveLength(8);
  });
});
