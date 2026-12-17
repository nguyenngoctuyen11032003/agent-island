import { describe, expect, it } from "vitest";
import { validateActivity } from "../../src/core/la-schema";

describe("smoke", () => {
  it("activity hợp lệ", () => {
    const r = validateActivity({ id: "a1", kind: "progress", title: "Build", progress: 0.5, expiresIn: 60 }, { source: "p", now: 1000, grants: ["liveActivity.write"] });
    expect(r.ok).toBe(true);
  });
});
