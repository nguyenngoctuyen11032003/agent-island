import { describe, expect, it } from "vitest";
import { EXPIRY_SLACK_MS, isPermExpired, type QueuedPerm } from "../../src/renderer/permq/model";

const p = (expiresAt?: number) => ({ id: 1, expiresAt } as unknown as QueuedPerm);
describe("isPermExpired", () => {
  it("căn mốc theo slack của main", () => {
    expect(isPermExpired(p(), 1000)).toBe(false);
    expect(isPermExpired(p(100_000), 100_000 - EXPIRY_SLACK_MS - 1)).toBe(false);
    expect(isPermExpired(p(100_000), 100_000 - EXPIRY_SLACK_MS)).toBe(true);
    expect(isPermExpired(p(100_000), 100_001)).toBe(true);
  });
});
