// Mất hội thoại vì "khóa không mở được" (dữ liệu thật 19-23/12/2026, 15 lần). Hai nguyên nhân đã chứng minh:
//  1. App mở từ trong một ứng dụng MSIX (Claude Desktop) thấy %APPDATA% ẢO riêng → `Local State` (khóa os_crypt) khác, còn ~/.agent-island dùng chung.
//  2. Trình gỡ (IObit…) xóa %APPDATA%\Agent Island khi gỡ rồi cài lại → `Local State` mới, dữ liệu mã hóa thì còn.
// Ở đây mỗi "view" là một safeStorage có khóa os_crypt riêng; DPAPI (tài khoản Windows) thì chung.
import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ChatStore } from "../../src/main/chat-store";
import type { Dpapi } from "../../src/main/secure/dpapi";
import { localStateFiles, openOsCrypt, readOsKeyBlob } from "../../src/main/secure/os-key";
import { rescueSetAside, type RescueDeps } from "../../src/main/secure/rescue";
import { createSeal, type SafeStorageBackend } from "../../src/main/secure/seal";
import { pruneUnreadable } from "../../src/main/secure/unreadable-cleanup";
import { Vault } from "../../src/main/secure/vault";

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-keycont-")); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

const osKey = (view: string): Buffer => createHash("sha256").update(`oscrypt:${view}`).digest();
/** safeStorage giả đúng định dạng Chromium trên Windows: "v10" + nonce(12) + ct + tag(16), AES-256-GCM. */
function view(name: string): SafeStorageBackend {
  const key = osKey(name);
  return {
    isAsyncEncryptionAvailable: async () => true,
    encryptStringAsync: async (s) => { const n = randomBytes(12); const c = createCipheriv("aes-256-gcm", key, n); const ct = Buffer.concat([c.update(s, "utf8"), c.final()]); return Buffer.concat([Buffer.from("v10"), n, ct, c.getAuthTag()]); },
    decryptStringAsync: async (b) => { const r = openOsCrypt(key, b); if (r === undefined) throw new Error("sai khóa"); return { result: r, shouldReEncrypt: false }; },
  };
}
/** DPAPI giả theo tài khoản Windows; `calls` để kiểm số lần gọi PowerShell. */
function dpapi(user = "tuyen"): Dpapi & { calls: number; down: boolean } {
  const wrap = (kind: string, s: string): string => Buffer.from(JSON.stringify([user, kind, s])).toString("base64");
  const un = (kind: string, s: string): string | undefined => { try { const [u, k, v] = JSON.parse(Buffer.from(s, "base64").toString()) as string[]; return u === user && k === kind ? v : undefined; } catch { return undefined; } };
  const d = {
    calls: 0, down: false,
    run: async (jobs: ReadonlyArray<{ op: "protect" | "open" | "os-key"; data: string }>) => {
      d.calls++;
      if (d.down) return undefined;
      return jobs.map((j) => (j.op === "protect" ? wrap("escrow", j.data) : un(j.op === "open" ? "escrow" : "os", j.data)));
    },
  };
  return d;
}
const osBlob = (v: string, user = "tuyen"): string => Buffer.from(JSON.stringify([user, "os", osKey(v).toString("base64")])).toString("base64");
function putLocalState(file: string, v: string): string {
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, JSON.stringify({ os_crypt: { encrypted_key: Buffer.concat([Buffer.from("DPAPI"), Buffer.from(osBlob(v), "base64")]).toString("base64") } }));
  return file;
}
const names = () => readdirSync(dir).sort();
const key = () => join(dir, "vault.key");
let clock = 1_797_000_000_000;
const vault = (v: string, o: { dp?: Dpapi; states?: string[] } = {}) => new Vault({ seal: createSeal(view(v)), keyFile: key(), dpapi: o.dp, localStates: () => o.states ?? [], now: () => ++clock });
const conv = (id: string, text: string, updatedAt: number) => ({ id, title: text, createdAt: 1, updatedAt, messages: [{ id: `m-${id}`, role: "user" as const, content: text, ts: updatedAt }] });
const chatFile = () => join(dir, "conversations.json");
const chat = (v: Vault) => new ChatStore(chatFile(), 1, v.codec);
const seed = (v: Vault, list: unknown[]) => writeFileSync(chatFile(), v.codec.encode(JSON.stringify(list)));
const deps = (v: Vault, viewName: string, store: ChatStore, o: Partial<RescueDeps> = {}): RescueDeps => ({
  dir, seal: createSeal(view(viewName)), vault: v, localStates: () => [], stores: [{ base: "conversations.json", merge: (x) => store.mergeRecovered(x) }], ...o,
});

describe("cùng tài khoản Windows, userData khác nhau: khóa dữ liệu không bao giờ bị thay", () => {
  it("app mở luân phiên ở hai view (Claude Desktop MSIX ↔ Explorer): cùng một DEK, không tệp nào bị gạt", async () => {
    const dp = dpapi();
    const a = vault("explorer", { dp }); await a.init(); await a.ensureEscrow();
    const secret = a.encode("[1]");
    const b = vault("msix", { dp }); await b.init();
    expect(b.origin).toBe("existing");
    expect(b.decode(secret)).toBe("[1]");
    const calls = dp.calls;
    for (const v of ["explorer", "msix", "explorer"]) { const x = vault(v, { dp }); await x.init(); expect(x.decode(secret)).toBe("[1]"); }
    expect(dp.calls).toBe(calls); // mỗi view đã có bản bọc riêng: không gọi PowerShell lại
    expect(names().filter((n) => n.includes("unreadable"))).toEqual([]);
  });
  it("userData bị trình gỡ xóa → khóa os_crypt mới → vẫn mở được, hội thoại còn nguyên", async () => {
    const dp = dpapi();
    const a = vault("cũ", { dp }); await a.init(); await a.ensureEscrow(); seed(a, [conv("1", "xin chào", 5)]);
    const b = vault("mới", { dp }); await b.init();
    expect(chat(b).list().map((c) => c.id)).toEqual(["1"]);
  });
  it("khóa đời cũ (chưa có bản DPAPI) nhưng còn Local State của view kia → mở được, không gạt", async () => {
    const a = vault("msix"); await a.init();
    const secret = a.encode("{}");
    const ls = putLocalState(join(dir, "pkg", "Local State"), "msix");
    const b = vault("explorer", { dp: dpapi(), states: [ls] }); await b.init();
    expect(b.origin).toBe("existing"); expect(b.decode(secret)).toBe("{}");
  });
  it("tài khoản Windows khác: KHÔNG mở được bằng DPAPI (bảo vệ không yếu đi); khóa cũ được giữ", async () => {
    const a = vault("x", { dp: dpapi("tuyen") }); await a.init(); await a.ensureEscrow();
    const old = readFileSync(key(), "utf8");
    const b = vault("y", { dp: dpapi("kẻ-khác") }); await b.init();
    expect(b.origin).toBe("replaced");
    expect(readFileSync(join(dir, names().find((n) => /^vault\.key\.unreadable-/.test(n))!), "utf8")).toBe(old);
  });
  it("tệp khóa không chứa DEK dạng rõ; phiên bản cũ vẫn đọc được trường `wrapped`", async () => {
    const v = vault("x", { dp: dpapi() }); await v.init(); await v.ensureEscrow();
    const j = JSON.parse(readFileSync(key(), "utf8")) as { v: number; wrapped: string; dp: string };
    expect(j.v).toBe(1); expect(typeof j.dp).toBe("string");
    expect((await view("x").decryptStringAsync(Buffer.from(j.wrapped, "base64"))).result).toHaveLength(44);
  });
});

describe("tự cứu dữ liệu đã bị gạt khi khóa tương ứng mở lại được", () => {
  /** Dựng đúng hiện trường: view msix có hội thoại, view explorer (đời cũ, không DPAPI) gạt khóa + dữ liệu rồi bắt đầu trống. */
  async function scene() {
    const a = vault("msix"); await a.init(); seed(a, [conv("cu", "cũ", 10), conv("chung", "bản cũ", 10)]);
    const b = vault("explorer"); await b.init();
    expect(b.origin).toBe("replaced");
    const store = chat(b);
    expect(store.list()).toEqual([]);
    return { b, store };
  }
  it("chạy lại trong view mở được khóa cũ → gộp; hội thoại mới hơn KHÔNG bị ghi đè; tệp gốc giữ dưới tên .recovered-", async () => {
    const { b, store } = await scene();
    store.mergeRecovered([conv("chung", "bản mới", 99), conv("moi", "mới", 50)]);
    const logs: string[] = [];
    const r = await rescueSetAside(deps(b, "msix", store, { log: (m) => logs.push(m) }));
    expect(r.recovered).toBe(1);
    expect(store.list().map((c) => c.title).sort()).toEqual(["bản mới", "cũ", "mới"]);
    // bền trên đĩa, mã hóa bằng khóa hiện tại
    expect(readFileSync(chatFile(), "utf8")).toMatch(/^AIENC1:/);
    expect(chat(b).list()).toHaveLength(3);
    expect(names().some((n) => /^conversations\.json\.recovered-\d+$/.test(n))).toBe(true);
    expect(names().some((n) => /^conversations\.json\.unreadable-/.test(n))).toBe(false);
    expect(logs.join("\n")).not.toMatch(/bản mới|cũ"|AIENC1|v10/);
    // chạy lần nữa: không gộp lại (người dùng xóa hội thoại thì không sống lại)
    store.remove("cu"); store.flush();
    expect((await rescueSetAside(deps(b, "msix", store))).recovered).toBe(0);
    expect(store.get("cu")).toBeUndefined();
  });
  it("mở từ Explorer: lấy khóa từ Local State của gói MSIX (hoặc bản sao người dùng đặt vào key-rescue)", async () => {
    const { b, store } = await scene();
    const dp = dpapi();
    const ls = putLocalState(join(dir, "key-rescue", "Local State"), "msix");
    await rescueSetAside(deps(b, "explorer", store, { dpapi: dp, localStates: () => [ls] }));
    expect(store.list().map((c) => c.id).sort()).toEqual(["chung", "cu"]);
  });
  it("không có khóa: giữ nguyên tệp, không gọi PowerShell lặp lại mỗi lần mở app", async () => {
    const { b, store } = await scene();
    const dp = dpapi(); const ls = putLocalState(join(dir, "ls"), "khác-hẳn");
    const d = () => deps(b, "explorer", store, { dpapi: dp, localStates: () => [ls] });
    await rescueSetAside(d()); await rescueSetAside(d());
    expect(dp.calls).toBe(1);
    expect(names().filter((n) => /^conversations\.json\.unreadable-/.test(n))).toHaveLength(1);
  });
  it("PowerShell lỗi/quá giờ: không ghi nhận là đã thử, lần sau thử lại", async () => {
    const { b, store } = await scene();
    const dp = dpapi(); dp.down = true; const ls = putLocalState(join(dir, "ls"), "msix");
    const d = () => deps(b, "explorer", store, { dpapi: dp, localStates: () => [ls] });
    expect((await rescueSetAside(d())).recovered).toBe(0);
    dp.down = false;
    expect((await rescueSetAside(d())).recovered).toBe(1);
  });
  it("ghi đĩa thất bại khi gộp → tệp bị gạt vẫn nguyên tên để lần sau thử lại", async () => {
    const { b } = await scene();
    const r = await rescueSetAside({ ...deps(b, "msix", new ChatStore()), stores: [{ base: "conversations.json", merge: () => undefined }] });
    expect(r.recovered).toBe(0);
    expect(names().some((n) => /^conversations\.json\.unreadable-/.test(n))).toBe(true);
  });
  it("khóa chính còn đúng (lần trước kho khóa Windows tạm không khả dụng) → cứu bằng khóa hiện tại", async () => {
    const a = vault("x"); await a.init(); seed(a, [conv("1", "a", 1)]);
    renameSync(chatFile(), `${chatFile()}.unreadable-1797000000001`);
    const store = chat(a);
    expect((await rescueSetAside(deps(a, "x", store))).recovered).toBe(1);
  });
});

describe("tìm Local State + dọn tệp", () => {
  it("localStateFiles: gói MSIX có thư mục userData cùng tên + key-rescue; thiếu thư mục không ném", () => {
    const packages = join(dir, "Packages");
    const a = putLocalState(join(packages, "Claude_x", "LocalCache", "Roaming", "Agent Island", "Local State"), "a");
    mkdirSync(join(packages, "Khac_y"), { recursive: true });
    const b = putLocalState(join(dir, "key-rescue", "ban-sao"), "b");
    expect(localStateFiles({ dataDir: dir, packagesDir: packages, appName: "Agent Island" }).sort()).toEqual([a, b].sort());
    expect(readOsKeyBlob(a)).toBe(osBlob("a"));
    expect(localStateFiles({ dataDir: join(dir, "không-có"), packagesDir: undefined, appName: "x" })).toEqual([]);
  });
  it("dọn định kỳ KHÔNG BAO GIỜ xóa hội thoại, ghi nhớ và khóa bị gạt (còn có thể cứu); phiên agent thì dọn như cũ", () => {
    const NOW = 1_797_997_428_570, DAY = 86_400_000;
    for (const f of ["conversations.json", "vault.key", "assistant-memory.json", "sessions.json"]) for (let i = 0; i < 6; i++) writeFileSync(join(dir, `${f}.unreadable-${NOW - (10 + i) * DAY}`), "x");
    pruneUnreadable(dir, { now: () => NOW });
    const count = (f: string) => names().filter((n) => n.startsWith(`${f}.unreadable-`)).length;
    expect([count("conversations.json"), count("vault.key"), count("assistant-memory.json"), count("sessions.json")]).toEqual([6, 6, 6, 3]);
  });
  it("vault.key chưa có: khởi tạo vẫn ra khóa mới", async () => { await vault("x").init(); expect(existsSync(key())).toBe(true); });
});
