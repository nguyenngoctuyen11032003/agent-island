import type { NoteMeta, NotesSettings } from "../../core/m8-types";
import { appTag, cleanAppName } from "../../core/note-format";
import { isValidAccelerator, sameAccelerator } from "../../core/hotkey";
import { NoteError, type NoteStore } from "./store";

/**
 * Dịch vụ ghi chú M8 (12.3): ghi nhanh, thẻ theo ứng dụng, ghi âm giọng nói → ghi chú, phím tắt, xử lý các kênh `note:*`.
 * KHÔNG import electron: mọi thứ ngoài (cửa sổ, shell, whisper, foreground, phím tắt) đi qua `NoteServiceDeps` để kiểm bằng đồ giả.
 * Không timer nào chạy khi rảnh: timer chỉ tồn tại trong lúc đang ghi âm (một timer duy nhất, hủy khi dừng).
 */

/** Ghi âm tối đa (ms). Renderer nhận giá trị này trong câu trả lời voiceStart và dừng thu đúng hạn. */
export const VOICE_MAX_MS = 60_000;
/** Sau khi hết giờ, main vẫn nhận bản thu muộn của chính phiên đó trong ngần này (renderer cần chút thời gian để dừng và gửi). */
export const VOICE_GRACE_MS = 8_000;
/** Ghi cuộc họp liên tục: tối đa ngần này (ms) rồi tự dừng; mỗi đoạn nói được nhận dạng và nối vào ghi chú ngay. */
export const MEETING_MAX_MS = 2 * 3_600_000;
/** Dữ liệu âm thanh tối đa nhận từ renderer (WAV 16 kHz mono 16 bit ≈ 32 KB/giây → 60 giây ≈ 2 MB). */
export const VOICE_WAV_MAX_BYTES = 8 * 1024 * 1024;
/** Tên ứng dụng lấy lúc bấm ghi nhanh chỉ có hiệu lực ngần này. */
export const QUICK_APP_TTL_MS = 5 * 60_000;
/** Chờ HWND foreground tối đa ngần này khi bấm phím tắt (không để chậm việc mở ô ghi nhanh). */
export const FOREGROUND_WAIT_MS = 250;
/** Chờ tên ứng dụng tối đa ngần này lúc lưu. */
export const APP_NAME_WAIT_MS = 2_000;

export interface NoteServiceDeps {
  store: NoteStore;
  settings(): NotesSettings;
  now(): number;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(h: unknown): void;
  /** Phát sự kiện tới mọi cửa sổ: "note:recording" {on, startedAt}, "note:changed" {}. */
  broadcast(channel: string, data?: unknown): void;
  log(msg: string): void;
  /** Người gọi IPC có phải cửa sổ của chính app không. */
  trustedSender(e: unknown): boolean;
  /** Nhận HWND cửa sổ đang dùng (foreground tracker); không có → không gắn thẻ ứng dụng. */
  foregroundWindow?(): Promise<number | null>;
  /** HWND → TÊN ứng dụng (không bao giờ là tiêu đề cửa sổ). null nếu không rõ hoặc là chính Agent Island. */
  appName?(hwnd: number): Promise<string | null>;
  /** Mở ô nhập nhỏ (cửa sổ Launcher ở chế độ ghi chú, tiền tố "n "). Do người tích hợp nối. */
  openQuickCapture?(): void | Promise<void>;
  /** WAV 16 kHz mono 16 bit → chữ, chạy cục bộ (whisper.cpp). Không có → không ghi âm. */
  transcribe?(wav: Buffer): Promise<{ text: string }>;
  /** Mở file bằng ứng dụng mặc định (shell.openPath: trả chuỗi lỗi, "" nếu ổn). */
  openPath?(path: string): Promise<string>;
  showInFolder?(path: string): void;
  hotkey?: {
    register(accelerator: string, cb: () => void): boolean;
    unregister(accelerator: string): void;
    isRegistered(accelerator: string): boolean;
  };
  /** Phím tắt toàn cục khác của app (để báo trùng). */
  otherHotkeys?(): Array<{ label: string; accelerator: string }>;
  /** Dựng sẵn bộ dò cửa sổ foreground (chỉ khi có phím tắt ghi nhanh + bật thẻ ứng dụng) để lần bấm đầu tiên không chậm. */
  prewarmForeground?(): void;
  /** Tắt bộ dò khi không còn phím tắt (trả tiến trình nền). */
  stopForeground?(): void;
  platform: NodeJS.Platform;
}

export type NoteReply<T extends object = object> = ({ ok: true } & T) | { ok: false; code: string; message: string };
export interface RecordingState { on: boolean; startedAt: number }
export type HotkeyReason = "ok" | "empty" | "invalid" | "conflict-app" | "taken" | "unsupported";

const asRec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const fail = (code: string, message: string): { ok: false; code: string; message: string } => ({ ok: false, code, message });
function toFail(e: unknown) {
  if (e instanceof NoteError) return fail(e.code, e.message);
  return fail("io", (e as Error)?.message ?? "Lỗi không rõ");
}

/** Mảng thẻ từ IPC: tối đa 20 chuỗi, mỗi chuỗi ≤ 60 ký tự; sai kiểu → null. */
function readTags(v: unknown): string[] | null | undefined {
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || v.length > 20) return null;
  const out: string[] = [];
  for (const x of v) { if (typeof x !== "string" || x.length > 60) return null; out.push(x); }
  return out;
}

interface VoiceSession { id: string; startedAt: number; finished: boolean; timer?: unknown; grace?: unknown; /** Ghi cuộc họp: ghi chú đích (đoạn nhận dạng được nối vào). */ meetingId?: string }

export interface NoteService {
  handlers: Record<"list" | "get" | "save" | "remove" | "export" | "quick" | "voiceStart" | "voiceChunk" | "voiceStop" | "open" | "checkHotkey", (e: unknown, ...args: unknown[]) => Promise<unknown> | unknown>;
  /** Lưu ghi nhanh từ nơi khác (vd. Launcher tiền tố "n "): không cần tên, gắn thẻ ứng dụng đã lấy lúc bấm phím tắt (nếu bật). */
  saveQuick(text: string): Promise<NoteReply<{ note: NoteMeta }>>;
  /** Tìm ghi chú cho Launcher (nội bộ main, không qua IPC). Rỗng nếu ghi chú tắt hoặc lỗi. */
  search(query: string, limit: number): Promise<Array<{ id: string; title: string; snippet?: string }>>;
  /** Mở ghi chú bằng ứng dụng mặc định (alt: hiện trong thư mục). */
  openNote(id: string, alt: boolean): Promise<boolean>;
  /** Đồng bộ đăng ký phím tắt với cài đặt; gọi lại bất cứ lúc nào (idempotent). */
  applyHotkey(): void;
  recording(): RecordingState;
  /** Hủy phiên ghi âm đang chạy, không lưu gì (vd. cửa sổ đang thu bị đóng). Không lỗi nếu không có phiên. */
  cancelVoice(): void;
  /** Dừng mọi thứ: ghi âm, timer, phím tắt. Gọi lại nhiều lần không lỗi. */
  dispose(): void;
}

export function createNoteService(d: NoteServiceDeps): NoteService {
  let session: VoiceSession | null = null;
  let seq = 0;
  let registered = "";
  let pendingApp: { promise: Promise<string | null>; at: number } | null = null;
  let disposed = false;

  const recording = (): RecordingState => (session && !session.finished && session.timer !== undefined ? { on: true, startedAt: session.startedAt } : { on: false, startedAt: 0 });
  const emitRecording = () => d.broadcast("note:recording", recording());
  const changed = () => d.broadcast("note:changed", {});
  const gate = (e: unknown) => (d.trustedSender(e) ? null : fail("untrusted", "Không được phép."));
  const enabled = () => d.settings().enabled;

  // ───────────── ghi nhanh + thẻ ứng dụng ─────────────

  /** Tên ứng dụng của cửa sổ HWND; mọi lỗi → null. Chỉ tên, không tiêu đề. */
  async function resolveApp(hwnd: number): Promise<string | null> {
    try { const n = await d.appName?.(hwnd); const c = n ? cleanAppName(n) : ""; return c || null; } catch { return null; }
  }
  const withDeadline = <T>(p: Promise<T>, ms: number, fallback: T): Promise<T> =>
    new Promise<T>((res) => { const h = d.setTimer(() => res(fallback), ms); p.then((v) => { d.clearTimer(h); res(v); }, () => { d.clearTimer(h); res(fallback); }); });

  async function quick(): Promise<NoteReply<{ opened: boolean }>> {
    if (!enabled()) return fail("disabled", "Ghi chú đã tắt.");
    if (!d.openQuickCapture) return fail("unavailable", "Chưa nối ô ghi nhanh.");
    // Lấy cửa sổ đang dùng TRƯỚC khi mở ô nhập (mở xong thì foreground là chính ô nhập). Chỉ khi bật thẻ ứng dụng.
    pendingApp = null;
    if (d.settings().autoTagApp && d.foregroundWindow && d.appName) {
      const hwnd = await withDeadline(d.foregroundWindow(), FOREGROUND_WAIT_MS, null);
      if (hwnd) pendingApp = { promise: resolveApp(hwnd), at: d.now() };
    }
    try { await d.openQuickCapture(); } catch (e) { return fail("io", (e as Error).message); }
    return { ok: true, opened: true };
  }

  async function takeQuickApp(): Promise<string | null> {
    const p = pendingApp;
    pendingApp = null;
    if (!p || !d.settings().autoTagApp || d.now() - p.at > QUICK_APP_TTL_MS) return null;
    return withDeadline(p.promise, APP_NAME_WAIT_MS, null);
  }

  async function saveQuick(text: string): Promise<NoteReply<{ note: NoteMeta }>> {
    if (!enabled()) return fail("disabled", "Ghi chú đã tắt.");
    try {
      const app = await takeQuickApp();
      const tag = app ? appTag(app) : "";
      const note = await d.store.save({ text, app: app ?? undefined, tags: tag ? [tag] : undefined });
      changed();
      return { ok: true, note };
    } catch (e) { return toFail(e); }
  }

  // ───────────── ghi âm giọng nói ─────────────

  function endSession(s: VoiceSession) {
    s.finished = true;
    if (s.timer !== undefined) { d.clearTimer(s.timer); s.timer = undefined; }
    if (s.grace !== undefined) { d.clearTimer(s.grace); s.grace = undefined; }
  }

  async function voiceStart(e: unknown, arg?: unknown): Promise<NoteReply<{ id: string; startedAt: number; maxMs: number; already?: boolean; meeting?: boolean }>> {
    const g = gate(e); if (g) return g;
    if (!enabled()) return fail("disabled", "Ghi chú đã tắt.");
    if (!d.settings().voice) return fail("voice-off", "Ghi âm giọng nói đang tắt trong Cài đặt.");
    if (!d.transcribe) return fail("unavailable", "Chưa có nhận dạng giọng nói.");
    if (disposed) return fail("disposed", "Ứng dụng đang đóng.");
    const meeting = asRec(arg).meeting === true;
    const maxMs = meeting ? MEETING_MAX_MS : VOICE_MAX_MS;
    if (session && !session.finished && session.timer !== undefined) return { ok: true, id: session.id, startedAt: session.startedAt, maxMs, already: true, meeting: !!session.meetingId };
    // Phiên cũ còn chờ bản thu muộn: bỏ.
    if (session) endSession(session);
    const s: VoiceSession = { id: `v${d.now().toString(36)}-${++seq}`, startedAt: d.now(), finished: false };
    // Hết giờ tối đa: tắt "đang ghi" (chấm đỏ) ngay; renderer tự dừng thu và gửi bản thu muộn trong thời gian ân hạn.
    s.timer = d.setTimer(() => {
      s.timer = undefined;
      d.log("[note] ghi âm hết giờ tối đa");
      emitRecording();
      s.grace = d.setTimer(() => { s.grace = undefined; endSession(s); }, VOICE_GRACE_MS);
    }, maxMs);
    session = s;
    if (meeting) {
      // Cuộc họp: tạo ghi chú ngay (có tiêu đề thời gian) để các đoạn nhận dạng được nối vào khi nói.
      const stamp = new Date(d.now()).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });
      try { s.meetingId = (await d.store.save({ text: `Cuộc họp ${stamp}`, voice: true })).id; changed(); }
      catch (err) { endSession(s); emitRecording(); return toFail(err); }
    }
    emitRecording();
    return { ok: true, id: s.id, startedAt: s.startedAt, maxMs, meeting };
  }

  /** Một đoạn cuộc họp đã thu xong ở renderer: nhận dạng và nối vào ghi chú cuộc họp (đoạn trống thì bỏ qua). */
  async function voiceChunk(e: unknown, arg: unknown): Promise<NoteReply<{ appended: boolean }>> {
    const g = gate(e); if (g) return g;
    const s = session;
    const a = asRec(arg);
    if (!s || s.finished || !s.meetingId) return { ok: true, appended: false };
    if (typeof a.id === "string" && a.id !== s.id) return { ok: true, appended: false };
    const wav = readWav(a.wav);
    if (!wav) return { ok: true, appended: false };
    if (!d.transcribe) return fail("unavailable", "Chưa có nhận dạng giọng nói.");
    let text = "";
    try { text = (await d.transcribe(wav)).text.trim(); } catch { return { ok: true, appended: false }; }
    if (!text) return { ok: true, appended: false };
    const at = new Date(d.now()).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
    try { await d.store.append(s.meetingId, `[${at}] ${text}`); changed(); return { ok: true, appended: true }; } catch (err) { return toFail(err); }
  }

  function readWav(v: unknown): Buffer | null {
    if (v instanceof ArrayBuffer) return v.byteLength > 0 && v.byteLength <= VOICE_WAV_MAX_BYTES ? Buffer.from(v) : null;
    if (ArrayBuffer.isView(v)) return v.byteLength > 0 && v.byteLength <= VOICE_WAV_MAX_BYTES ? Buffer.from(v.buffer, v.byteOffset, v.byteLength) : null;
    return null;
  }

  async function voiceStop(e: unknown, arg: unknown): Promise<NoteReply<{ idle?: boolean; saved?: boolean; cancelled?: boolean; empty?: boolean; note?: NoteMeta }>> {
    const g = gate(e); if (g) return g;
    const s = session;
    // Gọi lần hai (hoặc khi chưa ghi): không lỗi.
    if (!s || s.finished) return { ok: true, idle: true };
    const a = asRec(arg);
    if (typeof a.id === "string" && a.id !== s.id) return { ok: true, idle: true };
    const wasOn = s.timer !== undefined;
    endSession(s); // đồng bộ, TRƯỚC mọi await: lệnh dừng thứ hai đến sau chỉ thấy "idle"
    if (wasOn) emitRecording();
    // Cuộc họp: các đoạn đã nối từng lượt; dừng chỉ kết thúc ghi chú (đoạn cuối đã gửi qua voiceChunk trước lệnh này).
    if (s.meetingId) { changed(); try { return { ok: true, saved: true, note: (await d.store.get(s.meetingId)).meta }; } catch (err) { return toFail(err); } }
    if (a.wav === undefined || a.wav === null) return { ok: true, saved: false, cancelled: true };
    const wav = readWav(a.wav);
    if (!wav) return fail("bad-audio", "Dữ liệu âm thanh không hợp lệ hoặc quá lớn.");
    if (!d.transcribe) return fail("unavailable", "Chưa có nhận dạng giọng nói.");
    let text = "";
    try { text = (await d.transcribe(wav)).text.trim(); } catch (err) { return fail("voice", (err as Error).message || "Nhận dạng giọng nói lỗi."); }
    if (!text) return { ok: true, saved: false, empty: true };
    try {
      const note = await d.store.save({ text, voice: true });
      changed();
      return { ok: true, saved: true, note };
    } catch (err) { return toFail(err); }
  }

  // ───────────── phím tắt ─────────────

  function checkHotkey(acc: unknown): { ok: boolean; reason: HotkeyReason; message: string; accelerator: string } {
    const a = typeof acc === "string" ? acc.trim() : "";
    const res = (ok: boolean, reason: HotkeyReason, message: string) => ({ ok, reason, message, accelerator: a });
    if (d.platform !== "win32") return res(false, "unsupported", "Phím tắt toàn cục chỉ có trên Windows.");
    if (a === "") return res(true, "empty", "Chưa đặt phím tắt (tắt).");
    if (!isValidAccelerator(a)) return res(false, "invalid", "Tổ hợp phím không hợp lệ.");
    const clash = d.otherHotkeys?.().find((h) => h.accelerator && sameAccelerator(h.accelerator, a));
    if (clash) return res(false, "conflict-app", `Trùng với phím tắt "${clash.label}" của Agent Island.`);
    if (!d.hotkey) return res(true, "ok", "Hợp lệ.");
    // Đang là của chính mình thì hợp lệ; nếu không, thử đăng ký rồi nhả ngay để biết ứng dụng khác có chiếm không.
    if (registered && sameAccelerator(registered, a) && d.hotkey.isRegistered(registered)) return res(true, "ok", "Hợp lệ.");
    let ok = false;
    try { ok = d.hotkey.register(a, () => {}); } catch { ok = false; }
    if (ok) { try { d.hotkey.unregister(a); } catch { /* bỏ qua */ } return res(true, "ok", "Hợp lệ."); }
    return res(false, "taken", "Phím tắt này đang bị ứng dụng khác chiếm.");
  }

  function applyHotkey(): void {
    if (!d.hotkey || d.platform !== "win32" || disposed) return;
    const s = d.settings();
    const want = s.enabled && typeof s.quickHotkey === "string" && isValidAccelerator(s.quickHotkey) ? s.quickHotkey : "";
    if (want === registered && (want === "" || d.hotkey.isRegistered(want))) return;
    if (registered && registered !== want) { try { d.hotkey.unregister(registered); } catch { /* bỏ qua */ } }
    registered = "";
    if (want === "") { d.stopForeground?.(); return; }
    let ok = false;
    try { ok = d.hotkey.register(want, () => { void quick().then((r) => { if (!r.ok) d.log(`[note] ghi nhanh: ${r.message}`); }); }); } catch { ok = false; }
    if (ok) { registered = want; if (s.autoTagApp) d.prewarmForeground?.(); } else d.log(`[note] không đăng ký được phím tắt ghi nhanh: ${want}`);
  }

  // ───────────── các kênh còn lại ─────────────

  const handlers: NoteService["handlers"] = {
    async list(e, arg) {
      const g = gate(e); if (g) return g;
      const a = asRec(arg);
      if (a.query !== undefined && typeof a.query !== "string") return fail("bad-args", "Câu tìm không hợp lệ.");
      if (a.limit !== undefined && (typeof a.limit !== "number" || !Number.isFinite(a.limit))) return fail("bad-args", "Giới hạn không hợp lệ.");
      // statusOnly: chỉ hỏi trạng thái ghi âm (chấm đỏ trên island), không quét thư mục.
      if (a.statusOnly === true) return { ok: true, notes: [], truncated: false, recording: recording() };
      try {
        const r = await d.store.list({ query: a.query as string | undefined, limit: a.limit as number | undefined });
        return { ok: true, ...r, recording: recording() };
      } catch (err) { return toFail(err); }
    },
    async get(e, id) {
      const g = gate(e); if (g) return g;
      try { return { ok: true, ...(await d.store.get(id)) }; } catch (err) { return toFail(err); }
    },
    async save(e, arg) {
      const g = gate(e); if (g) return g;
      if (!enabled()) return fail("disabled", "Ghi chú đã tắt.");
      const a = asRec(arg);
      if (typeof a.text !== "string") return fail("bad-args", "Thiếu nội dung ghi chú.");
      const tags = readTags(a.tags);
      if (tags === null) return fail("bad-args", "Thẻ không hợp lệ.");
      if (a.quick === true) return saveQuick(a.text);
      try { const note = await d.store.save({ text: a.text, tags }); changed(); return { ok: true, note }; } catch (err) { return toFail(err); }
    },
    async remove(e, id, opt) {
      const g = gate(e); if (g) return g;
      try { const r = await d.store.remove(id, { confirmed: asRec(opt).confirmed === true }); changed(); return { ok: true, ...r }; } catch (err) { return toFail(err); }
    },
    async export(e, id, opt) {
      const g = gate(e); if (g) return g;
      const o = asRec(opt);
      try { const r = await d.store.exportNote(id, { tags: o.tags === false ? false : true }); return { ok: true, ...r }; } catch (err) { return toFail(err); }
    },
    async quick(e) { const g = gate(e); if (g) return g; return quick(); },
    voiceStart: (e, arg) => voiceStart(e, arg),
    voiceChunk: (e, arg) => voiceChunk(e, arg),
    voiceStop: (e, arg) => voiceStop(e, arg),
    async open(e, arg) {
      const g = gate(e); if (g) return g;
      const a = asRec(arg);
      try {
        if (a.dir === true) {
          const dir = d.store.dirPath();
          if (!d.openPath) return fail("unavailable", "Không mở được thư mục.");
          const err = await d.openPath(dir);
          return err ? fail("io", err) : { ok: true };
        }
        const path = await d.store.filePath(a.id);
        if (a.reveal === true) { if (!d.showInFolder) return fail("unavailable", "Không hiện được thư mục."); d.showInFolder(path); return { ok: true }; }
        if (!d.openPath) return fail("unavailable", "Không mở được file.");
        const err = await d.openPath(path);
        return err ? fail("io", err) : { ok: true };
      } catch (err) { return toFail(err); }
    },
    checkHotkey(e, acc) { const g = gate(e); if (g) return g; return { ...checkHotkey(acc) }; },
  };

  return {
    handlers,
    saveQuick,
    async search(query, limit) {
      if (!enabled()) return [];
      try { const r = await d.store.list({ query, limit }); return r.notes.slice(0, limit).map((n) => ({ id: n.id, title: n.title, snippet: n.snippet })); } catch { return []; }
    },
    async openNote(id, alt) {
      if (!enabled()) return false;
      try {
        const path = await d.store.filePath(id);
        if (alt) { d.showInFolder?.(path); return !!d.showInFolder; }
        return d.openPath ? !(await d.openPath(path)) : false;
      } catch { return false; }
    },
    applyHotkey,
    recording,
    cancelVoice() {
      const s = session;
      if (!s || s.finished) return;
      const wasOn = s.timer !== undefined;
      endSession(s);
      if (wasOn) emitRecording();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      const s = session;
      const wasOn = !!s && !s.finished && s.timer !== undefined;
      if (s) endSession(s);
      if (wasOn) emitRecording();
      if (registered && d.hotkey) { try { d.hotkey.unregister(registered); } catch { /* bỏ qua */ } }
      registered = "";
      pendingApp = null;
      d.stopForeground?.();
    },
  };
}
