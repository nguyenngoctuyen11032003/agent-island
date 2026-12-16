import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { registerFeatures, type FeatureDef, type IpcLike, type RegistryDeps } from "../../src/main/ipc-registry";
import { FEATURES } from "../../src/main/features";

function fakeIpc(pre: string[] = []) {
  const handlers = new Map<string, (...a: unknown[]) => unknown>(pre.map((c) => [c, () => "old"]));
  const ipc: IpcLike = {
    handle(ch, fn) { if (handlers.has(ch)) throw new Error(`Attempted to register a second handler for '${ch}'`); handlers.set(ch, fn as never); },
    removeHandler(ch) { handlers.delete(ch); },
  };
  return { ipc, handlers };
}
const deps = (ipc: IpcLike, extra: Partial<RegistryDeps> = {}): RegistryDeps => ({ ipc, settings: () => ({}) as never, host: {} as never, sendIsland: vi.fn(), broadcast: vi.fn(), log: vi.fn(), onSettings: () => () => {}, ...extra });
const def = (id: string, prefixes: string[], register: FeatureDef["register"]): FeatureDef => ({ id, prefixes, register });

describe("ipc-registry", () => {
  it("đăng ký kênh trong tiền tố được cấp; handler nhận (event, ...args)", async () => {
    const { ipc, handlers } = fakeIpc();
    const st = await registerFeatures([def("cal", ["calendar:"], (ctx) => ctx.handle("calendar:list", (_e, n) => `n=${String(n)}`))], deps(ipc));
    expect(st.cal).toEqual({ ok: true, channels: ["calendar:list"] });
    expect(await handlers.get("calendar:list")!({}, 3)).toBe("n=3");
  });

  it("từ chối kênh ngoài tiền tố: feature lỗi, kênh đã đăng ký bị gỡ, feature khác vẫn chạy", async () => {
    const { ipc, handlers } = fakeIpc();
    const st = await registerFeatures([
      def("bad", ["calendar:"], (ctx) => { ctx.handle("calendar:ok", () => 1); ctx.handle("settings:set", () => 2); }),
      def("good", ["controls:"], (ctx) => ctx.handle("controls:get", () => 3)),
    ], deps(ipc));
    expect(st.bad?.ok).toBe(false);
    expect(st.bad?.error).toMatch(/settings:set/);
    expect(handlers.has("calendar:ok")).toBe(false);
    expect(st.good?.ok).toBe(true);
  });

  it("trùng kênh đã có (ví dụ codex:install cũ) → lỗi rõ ràng, không ghi đè handler cũ", async () => {
    const { ipc, handlers } = fakeIpc(["codex:install"]);
    const st = await registerFeatures([def("codex", ["codex:"], (ctx) => ctx.handle("codex:install", () => "new"))], deps(ipc));
    expect(st.codex?.ok).toBe(false);
    expect(st.codex?.error).toMatch(/codex:install/);
    expect(await handlers.get("codex:install")!()).toBe("old");
  });

  it("tên kênh sai định dạng bị từ chối", async () => {
    const { ipc } = fakeIpc();
    const st = await registerFeatures([def("x", ["calendar:"], (ctx) => ctx.handle("calendar:Bad Name", () => 0))], deps(ipc));
    expect(st.x?.ok).toBe(false);
  });

  it("send/broadcast chỉ cho kênh trong tiền tố", async () => {
    const { ipc } = fakeIpc();
    const d = deps(ipc);
    const st = await registerFeatures([def("cal", ["calendar:"], (ctx) => { ctx.send("calendar:changed", 1); ctx.broadcast("calendar:changed", 2); expect(() => ctx.send("state", 0)).toThrow(); })], d);
    expect(st.cal?.ok).toBe(true);
    expect(d.sendIsland).toHaveBeenCalledWith("calendar:changed", 1);
    expect(d.broadcast).toHaveBeenCalledWith("calendar:changed", 2);
  });

  it("register async ném lỗi → bắt được", async () => {
    const { ipc } = fakeIpc();
    const st = await registerFeatures([def("a", ["peeks:"], async () => { throw new Error("hỏng"); })], deps(ipc));
    expect(st.a).toMatchObject({ ok: false, error: "hỏng" });
  });

  it("danh sách FEATURES: id không trùng, tiền tố không chồng nhau giữa các feature", () => {
    const ids = FEATURES.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
    const all = FEATURES.flatMap((f) => f.prefixes);
    expect(new Set(all).size).toBe(all.length);
    for (const p of all) expect(p).toMatch(/^[a-z][a-z-]*:$/);
  });

  it("preload cho phép đúng các namespace của FEATURES (preload sandbox không import được file khác nên phải khớp tay)", () => {
    const src = readFileSync("src/main/preload.ts", "utf8");
    const m = src.match(/const NAMESPACES = \[([^\]]*)\]/);
    expect(m).not.toBeNull();
    const inPreload = [...m![1]!.matchAll(/"([a-z-]+)"/g)].map((x) => x[1]).sort();
    expect(inPreload).toEqual(FEATURES.flatMap((f) => f.prefixes.map((p) => p.slice(0, -1))).sort());
  });

  it("handler ném lỗi → ghi log kèm id feature rồi ném tiếp cho renderer", async () => {
    const { ipc, handlers } = fakeIpc();
    const d = deps(ipc);
    await registerFeatures([def("cal", ["calendar:"], (ctx) => ctx.handle("calendar:x", () => { throw new Error("hỏng"); }))], d);
    expect(() => handlers.get("calendar:x")!({})).toThrow("hỏng");
    expect(d.log).toHaveBeenCalledWith(expect.stringContaining("[cal]"));
  });

  it("đăng ký song song: một feature treo không chặn feature khác, quá hạn → lỗi timeout và không đăng ký thêm được", async () => {
    const { ipc, handlers } = fakeIpc();
    let late: (() => void) | undefined;
    const t0 = Date.now();
    const st = await registerFeatures([
      def("slow", ["peeks:"], (ctx) => new Promise<void>((r) => { late = () => { try { ctx.handle("peeks:late", () => 0); } catch { /* đã hết hạn */ } r(); }; })),
      def("fast", ["calendar:"], (ctx) => ctx.handle("calendar:a", () => 1)),
    ], deps(ipc), { timeoutMs: 50 });
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(st.fast?.ok).toBe(true);
    expect(st.slow).toMatchObject({ ok: false, error: expect.stringMatching(/quá hạn|timeout/i) });
    late!();
    expect(handlers.has("peeks:late")).toBe(false);
  });

  it("onSettings: feature nhận (mới, cũ) khi cài đặt đổi; listener lỗi không ảnh hưởng listener khác", async () => {
    const { ipc } = fakeIpc();
    const subs = new Set<(n: unknown, p: unknown) => void>();
    const d = deps(ipc, { onSettings: (cb) => { subs.add(cb as never); return () => subs.delete(cb as never); } });
    const got: unknown[] = [];
    await registerFeatures([
      def("a", ["calendar:"], (ctx) => { ctx.onSettings(() => { throw new Error("x"); }); }),
      def("b", ["peeks:"], (ctx) => { ctx.onSettings((n, p) => got.push([n, p])); }),
    ], d);
    for (const s of subs) s({ v: 2 }, { v: 1 });
    expect(got).toEqual([[{ v: 2 }, { v: 1 }]]);
  });

  it("global.d.ts: IslandNsName khớp NAMESPACES của preload", () => {
    const src = readFileSync("src/renderer/global.d.ts", "utf8");
    const m = src.match(/type IslandNsName = ([^;]*);/);
    expect(m).not.toBeNull();
    const names = [...m![1]!.matchAll(/"([a-z-]+)"/g)].map((x) => x[1]).sort();
    expect(names).toEqual(FEATURES.flatMap((f) => f.prefixes.map((p) => p.slice(0, -1))).sort());
  });

  // Feature thật (đã bỏ dấu "Stub Phase 0") thường cần Electron thật (app, Notification…), không có trong vitest:
  // test của chính agent kiểm feature đó. Ở đây chỉ đòi stub đăng ký sạch, và registry không sập vì feature nào.
  const isStub = (id: string) => readFileSync(`src/main/features/${id}.ts`, "utf8").includes("Stub Phase 0");

  it("registry trả trạng thái cho mọi feature và không bao giờ reject, kể cả khi feature thật lỗi", async () => {
    const { ipc } = fakeIpc();
    const st = await registerFeatures(FEATURES, deps(ipc));
    expect(Object.keys(st).sort()).toEqual(FEATURES.map((f) => f.id).sort());
  });

  it("feature còn là stub Phase 0 đăng ký được mà không lỗi", async () => {
    const { ipc } = fakeIpc();
    const st = await registerFeatures(FEATURES, deps(ipc));
    for (const f of FEATURES.filter((x) => isStub(x.id))) expect(st[f.id]?.ok, f.id).toBe(true);
  });
});
