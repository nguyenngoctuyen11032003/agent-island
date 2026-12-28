// Bộ gõ tiếng Việt (UniKey chế độ clipboard…) đặt từng mẩu đang gõ vào clipboard rồi dán, không trả nội dung cũ lại.
// Yêu cầu: các mẩu đó không vào lịch sử; bản copy ngắn thật từ ứng dụng thường KHÔNG bị mất. Dữ liệu trong test đều là GIẢ.
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_CLIP_SETTINGS, type ClipItem, type ClipSettings } from "../../src/core/m8-types";
import { createClipController } from "../../src/main/clip/controller";
import { createClipForegroundApp } from "../../src/main/clip/foreground-app";
import { createClipWatcher, type ClipboardLike } from "../../src/main/clip/watcher";
import { createClipboard } from "../../src/main/modules/clipboard";
import type { ModuleContext, ModuleHost } from "../../src/main/modules/host";
import { clock, fakeBox, fakeTimers, memFs, settings } from "./helpers";

type Answer = string | undefined;

/** `answers`: câu trả lời cho từng lần hỏi ứng dụng nguồn (hàm: nhận số thứ tự lần hỏi, từ 0). */
function setup(answer: (n: number) => Answer | Promise<Answer>) {
  const st = { text: "", busy: false };
  const clip: ClipboardLike = { readText: async () => { if (st.busy) throw new Error("busy"); return st.text; }, has: async () => false };
  const c = clock(), tm = fakeTimers(), m = memFs();
  const ctl = createClipController({ now: c.now, settings: () => settings(), fs: m.fs, file: "clip.bin", setTimer: tm.setTimer, clearTimer: tm.clearTimer });
  ctl.start();
  let asked = 0;
  const w = createClipWatcher({ clip, controller: ctl, foreground: { appName: async () => answer(asked++) }, baseMs: () => 1000, setTimer: tm.setTimer, clearTimer: tm.clearTimer, excludedApps: () => settings().excludedApps });
  const flush = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); };
  const step = async () => { tm.run(); await flush(); };
  const copy = async (text: string) => { st.text = text; await step(); };
  const begin = async () => { w.start(); await flush(); };
  return { st, ctl, w, tm, step, flush, copy, begin, asked: () => asked, texts: () => ctl.list().map((i) => i.text) };
}

describe("mẩu chữ do bộ gõ đặt vào clipboard", () => {
  it.each(["UniKeyNT.exe", "EVKey64.exe", "OpenKey.exe", "GoTiengViet.exe", "vknt.exe"])("%s: không lưu, không báo 'bỏ qua'; bản copy một ký tự từ Notepad vẫn giữ", async (ime) => {
    let app = "notepad.exe";
    const t = setup(() => app);
    await t.begin();
    await t.copy("x");
    app = ime;
    for (const s of ["á", "ô", "iể", "án"]) await t.copy(s);
    expect(t.texts()).toEqual(["x"]);
    expect(t.ctl.status(true).lastSkip).toBeUndefined();
  });
});

describe("chữ rất ngắn mà chưa hỏi ra ứng dụng nguồn: hỏi lại một lần", () => {
  it("lần đầu không ra, lần hai là UniKey → không lưu", async () => {
    const t = setup((n) => (n === 0 ? undefined : "UniKeyNT.exe"));
    await t.begin();
    await t.copy("iể");
    expect(t.asked()).toBe(2);
    expect(t.texts()).toEqual([]);
    expect(t.ctl.status(true).lastSkip).toBeUndefined();
  });
  it("lần đầu không ra, lần hai là ứng dụng thường → lưu kèm tên ứng dụng", async () => {
    const t = setup((n) => (n === 0 ? undefined : "notepad.exe"));
    await t.begin();
    await t.copy("42");
    expect(t.ctl.list()[0]).toMatchObject({ text: "42", app: "notepad.exe" });
  });
  it("lần hai là trình quản lý mật khẩu → danh sách loại trừ vẫn áp", async () => {
    const t = setup((n) => (n === 0 ? undefined : "KeePass.exe"));
    await t.begin();
    await t.copy("vài chữ");
    expect(t.texts()).toEqual([]);
    expect(t.ctl.status(true).lastSkip).toBe("excluded-app");
  });
  it("hỏi lại vẫn không ra → vẫn lưu (nguồn không rõ), và thôi hỏi lại cho tới khi có câu trả lời", async () => {
    let app: Answer;
    const t = setup(() => app);
    await t.begin();
    await t.copy("ab");
    expect(t.asked()).toBe(2);
    await t.copy("cd");
    expect(t.asked()).toBe(3); // không hỏi đôi nữa: máy chặn PowerShell không phải chờ gấp đôi mỗi lần
    expect(t.texts()).toEqual(["cd", "ab"]);
    app = "notepad.exe"; await t.copy("ef");
    app = undefined; await t.copy("gh");
    expect(t.asked()).toBe(6); // đã trả lời được một lần → lần không ra sau lại được hỏi lại
    expect(t.texts()).toEqual(["gh", "ef", "cd", "ab"]);
  });
  it("chữ dài không phải mẩu gõ → không hỏi lại", async () => {
    const t = setup(() => undefined);
    await t.begin();
    await t.copy("một đoạn chữ đủ dài để không phải mẩu đang gõ dở");
    expect(t.asked()).toBe(1);
    expect(t.texts()).toHaveLength(1);
  });
  it("clipboard đổi trong lúc hỏi lại → câu trả lời không thuộc bản cũ: giữ chữ cũ (không nguồn), không vứt bản copy ngắn", async () => {
    let release: (v: string) => void = () => {};
    const t = setup((n) => (n === 0 ? undefined : n === 1 ? new Promise<string>((r) => { release = r; }) : "notepad.exe"));
    await t.begin();
    await t.copy("42");
    t.st.text = "chữ mới"; release("UniKeyNT.exe"); await t.flush();
    expect(t.texts()).toEqual(["42"]);
    expect(t.ctl.list()[0]!.app).toBeUndefined();
    await t.step();
    expect(t.texts()).toEqual(["chữ mới", "42"]);
  });
  it("clipboard bận đúng lúc quanh lần hỏi lại → bản copy ngắn không bị mất", async () => {
    let release: (v: string | undefined) => void = () => {};
    const t = setup((n) => (n === 0 ? undefined : new Promise<string | undefined>((r) => { release = r; })));
    await t.begin();
    await t.copy("42");
    t.st.busy = true; release("notepad.exe"); await t.flush();
    expect(t.texts()).toEqual(["42"]);
  });
  it("tắt trong lúc đang hỏi lại → không lưu", async () => {
    let release: (v: string | undefined) => void = () => {};
    const t = setup((n) => (n === 0 ? undefined : new Promise<string | undefined>((r) => { release = r; })));
    await t.begin();
    await t.copy("42");
    t.w.stop(); release(undefined); await t.flush();
    expect(t.texts()).toEqual([]);
    expect(t.tm.pending()).toBe(0);
  });
  it("bộ hỏi KHÔNG BAO GIỜ trả lời → không hỏi lại, lưu không nguồn (cố ý: thà lưu mẩu gõ còn hơn mất bản copy thật)", async () => {
    const t = setup(() => new Promise<Answer>(() => {}));
    await t.begin();
    await t.copy("á");
    expect(t.texts()).toEqual([]); // còn đang chờ
    await t.step(); // hết hạn chờ
    expect(t.asked()).toBe(1);
    expect(t.texts()).toEqual(["á"]);
    expect(t.ctl.list()[0]!.app).toBeUndefined();
    expect(t.ctl.status(true).lastSkip).toBeUndefined();
    expect(t.tm.pending()).toBeGreaterThan(0); // bộ theo dõi vẫn chạy tiếp
  });
});

describe("module clipboard", () => {
  it("danh sách loại trừ trống vẫn chờ đủ lâu cho tiến trình hỏi tên khởi động nguội: mẩu của UniKey không lọt", async () => {
    vi.useFakeTimers();
    try {
      let text = "";
      const clip = { readText: async () => text, has: async () => false, writeText: () => {} };
      const s: ClipSettings = { ...DEFAULT_CLIP_SETTINGS, enabled: true, excludedApps: [] };
      const host = { guard: (_id: string, fn: () => Promise<void>) => () => { void fn(); } } as unknown as ModuleHost;
      const foreground = { appName: () => new Promise<string>((r) => { setTimeout(() => r("UniKeyNT.exe"), 1000); }) };
      const mod = createClipboard(host, { clip, foreground, fs: memFs().fs, file: "clip.bin", now: clock().now });
      let data: { items?: ClipItem[] } = {};
      await mod.start({ settings: () => ({ features: { clip: s } }), setData: (d: unknown) => { data = d as { items: ClipItem[] }; }, log: vi.fn() } as unknown as ModuleContext);
      await vi.advanceTimersByTimeAsync(10);
      text = "iể";
      await vi.advanceTimersByTimeAsync(6000);
      expect(mod.list()).toEqual([]);
      expect(data.items).toEqual([]);
      expect(mod.status().lastSkip).toBeUndefined();
      mod.stop();
    } finally { vi.useRealTimers(); }
  });
});

describe("bộ hỏi tên THẬT, PowerShell treo (không bao giờ trả lời)", () => {
  // Bộ hỏi thật tự hết hạn (nguội 6 s) và trả rỗng, đúng bằng hạn chờ của bộ theo dõi: vẫn phải tính là "không trả lời".
  it("không hỏi lại, và bản copy sau không phải chờ 6 s nữa", async () => {
    const dir = mkdtempSync(join(tmpdir(), "clipime-"));
    vi.useFakeTimers();
    try {
      let lookups = 0;
      const spawn = (() => {
        const stdin = new PassThrough(), stdout = new PassThrough(), stderr = new PassThrough();
        stdin.on("data", () => { lookups++; });
        return Object.assign(new EventEmitter(), { stdin, stdout, stderr, exitCode: null, kill: () => true });
      }) as never;
      const foreground = createClipForegroundApp({ dir, spawn, platform: "win32" });
      let text = "";
      const clip = { readText: async () => text, has: async () => false, writeText: () => {} };
      const s: ClipSettings = { ...DEFAULT_CLIP_SETTINGS, enabled: true, excludedApps: [] };
      const host = { guard: (_id: string, fn: () => Promise<void>) => () => { void fn(); } } as unknown as ModuleHost;
      const mod = createClipboard(host, { clip, foreground, fs: memFs().fs, file: "clip.bin", now: clock().now });
      await mod.start({ settings: () => ({ features: { clip: s } }), setData: () => {}, log: vi.fn() } as unknown as ModuleContext);
      await vi.advanceTimersByTimeAsync(10);
      text = "ab";
      await vi.advanceTimersByTimeAsync(1500 + 6000); // một nhịp thăm dò + một lần chờ
      expect(mod.list().map((i) => i.text)).toEqual(["ab"]);
      expect(lookups).toBe(1);
      text = "cd";
      await vi.advanceTimersByTimeAsync(1500 + 500); // một nhịp thăm dò + hạn chờ ngắn
      expect(mod.list().map((i) => i.text)).toEqual(["cd", "ab"]);
      expect(lookups).toBe(2);
      mod.stop();
      foreground.stop();
    } finally {
      vi.useRealTimers();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("lịch sử đã lưu từ trước", () => {
  it("nạp lại thì bỏ mẩu của bộ gõ chưa ghim (cả trong tệp); mục đã ghim và của ứng dụng khác còn nguyên", () => {
    const box = fakeBox(), m = memFs(), c = clock(), tm = fakeTimers();
    const item = (id: number, text: string, app: string, pinned = false) => ({ id, text, ts: c.now() - id, pinned, app });
    const saved = [item(1, "á", "UniKeyNT.exe"), item(2, "ô", "UniKeyNT.exe", true), item(3, "x", "notepad.exe"), item(4, "iể", "EVKey64.exe")];
    m.files.set("clip.bin", box.encrypt(JSON.stringify({ v: 1, items: saved })));
    const ctl = createClipController({ now: c.now, settings: () => settings({ persist: true }), box, fs: m.fs, file: "clip.bin", setTimer: tm.setTimer, clearTimer: tm.clearTimer });
    ctl.start();
    expect(ctl.list().map((i) => i.text)).toEqual(["ô", "x"]);
    tm.run();
    const disk = JSON.parse(box.decrypt(m.files.get("clip.bin")!)) as { items: ClipItem[] };
    expect(disk.items.map((i) => i.text)).toEqual(["ô", "x"]);
  });
});
