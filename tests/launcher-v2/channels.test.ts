import { describe, expect, it, vi } from "vitest";
import { LNC_CHANNELS, LAUNCHER_QUERY_MAX_CHARS } from "../../src/core/m8-types";
import { checkHotkeyWith, createChannels, type ChannelEnv, type HotkeyEnv } from "../../src/main/launcher/channels";

const hk = (over: Partial<HotkeyEnv> = {}): HotkeyEnv => ({ own: "CommandOrControl+Alt+Space", others: ["CommandOrControl+Alt+K", "CommandOrControl+Alt+G", ""], isRegistered: () => false, tryRegister: () => true, ...over });

describe("checkHotkey", () => {
  it("không hợp lệ", () => {
    for (const bad of [42, null, undefined, {}, "Space", "Shift+A", "Ctrl+Alt+Nope", "A".repeat(80), "Ctrl+Ctrl+A"]) expect(checkHotkeyWith(bad, hk()), String(bad)).toEqual({ ok: false, reason: "invalid" });
  });
  it("rỗng = tắt phím: hợp lệ, không đăng ký gì", () => {
    const tryRegister = vi.fn(() => true);
    expect(checkHotkeyWith("", hk({ tryRegister }))).toEqual({ ok: true });
    expect(tryRegister).not.toHaveBeenCalled();
  });
  it("chính phím Launcher đang dùng → ok, không thử đăng ký (sẽ làm mất phím)", () => {
    const tryRegister = vi.fn(() => true);
    expect(checkHotkeyWith("Alt+CommandOrControl+Space", hk({ tryRegister }))).toEqual({ ok: true });
    expect(tryRegister).not.toHaveBeenCalled();
  });
  it("trùng phím khác của app → duplicate, không thử đăng ký", () => {
    const tryRegister = vi.fn(() => true);
    expect(checkHotkeyWith("CommandOrControl+Alt+K", hk({ tryRegister }))).toEqual({ ok: false, reason: "duplicate" });
    expect(checkHotkeyWith("CommandOrControl+Alt+F8", hk({ tryRegister, isRegistered: (a) => a === "CommandOrControl+Alt+F8" }))).toEqual({ ok: false, reason: "duplicate" });
    expect(tryRegister).not.toHaveBeenCalled();
  });
  it("ứng dụng khác đang giữ → taken; trống → ok", () => {
    expect(checkHotkeyWith("CommandOrControl+Alt+F9", hk({ tryRegister: () => false }))).toEqual({ ok: false, reason: "taken" });
    expect(checkHotkeyWith("CommandOrControl+Alt+F9", hk({ tryRegister: () => { throw new Error("x"); } }))).toEqual({ ok: false, reason: "taken" });
    expect(checkHotkeyWith("CommandOrControl+Alt+F9", hk())).toEqual({ ok: true });
  });
});

function env(over: Partial<ChannelEnv> = {}) {
  const engine = { query: vi.fn(async (q: string, seq?: number) => ({ seq: seq ?? 1, mode: "search" as const, groups: [], indexing: false, _q: q })), run: vi.fn(async () => ({ ok: true, message: "", close: true })), warm: vi.fn(), reset: vi.fn() };
  const e: ChannelEnv = { engine: engine as never, enabled: () => true, vi: () => true, indexing: () => false, hide: vi.fn(), resumeIndex: vi.fn(), status: () => ({ indexing: false, count: 0, folders: [] }), reindex: vi.fn(), clearUsage: vi.fn(async () => {}), hotkey: vi.fn(() => ({ ok: true })), ...over };
  return { e, engine, ch: createChannels(e) };
}

describe("kênh lnc:*: kiểm chặt tham số unknown", () => {
  it("đủ 7 kênh của hợp đồng", () => {
    const { ch } = env();
    for (const name of LNC_CHANNELS) expect(typeof (ch as Record<string, unknown>)[name], name).toBe("function");
  });
  it("query: chỉ nhận chuỗi; dài quá → trả rỗng có ghi chú, KHÔNG chạy truy vấn", async () => {
    const { ch, engine } = env();
    for (const bad of [1, null, undefined, {}, ["a"]]) await expect(ch.query(bad)).rejects.toThrow(TypeError);
    const long = await ch.query("a".repeat(LAUNCHER_QUERY_MAX_CHARS + 1), 3);
    expect(long.groups).toEqual([]);
    expect(long.seq).toBe(3);
    expect(long.note).toMatch(/quá dài/);
    expect(engine.query).not.toHaveBeenCalled();
    await ch.query("a".repeat(LAUNCHER_QUERY_MAX_CHARS), 9);
    expect(engine.query).toHaveBeenCalledWith("a".repeat(LAUNCHER_QUERY_MAX_CHARS), 9);
  });
  it("query: seq sai kiểu bị bỏ qua", async () => {
    const { ch, engine } = env();
    for (const s of ["5", -1, 1.5, NaN, Infinity, {}]) { await ch.query("x", s); expect(engine.query).toHaveBeenLastCalledWith("x", undefined); }
  });
  it("query khi Launcher tắt: không chạy truy vấn thật và không dựng chỉ mục", async () => {
    const { ch, engine, e } = env({ enabled: () => false });
    await ch.query("chrome");
    expect(engine.query).toHaveBeenCalledWith("", undefined);
    expect(e.resumeIndex).not.toHaveBeenCalled();
  });
  it("run: id phải là chuỗi 1..64; tùy chọn chỉ alt/confirm kiểu boolean", async () => {
    const { ch, engine } = env();
    for (const bad of [1, "", "x".repeat(65), null, {}, undefined]) await expect(ch.run(bad)).rejects.toThrow(TypeError);
    for (const bad of [null, 5, "x", [], { alt: 1 }, { confirm: "true" }, { confirm: 1 }, { extra: true }, { alt: true, path: "C:\\x" }]) await expect(ch.run("q1-0", bad)).rejects.toThrow(TypeError);
    expect(engine.run).not.toHaveBeenCalled();
    await ch.run("q1-0");
    expect(engine.run).toHaveBeenLastCalledWith("q1-0", { alt: false, confirm: false });
    await ch.run("q1-0", { alt: true, confirm: true });
    expect(engine.run).toHaveBeenLastCalledWith("q1-0", { alt: true, confirm: true });
  });
  it("run thành công (close) → ẩn launcher; thất bại → giữ mở", async () => {
    const { ch, e, engine } = env();
    await ch.run("q1-0");
    expect(e.hide).toHaveBeenCalledTimes(1);
    engine.run.mockResolvedValueOnce({ ok: false, message: "x", close: false } as never);
    await ch.run("q1-0");
    expect(e.hide).toHaveBeenCalledTimes(1);
  });
  it("hide/status/reindex/clearUsage/checkHotkey", async () => {
    const { ch, e, engine } = env();
    ch.hide();
    expect(e.hide).toHaveBeenCalled();
    expect(engine.reset).toHaveBeenCalled();
    expect(ch.status()).toMatchObject({ count: 0 });
    expect(ch.reindex()).toMatchObject({ indexing: false });
    expect(e.reindex).toHaveBeenCalled();
    expect(await ch.clearUsage()).toEqual({ ok: true });
    expect(e.clearUsage).toHaveBeenCalled();
    expect(ch.checkHotkey("CommandOrControl+Alt+F9")).toEqual({ ok: true });
    expect(e.hotkey).toHaveBeenCalledWith("CommandOrControl+Alt+F9");
  });
});
