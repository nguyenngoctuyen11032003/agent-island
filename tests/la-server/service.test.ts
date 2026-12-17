import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LA_LIMITS } from "../../src/core/m9-types";
import { createLaRegistry } from "../../src/main/la/registry";
import { createLaService, LA_BUILTIN_LIMITS, wireRegistry } from "../../src/main/la/service";
import { act, WRITE } from "./helpers";

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(1_000_000); });
afterEach(() => { vi.useRealTimers(); });

function mk() {
  const registry = createLaRegistry();
  const service = createLaService({ registry });
  wireRegistry(registry, service, () => {});
  const c = registry.create({ name: "demo", permissions: WRITE });
  if (!c.ok) throw new Error("create");
  return { registry, service, id: c.value.record.id, token: c.value.token };
}

describe("dịch vụ: hết hạn và timer duy nhất", () => {
  it("không timer khi kho rỗng; một timer khi có; hết hạn → biến mất và timer hủy", () => {
    const { service, id } = mk();
    expect(vi.getTimerCount()).toBe(0);
    expect(service.push(id, act({ id: "a", expiresIn: 10 })).ok).toBe(true);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(5_000);
    expect(service.store.size()).toBe(1);
    vi.advanceTimersByTime(5_000);
    expect(service.store.size()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(service.timerArmed()).toBe(false);
  });
  it("nhiều activity vẫn MỘT timer, đặt tới cái sớm nhất, rồi tới cái kế", () => {
    const { service, id } = mk();
    service.push(id, act({ id: "a", expiresIn: 30 }));
    vi.advanceTimersByTime(1000); // tránh giới hạn tần suất
    service.push(id, act({ id: "b", expiresIn: 10 }));
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(10_000);
    expect(service.store.list().map((a) => a.id)).toEqual(["a"]);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(30_000);
    expect(service.store.size()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("xóa/thu hồi activity cuối cùng → hủy timer", () => {
    const { service, id, registry } = mk();
    service.push(id, act());
    expect(vi.getTimerCount()).toBe(1);
    registry.revoke(id);
    expect(service.store.size()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("onChange phát đúng khi push/remove/hết hạn; người nghe lỗi không phá dịch vụ", () => {
    const { service, id } = mk();
    let n = 0;
    service.onChange(() => { n++; });
    service.onChange(() => { throw new Error("x"); });
    service.push(id, act({ expiresIn: 2 }));
    expect(n).toBe(1);
    vi.advanceTimersByTime(2000);
    expect(n).toBe(2);
    service.push(id, act({ id: "z" }));
    service.remove(id, "z");
    expect(n).toBe(4);
  });
  it("đồng hồ khác giờ sai lệch lớn: timer không vượt giới hạn setTimeout", () => {
    const { service, id } = mk();
    service.push(id, act({ expiresIn: 86_400 }));
    expect(service.timerArmed()).toBe(true);
    vi.advanceTimersByTime(86_400_000);
    expect(service.store.size()).toBe(0);
  });
});

describe("dịch vụ: hạn mức plugin ngoài vs connector nội bộ", () => {
  it("plugin ngoài: 2 lần/giây, 5 activity", () => {
    const { service, id } = mk();
    expect(service.push(id, act({ id: "a" })).ok).toBe(true);
    expect(service.push(id, act({ id: "b" })).ok).toBe(true);
    const third = service.push(id, act({ id: "c" }));
    expect(third.ok).toBe(false);
    if (!third.ok) { expect(third.error.code).toBe("rate_limited"); expect(third.error.retryAfterSec).toBeGreaterThanOrEqual(1); }
    for (const k of ["c", "d", "e", "f"]) { vi.advanceTimersByTime(1001); service.push(id, act({ id: k })); }
    vi.advanceTimersByTime(1001);
    const over = service.push(id, act({ id: "g" }));
    expect(over.ok === false && over.error.code).toBe("quota_exceeded");
  });
  it("builtin:*: 10 lần/giây và 8 activity đồng thời", () => {
    const { service } = mk();
    for (let i = 0; i < LA_BUILTIN_LIMITS.maxPerConnector; i++) {
      const r = service.pushConnector("jira", act({ id: `j${i}` }));
      expect(r.ok, `j${i}`).toBe(true);
    }
    expect(service.store.countBySource("builtin:jira")).toBe(8);
    const over = service.pushConnector("jira", act({ id: "j8" }));
    expect(over.ok === false && over.error.code).toBe("quota_exceeded");
    // cập nhật activity sẵn có (ở cả hai kho con) vẫn được, không tạo thêm
    vi.advanceTimersByTime(1001);
    expect(service.pushConnector("jira", act({ id: "j0", title: "mới" })).ok).toBe(true);
    expect(service.pushConnector("jira", act({ id: "j7", title: "mới" })).ok).toBe(true);
    expect(service.store.countBySource("builtin:jira")).toBe(8);
    expect(service.store.get("builtin:jira", "j7")?.title).toBe("mới");
    // connector khác có hạn mức riêng
    vi.advanceTimersByTime(1001);
    expect(service.pushConnector("linear", act({ id: "l0" })).ok).toBe(true);
  });
  it("builtin: vượt 10 lần/giây → rate_limited; qua cửa sổ → lại được", () => {
    const { service } = mk();
    let ok = 0;
    for (let i = 0; i < 12; i++) if (service.pushConnector("obs", act({ id: "o" })).ok) ok++;
    expect(ok).toBe(LA_BUILTIN_LIMITS.maxUpdatesPerSec);
    vi.advanceTimersByTime(1001);
    expect(service.pushConnector("obs", act({ id: "o" })).ok).toBe(true);
  });
  it("builtin: quyền cố định — không nút bấm, không ưu tiên cao", () => {
    const { service } = mk();
    service.pushConnector("ci", act({ id: "x", priority: "high", actions: [{ id: "a", label: "A" }] }));
    const a = service.store.get("builtin:ci", "x");
    expect(a?.priority).toBe("normal");
    expect(a?.actions).toEqual([]);
    expect(service.action("builtin:ci:x", "a")).toEqual({ delivered: false });
  });
  it("hạn mức builtin KHÔNG nới cho plugin ngoài; id plugin không thể giả source builtin", () => {
    const { service } = mk();
    expect(service.push("builtin:ci", act()).ok).toBe(true); // đường nội bộ
    const r = service.push("ghost", act());
    expect(r.ok === false && r.error.code).toBe("unauthorized");
    expect(LA_LIMITS.maxPerPlugin).toBe(5);
  });
  it("hết hạn trong kho con builtin dọn đúng và views có tên nguồn", () => {
    const { service, id } = mk();
    service.pushConnector("ha", act({ id: "h", expiresIn: 3 }));
    service.push(id, act({ id: "p" }));
    const names = service.views().map((v) => v.sourceName).sort();
    expect(names).toEqual(["Home Assistant", "demo"].sort());
    vi.advanceTimersByTime(3000);
    expect(service.views().map((v) => v.id)).toEqual(["p"]);
  });
  it("dismiss theo khóa, theo la:<khóa>, theo id trần", () => {
    const { service, id } = mk();
    service.push(id, act({ id: "d1" }));
    vi.advanceTimersByTime(1001);
    service.push(id, act({ id: "d2" }));
    vi.advanceTimersByTime(1001);
    service.push(id, act({ id: "d3" }));
    expect(service.dismiss(`${id}:d1`)).toBe(true);
    expect(service.dismiss(`la:${id}:d2`)).toBe(true);
    expect(service.dismiss("d3")).toBe(true);
    expect(service.dismiss("d3")).toBe(false);
    expect(service.store.size()).toBe(0);
  });
  it("ghi nhận độ trễ khi truyền t0", () => {
    const { service, id } = mk();
    service.push(id, act(), { t0: performance.now() });
    const s = service.stats();
    expect(s.pushes).toBe(1);
    expect(s.lastLatencyMs).toBeGreaterThanOrEqual(0);
  });
});
