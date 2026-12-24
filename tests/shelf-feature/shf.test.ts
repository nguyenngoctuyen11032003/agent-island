import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_SHELF_SETTINGS, SHF_CHANNELS, type ShelfSettings, type ShelfStats } from "../../src/core/m8-types";
import type { ShelfView } from "../../src/core/shelf-core";
import type { FeatureContext } from "../../src/main/ipc-registry";
import { Shelf } from "../../src/main/shelf";
import { pathsInText, registerShf } from "../../src/main/shelf/feature";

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

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
type Pasted = { ok: boolean; added: ShelfView[]; skipped: { name: string; reason: string }[] };

describe("dán vào kệ (shf:paste)", () => {
  it("chữ → tệp .txt là bản sao của chính kệ; ảnh → đúng đuôi theo nội dung", async () => {
    const t = await call<Pasted>("shf:paste", { text: "xin chào\nthế giới" });
    expect(t.added[0]).toMatchObject({ mode: "copy", dir: false, source: t.added[0]!.path });
    expect(t.added[0]!.name.endsWith(".txt")).toBe(true);
    expect(readFileSync(t.added[0]!.path, "utf8")).toBe("xin chào\nthế giới");
    const i = await call<Pasted>("shf:paste", { image: PNG });
    expect(i.added[0]!.name.endsWith(".png")).toBe(true);
    expect([...readFileSync(i.added[0]!.path)]).toEqual([...PNG]);
    expect(await call("shf:setMode", i.added[0]!.id, "path")).toEqual({ ok: false, reason: "source-missing" });
    expect(sent.filter((s) => s.ch === "shf:changed")).toHaveLength(2);
    const again = new Shelf(join(dir, "shelf.json"), () => "127.0.0.1", { settings: () => cfg });
    expect(again.list().map((e) => e.path).sort()).toEqual([t.added[0]!.path, i.added[0]!.path].sort());
    again.stop();
    expect(await call("shf:remove", i.added[0]!.id)).toBe(true);
    expect(existsSync(i.added[0]!.path)).toBe(false);
  });
  it("chữ chỉ gồm đường dẫn có thật (kể cả trong dấu nháy) → thêm chính các tệp đó", async () => {
    const a = file("a b.txt", "A"), b = file("b.txt", "B");
    const r = await call<Pasted>("shf:paste", { text: `"${a}"\r\n${b}\r\n` }, { mode: "path" });
    expect(r.added.map((e) => e.path).sort()).toEqual([a, b].sort());
    const mixed = await call<Pasted>("shf:paste", { text: `xem tệp\n${a}` });
    expect(mixed.added[0]!.name.endsWith(".txt")).toBe(true);
  });
  it("đường dẫn mạng trong đoạn chữ dán: không hỏi tới máy kia, giữ nguyên là chữ", () => {
    const asked: string[] = [];
    expect(pathsInText("\\\\server\\share\\x.txt", (p) => { asked.push(p); return true; })).toBeNull();
    expect(asked).toEqual([]);
  });
  it("không nhận: rỗng, byte không phải ảnh, quá giới hạn, shelf tắt", async () => {
    for (const bad of [undefined, "x", {}, { text: "   " }, { text: 5 }, { image: Uint8Array.from([1, 2, 3]) }, { image: "abc" }]) {
      expect(await call<Pasted>("shf:paste", bad)).toMatchObject({ added: [], skipped: [{ reason: "invalid" }] });
    }
    cfg = { ...cfg, maxCopyMB: 1 };
    expect(await call<Pasted>("shf:paste", { text: "a".repeat(MB + 1) })).toMatchObject({ added: [], skipped: [{ reason: "too-large" }] });
    cfg = { ...cfg, enabled: false };
    expect(await call<Pasted>("shf:paste", { text: "a" })).toMatchObject({ added: [], skipped: [{ reason: "disabled" }] });
    expect(await call("shf:list")).toEqual([]);
  });
  it("pasteNow gọi lệnh dán của đúng cửa sổ gọi tới", async () => {
    let n = 0;
    expect(await handlers.get("shf:pasteNow")!({ sender: { paste: () => { n++; } } })).toBe(true);
    expect(n).toBe(1);
    expect(await handlers.get("shf:pasteNow")!({})).toBe(false);
  });
});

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
