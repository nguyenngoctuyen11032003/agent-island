import { afterEach, describe, expect, it, vi } from "vitest";
import { createPermApi, bridgeInvoke } from "../../src/renderer/perm/api";
import { LOG_PAGE, LogStore, RulesStore } from "../../src/renderer/perm/store";
import { fakeApi, installBridge, mkEntry, mkRule } from "./ui-helpers";

const tick = () => new Promise<void>((r) => setTimeout(r, 0));
const deferred = <T>() => { let res!: (v: T) => void, rej!: (e: unknown) => void; const p = new Promise<T>((a, b) => { res = a; rej = b; }); return { p, res, rej }; };

describe("RulesStore", () => {
  it("tải: loading → ready với danh sách; thông báo tới người nghe", async () => {
    const api = fakeApi({ rules: vi.fn(async () => [mkRule({ id: "a" })]) });
    const s = new RulesStore(api);
    const seen: string[] = [];
    s.subscribe(() => seen.push(s.getState().status));
    expect(s.getState().status).toBe("loading");
    await s.load();
    expect(s.getState().status).toBe("ready");
    expect(s.getState().rules.map((r) => r.id)).toEqual(["a"]);
    expect(seen).toContain("ready");
  });
  it("tải lỗi lần đầu → error; lỗi sau khi đã có dữ liệu → giữ danh sách cũ + báo lỗi", async () => {
    const rules = vi.fn().mockRejectedValueOnce(new Error("x")).mockResolvedValueOnce([mkRule({ id: "a" })]).mockRejectedValueOnce(new Error("y"));
    const s = new RulesStore(fakeApi({ rules }));
    await s.load();
    expect(s.getState().status).toBe("error");
    await s.load();
    expect(s.getState().status).toBe("ready");
    await s.load();
    expect(s.getState().status).toBe("ready");
    expect(s.getState().rules).toHaveLength(1);
    expect(s.getState().notice).toMatchObject({ key: "loadError", tone: "error" });
  });
  it("thu hồi: gọi ruleRevoke, báo thành công và tải lại", async () => {
    const api = fakeApi();
    const s = new RulesStore(api);
    expect(await s.revoke("r1")).toBe(true);
    expect(api.ruleRevoke).toHaveBeenCalledWith("r1");
    expect(api.rules).toHaveBeenCalledTimes(1);
    expect(s.getState().notice).toEqual({ key: "revoked", tone: "ok" });
    expect(s.getState().busy).toBeNull();
  });
  it("thất bại (false hoặc ném) → thông báo lỗi, vẫn mở khóa", async () => {
    const api = fakeApi({ ruleRevoke: vi.fn(async () => false), ruleExpiry: vi.fn().mockRejectedValue(new Error("x")) });
    const s = new RulesStore(api);
    expect(await s.revoke("r1")).toBe(false);
    expect(s.getState().notice).toMatchObject({ key: "actionFail", tone: "error" });
    expect(await s.setExpiry("r1", "1d")).toBe(false);
    expect(s.getState().busy).toBeNull();
  });
  it("đổi hạn và nhắc lại đi qua đúng kênh với đối số đúng", async () => {
    const api = fakeApi();
    const s = new RulesStore(api);
    await s.setExpiry("r1", "forever");
    await s.remind("r2");
    expect(api.ruleExpiry).toHaveBeenCalledWith("r1", "forever");
    expect(api.ruleRemind).toHaveBeenCalledWith("r2");
  });
  it("chống bấm đúp: thao tác thứ hai trong lúc bận bị bỏ qua", async () => {
    const d = deferred<boolean>();
    const api = fakeApi({ ruleRevoke: vi.fn(() => d.p) });
    const s = new RulesStore(api);
    const first = s.revoke("r1");
    expect(s.getState().busy).toBe("r1");
    expect(await s.revoke("r2")).toBe(false);
    expect(api.ruleRevoke).toHaveBeenCalledTimes(1);
    d.res(true);
    expect(await first).toBe(true);
  });
  it("kết quả tải cũ không đè kết quả mới (chạy đua)", async () => {
    const slow = deferred<ReturnType<typeof mkRule>[]>();
    const rules = vi.fn().mockReturnValueOnce(slow.p).mockResolvedValueOnce([mkRule({ id: "new" })]);
    const s = new RulesStore(fakeApi({ rules }));
    const a = s.load();
    await s.load();
    slow.res([mkRule({ id: "old" })]);
    await a;
    expect(s.getState().rules.map((r) => r.id)).toEqual(["new"]);
  });
  it("hủy đăng ký thì không nhận thông báo; dismissNotice xóa thông báo", async () => {
    const s = new RulesStore(fakeApi());
    const fn = vi.fn();
    const off = s.subscribe(fn);
    off();
    await s.revoke("a");
    expect(fn).not.toHaveBeenCalled();
    expect(s.getState().notice).not.toBeNull();
    s.dismissNotice();
    expect(s.getState().notice).toBeNull();
  });
});

describe("LogStore", () => {
  const rows = (n: number, from = 0) => Array.from({ length: n }, (_, i) => mkEntry({ id: `e${from + i}`, ts: 10_000 - (from + i) }));
  it("tải trang đầu: hỏi LOG_PAGE+1 để biết còn trang", async () => {
    const log = vi.fn(async () => rows(LOG_PAGE + 1));
    const s = new LogStore(fakeApi({ log }));
    await s.load();
    expect(log).toHaveBeenCalledWith({ limit: LOG_PAGE + 1 });
    expect(s.getState().entries).toHaveLength(LOG_PAGE);
    expect(s.getState().hasMore).toBe(true);
    const s2 = new LogStore(fakeApi({ log: vi.fn(async () => rows(3)) }));
    await s2.load();
    expect(s2.getState().hasMore).toBe(false);
  });
  it("lọc gửi result/agent và tải lại; 'all' không gửi", async () => {
    const log = vi.fn(async () => []);
    const s = new LogStore(fakeApi({ log }));
    await s.setFilter({ result: "deny", agent: "codex" });
    expect(log).toHaveBeenLastCalledWith({ limit: LOG_PAGE + 1, result: "deny", agent: "codex" });
    await s.setFilter({ result: "all", agent: "claude" });
    expect(log).toHaveBeenLastCalledWith({ limit: LOG_PAGE + 1, agent: "claude" });
    expect(s.getState().filter).toEqual({ result: "all", agent: "claude" });
  });
  it("xem thêm: gửi before = ts mục cuối, nối thêm, không lặp", async () => {
    const log = vi.fn().mockResolvedValueOnce(rows(LOG_PAGE + 1)).mockResolvedValueOnce(rows(5, LOG_PAGE));
    const s = new LogStore(fakeApi({ log }));
    await s.load();
    const last = s.getState().entries.at(-1)!;
    await s.more();
    expect(log).toHaveBeenLastCalledWith({ limit: LOG_PAGE + 1, before: last.ts });
    expect(s.getState().entries).toHaveLength(LOG_PAGE + 5);
    expect(s.getState().hasMore).toBe(false);
    expect(new Set(s.getState().entries.map((e) => e.id)).size).toBe(LOG_PAGE + 5);
    await s.more(); // hết trang: không gọi thêm
    expect(log).toHaveBeenCalledTimes(2);
  });
  it("xem thêm lỗi → báo lỗi, giữ dữ liệu", async () => {
    const log = vi.fn().mockResolvedValueOnce(rows(LOG_PAGE + 1)).mockRejectedValueOnce(new Error("x"));
    const s = new LogStore(fakeApi({ log }));
    await s.load();
    await s.more();
    expect(s.getState().entries).toHaveLength(LOG_PAGE);
    expect(s.getState().busy).toBe(false);
    expect(s.getState().notice).toMatchObject({ key: "loadError" });
  });
  it("tải lỗi → status error", async () => {
    const s = new LogStore(fakeApi({ log: vi.fn().mockRejectedValue(new Error("x")) }));
    await s.load();
    expect(s.getState().status).toBe("error");
  });
  it("xuất: thông báo số mục + đường dẫn; rỗng; thất bại; ném", async () => {
    const s = new LogStore(fakeApi());
    await s.exportAll();
    expect(s.getState().notice).toEqual({ key: "logExported", vars: { n: 2, path: "C:\\x\\log.json" }, tone: "ok" });
    const e = new LogStore(fakeApi({ logExport: vi.fn(async () => ({ ok: true, count: 0 })) }));
    await e.exportAll();
    expect(e.getState().notice).toMatchObject({ key: "logExportEmpty" });
    const f = new LogStore(fakeApi({ logExport: vi.fn(async () => ({ ok: false, count: 0 })) }));
    await f.exportAll();
    expect(f.getState().notice).toMatchObject({ key: "actionFail", tone: "error" });
    const g = new LogStore(fakeApi({ logExport: vi.fn().mockRejectedValue(new Error("x")) }));
    await g.exportAll();
    expect(g.getState().notice).toMatchObject({ key: "actionFail" });
    expect(g.getState().busy).toBe(false);
  });
  it("xóa: gọi logClear, báo số mục, rỗng danh sách rồi tải lại", async () => {
    const api = fakeApi({ log: vi.fn(async () => []) });
    const s = new LogStore(api);
    await s.clear();
    expect(api.logClear).toHaveBeenCalledOnce();
    expect(s.getState().notice).toEqual({ key: "logCleared", vars: { n: 3 }, tone: "ok" });
    expect(s.getState().entries).toEqual([]);
    expect(api.log).toHaveBeenCalled();
  });
  it("xóa lỗi → báo lỗi và không bị kẹt busy; bấm đúp khi đang xóa bị bỏ qua", async () => {
    const d = deferred<number>();
    const api = fakeApi({ logClear: vi.fn(() => d.p) });
    const s = new LogStore(api);
    const a = s.clear();
    await s.clear();
    expect(api.logClear).toHaveBeenCalledTimes(1);
    d.rej(new Error("x"));
    await a;
    expect(s.getState().busy).toBe(false);
    expect(s.getState().notice).toMatchObject({ key: "actionFail" });
  });
});

describe("createPermApi (kiểm hình dạng dữ liệu từ main)", () => {
  it("không có cầu → mọi lời gọi reject, không vỡ", async () => {
    const api = createPermApi(() => null);
    await expect(api.rules()).rejects.toThrow();
    await expect(api.logClear()).rejects.toThrow();
  });
  it("gọi đúng tên kênh và đối số", async () => {
    const inv = vi.fn(async (name: string) => (name === "rules" || name === "log" ? [] : name === "logExport" ? { ok: true, path: "p", count: 1 } : name === "safeList" ? { enabled: true, commands: ["ls", 5] } : true));
    const api = createPermApi(() => inv);
    await api.rules(); await api.ruleRevoke("a"); await api.ruleExpiry("a", "1d"); await api.ruleRemind("a"); await api.log({ limit: 5 });
    expect(inv.mock.calls.map((c) => c[0])).toEqual(["rules", "ruleRevoke", "ruleExpiry", "ruleRemind", "log"]);
    expect(inv).toHaveBeenCalledWith("ruleExpiry", "a", "1d");
    expect(inv).toHaveBeenCalledWith("log", { limit: 5 });
    expect(await api.logExport()).toEqual({ ok: true, path: "p", count: 1 });
    expect(await api.safeList()).toEqual({ enabled: true, commands: ["ls"] });
  });
  it("phản hồi sai hình dạng: danh sách → ném; boolean/đếm → giá trị an toàn", async () => {
    const api = createPermApi(() => async () => "rác");
    await expect(api.rules()).rejects.toThrow();
    await expect(api.log({})).rejects.toThrow();
    expect(await api.ruleRevoke("a")).toBe(false);
    expect(await api.logClear()).toBe(0);
    expect(await api.logExport()).toEqual({ ok: false, count: 0 });
    expect(await api.safeList()).toEqual({ enabled: false, commands: [] });
  });
});

describe("cầu window.island.perm", () => {
  let off: (() => void) | null = null;
  afterEach(() => { off?.(); off = null; });
  it("bridgeInvoke null khi không có window hoặc thiếu namespace", () => {
    expect(bridgeInvoke()).toBeNull();
    off = installBridge(async () => 1);
    expect(bridgeInvoke()).not.toBeNull();
  });
  it("createPermApi mặc định dùng window.island.perm.invoke", async () => {
    const inv = vi.fn(async () => [mkRule({ id: "z" })]);
    off = installBridge(inv);
    const rules = await createPermApi().rules();
    expect(rules[0]!.id).toBe("z");
    expect(inv).toHaveBeenCalledWith("rules");
  });
  it("RulesStore chạy trọn vòng với cầu giả (thu hồi → tải lại)", async () => {
    let list = [mkRule({ id: "a" }), mkRule({ id: "b" })];
    off = installBridge(async (name, ...a) => {
      if (name === "rules") return list;
      if (name === "ruleRevoke") { list = list.filter((r) => r.id !== a[0]); return true; }
      return false;
    });
    const s = new RulesStore(createPermApi());
    await s.load();
    expect(s.getState().rules).toHaveLength(2);
    await s.revoke("a");
    await tick();
    expect(s.getState().rules.map((r) => r.id)).toEqual(["b"]);
  });
});
