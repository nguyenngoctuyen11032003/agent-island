// M10 / 14.6: guardIpcMain bọc MỌI handle/on/once của ipcMain (kể cả file rải rác) + lớp phòng thủ thứ hai trong ipc-registry.
import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { guardIpcMain, makeSenderCheck } from "../../src/main/security/ipc-guard";
import type { TrustContext } from "../../src/main/security/sender-trust";
import { registerFeatures, type FeatureDef, type RegistryDeps } from "../../src/main/ipc-registry";

const ROOT = "file:///C:/App/resources/app.asar/dist/renderer/";
const ctx: TrustContext = { appRootUrl: ROOT, dev: false, caseInsensitivePaths: true };
const good = (over: Record<string, unknown> = {}) => ({ senderFrame: { url: ROOT + "index.html", parent: null }, sender: { id: 1, isDestroyed: () => false }, ...over });
const evil = () => good({ senderFrame: { url: "https://evil.example/x?token=SECRET123", parent: null } });
const iframe = () => good({ senderFrame: { url: ROOT + "index.html", parent: {} } });

/** ipcMain giả giống thật: handle lưu hàm, on dùng EventEmitter. */
function fakeIpcMain() {
  const handlers = new Map<string, (e: unknown, ...a: unknown[]) => unknown>();
  const em = new EventEmitter();
  const ipc = {
    handle(ch: string, fn: (e: unknown, ...a: unknown[]) => unknown) { if (handlers.has(ch)) throw new Error("dup"); handlers.set(ch, fn); },
    handleOnce(ch: string, fn: (e: unknown, ...a: unknown[]) => unknown) { handlers.set(ch, (e, ...a) => { handlers.delete(ch); return fn(e, ...a); }); },
    on(ch: string, fn: (...a: any[]) => void) { em.on(ch, fn); return ipc; },
    once(ch: string, fn: (...a: any[]) => void) { em.once(ch, fn); return ipc; },
    off(ch: string, fn: (...a: any[]) => void) { em.off(ch, fn); return ipc; },
    removeListener(ch: string, fn: (...a: any[]) => void) { em.removeListener(ch, fn); return ipc; },
    addListener(ch: string, fn: (...a: any[]) => void) { em.addListener(ch, fn); return ipc; },
  };
  return { ipc, handlers, em, invoke: (ch: string, e: unknown, ...a: unknown[]) => handlers.get(ch)!(e, ...a), emit: (ch: string, e: unknown, ...a: unknown[]) => em.emit(ch, e, ...a) };
}
const setup = () => {
  const f = fakeIpcMain();
  const logs: string[] = [];
  let t = 0;
  guardIpcMain(f.ipc as never, { ctx, isAppWindow: (id) => id === 1, log: (m) => logs.push(m), now: () => (t += 5000) });
  return { ...f, logs };
};

describe("guardIpcMain", () => {
  it("handle: nguồn hợp lệ chạy handler; nguồn lạ bị reject và handler KHÔNG chạy", () => {
    const s = setup(); const fn = vi.fn((_e: unknown, a: unknown) => `ok:${String(a)}`);
    s.ipc.handle("app:quit", fn);
    expect(s.invoke("app:quit", good(), 5)).toBe("ok:5");
    expect(() => s.invoke("app:quit", evil(), 1)).toThrow(/IPC bị từ chối/);
    expect(() => s.invoke("app:quit", iframe(), 1)).toThrow(/IPC bị từ chối/);
    expect(() => s.invoke("app:quit", good({ sender: { id: 2 } }), 1)).toThrow();
    expect(() => s.invoke("app:quit", {}, 1)).toThrow();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("on/once: nguồn lạ bị bỏ qua (và returnValue = null cho sendSync)", () => {
    const s = setup(); const fn = vi.fn();
    s.ipc.on("shelf:drag", fn);
    s.emit("shelf:drag", good(), "id1");
    const bad = evil() as Record<string, unknown>;
    s.emit("shelf:drag", bad, "id2");
    expect(fn).toHaveBeenCalledTimes(1);
    expect(bad.returnValue).toBeNull();
    const once = vi.fn();
    s.ipc.once("x:once", once);
    s.emit("x:once", good());
    expect(once).toHaveBeenCalledTimes(1);
  });

  it("handleOnce và addListener cũng được bọc", () => {
    const s = setup(); const fn = vi.fn();
    s.ipc.handleOnce("a:b", fn);
    expect(() => s.invoke("a:b", evil())).toThrow();
    const l = vi.fn(); s.ipc.addListener("c:d", l);
    s.emit("c:d", evil()); expect(l).not.toHaveBeenCalled();
    s.emit("c:d", good()); expect(l).toHaveBeenCalledTimes(1);
  });

  it("off/removeListener gỡ đúng listener đã bọc", () => {
    const s = setup(); const fn = vi.fn();
    s.ipc.on("k:v", fn);
    s.ipc.off!("k:v", fn);
    s.emit("k:v", good());
    expect(fn).not.toHaveBeenCalled();
    s.ipc.on("k:w", fn); s.ipc.removeListener!("k:w", fn); s.emit("k:w", good()); expect(fn).not.toHaveBeenCalled();
  });

  it("idempotent: bọc hai lần không bọc chồng", () => {
    const s = setup();
    const a = guardIpcMain(s.ipc as never, { ctx, isAppWindow: () => true, log: () => {} });
    const b = guardIpcMain(s.ipc as never, { ctx, isAppWindow: () => true, log: () => {} });
    expect(a).toBe(b);
    const fn = vi.fn(); s.ipc.handle("z:z", fn);
    s.invoke("z:z", good());
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("nhật ký đã che: không URL đầy đủ/token/dữ liệu; giới hạn 1 dòng/giây/kênh", () => {
    const logs: string[] = []; let t = 0;
    const check = makeSenderCheck({ ctx, isAppWindow: () => true, log: (m) => logs.push(m), now: () => t });
    for (let i = 0; i < 50; i++) check(evil() as never, "perm:decide");
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain("perm:decide");
    expect(logs[0]).toContain("https://evil.example");
    expect(logs[0]).not.toContain("SECRET123");
    expect(logs[0]).not.toContain("/x?");
    t = 1500; check(evil() as never, "perm:decide"); expect(logs).toHaveLength(2);
    check(evil() as never, "other:channel"); expect(logs).toHaveLength(3);
  });

  it("hiệu năng: 100.000 lần kiểm nguồn hợp lệ dưới 300 ms (đường nóng có bộ nhớ đệm URL)", () => {
    const check = makeSenderCheck({ ctx, isAppWindow: () => true, log: () => {} });
    const e = good() as never;
    const t0 = performance.now();
    let ok = 0;
    for (let i = 0; i < 100_000; i++) if (check(e, "island:hit")) ok++;
    const ms = performance.now() - t0;
    expect(ok).toBe(100_000);
    expect(ms).toBeLessThan(300);
  });

  it("bộ nhớ đệm không làm sai: URL lạ không bao giờ thành 'tin' sau khi URL tốt vào cache", () => {
    const check = makeSenderCheck({ ctx, isAppWindow: () => true, log: () => {} });
    expect(check(good() as never, "a:b")).toBe(true);
    expect(check(evil() as never, "a:b")).toBe(false);
    expect(check(good() as never, "a:b")).toBe(true);
  });
});

describe("ipc-registry: lớp phòng thủ thứ hai (deps.trust)", () => {
  const def = (id: string, reg: FeatureDef["register"]): FeatureDef => ({ id, prefixes: [`${id}:`], register: reg });
  const mk = (trust?: RegistryDeps["trust"]) => {
    const handlers = new Map<string, (e: never, ...a: unknown[]) => unknown>();
    const ipc = { handle: (c: string, f: never) => { handlers.set(c, f); }, removeHandler: (c: string) => { handlers.delete(c); } };
    const log = vi.fn();
    const deps: RegistryDeps = { ipc: ipc as never, settings: () => ({}) as never, host: {} as never, sendIsland: vi.fn(), broadcast: vi.fn(), log, onSettings: () => () => {}, ...(trust ? { trust } : {}) };
    return { handlers, deps };
  };

  it("có trust: nguồn lạ bị từ chối trước handler; nguồn tốt chạy", async () => {
    const run = vi.fn(() => "ok");
    const { handlers, deps } = mk((e) => (e as { good?: boolean }).good === true);
    await registerFeatures([def("t", (c) => c.handle("t:x", run))], deps);
    expect(handlers.get("t:x")!({ good: true } as never)).toBe("ok");
    expect(() => handlers.get("t:x")!({ good: false } as never)).toThrow(/IPC bị từ chối/);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("không có trust: hành vi cũ (tương thích ngược)", async () => {
    const { handlers, deps } = mk();
    await registerFeatures([def("t", (c) => c.handle("t:x", () => 7))], deps);
    expect(handlers.get("t:x")!({} as never)).toBe(7);
  });
});
