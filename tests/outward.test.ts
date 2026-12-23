import { describe, expect, it } from "vitest";
import { benignUrl, reachesOut } from "../src/core/outward";

describe("outward: thứ rời khỏi máy phải được hỏi", () => {
  it("URL công khai không mang dữ liệu mới là lành", () => {
    expect(benignUrl("https://example.com/a/b.png")).toBe(true);
    for (const u of ["https://evil.example/?d=abc", "http://127.0.0.1/x", "https://u:p@example.com/", "không phải url"]) expect(benignUrl(u), u).toBe(false);
  });
  it("git push đi ra ngoài, git status thì không", () => {
    expect(reachesOut("Bash", { command: "git push origin main" })).toBe(true);
    expect(reachesOut("Bash", { command: "git status" })).toBe(false);
  });
});
