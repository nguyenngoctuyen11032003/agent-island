import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLaRegistry } from "../../src/main/la/registry";
import { createLaService, wireRegistry } from "../../src/main/la/service";
import { act, WRITE } from "./helpers";

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(1_000_000); });
afterEach(() => { vi.useRealTimers(); });

function two() {
  const registry = createLaRegistry();
  const service = createLaService({ registry });
  wireRegistry(registry, service, () => {});
  const mkp = (name: string) => { const c = registry.create({ name, permissions: WRITE }); if (!c.ok) throw new Error("create"); return c.value.record.id; };
  const a = mkp("alpha"), b = mkp("bravo");
  return { service, a, b };
}

describe("rv4: id trần trùng giữa hai plugin không được chọn bừa một activity", () => {
  it("dismiss theo id trần mơ hồ → không xóa gì; theo khóa <nguồn>:<id> chỉ xóa đúng cái đó", () => {
    const { service, a, b } = two();
    service.push(a, act({ id: "cli" }));
    vi.advanceTimersByTime(1001);
    service.push(b, act({ id: "cli" }));
    expect(service.dismiss("cli")).toBe(false);
    expect(service.store.size()).toBe(2);
    expect(service.dismiss(`${b}:cli`)).toBe(true);
    expect(service.store.list().map((x) => x.source)).toEqual([a]);
    // còn duy nhất thì id trần dùng được (hành vi cũ)
    expect(service.dismiss("cli")).toBe(true);
    expect(service.store.size()).toBe(0);
  });
});
