import { describe, expect, it } from "vitest";
import { decideBatchVia, decideVia, windowActions } from "../../src/renderer/permq/actions";

/** `window.island.invoke` giả: ghi lại kênh + tham số. */
const fake = (reply: (ch: string, args: unknown[]) => unknown) => {
  const calls: Array<[string, unknown[]]> = [];
  const invoke = (async (ch: string, ...args: unknown[]) => { calls.push([ch, args]); return reply(ch, args); }) as never;
  return { calls, invoke };
};

describe("decideVia → perm:decide", () => {
  it("gửi id, quyết định, tuỳ chọn (kể cả alwaysChoice) đúng kênh", async () => {
    const f = fake(() => true);
    const r = await decideVia(f.invoke)(5, "allow", { alwaysChoice: { scope: "tool-project", expiry: "1d" } });
    expect(r).toBe(true);
    expect(f.calls).toEqual([["perm:decide", [5, "allow", { alwaysChoice: { scope: "tool-project", expiry: "1d" } }]]]);
  });
  it("main trả false (đã trả lời ở nơi khác/hết hạn) → false để thẻ báo 'đã trả lời nơi khác'; mọi giá trị khác coi như đã gửi", async () => {
    expect(await decideVia(fake(() => false).invoke)(1, "deny")).toBe(false);
    for (const v of [true, undefined, null, {}]) expect(await decideVia(fake(() => v).invoke)(1, "deny")).toBe(true);
  });
  it("lỗi IPC → ném (thẻ hiện 'không gửi được')", async () => {
    await expect(decideVia((() => Promise.reject(new Error("ipc"))) as never)(1, "deny")).rejects.toThrow("ipc");
  });
});

describe("decideBatchVia → perm:decideBatch", () => {
  it("gửi (ids, quyết định, confirm=true) và trả {done, skipped}", async () => {
    const f = fake(() => ({ done: [1, 2], skipped: [3] }));
    expect(await decideBatchVia(f.invoke)([1, 2, 3], "allow")).toEqual({ done: [1, 2], skipped: [3] });
    expect(f.calls).toEqual([["perm:decideBatch", [[1, 2, 3], "allow", true]]]);
  });
  it("lọc phần tử không phải số nguyên; dữ liệu sai hình dạng → ném lỗi", async () => {
    expect(await decideBatchVia(fake(() => ({ done: [1, "x", 2.5, null], skipped: [] })).invoke)([1], "deny")).toEqual({ done: [1], skipped: [] });
    for (const bad of [null, undefined, {}, { done: 1 }, "ok", [1]]) await expect(decideBatchVia(fake(() => bad).invoke)([1], "deny")).rejects.toThrow();
  });
});

describe("windowActions dùng window.island.invoke", () => {
  it("nối hai kênh qua window.island", async () => {
    const f = fake((ch) => (ch === "perm:decide" ? true : { done: [9], skipped: [] }));
    (globalThis as { window?: unknown }).window = { island: { invoke: f.invoke } };
    try {
      const a = windowActions();
      expect(await a.onDecide(9, "terminal")).toBe(true);
      expect(await a.onDecideBatch([9], "allow")).toEqual({ done: [9], skipped: [] });
      expect(f.calls.map((c) => c[0])).toEqual(["perm:decide", "perm:decideBatch"]);
    } finally { delete (globalThis as { window?: unknown }).window; }
  });
});
