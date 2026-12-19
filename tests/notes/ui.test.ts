import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DEFAULT_NOTES_SETTINGS } from "../../src/core/m8-types";
import dict, { makeTn } from "../../src/renderer/notes/i18n";
import { clock, failText, formatWhen, hotkeyReasonKey, isFullPath, previewText } from "../../src/renderer/notes/model";
import { createNoteApi, type NoteApi, type NoteFail } from "../../src/renderer/notes/api";
import { runVoiceNote, type NoteVoiceOutcome, type NoteVoicePhase, type RecordHandleLike, type RecordingLike, type VoiceFlowDeps } from "../../src/renderer/notes/voice-flow";
import { NotesPanel, NotesSettings, RecordingDot } from "../../src/renderer/notes";

const ROOT = join(__dirname, "..", "..");
const css = readFileSync(join(ROOT, "src/renderer/styles/notes.css"), "utf8");
const srcDir = join(ROOT, "src/renderer/notes");
const sources = readdirSync(srcDir).filter((f) => /\.tsx?$/.test(f)).map((f) => [f, readFileSync(join(srcDir, f), "utf8")] as const);
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");

describe("i18n notes", () => {
  it("vi và en cùng bộ khóa, không rỗng; mọi {biến} khớp nhau", () => {
    expect(Object.keys(dict.en).sort()).toEqual(Object.keys(dict.vi).sort());
    for (const k of Object.keys(dict.vi)) {
      const vi = (dict.vi as Record<string, string>)[k]!, en = (dict.en as Record<string, string>)[k]!;
      expect(vi.length, k).toBeGreaterThan(1);
      expect(en.length, k).toBeGreaterThan(1);
      expect([...vi.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort(), k).toEqual([...en.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort());
    }
  });
  it("makeTn thay biến, khóa lạ trả lại khóa", () => {
    expect(makeTn("vi")("exported", { file: "a.md" })).toBe("Đã xuất: a.md");
    expect(makeTn("en")("exported", { file: "a.md" })).toBe("Exported: a.md");
    expect(makeTn("vi")("khong-co" as never)).toBe("khong-co");
  });
});

describe("model", () => {
  it("isFullPath", () => {
    for (const ok of ["", "  ", "C:\\Users\\a", "d:/notes", "\\\\may\\chia-se"]) expect(isFullPath(ok), ok).toBe(true);
    for (const bad of ["notes", ".\\x", "..\\x", "C:", "\\\\may", "C:\\a\u0000b", "x".repeat(401), "/home/a"]) expect(isFullPath(bad), bad).toBe(false);
  });
  it("failText: mã đã biết → chuỗi riêng; lạ → kèm thông điệp", () => {
    const t = makeTn("vi");
    const f = (code: string, message = "m"): NoteFail => ({ ok: false, code, message });
    expect(failText(t, f("voice-off"))).toBe(t("voiceOff"));
    expect(failText(t, f("no-export-dir"))).toBe(t("exportNoDir"));
    expect(failText(t, f("io", "đĩa đầy"))).toBe("Không thực hiện được: đĩa đầy");
  });
  it("hotkeyReasonKey, clock, formatWhen, previewText", () => {
    expect(hotkeyReasonKey("taken")).toBe("setHotkeyTaken");
    expect(hotkeyReasonKey("conflict-app")).toBe("setHotkeyApp");
    expect(clock(65_000)).toBe("1:05");
    expect(clock(-5)).toBe("0:00");
    expect(formatWhen(NaN, "vi")).toBe("");
    expect(formatWhen(Date.now(), "en")).not.toBe("");
    expect(previewText("a\r\nb\r\n")).toBe("a\nb");
    expect(Array.from(previewText("x".repeat(1000), 50)).length).toBe(51);
  });
});

describe("api: lỗi IPC không ném", () => {
  it("kênh lỗi / phản hồi sai → ok:false", async () => {
    const calls: Array<[string, unknown[]]> = [];
    const bridge = { invoke: async (n: string, ...a: unknown[]) => { calls.push([n, a]); if (n === "get") throw new Error("không có kênh"); if (n === "list") return "lạ"; return { ok: true }; }, on: () => () => {} };
    const api = createNoteApi(bridge);
    expect(await api.get("a.md")).toMatchObject({ ok: false, code: "ipc" });
    expect(await api.list()).toMatchObject({ ok: false, code: "bad-reply" });
    expect(await api.quick()).toEqual({ ok: true });
    expect(calls.map((c) => c[0])).toEqual(["get", "list", "quick"]);
  });
  it("onRecording chỉ nhận dữ liệu đúng dạng", () => {
    let cb: (d: unknown) => void = () => {};
    const api = createNoteApi({ invoke: async () => ({ ok: true }), on: (_e, f) => { cb = f; return () => {}; } });
    const got: unknown[] = [];
    api.onRecording((s) => got.push(s));
    cb(null); cb({ on: "x" }); cb({ on: true, startedAt: 5 }); cb({ on: false });
    expect(got).toEqual([{ on: true, startedAt: 5 }, { on: false, startedAt: 0 }]);
  });
});

describe("luồng ghi âm (voice-flow)", () => {
  const t = makeTn("vi");
  function run(over: { api?: Partial<NoteApi>; record?: VoiceFlowDeps["record"] } = {}) {
    const log: string[] = [];
    const outcomes: NoteVoiceOutcome[] = [];
    const phases: NoteVoicePhase[] = [];
    const stops: Array<{ id?: string; wav?: ArrayBuffer }> = [];
    let handleStopped = 0;
    let finish!: (r: RecordingLike | null) => void;
    const handle: RecordHandleLike = { done: new Promise((r) => (finish = r)), stop: () => { handleStopped++; }, cancel: () => {} };
    const api = {
      voiceStart: async () => { log.push("voiceStart"); return { ok: true as const, id: "v1", startedAt: 100, maxMs: 60000 }; },
      voiceStop: async (a?: { id?: string; wav?: ArrayBuffer }) => { log.push("voiceStop"); stops.push(a ?? {}); return { ok: true as const, saved: !!a?.wav, note: undefined }; },
      ...over.api,
    } as unknown as NoteApi;
    const deps: VoiceFlowDeps = {
      api, t,
      record: over.record ?? (async () => { log.push("record"); return handle; }),
      prefs: async () => ({ mic: "", noise: false }),
      setPhase: (p) => phases.push(p), setLevel: () => {}, setStartedAt: () => {}, setHandle: () => {}, setSession: () => {},
      outcome: (o) => outcomes.push(o), alive: () => true,
    };
    return { deps, log, outcomes, phases, stops, finish: (r: RecordingLike | null) => finish(r), handle, stopped: () => handleStopped };
  }
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it("bị main từ chối (tắt trong Cài đặt): KHÔNG mở mic", async () => {
    const r = run({ api: { voiceStart: async () => ({ ok: false as const, code: "voice-off", message: "x" }) } });
    await runVoiceNote(r.deps);
    expect(r.log).toEqual([]); // không record, không voiceStop
    expect(r.outcomes).toEqual([{ kind: "problem", message: t("voiceOff") }]);
    expect(r.phases).toEqual(["starting", "idle"]);
  });
  it("luồng đủ: xin phiên → mở mic → thu → gửi WAV → lưu", async () => {
    const r = run();
    const p = runVoiceNote(r.deps);
    await flush();
    expect(r.log).toEqual(["voiceStart", "record"]);
    expect(r.phases).toEqual(["starting", "rec"]);
    const wav = new ArrayBuffer(10);
    r.finish({ wav, heard: true, ms: 1000 });
    await p;
    expect(r.log).toEqual(["voiceStart", "record", "voiceStop"]);
    expect(r.stops).toEqual([{ id: "v1", wav }]);
    expect(r.phases).toEqual(["starting", "rec", "work", "idle"]);
    expect(r.outcomes).toEqual([{ kind: "saved", message: t("voiceSaved") }]);
  });
  it("không nghe thấy tiếng nói: hủy phiên, KHÔNG gửi âm thanh", async () => {
    const r = run();
    const p = runVoiceNote(r.deps);
    await flush();
    r.finish({ wav: new ArrayBuffer(10), heard: false, ms: 500 });
    await p;
    expect(r.stops).toEqual([{ id: "v1" }]);
    expect(r.outcomes).toEqual([{ kind: "empty", message: t("voiceEmpty") }]);
  });
  it("bị hủy (null): hủy phiên, không thông báo", async () => {
    const r = run();
    const p = runVoiceNote(r.deps);
    await flush();
    r.finish(null);
    await p;
    expect(r.stops).toEqual([{ id: "v1" }]);
    expect(r.outcomes).toEqual([]);
  });
  it("không mở được mic: hủy phiên ở main và báo lỗi", async () => {
    const r = run({ record: async () => { throw new Error("denied"); } });
    await runVoiceNote(r.deps);
    expect(r.stops).toEqual([{ id: "v1" }]);
    expect(r.outcomes).toEqual([{ kind: "problem", message: t("micDenied") }]);
    expect(r.phases.at(-1)).toBe("idle");
  });
  it("nhận dạng lỗi hoặc rỗng được báo đúng", async () => {
    const a = run({ api: { voiceStop: async () => ({ ok: false as const, code: "voice", message: "Chưa cài giọng nói" }) } });
    const pa = runVoiceNote(a.deps); await flush(); a.finish({ wav: new ArrayBuffer(1), heard: true, ms: 1 }); await pa;
    expect(a.outcomes[0]).toMatchObject({ kind: "problem" });
    expect(a.outcomes[0]!.message).toContain("Chưa cài giọng nói");
    const b = run({ api: { voiceStop: async () => ({ ok: true as const, saved: false, empty: true }) } });
    const pb = runVoiceNote(b.deps); await flush(); b.finish({ wav: new ArrayBuffer(1), heard: true, ms: 1 }); await pb;
    expect(b.outcomes).toEqual([{ kind: "empty", message: t("voiceEmpty") }]);
  });
});

describe("hiển thị (SSR)", () => {
  const api = { list: async () => ({ ok: true as const, notes: [], truncated: false }), onChanged: () => () => {}, onRecording: () => () => {} } as unknown as NoteApi;
  it("NotesPanel: ô nhập, nút ghi âm, tìm kiếm đều có nhãn truy cập", () => {
    const html = renderToStaticMarkup(h(NotesPanel, { api, vi: true }));
    expect(html).toContain('aria-label="Nội dung ghi nhanh"');
    expect(html).toContain('aria-label="Tìm ghi chú"');
    // Ghi âm / ghi cuộc họp đã bỏ khỏi ô ghi nhanh: chỉ còn nút Lưu.
    expect(text(html)).not.toContain("Ghi âm");
    expect(text(html)).not.toContain("Ghi cuộc họp");
    expect(text(html)).toContain("Lưu");
    expect(text(html)).toContain("Đang tải ghi chú");
    expect(html).not.toContain("nte-rec-dot"); // chưa bấm thì không có chấm đỏ
    expect(renderToStaticMarkup(h(NotesPanel, { api, vi: false }))).toContain('aria-label="Quick note text"');
  });
  it("RecordingDot có nhãn đọc được", () => {
    const html = renderToStaticMarkup(h(RecordingDot, { t: makeTn("vi"), startedAt: 0, now: 0 }));
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Đang ghi âm"');
    expect(renderToStaticMarkup(h(RecordingDot, { t: makeTn("vi"), startedAt: 1000, now: 66_000 }))).toContain("Đang ghi âm 1:05");
  });
  it("NotesSettings: mọi điều khiển có nhãn; nêu rõ không đồng bộ đám mây; tắt thì khóa hàng phụ", () => {
    const html = renderToStaticMarkup(h(NotesSettings, { vi: true, settings: DEFAULT_NOTES_SETTINGS, onSettings() {}, api }));
    const t = text(html);
    for (const s of ["Thư mục ghi chú", "Thư mục xuất nhanh", "Gắn thẻ theo ứng dụng đang dùng", "Phím tắt ghi nhanh", "Không đồng bộ lên đám mây"]) expect(t, s).toContain(s);
    expect(html).toContain('aria-label="Thư mục ghi chú"');
    const off = renderToStaticMarkup(h(NotesSettings, { vi: false, settings: { ...DEFAULT_NOTES_SETTINGS, enabled: false }, onSettings() {}, api }));
    expect(off).toContain("is-disabled");
  });
});

describe("CSS và mã nguồn của vùng", () => {
  const stripCss = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "");
  it("mọi lớp cấp đầu có tiền tố nte-; không màu/px viết cứng", () => {
    const c = stripCss(css);
    for (const m of c.matchAll(/(?:^|[,{}])\s*\.([a-zA-Z][\w-]*)/gm)) expect(m[1]!.startsWith("nte-"), m[1]).toBe(true);
    expect(c).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(c).not.toMatch(/\brgba?\(|\bhsla?\(/);
    expect(c).not.toMatch(/\d(?:\.\d+)?px/);
  });
  it("chỉ animate transform/opacity", () => {
    const c = stripCss(css);
    for (const m of c.matchAll(/transition:\s*([^;]+);/g)) expect(m[1]!.trim().startsWith("transform") || m[1]!.trim() === "none", m[0]).toBe(true);
    const frames = [...c.matchAll(/@keyframes[^{]+\{([\s\S]*?\}\s*)\}/g)].map((m) => m[1]!);
    for (const f of frames) for (const p of f.matchAll(/([a-z-]+)\s*:/g)) expect(["opacity", "transform"], p[1]).toContain(p[1]);
  });
  it("không emoji, không ký tự mũi tên/hình học làm icon, không màu cứng trong mã", () => {
    const noComments = (x: string) => x.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
    for (const [f, raw] of sources) {
      const src = noComments(raw);
      expect(src, f).not.toMatch(/[\u{1F000}-\u{1FAFF}\u{FE0F}\u2190-\u21FF\u2300-\u23FF\u25A0-\u27BF\u2B00-\u2BFF]/u);
      expect(src, f).not.toMatch(/#[0-9a-fA-F]{6}\b|rgba?\(/);
    }
  });
  it("không có mạng/đám mây trong mã ghi chú (main + core + renderer)", () => {
    const dirs = ["src/main/notes", "src/renderer/notes", "src/core"];
    for (const d of dirs) for (const f of readdirSync(join(ROOT, d)).filter((x) => /\.tsx?$/.test(x) && (d !== "src/core" || x.startsWith("note-")))) {
      const src = readFileSync(join(ROOT, d, f), "utf8");
      expect(src, `${d}/${f}`).not.toMatch(/\bfetch\(|from "node:(https?|net|dgram)"|XMLHttpRequest|WebSocket|googleapis|onedrive|dropbox/i);
    }
  });
});
