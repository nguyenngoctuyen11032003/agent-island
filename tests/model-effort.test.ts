import { describe, expect, it } from "vitest";
import { CLAUDE_EFFORT_LEVELS, claudeEffortFor } from "../src/core/model-effort";

describe("core/model-effort (G3 C-F1)", () => {
  it("Haiku không nhận effort; model khác và model rỗng (CLI tự chọn) vẫn nhận", () => {
    expect(claudeEffortFor("haiku", "high")).toBeUndefined();
    expect(claudeEffortFor("claude-haiku-5-5", "max")).toBeUndefined();
    expect(claudeEffortFor("sonnet", "high")).toBe("high");
    expect(claudeEffortFor("", "low")).toBe("low");
    expect(claudeEffortFor(undefined, "xhigh")).toBe("xhigh");
  });
  it("mức lạ hoặc rỗng bị bỏ", () => {
    expect(claudeEffortFor("sonnet", "turbo")).toBeUndefined();
    expect(claudeEffortFor("sonnet", "")).toBeUndefined();
    expect(claudeEffortFor("sonnet", undefined)).toBeUndefined();
    expect(CLAUDE_EFFORT_LEVELS).toEqual(["low", "medium", "high", "xhigh", "max"]);
  });
});
