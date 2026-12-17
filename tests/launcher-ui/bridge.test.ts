import { describe, expect, it, vi } from "vitest";
import { createLncBridge, isMissingHandler, type IslandLike } from "../../src/renderer/launcher/bridge";

const group = { id: "apps", label: "Ứng dụng", rows: [{ id: "a1", group: "apps", title: "Chrome" }] };

describe("kênh mới lnc:*", () => {
  it("query gọi lnc:query(q, seq), run gọi lnc:run(id, {alt, confirm}), hide gọi lnc:hide", async () => {
    const lnc = { invoke: vi.fn(async (name: string) => (name === "query" ? { seq: 5, mode: "search", groups: [group], indexing: false } : name === "run" ? { ok: true, message: "xong", close: true } : undefined)) };
    const legacy = vi.fn();
    const b = createLncBridge({ invoke: legacy, lnc } as unknown as IslandLike);
    expect(b.legacy).toBe(false);
    const r = await b.query("chr", 5);
    expect(lnc.invoke).toHaveBeenCalledWith("query", "chr", 5);
    expect(r.groups[0]!.rows[0]!.title).toBe("Chrome");
    expect(await b.run("a1", { alt: true, confirm: false })).toEqual({ ok: true, message: "xong", close: true });
    expect(lnc.invoke).toHaveBeenCalledWith("run", "a1", { alt: true, confirm: false });
    await b.hide();
    expect(lnc.invoke).toHaveBeenCalledWith("hide");
    expect(legacy).not.toHaveBeenCalled();
  });
  it("lỗi thật của main được ném ra, KHÔNG tự rơi về kênh cũ", async () => {
    const lnc = { invoke: vi.fn(async () => { throw new Error("hỏng thật"); }) };
    const legacy = vi.fn();
    const b = createLncBridge({ invoke: legacy, lnc } as unknown as IslandLike);
    await expect(b.query("x", 1)).rejects.toThrow("hỏng thật");
    expect(b.legacy).toBe(false);
    expect(legacy).not.toHaveBeenCalled();
  });
  it("trả lời run thiếu trường: coi theo ok, close mặc định theo ok", async () => {
    const lnc = { invoke: vi.fn(async () => ({ ok: false })) };
    const b = createLncBridge({ invoke: vi.fn(), lnc } as unknown as IslandLike);
    expect(await b.run("x", { alt: false, confirm: false })).toEqual({ ok: false, message: "", close: false });
  });
});

describe("lớp tương thích kênh cũ", () => {
  it("không có window.island.lnc: dùng launcher:query/run/hide và chuyển {items} thành LauncherResponse", async () => {
    const invoke = vi.fn(async (ch: string) => (ch === "launcher:query" ? { items: [{ id: 7, kind: "app", title: "Chrome", sub: "C:\\c.exe" }], indexing: false } : ch === "launcher:run" ? { ok: true, message: "" } : undefined));
    const b = createLncBridge({ invoke } as unknown as IslandLike);
    expect(b.legacy).toBe(true);
    const r = await b.query("chr", 2);
    expect(r.groups).toEqual([{ id: "apps", label: "", rows: [{ id: "7", group: "apps", title: "Chrome", icon: "grid", sub: "C:\\c.exe" }] }]);
    expect(await b.run("7", { alt: true, confirm: false })).toEqual({ ok: true, message: "", close: true });
    expect(invoke).toHaveBeenCalledWith("launcher:run", 7, true);
    await b.hide();
    expect(invoke).toHaveBeenCalledWith("launcher:hide");
  });
  it("preload đã có namespace lnc nhưng main chưa đăng ký kênh: tự chuyển sang kênh cũ và nhớ", async () => {
    const lnc = { invoke: vi.fn(async () => { throw new Error("Error invoking remote method 'lnc:query': Error: No handler registered for 'lnc:query'"); }) };
    const invoke = vi.fn(async () => ({ items: [{ id: 1, kind: "calc", title: "4", sub: "2+2" }], indexing: false }));
    const b = createLncBridge({ invoke, lnc } as unknown as IslandLike);
    const r = await b.query("2+2", 1);
    expect(b.legacy).toBe(true);
    expect(r.groups[0]!.id).toBe("calc");
    await b.query("2+3", 2);
    expect(lnc.invoke).toHaveBeenCalledTimes(1);
    expect(isMissingHandler(new Error("No handler registered for 'x'"))).toBe(true);
    expect(isMissingHandler(new Error("boom"))).toBe(false);
  });
  it("không có cầu nối nào: query ném lỗi rõ ràng (giao diện hiện trạng thái lỗi, không chết)", async () => {
    const b = createLncBridge(undefined);
    await expect(b.query("x", 1)).rejects.toThrow();
    await expect(b.hide()).resolves.toBeUndefined();
  });
});
