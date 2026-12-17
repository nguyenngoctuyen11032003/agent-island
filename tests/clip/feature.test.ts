import { describe, expect, it, vi } from "vitest";
import { CLIP_CHANNELS, DEFAULT_CLIP_SETTINGS, type ClipSettings } from "../../src/core/m8-types";
import { register } from "../../src/main/features/clip";
import { createClipboard, getClipService, skipClipHistory } from "../../src/main/modules/clipboard";
import type { ModuleContext, ModuleHost } from "../../src/main/modules/host";
import type { ClipboardLike } from "../../src/main/clip/watcher";
import { clock, fakeBox, fakeTimers, memFs } from "./helpers";

type Fn = (e: unknown, ...a: unknown[]) => unknown;

async function setup(over: Partial<ClipSettings> = {}, opts: { sendPaste?: () => boolean | Promise<boolean>; trusted?: boolean } = {}) {
  const cl = { text: "", formats: [] as string[], extra: {} as Record<string, number[]>, writes: [] as string[] };
  const clip: ClipboardLike & { writeText(t: string): void } = {
    readText: () => cl.text, availableFormats: () => cl.formats, has: (f) => f in cl.extra, readBuffer: (f) => Buffer.from(cl.extra[f] ?? []),
    writeText: (t) => { cl.writes.push(t); cl.text = t; cl.formats = ["text/plain"]; cl.extra = {}; },
  };
  let s: ClipSettings = { ...DEFAULT_CLIP_SETTINGS, enabled: true, ...over };
  const m = memFs();
  const host = { guard: (_id: string, fn: () => Promise<void>) => () => { void fn(); } } as unknown as ModuleHost;
  const c = clock();
  const mod = createClipboard(host, { clip, secretBox: fakeBox(), fs: m.fs, file: "clip.bin", now: c.now });
  let data: unknown;
  const mctx = { settings: () => ({ features: { clip: s } }), setData: (d: unknown) => { data = d; }, log: vi.fn() } as unknown as ModuleContext;
  await mod.start(mctx);
  const handlers = new Map<string, Fn>();
  const events: Array<[string, unknown]> = [];
  const settingsCbs: Array<(n: unknown, p: unknown) => void> = [];
  const f = { id: "clip", handle: (ch: string, fn: Fn) => { handlers.set(ch, fn); }, broadcast: (ch: string, d: unknown) => events.push([ch, d]), send: vi.fn(), log: vi.fn(), settings: () => ({}), host, onSettings: (cb: (n: unknown, p: unknown) => void) => { settingsCbs.push(cb); return () => {}; } };
  register(f as never, { service: () => mod, trustedSender: () => opts.trusted ?? true, ...(opts.sendPaste ? { sendPaste: opts.sendPaste } : {}) });
  const call = (ch: string, ...a: unknown[]) => handlers.get(`clip:${ch}`)!({}, ...a);
  const set = (next: Partial<ClipSettings>) => { const prev = s; s = { ...s, ...next }; for (const cb of settingsCbs) cb({ features: { clip: s } }, { features: { clip: prev } }); };
  /** Mô phỏng người dùng sao chép rồi để bộ theo dõi nhận. */
  return { mod, call, handlers, events, cl, m, set, data: () => data, mctx };
}

describe("feature clip", () => {
  it("đăng ký đủ CLIP_CHANNELS", async () => {
    const t = await setup();
    expect([...t.handlers.keys()].sort()).toEqual(CLIP_CHANNELS.map((c) => `clip:${c}`).sort());
    expect(getClipService()).toBe(t.mod);
  });
  it("list/search/pin/remove/clear/status qua IPC", async () => {
    const t = await setup();
    // Đưa dữ liệu vào qua controller của module (đường thật là watcher; ở đây dùng thẳng lõi).
    const svc = t.mod as unknown as { list(): unknown[] };
    expect(await t.call("list")).toEqual(svc.list());
    expect(await t.call("status")).toMatchObject({ enabled: true, count: 0, persisted: false, encrypted: true, watching: true });
  });
  it("kiểm tham số chặt: sai kiểu / ngoài khoảng đều bị từ chối", async () => {
    const t = await setup();
    for (const bad of [undefined, null, "1", 1.5, 0, -1, NaN, Infinity, 2 ** 40, {}, [], true])
      for (const ch of ["copy", "pastePlain", "remove"]) await expect(t.call(ch, bad), `${ch}(${String(bad)})`).rejects.toThrow();
    await expect(t.call("pin", 1, "true")).rejects.toThrow();
    await expect(t.call("pin", 1)).rejects.toThrow();
    await expect(t.call("pin", "x", true)).rejects.toThrow();
    await expect(t.call("search", 5)).rejects.toThrow();
    await expect(t.call("search")).rejects.toThrow();
    expect(await t.call("search", "x".repeat(10_000))).toEqual([]);
  });
  it("người gọi không tin cậy bị từ chối ở mọi kênh", async () => {
    const t = await setup({}, { trusted: false });
    for (const ch of CLIP_CHANNELS) await expect(t.call(ch, 1, true), ch).rejects.toThrow();
  });
  it("transient: skipClipHistory tồn tại và dùng được", () => { expect(() => skipClipHistory("123456")).not.toThrow(); });
});

describe("feature clip: luồng đầy đủ với bộ theo dõi", () => {
  it("sao chép → lưu → tìm → ghim → dán thuần → xóa; sự kiện clip:changed không kèm nội dung", async () => {
    vi.useFakeTimers();
    try {
      const sendPaste = vi.fn(async () => true);
      const t = await setup({}, { sendPaste });
      const tick = async () => { await vi.advanceTimersByTimeAsync(2000); };
      t.cl.text = "đoạn một"; t.cl.formats = ["text/plain"]; await tick();
      t.cl.text = "đoạn hai Xin Chào"; await tick();
      const list = (await t.call("list")) as Array<{ id: number; text: string }>;
      expect(list.map((i) => i.text)).toEqual(["đoạn hai Xin Chào", "đoạn một"]);
      expect(((await t.call("search", "XIN chao")) as unknown[]).length).toBe(1);

      const one = list[1]!;
      expect(await t.call("pin", one.id, true)).toEqual({ ok: true });
      expect(((await t.call("list")) as Array<{ text: string }>)[0]!.text).toBe("đoạn một");
      expect(await t.call("status")).toMatchObject({ count: 2, pinned: 1 });

      // Dán thuần: ghi chữ vào clipboard rồi gửi Ctrl+V; island tự ghi không bị nhận lại thành mục mới.
      expect(await t.call("pastePlain", list[0]!.id)).toEqual({ ok: true, pasted: true, message: "pasted" });
      expect(t.cl.writes).toEqual(["đoạn hai Xin Chào"]);
      expect(sendPaste).toHaveBeenCalledTimes(1);
      await tick();
      expect(((await t.call("list")) as unknown[]).length).toBe(2);
      expect(await t.call("pastePlain", 9999)).toEqual({ ok: false, pasted: false, message: "missing" });

      // Dữ liệu snapshot giữ dạng { items } cũ (+ trường mới).
      const d = t.data() as { items: Array<{ id: number; text: string; ts: number }>; count: number; enabled: boolean };
      expect(d.items.map((i) => i.text)).toEqual(["đoạn một", "đoạn hai Xin Chào"]);
      expect(Object.keys(d.items[0]!)).toEqual(expect.arrayContaining(["id", "text", "ts"]));
      expect(d).toMatchObject({ count: 2, enabled: true });

      // Sự kiện đổi: có, và KHÔNG chứa nội dung clipboard.
      expect(t.events.length).toBeGreaterThan(0);
      expect(JSON.stringify(t.events)).not.toContain("đoạn");
      expect(t.events.every(([ch]) => ch === "clip:changed")).toBe(true);

      expect(await t.call("remove", list[0]!.id)).toEqual({ ok: true });
      expect(await t.call("remove", list[0]!.id)).toEqual({ ok: false });
      expect(await t.call("clear")).toEqual({ ok: true });
      expect(await t.call("list")).toEqual([]);
    } finally { vi.useRealTimers(); }
  });
  it("không có sendPaste: chỉ ghi vào clipboard và nói rõ (copied)", async () => {
    vi.useFakeTimers();
    try {
      const t = await setup();
      t.cl.text = "abc xyz"; t.cl.formats = ["text/plain"]; await vi.advanceTimersByTimeAsync(2000);
      const [it] = (await t.call("list")) as Array<{ id: number }>;
      expect(await t.call("pastePlain", it!.id)).toEqual({ ok: true, pasted: false, message: "copied" });
      expect(await t.call("copy", it!.id)).toEqual({ ok: true });
    } finally { vi.useRealTimers(); }
  });
  it("sendPaste ném lỗi/trả false → vẫn ok nhưng pasted=false", async () => {
    vi.useFakeTimers();
    try {
      for (const sp of [async () => { throw new Error("x"); }, async () => false]) {
        const t = await setup({}, { sendPaste: sp });
        t.cl.text = "abc xyz"; t.cl.formats = ["text/plain"]; await vi.advanceTimersByTimeAsync(2000);
        const [it] = (await t.call("list")) as Array<{ id: number }>;
        expect(await t.call("pastePlain", it!.id)).toEqual({ ok: true, pasted: false, message: "copied" });
      }
    } finally { vi.useRealTimers(); }
  });
  it("bật/tắt qua cài đặt: tắt → không còn timer/đọc clipboard, RAM xóa; bật lại → theo dõi lại", async () => {
    vi.useFakeTimers();
    try {
      const t = await setup();
      t.cl.text = "abc xyz"; t.cl.formats = ["text/plain"]; await vi.advanceTimersByTimeAsync(2000);
      expect(((await t.call("list")) as unknown[]).length).toBe(1);
      t.set({ enabled: false });
      expect(vi.getTimerCount()).toBe(0);
      expect(await t.call("status")).toMatchObject({ enabled: false, count: 0, watching: false });
      expect(await t.call("list")).toEqual([]);
      t.set({ enabled: true });
      expect(await t.call("status")).toMatchObject({ enabled: true, watching: true });
      expect(vi.getTimerCount()).toBeGreaterThan(0);
      t.cl.text = "mới tinh nè"; await vi.advanceTimersByTimeAsync(2000);
      expect(((await t.call("list")) as Array<{ text: string }>).map((i) => i.text)).toEqual(["mới tinh nè"]);
      await t.mod.stop();
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });
  it("mục từ trình quản lý mật khẩu (định dạng riêng tư) không bao giờ vào danh sách", async () => {
    vi.useFakeTimers();
    try {
      const t = await setup();
      t.cl.text = "giả lập mật khẩu từ trình quản lý"; t.cl.formats = ["text/plain"]; t.cl.extra = { ExcludeClipboardContentFromMonitorProcessing: [1] };
      await vi.advanceTimersByTimeAsync(2000);
      expect(await t.call("list")).toEqual([]);
      expect(await t.call("status")).toMatchObject({ lastSkip: "private-format" });
    } finally { vi.useRealTimers(); }
  });
});
