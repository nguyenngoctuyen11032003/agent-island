import { afterEach, describe, expect, it } from "vitest";
import { ADAPTERS_CHANNELS } from "../../src/core/agent-types";
import { adaptersApi } from "../../src/renderer/adapters/client";

type G = { window?: unknown };
const g = globalThis as unknown as G;
const old = g.window;
afterEach(() => { g.window = old; });

describe("adaptersApi (cầu window.island.adapters giả)", () => {
  it("gọi đúng kênh ADAPTERS_CHANNELS với đúng tham số", async () => {
    const calls: Array<[string, unknown[]]> = [];
    g.window = { island: { adapters: { invoke: async (name: string, ...args: unknown[]) => { calls.push([name, args]); return []; } } } };
    await adaptersApi.status(); await adaptersApi.install("gemini"); await adaptersApi.uninstall("cursor"); await adaptersApi.refresh();
    expect(calls).toEqual([["status", []], ["install", ["gemini"]], ["uninstall", ["cursor"]], ["refresh", []]]);
    for (const [name] of calls) expect(ADAPTERS_CHANNELS as readonly string[]).toContain(name);
  });
  it("thiếu cầu preload → reject (giao diện hiện trạng thái lỗi, không vỡ)", async () => {
    g.window = undefined;
    await expect(adaptersApi.status()).rejects.toThrow(/bridge missing/);
    g.window = { island: {} };
    await expect(adaptersApi.install("claude")).rejects.toThrow();
  });
});
