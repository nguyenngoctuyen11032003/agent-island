import type { NoteMeta } from "../../core/m8-types";

/** Câu trả lời chuẩn của kênh `note:*`: ok:true kèm dữ liệu, hoặc ok:false kèm mã lỗi + thông điệp (tiếng Việt từ main). */
export type NoteFail = { ok: false; code: string; message: string };
export type NoteOk<T extends object = object> = { ok: true } & T;
export type NoteResult<T extends object = object> = NoteOk<T> | NoteFail;

export interface RecordingState { on: boolean; startedAt: number }
export type NoteListItem = NoteMeta & { snippet?: string };
export type ListReply = NoteResult<{ notes: NoteListItem[]; truncated: boolean; recording?: RecordingState }>;
export type HotkeyReason = "ok" | "empty" | "invalid" | "conflict-app" | "taken" | "unsupported";
export type VoiceStopReply = NoteResult<{ idle?: boolean; saved?: boolean; cancelled?: boolean; empty?: boolean; note?: NoteMeta }>;

/** Cầu IPC có kiểu cho kênh `note:*`. Tiêm được (test, hoặc người tích hợp truyền window.island.note). */
export interface NoteApi {
  list(opts?: { query?: string; limit?: number; statusOnly?: boolean }): Promise<ListReply>;
  get(id: string): Promise<NoteResult<{ meta: NoteMeta; body: string }>>;
  save(input: { text: string; tags?: string[]; quick?: boolean }): Promise<NoteResult<{ note: NoteMeta }>>;
  remove(id: string, opt?: { confirmed?: boolean }): Promise<NoteResult<{ trashed: boolean }>>;
  exportNote(id: string, opt?: { tags?: boolean }): Promise<NoteResult<{ file: string; path: string }>>;
  quick(): Promise<NoteResult<{ opened: boolean }>>;
  /** meeting: ghi cuộc họp liên tục (tạo ghi chú ngay, mỗi đoạn nói được nối vào khi nhận dạng xong). */
  voiceStart(arg?: { meeting?: boolean }): Promise<NoteResult<{ id: string; startedAt: number; maxMs: number; already?: boolean; meeting?: boolean }>>;
  voiceChunk(arg: { id: string; wav: ArrayBuffer }): Promise<NoteResult<{ appended: boolean }>>;
  voiceStop(arg?: { id?: string; wav?: ArrayBuffer }): Promise<VoiceStopReply>;
  open(arg: { id?: string; reveal?: boolean; dir?: boolean }): Promise<NoteResult>;
  checkHotkey(accelerator: string): Promise<{ ok: boolean; reason: HotkeyReason; message: string; accelerator: string } | NoteFail>;
  onRecording(cb: (s: RecordingState) => void): () => void;
  onChanged(cb: () => void): () => void;
}

interface Bridge { invoke<T = unknown>(name: string, ...args: unknown[]): Promise<T>; on(event: string, cb: (data: any) => void): () => void }

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object";
/** Lỗi IPC (kênh chưa đăng ký, cửa sổ đóng…) → câu trả lời ok:false, không ném. */
async function call<T>(b: Bridge, name: string, ...args: unknown[]): Promise<T | NoteFail> {
  try {
    const r = await b.invoke<unknown>(name, ...args);
    return isObj(r) && typeof r.ok === "boolean" ? (r as T) : { ok: false, code: "bad-reply", message: "Phản hồi không hợp lệ" };
  } catch (e) { return { ok: false, code: "ipc", message: String((e as Error)?.message ?? e) }; }
}

export function createNoteApi(bridge?: Bridge): NoteApi {
  const b = (): Bridge => bridge ?? (window.island as unknown as { note: Bridge }).note;
  return {
    list: (o) => call(b(), "list", o ?? {}),
    get: (id) => call(b(), "get", id),
    save: (i) => call(b(), "save", i),
    remove: (id, o) => call(b(), "remove", id, o ?? {}),
    exportNote: (id, o) => call(b(), "export", id, o ?? {}),
    quick: () => call(b(), "quick"),
    voiceStart: (a) => call(b(), "voiceStart", a ?? {}),
    voiceChunk: (a) => call(b(), "voiceChunk", a),
    voiceStop: (a) => call(b(), "voiceStop", a ?? {}),
    open: (a) => call(b(), "open", a),
    checkHotkey: (acc) => call(b(), "checkHotkey", acc),
    onRecording: (cb) => b().on("recording", (d) => { if (isObj(d) && typeof d.on === "boolean") cb({ on: d.on, startedAt: typeof d.startedAt === "number" ? d.startedAt : 0 }); }),
    onChanged: (cb) => b().on("changed", () => cb()),
  };
}
