import { beforeEach, describe, expect, it, vi } from "vitest";

let apply: (s: unknown) => Promise<void> = async () => {};
vi.mock("../../src/main/app/settings-apply", () => ({ applySettings: (s: unknown) => apply(s) }));
vi.mock("electron", () => ({ app: { getPath: () => "." } }));

import { loadFeatures } from "../../src/main/settings-fragments";
import { register } from "../../src/main/features/profile";

type H = (e: unknown, ...a: unknown[]) => unknown;
function setup() {
  const handlers = new Map<string, H>();
  const ctx = {
    id: "profile", host: {} as never, log: () => {}, send: () => {}, broadcast: () => {},
    settings: () => ({ features: loadFeatures({}) }) as never,
    handle: (c: string, fn: H) => { handlers.set(c, fn); },
    onSettings: () => () => {},
  };
  register(ctx as never);
  return handlers;
}

describe("features/profile patch (A3-05)", () => {
  beforeEach(() => { apply = async () => {}; });
  it("đợi applySettings xong rồi mới trả kết quả", async () => {
    let done = false;
    apply = () => new Promise((r) => setTimeout(() => { done = true; r(); }, 20));
    const h = setup();
    const r = await (h.get("profile:setPriority")!({}, ["meeting"]) as Promise<boolean>);
    expect(r).toBe(true);
    expect(done).toBe(true);
  });
  it("applySettings lỗi → trả false, không báo ok giả và không ném", async () => {
    apply = () => Promise.reject(new Error("disk"));
    const h = setup();
    await expect(h.get("profile:setPriority")!({}, ["meeting"])).resolves.toBe(false);
    await expect(h.get("profile:remove")!({}, "custom:abcdef01")).resolves.toBe(false);
  });
});
