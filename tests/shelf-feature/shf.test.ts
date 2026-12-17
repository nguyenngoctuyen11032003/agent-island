import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_SHELF_SETTINGS, SHF_CHANNELS, type ShelfSettings, type ShelfStats } from "../../src/core/m8-types";
import type { ShelfView } from "../../src/core/shelf-core";
import type { FeatureContext } from "../../src/main/ipc-registry";
import { Shelf } from "../../src/main/shelf";
import { registerShf } from "../../src/main/shelf/feature";

type Fn = (e: unknown, ...a: unknown[]) => unknown;
let dir = "", shelf: Shelf, cfg: ShelfSettings;
let handlers: Map<string, Fn>, sent: Array<{ ch: string; data: unknown }>, revealed: string[], settingsCbs: Array<(n: unknown, p: unknown) => void>, off: () => void;
const MB = 1024 * 1024;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "shf-"));
  cfg = { ...DEFAULT_SHELF_SETTINGS };
  shelf = new Shelf(join(dir, "shelf.json"), () => "127.0.0.1", { settings: () => cfg });
  handlers = new Map(); sent = []; revealed = []; settingsCbs = [];
  const f = {
    id: "shf", settings: () => ({ language: "vi" }), host: {},
    handle: (ch: string, fn: Fn) => { handlers.set(ch, fn); },
    send: (ch: string, data: unknown) => { sent.push({ ch, data }); },
    broadcast: () => {}, log: () => {},
    onSettings: (cb: (n: unknown, p: unknown) => void) => { settingsCbs.push(cb); return () => {}; },
  } as unknown as FeatureContext;
  off = registerShf(f, { shelf, fragment: (st) => (st as unknown as { shelf?: ShelfSettings }).shelf ?? cfg, vi: () => true, reveal: (p) => { revealed.push(p); } });
});
afterEach(async () => { off(); shelf.stop(); await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); });
const call = <T = unknown>(ch: string, ...a: unknown[]) => Promise.resolve(handlers.get(ch)!({}, ...a)) as Promise<T>;
const file = (name: string, content: string | Buffer = "hello") => { mkdirSync(join(dir, "src"), { recursive: true }); const p = join(dir, "src", name); writeFileSync(p, content); return p; };

describe("kênh shf:*", () => {
  it("đăng ký đủ SHF_CHANNELS", () => {
    expect([...handlers.keys()].sort()).toEqual(SHF_CHANNELS.map((c) => `shf:${c}`).sort());
  });
  it("add → list → stats; phát shf:changed; thêm theo mode", async () => {
    const a = file("a.txt", "AAAA"), b = file("b.txt", "BB");
    const r = await call<{ ok: boolean; added: ShelfView[] }>("shf:add", [a], { mode: "copy" });
    await call("shf:add", [b]);
    expect(r.added[0]).toMatchObject({ name: "a.txt", mode: "copy", size: 4, dir: false, source: a });
    const list = await call<ShelfView[]>("shf:list");
    expect(list.map((e) => `${e.name}:${e.mode}`).sort()).toEqual(["a.txt:copy", "b.txt:path"]);
    expect(await call<ShelfStats>("shf:stats")).toEqual({ count: 2, totalBytes: 6, copiedBytes: 4 });
    expect(sent.filter((s) => s.ch === "shf:changed")).toHaveLength(2);
    expect((sent.at(-1)!.data as ShelfView[]).length).toBe(2);
  });
  it("kiểm chặt tham số: không phải mảng, đường dẫn tương đối/thiết bị, vượt 50, mode lạ", async () => {
    expect(await call("shf:add", "C:\\x")).toMatchObject({ added: [], rejected: 0 });
    const r = await call<{ added: unknown[]; rejected: number }>("shf:add", ["rel.txt", "\\\\?\\C:\\Windows", 7, null, { a: 1 }]);
    expect(r.added).toHaveLength(0);
    expect(r.rejected).toBe(5);
    const many = Array.from({ length: 60 }, (_, i) => file(`f${i}.txt`));
    const m = await call<{ added: unknown[]; rejected: number }>("shf:add", many, { mode: "rm -rf" });
    expect(m.added).toHaveLength(50);
    expect(m.rejected).toBe(10);
    expect((await call<ShelfView[]>("shf:list")).every((e) => e.mode === "path")).toBe(true);
    expect(await call("shf:remove", 123)).toBe(false);
    expect(await call("shf:remove", "x".repeat(500))).toBe(false);
    expect(await call("shf:setMode", "id", "evil")).toMatchObject({ ok: false });
    expect(await call("shf:reveal", { id: 1 })).toBe(false);
  });
  it("tệp lớn hơn maxCopyMB: add báo lý do trong note, vẫn giữ đường dẫn", async () => {
    cfg = { ...cfg, maxCopyMB: 1 };
    const big = file("big.bin", Buffer.alloc(MB + 1));
    const r = await call<{ added: ShelfView[] }>("shf:add", [big], { mode: "copy" });
    expect(r.added[0]).toMatchObject({ mode: "path", note: "too-large", path: big });
  });
  it("setMode, reveal (đường dẫn thực dùng), remove, clear — tệp gốc luôn còn", async () => {
    const a = file("a.txt", "A");
    const { added } = await call<{ added: ShelfView[] }>("shf:add", [a]);
    const id = added[0]!.id;
    const toCopy = await call<{ ok: boolean; entry: ShelfView }>("shf:setMode", id, "copy");
    expect(toCopy.ok && toCopy.entry.mode).toBe("copy");
    expect(await call("shf:reveal", id)).toBe(true);
    expect(revealed[0]).toBe(toCopy.entry.path);
    expect(existsSync(toCopy.entry.path)).toBe(true);
    expect(await call("shf:remove", id)).toBe(true);
    expect(existsSync(toCopy.entry.path)).toBe(false);
    expect(readFileSync(a, "utf8")).toBe("A");
    await call("shf:add", [a]);
    expect(await call("shf:clear")).toBe(true);
    expect(await call("shf:list")).toEqual([]);
    expect(readFileSync(a, "utf8")).toBe("A");
    expect(await call("shf:setMode", "none", "copy")).toEqual({ ok: false, reason: "not-found" });
  });
  it("tệp nguồn bị xóa: list báo missing, reveal false, share báo lỗi (không ném)", async () => {
    const a = file("a.txt");
    const { added } = await call<{ added: ShelfView[] }>("shf:add", [a]);
    await rm(a);
    expect((await call<ShelfView[]>("shf:list"))[0]!.missing).toBe(true);
    expect(await call("shf:reveal", added[0]!.id)).toBe(false);
    expect(await call("shf:share", added[0]!.id)).toMatchObject({ ok: false });
    expect(await call("shf:share", 42)).toMatchObject({ ok: false });
  });
  it("share trả liên kết + QR; thư mục báo lỗi", async () => {
    const a = file("a.txt", "A");
    mkdirSync(join(dir, "d"));
    const r = await call<{ added: ShelfView[] }>("shf:add", [a, join(dir, "d")]);
    const aId = r.added.find((e) => e.name === "a.txt")!.id, dId = r.added.find((e) => e.name === "d")!.id;
    const s = await call<{ ok: boolean; url: string; qr: string }>("shf:share", aId);
    expect(s.ok).toBe(true);
    expect(s.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/s\//);
    expect(await call("shf:share", dId)).toMatchObject({ ok: false });
  });
  it("cài đặt mảnh shelf đổi thì tính lại hạn; đổi mảnh khác thì không", async () => {
    cfg = { ...cfg, mode: "copy", autoCleanMinutes: 100 };
    await call("shf:add", [file("a.txt")]);
    const before = shelf.items[0]!.expiresAt;
    const prev = { ...cfg };
    settingsCbs[0]!({ shelf: prev }, { shelf: { ...prev } });
    expect(shelf.items[0]!.expiresAt).toBe(before);
    cfg = { ...cfg, autoCleanMinutes: 7 };
    settingsCbs[0]!({ shelf: cfg }, { shelf: prev });
    expect(shelf.items[0]!.expiresAt).toBe(shelf.items[0]!.addedAt + 7 * 60_000);
  });
});
