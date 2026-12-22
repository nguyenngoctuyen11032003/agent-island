import { describe, expect, it } from "vitest";
import { activityRef } from "../../src/renderer/live/model";

describe("rv4: tham chiếu activity gửi về main phải kèm nguồn", () => {
  it("<nguồn>:<id>, kể cả nguồn dựng sẵn có dấu ':'", () => {
    expect(activityRef({ source: "alpha", id: "cli" })).toBe("alpha:cli");
    expect(activityRef({ source: "builtin:ci", id: "run-1" })).toBe("builtin:ci:run-1");
  });
});
