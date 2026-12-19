import { mkdtempSync, readFileSync, readdirSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_NOTES_SETTINGS, type NotesSettings } from "../../src/core/m8-types";
import { parseNote } from "../../src/core/note-format";
import { createNoteService, FOREGROUND_WAIT_MS, MEETING_MAX_MS, QUICK_APP_TTL_MS, VOICE_GRACE_MS, VOICE_MAX_MS, VOICE_WAV_MAX_BYTES, type NoteServiceDeps } from "../../src/main/notes/service";
import { createNoteStore } from "../../src/main/notes/store";

/** Đồng hồ giả: timer chạy khi `advance`. `pending()` = số timer còn sống (để kiểm "không timer khi rảnh"). */
function fakeClock() {
  let now = new Date(2026, 11, 17, 10, 0, 0).getTime();
  let id = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  return {
    now: () => now,
    setTimer: (fn: () => void, ms: number) => { const h = ++id; timers.set(h, { at: now + ms, fn }); return h; },
    clearTimer: (h: unknown) => { timers.delete(h as number); },
    pending: () => timers.size,
    async advance(ms: number) {
      const end = now + ms;
      for (;;) {
        const next = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        timers.delete(next[0]);
        now = next[1].at;
        next[1].fn();
        await Promise.resolve();
      }
      now = end;
      await Promise.resolve();
    },
  };
}

const E = { sender: { id: 1 } };
const BAD = { sender: { id: 99 } };
let root: string, notes: string;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), "ai-notesvc-")); notes = join(root, "notes"); });
afterEach(() => { rmSync(root, { recursive: true, force: true }); });

function setup(over: Partial<NoteServiceDeps> = {}, settings: Partial<NotesSettings> = {}) {
  const clk = fakeClock();
  const cfg: NotesSettings = { ...DEFAULT_NOTES_SETTINGS, voice: true, ...settings };
  const events: Array<{ ch: string; data: unknown }> = [];
  const store = createNoteStore({ dir: () => notes, exportDir: () => join(root, "out"), defaultDir: () => join(root, "def"), now: () => new Date(clk.now()), trashItem: async () => {} });
  const svc = createNoteService({
    store, settings: () => cfg, now: clk.now, setTimer: clk.setTimer, clearTimer: clk.clearTimer,
    broadcast: (ch, data) => events.push({ ch, data }), log: () => {}, trustedSender: (e) => (e as typeof E).sender?.id === 1, platform: "win32", ...over,
  });
  const rec = () => events.filter((e) => e.ch === "note:recording").map((e) => (e.data as { on: boolean }).on);
  return { svc, cfg, clk, events, store, rec, h: svc.handlers };
}
const nfiles = () => (existsSync(notes) ? readdirSync(notes).length : 0);
const wav = (n = 1000) => new Uint8Array(n).fill(1).buffer;

describe("kênh cơ bản: kiểm tham số và người gọi", () => {
  it("người gọi lạ bị từ chối ở mọi kênh", async () => {
    const { h } = setup();
    for (const name of Object.keys(h) as Array<keyof typeof h>) {
      const r = (await h[name](BAD, {})) as { ok: boolean; code?: string };
      expect(r, name).toMatchObject({ ok: false, code: "untrusted" });
    }
  });
  it("save: sai kiểu bị chặn, không tạo file", async () => {
    const { h } = setup();
    for (const bad of [undefined, null, 5, "chuỗi", {}, { text: 5 }, { text: "x", tags: "a" }, { text: "x", tags: [1] }, { text: "x", tags: Array(21).fill("a") }, { text: "x", tags: ["a".repeat(61)] }]) {
      expect(await h.save(E, bad), JSON.stringify(bad)).toMatchObject({ ok: false, code: "bad-args" });
    }
    expect(nfiles()).toBe(0);
  });
  it("save → list → get → remove (thùng rác) → export", async () => {
    const { h, rec, events } = setup();
    const s = (await h.save(E, { text: "Họp nhóm #work", tags: ["a"] })) as { ok: boolean; note: { id: string; tags: string[] } };
    expect(s.ok).toBe(true);
    expect(s.note.tags).toEqual(["a", "work"]);
    expect(events.some((e) => e.ch === "note:changed")).toBe(true);
    const l = (await h.list(E, { query: "hop" })) as { ok: boolean; notes: unknown[]; recording: { on: boolean } };
    expect(l.notes).toHaveLength(1);
    expect(l.recording).toEqual({ on: false, startedAt: 0 });
    expect(await h.get(E, s.note.id)).toMatchObject({ ok: true, body: "Họp nhóm #work\n" });
    expect(await h.export(E, s.note.id, { tags: false })).toMatchObject({ ok: true });
    expect(await h.remove(E, s.note.id)).toEqual({ ok: true, trashed: true });
    expect(rec()).toEqual([]);
  });
  it("list: câu tìm/limit sai kiểu", async () => {
    const { h } = setup();
    expect(await h.list(E, { query: 5 })).toMatchObject({ ok: false, code: "bad-args" });
    expect(await h.list(E, { limit: "x" })).toMatchObject({ ok: false, code: "bad-args" });
    expect(await h.list(E)).toMatchObject({ ok: true });
  });
  it("tắt tính năng: save/quick/voice bị từ chối", async () => {
    const { h } = setup({}, { enabled: false });
    expect(await h.save(E, { text: "x" })).toMatchObject({ ok: false, code: "disabled" });
    expect(await h.quick(E)).toMatchObject({ ok: false, code: "disabled" });
    expect(await h.voiceStart(E)).toMatchObject({ ok: false, code: "disabled" });
  });
  it("open: mở file đã kiểm / hiện trong thư mục / mở thư mục; id sai bị chặn", async () => {
    const opened: string[] = [], shown: string[] = [];
    const { h } = setup({ openPath: async (p) => { opened.push(p); return ""; }, showInFolder: (p) => { shown.push(p); } });
    const s = (await h.save(E, { text: "x" })) as { note: { id: string } };
    expect(await h.open(E, { id: s.note.id })).toEqual({ ok: true });
    expect(await h.open(E, { id: s.note.id, reveal: true })).toEqual({ ok: true });
    expect(await h.open(E, { dir: true })).toEqual({ ok: true });
    expect(opened).toEqual([join(notes, s.note.id), notes]);
    expect(shown).toEqual([join(notes, s.note.id)]);
    expect(await h.open(E, { id: "../x.md" })).toMatchObject({ ok: false, code: "bad-id" });
    expect(opened).toHaveLength(2);
  });
  it("open: shell báo lỗi → ok false", async () => {
    const { h } = setup({ openPath: async () => "Không có ứng dụng" });
    const s = (await h.save(E, { text: "x" })) as { note: { id: string } };
    expect(await h.open(E, { id: s.note.id })).toMatchObject({ ok: false, code: "io" });
  });
});

describe("ghi nhanh + thẻ theo ứng dụng", () => {
  it("lấy ứng dụng TRƯỚC khi mở ô nhập; mở ô không chờ tên; lưu có thẻ + app, chỉ một lần", async () => {
    const order: string[] = [];
    let resolveName!: (v: string | null) => void;
    const { h, svc } = setup({
      foregroundWindow: async () => { order.push("fg"); return 4242; },
      appName: (hwnd) => { order.push(`name:${hwnd}`); return new Promise((r) => (resolveName = r)); },
      openQuickCapture: () => { order.push("open"); },
    });
    expect(await h.quick(E)).toEqual({ ok: true, opened: true });
    expect(order).toEqual(["fg", "name:4242", "open"]);
    const saving = svc.saveQuick("Ý tưởng mới\nchi tiết");
    resolveName("Code.exe");
    const r = (await saving) as { ok: true; note: { app?: string; tags: string[]; file: string } };
    expect(r.ok).toBe(true);
    expect(r.note.app).toBe("Code");
    expect(r.note.tags).toEqual(["code"]);
    expect(parseNote(readFileSync(join(notes, r.note.file), "utf8")).fields.app).toBe("Code");
    // lần lưu thứ hai không dùng lại ứng dụng cũ
    const r2 = (await svc.saveQuick("lần hai")) as { ok: true; note: { app?: string; tags: string[] } };
    expect(r2.note.app).toBeUndefined();
    expect(r2.note.tags).toEqual([]);
  });
  it("tắt autoTagApp: không hề hỏi cửa sổ đang dùng", async () => {
    let asked = 0;
    const { h, svc } = setup({ foregroundWindow: async () => { asked++; return 1; }, appName: async () => { asked++; return "Code"; }, openQuickCapture: () => {} }, { autoTagApp: false });
    await h.quick(E);
    const r = (await svc.saveQuick("x")) as { note: { app?: string } };
    expect(asked).toBe(0);
    expect(r.note.app).toBeUndefined();
  });
  it("foreground chậm: vẫn mở ô nhập sau FOREGROUND_WAIT_MS, lưu không thẻ", async () => {
    const { h, svc, clk } = setup({ foregroundWindow: () => new Promise(() => {}), appName: async () => "X", openQuickCapture: () => { opened++; } });
    let opened = 0;
    const p = h.quick(E);
    await clk.advance(FOREGROUND_WAIT_MS + 1);
    expect(await p).toEqual({ ok: true, opened: true });
    expect(opened).toBe(1);
    expect(((await svc.saveQuick("x")) as { note: { app?: string } }).note.app).toBeUndefined();
  });
  it("lỗi đọc tên → lưu bình thường không thẻ", async () => {
    const { h, svc } = setup({ foregroundWindow: async () => 7, appName: async () => { throw new Error("ps lỗi"); }, openQuickCapture: () => {} });
    await h.quick(E);
    const r = (await svc.saveQuick("x")) as { ok: boolean; note: { app?: string } };
    expect(r.ok).toBe(true);
    expect(r.note.app).toBeUndefined();
  });
  it("tên ứng dụng lấy lâu quá QUICK_APP_TTL_MS thì bỏ", async () => {
    const { h, svc, clk } = setup({ foregroundWindow: async () => 7, appName: async () => "Code", openQuickCapture: () => {} });
    await h.quick(E);
    await clk.advance(QUICK_APP_TTL_MS + 1);
    expect(((await svc.saveQuick("x")) as { note: { app?: string } }).note.app).toBeUndefined();
  });
  it("chỉ truyền HWND cho bộ đọc tên (không có đường nào đọc tiêu đề cửa sổ)", async () => {
    const args: unknown[][] = [];
    const { h } = setup({ foregroundWindow: async () => 5, appName: async (...a) => { args.push(a); return "A"; }, openQuickCapture: () => {} });
    await h.quick(E);
    expect(args).toEqual([[5]]);
  });
  it("chưa nối openQuickCapture → unavailable; mở lỗi → báo lỗi", async () => {
    expect(await setup().h.quick(E)).toMatchObject({ ok: false, code: "unavailable" });
    expect(await setup({ openQuickCapture: () => { throw new Error("không mở được"); } }).h.quick(E)).toMatchObject({ ok: false, code: "io" });
  });
  it("save với quick:true đi cùng đường saveQuick (có thẻ ứng dụng)", async () => {
    const { h } = setup({ foregroundWindow: async () => 7, appName: async () => "Chrome.exe", openQuickCapture: () => {} });
    await h.quick(E);
    const r = (await h.save(E, { text: "từ ô nhập", quick: true })) as { note: { app?: string } };
    expect(r.note.app).toBe("Chrome");
  });
  it("saveQuick không cần tên, nội dung trống bị từ chối", async () => {
    const { svc } = setup();
    expect(await svc.saveQuick("   ")).toMatchObject({ ok: false, code: "empty" });
    expect(await svc.saveQuick("một dòng")).toMatchObject({ ok: true });
  });
});

describe("ghi âm giọng nói → ghi chú", () => {
  const T = (text: string) => ({ transcribe: async () => ({ text }) });
  it("không ghi khi cài đặt tắt hoặc chưa có whisper; chưa bấm thì không có phiên", async () => {
    const off = setup(T("x"), { voice: false });
    expect(await off.h.voiceStart(E)).toMatchObject({ ok: false, code: "voice-off" });
    expect(off.rec()).toEqual([]);
    expect(await setup({}).h.voiceStart(E)).toMatchObject({ ok: false, code: "unavailable" });
    expect(await setup(T("x")).h.voiceStart(BAD)).toMatchObject({ ok: false, code: "untrusted" });
    expect(setup(T("x")).svc.recording()).toEqual({ on: false, startedAt: 0 });
  });
  it("bắt đầu → báo on; dừng có WAV → nhận dạng → lưu ghi chú voice:true → báo off", async () => {
    let got: Buffer | null = null;
    const { h, rec, svc, clk } = setup({ transcribe: async (b) => { got = b; return { text: "  nhắc tôi họp lúc chín giờ  " }; } });
    const st = (await h.voiceStart(E)) as { ok: true; id: string; startedAt: number; maxMs: number };
    expect(st).toMatchObject({ ok: true, maxMs: VOICE_MAX_MS });
    expect(rec()).toEqual([true]);
    expect(svc.recording()).toEqual({ on: true, startedAt: st.startedAt });
    const r = (await h.voiceStop(E, { id: st.id, wav: wav(2000) })) as { ok: true; saved: boolean; note: { file: string; voice: boolean; title: string } };
    expect(r).toMatchObject({ ok: true, saved: true });
    expect(r.note.voice).toBe(true);
    expect(r.note.title).toBe("nhắc tôi họp lúc chín giờ");
    expect(got!.length).toBe(2000);
    expect(rec()).toEqual([true, false]);
    expect(parseNote(readFileSync(join(notes, r.note.file), "utf8")).fields.voice).toBe(true);
    expect(clk.pending()).toBe(0); // không còn timer nào chạy ngầm
  });
  it("bấm bắt đầu lần hai khi đang ghi: không tạo phiên mới", async () => {
    const { h, rec } = setup(T("x"));
    const a = (await h.voiceStart(E)) as { id: string };
    const b = (await h.voiceStart(E)) as { id: string; already?: boolean };
    expect(b.id).toBe(a.id);
    expect(b.already).toBe(true);
    expect(rec()).toEqual([true]);
  });
  it("gọi dừng lần hai / dừng khi chưa ghi: không lỗi, không lưu thêm", async () => {
    let calls = 0;
    const { h } = setup({ transcribe: async () => { calls++; return { text: "một" }; } });
    expect(await h.voiceStop(E)).toEqual({ ok: true, idle: true });
    const st = (await h.voiceStart(E)) as { id: string };
    expect(await h.voiceStop(E, { id: st.id, wav: wav() })).toMatchObject({ ok: true, saved: true });
    expect(await h.voiceStop(E, { id: st.id, wav: wav() })).toEqual({ ok: true, idle: true });
    expect(await h.voiceStop(E, undefined)).toEqual({ ok: true, idle: true });
    expect(calls).toBe(1);
    expect(nfiles()).toBe(1);
  });
  it("hai lệnh dừng đồng thời: chỉ một lần nhận dạng", async () => {
    let calls = 0;
    const { h } = setup({ transcribe: async () => { calls++; await Promise.resolve(); return { text: "x" }; } });
    await h.voiceStart(E);
    const [a, b] = await Promise.all([h.voiceStop(E, { wav: wav() }), h.voiceStop(E, { wav: wav() })]);
    expect([a, b].filter((r) => (r as { saved?: boolean }).saved).length).toBe(1);
    expect(calls).toBe(1);
  });
  it("dừng không kèm WAV (hủy): tắt chấm đỏ, không nhận dạng, không lưu", async () => {
    let calls = 0;
    const { h, rec } = setup({ transcribe: async () => { calls++; return { text: "x" }; } });
    await h.voiceStart(E);
    expect(await h.voiceStop(E, {})).toEqual({ ok: true, saved: false, cancelled: true });
    expect(rec()).toEqual([true, false]);
    expect(calls + nfiles()).toBe(0);
  });
  it("id không khớp phiên hiện tại: bỏ qua", async () => {
    const { h, svc } = setup(T("x"));
    await h.voiceStart(E);
    expect(await h.voiceStop(E, { id: "khac", wav: wav() })).toEqual({ ok: true, idle: true });
    expect(svc.recording().on).toBe(true);
  });
  it("kết quả rỗng → không lưu; nhận dạng lỗi → ok:false; âm thanh sai/quá lớn → bad-audio", async () => {
    const e1 = setup(T("   "));
    await e1.h.voiceStart(E);
    expect(await e1.h.voiceStop(E, { wav: wav() })).toEqual({ ok: true, saved: false, empty: true });
    expect(nfiles()).toBe(0);
    const e2 = setup({ transcribe: async () => { throw new Error("Chưa cài giọng nói"); } });
    await e2.h.voiceStart(E);
    expect(await e2.h.voiceStop(E, { wav: wav() })).toMatchObject({ ok: false, code: "voice", message: "Chưa cài giọng nói" });
    for (const bad of ["chuỗi", 5, {}, new ArrayBuffer(0), new Uint8Array(VOICE_WAV_MAX_BYTES + 1)]) {
      const e3 = setup(T("x"));
      await e3.h.voiceStart(E);
      expect(await e3.h.voiceStop(E, { wav: bad }), String(bad)).toMatchObject({ ok: false, code: "bad-audio" });
      expect(e3.svc.recording().on).toBe(false); // phiên đã đóng dù dữ liệu hỏng: chấm đỏ không kẹt
    }
  });
  it("nhận Uint8Array (đi qua IPC) như ArrayBuffer", async () => {
    const { h } = setup(T("chữ"));
    await h.voiceStart(E);
    expect(await h.voiceStop(E, { wav: new Uint8Array(500) })).toMatchObject({ ok: true, saved: true });
  });
  it("hết giờ tối đa: tắt chấm đỏ đúng hạn; bản thu muộn trong thời gian ân hạn vẫn được lưu; sau đó thì không", async () => {
    const a = setup(T("muộn"));
    const st = (await a.h.voiceStart(E)) as { id: string };
    await a.clk.advance(VOICE_MAX_MS - 1);
    expect(a.rec()).toEqual([true]);
    await a.clk.advance(2);
    expect(a.rec()).toEqual([true, false]);
    expect(a.svc.recording().on).toBe(false);
    expect(await a.h.voiceStop(E, { id: st.id, wav: wav() })).toMatchObject({ ok: true, saved: true });
    expect(a.clk.pending()).toBe(0);

    const b = setup(T("quá muộn"));
    const s2 = (await b.h.voiceStart(E)) as { id: string };
    await b.clk.advance(VOICE_MAX_MS + VOICE_GRACE_MS + 1);
    expect(b.clk.pending()).toBe(0);
    expect(await b.h.voiceStop(E, { id: s2.id, wav: wav() })).toEqual({ ok: true, idle: true });
    expect(nfiles()).toBe(1);
  });
  it("hủy phiên (cửa sổ thu bị đóng) hoặc tắt app: tắt chấm đỏ, không còn timer, dừng sau đó không lỗi", async () => {
    const a = setup(T("x"));
    await a.h.voiceStart(E);
    a.svc.cancelVoice();
    a.svc.cancelVoice();
    expect(a.rec()).toEqual([true, false]);
    expect(a.clk.pending()).toBe(0);
    expect(await a.h.voiceStop(E, { wav: wav() })).toEqual({ ok: true, idle: true });

    const b = setup(T("x"));
    await b.h.voiceStart(E);
    b.svc.dispose();
    b.svc.dispose();
    expect(b.rec()).toEqual([true, false]);
    expect(b.clk.pending()).toBe(0);
    expect(await b.h.voiceStop(E, { wav: wav() })).toEqual({ ok: true, idle: true });
    expect(await b.h.voiceStart(E)).toMatchObject({ ok: false, code: "disposed" });
  });
  it("list trả trạng thái đang ghi cho cửa sổ mở giữa chừng", async () => {
    const { h } = setup(T("x"));
    const st = (await h.voiceStart(E)) as { startedAt: number };
    expect(((await h.list(E, {})) as { recording: unknown }).recording).toEqual({ on: true, startedAt: st.startedAt });
  });
});

describe("phím tắt ghi nhanh", () => {
  function fakeKeys() {
    const reg = new Map<string, () => void>();
    return {
      reg,
      calls: { register: 0, unregister: 0 },
      hotkey: {
        register: (a: string, cb: () => void) => { if (reg.has(a)) return false; reg.set(a, cb); keys.calls.register++; return true; },
        unregister: (a: string) => { reg.delete(a); keys.calls.unregister++; },
        isRegistered: (a: string) => reg.has(a),
      },
    };
  }
  let keys: ReturnType<typeof fakeKeys>;
  beforeEach(() => { keys = fakeKeys(); });

  it("mặc định trống: không đăng ký gì", () => {
    const { svc } = setup({ hotkey: keys.hotkey });
    svc.applyHotkey();
    expect(keys.reg.size).toBe(0);
  });
  it("đăng ký theo cài đặt, idempotent, tự đăng ký lại khi bị unregisterAll, đổi/xóa phím thì gỡ phím cũ", () => {
    const stops: string[] = [];
    const { svc, cfg } = setup({ hotkey: keys.hotkey, prewarmForeground: () => stops.push("warm"), stopForeground: () => stops.push("stop") }, { quickHotkey: "CommandOrControl+Alt+N" });
    svc.applyHotkey(); svc.applyHotkey(); svc.applyHotkey();
    expect(keys.calls.register).toBe(1);
    expect(stops).toEqual(["warm"]);
    keys.reg.clear(); // registerHotkeys() gọi globalShortcut.unregisterAll()
    svc.applyHotkey();
    expect(keys.calls.register).toBe(2);
    cfg.quickHotkey = "CommandOrControl+Alt+M";
    svc.applyHotkey();
    expect([...keys.reg.keys()]).toEqual(["CommandOrControl+Alt+M"]);
    cfg.quickHotkey = "";
    svc.applyHotkey();
    expect(keys.reg.size).toBe(0);
    expect(stops.at(-1)).toBe("stop");
  });
  it("phím sai hoặc tính năng tắt: không đăng ký", () => {
    const a = setup({ hotkey: keys.hotkey }, { quickHotkey: "khong-hop-le" });
    a.svc.applyHotkey();
    const b = setup({ hotkey: keys.hotkey }, { quickHotkey: "CommandOrControl+Alt+N", enabled: false });
    b.svc.applyHotkey();
    expect(keys.reg.size).toBe(0);
  });
  it("bấm phím tắt → quick() (lấy ứng dụng rồi mở ô nhập)", async () => {
    let opened = 0;
    const { svc } = setup({ hotkey: keys.hotkey, foregroundWindow: async () => 9, appName: async () => "Notepad", openQuickCapture: () => { opened++; } }, { quickHotkey: "CommandOrControl+Alt+N" });
    svc.applyHotkey();
    keys.reg.get("CommandOrControl+Alt+N")!();
    await new Promise((r) => setTimeout(r, 0));
    expect(opened).toBe(1);
    expect(((await svc.saveQuick("x")) as { note: { app?: string } }).note.app).toBe("Notepad");
  });
  it("phím bị ứng dụng khác chiếm: không đăng ký được, không ném lỗi", () => {
    keys.reg.set("CommandOrControl+Alt+N", () => {});
    const { svc } = setup({ hotkey: keys.hotkey }, { quickHotkey: "CommandOrControl+Alt+N" });
    expect(() => svc.applyHotkey()).not.toThrow();
  });
  it("note:checkHotkey: rỗng, sai, trùng phím của app, bị chiếm, hợp lệ (và nhả lại phím đã thử)", async () => {
    keys.reg.set("CommandOrControl+Alt+T", () => {});
    const { h } = setup({ hotkey: keys.hotkey, otherHotkeys: () => [{ label: "Launcher", accelerator: "Space+Control" }] });
    expect(await h.checkHotkey(E, "")).toMatchObject({ ok: true, reason: "empty" });
    expect(await h.checkHotkey(E, "abc")).toMatchObject({ ok: false, reason: "invalid" });
    expect(await h.checkHotkey(E, 5)).toMatchObject({ ok: true, reason: "empty" });
    expect(await h.checkHotkey(E, "Control+Space")).toMatchObject({ ok: false, reason: "conflict-app" });
    expect(await h.checkHotkey(E, "CommandOrControl+Alt+T")).toMatchObject({ ok: false, reason: "taken" });
    expect(await h.checkHotkey(E, "CommandOrControl+Alt+Q")).toMatchObject({ ok: true, reason: "ok" });
    expect(keys.reg.has("CommandOrControl+Alt+Q")).toBe(false);
  });
  it("khác Windows: không đăng ký, checkHotkey báo unsupported", async () => {
    const { svc, h } = setup({ hotkey: keys.hotkey, platform: "linux" }, { quickHotkey: "CommandOrControl+Alt+N" });
    svc.applyHotkey();
    expect(keys.reg.size).toBe(0);
    expect(await h.checkHotkey(E, "CommandOrControl+Alt+N")).toMatchObject({ ok: false, reason: "unsupported" });
  });
});

describe("list statusOnly", () => {
  it("chỉ trả trạng thái ghi âm, không quét thư mục", async () => {
    const { h } = setup({ transcribe: async () => ({ text: "x" }) });
    const r = (await h.list(E, { statusOnly: true })) as { ok: boolean; notes: unknown[]; recording: { on: boolean } };
    expect(r).toMatchObject({ ok: true, notes: [], recording: { on: false } });
    expect(existsSync(notes)).toBe(false);
  });
});

describe("ghi cuộc họp liên tục", () => {
  it("bắt đầu tạo ghi chú cuộc họp; mỗi đoạn nhận dạng được nối vào; dừng trả ghi chú đã có chữ", async () => {
    let n = 0;
    const lines = ["chào cả nhà", "", "chốt deadline thứ sáu"];
    const { h, svc, rec } = setup({ transcribe: async () => ({ text: lines[n++ % lines.length]! }) });
    const st = (await h.voiceStart(E, { meeting: true })) as { ok: true; id: string; maxMs: number; meeting: boolean };
    expect(st).toMatchObject({ ok: true, meeting: true, maxMs: MEETING_MAX_MS });
    expect(rec()).toEqual([true]);
    expect(await h.voiceChunk(E, { id: st.id, wav: wav(2000) })).toEqual({ ok: true, appended: true });
    expect(await h.voiceChunk(E, { id: st.id, wav: wav(2000) })).toEqual({ ok: true, appended: false });
    expect(await h.voiceChunk(E, { id: st.id, wav: wav(2000) })).toEqual({ ok: true, appended: true });
    const r = (await h.voiceStop(E, { id: st.id })) as { ok: true; saved: boolean; note: { file: string } };
    expect(r).toMatchObject({ ok: true, saved: true });
    const body = readFileSync(join(notes, r.note.file), "utf8");
    expect(body).toContain("chào cả nhà");
    expect(body).toContain("chốt deadline thứ sáu");
    expect(svc.recording().on).toBe(false);
    expect(rec()).toEqual([true, false]);
  });
  it("đoạn gửi sau khi đã dừng hoặc sai phiên bị bỏ qua", async () => {
    const { h } = setup({ transcribe: async () => ({ text: "x" }) });
    const st = (await h.voiceStart(E, { meeting: true })) as { id: string };
    await h.voiceStop(E, { id: st.id });
    expect(await h.voiceChunk(E, { id: st.id, wav: wav() })).toEqual({ ok: true, appended: false });
  });
});
