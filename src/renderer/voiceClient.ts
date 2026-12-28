import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { parseVadModel, VAD_RATE } from "../core/stt-vad";
import { makeVadWorker, VadHost, type VadStream } from "./vad-client";
import { TurnTracker } from "../core/stt-turn";
import { LevelGate } from "../core/voice-engine";
import { PreRoll } from "../core/preroll";
import { chime } from "./sound";
import { holdAudio } from "./audio-busy";
import { orbAudio } from "./orbAudio";
import { STT_DEADLINE_MS, type SttErrorCode } from "../core/voice-runtime";

export type VoiceState = "idle" | "listening" | "transcribing";
export interface MicPrefs { mic: string; noise: boolean }
export interface TranscribeReply { ok: boolean; code?: SttErrorCode; text?: string; message?: string; ms?: number; model?: string; gpu?: boolean; speechMs?: number; /** Nghe không chắc (nhỏ/xa/đoán/dài bất thường): hỏi lại thay vì tự làm. */ lowTrust?: boolean; /** lowTrust chỉ vì câu dài. */ longOnly?: boolean }

function wav16(chunks: Float32Array[], rate: number): ArrayBuffer {
  const n = chunks.reduce((a, c) => a + c.length, 0);
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); w(8, "WAVE"); w(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, n * 2, true);
  let o = 44;
  for (const c of chunks) for (let i = 0; i < c.length; i++, o += 2) v.setInt16(o, Math.max(-1, Math.min(1, c[i]!)) * 0x7fff, true);
  return buf;
}

/** Danh sách mic (cần quyền mic của cửa sổ; tên rỗng khi chưa có quyền). */
export async function listMics(): Promise<Array<{ id: string; label: string }>> {
  const all = await navigator.mediaDevices.enumerateDevices();
  return all.filter((d) => d.kind === "audioinput" && d.deviceId !== "default" && d.deviceId !== "communications" && d.label).map((d) => ({ id: d.deviceId, label: d.label }));
}

/**
 * Ràng buộc mic cho nhận dạng giọng nói:
 * - KHÔNG lọc ồn của trình duyệt (mặc định): lọc ồn bóp mất phụ âm cao → whisper nghe sai dấu/âm. Whisper vốn chịu ồn tốt.
 * - Giữ khử vọng (để không thu lại tiếng trợ lý đang đọc) và tự cân âm lượng (mic laptop thường nhỏ).
 * - Mic đã chọn tìm theo TÊN (mã thiết bị có thể đổi giữa các lần chạy); không thấy thì dùng mic mặc định.
 */
export async function micConstraints(p: MicPrefs): Promise<MediaTrackConstraints> {
  const c: MediaTrackConstraints = { channelCount: 1, echoCancellation: true, noiseSuppression: p.noise, autoGainControl: true };
  if (p.mic) {
    try { const m = (await listMics()).find((d) => d.label === p.mic); if (m) c.deviceId = { exact: m.id }; } catch { /* dùng mặc định */ }
  }
  return c;
}

/** Công tắc lùi cho nhận dạng chạy trước (mặc định bật). */
const speculateOn = () => { try { return localStorage.getItem("ai.stt.spec") !== "0"; } catch { return true; } };

/**
 * Mô hình dò tiếng nói (Silero, 885 KB) do main gửi sang qua `voice:event` mỗi lần làm nóng (`voice:warm`): cửa sổ không đọc được đĩa.
 * Chưa có (chưa tải bộ nhận dạng, lượt đầu tiên) thì TurnTracker đo mức âm như cũ; đến giữa lượt thì lượt đó dùng luôn.
 */
let vadHost: VadHost | null = null;
let vadSub = false;
function listenForVad() {
  if (vadSub) return;
  vadSub = true;
  window.island.onVoice?.((ev: { type?: string; bytes?: Uint8Array }) => { if (ev?.type !== "vad-model" || vadHost || !ev.bytes) return;
    const bytes = new Uint8Array(ev.bytes), m = parseVadModel(bytes);
    if (m) vadHost = new VadHost(m, bytes, makeVadWorker);
  });
}
/** Mức giọng của người dùng qua các lượt nói trực tiếp (0 = chưa biết): để bỏ tiếng tivi/người khác nhỏ hơn hẳn. */
let voiceLevel = 0;

const MAX_MS = 30_000;
/** getUserMedia không trả lời (trình điều khiển/tai nghe Bluetooth treo): thôi chờ. */
const GUM_TIMEOUT_MS = 10_000;
/** Đồng hồ canh lượt nghe: đếm nhịp không có khối âm thanh THÔ nào tới (đếm nhịp, không so giờ máy: đổi giờ / máy ngủ không làm sai). */
const WATCH_TICK_MS = 500, RESUME_AFTER_TICKS = 4, STALL_AFTER_TICKS = 8;
/** Trần thời gian một lượt ngoài `maxMs` (khối tới chậm hơn thời gian thật, bộ dò trả muộn). */
const WATCH_SLACK_MS = 8000;
/** Chốt chặn của "Đang chép lời": main tự dừng ở STT_DEADLINE_MS và trả lỗi; hạn này chỉ dành cho lúc main không trả lời. */
export const TRANSCRIBE_TIMEOUT_MS = STT_DEADLINE_MS + 15_000;

/** Kết quả nhận dạng trong hạn; kênh IPC lỗi hay quá hạn cũng thành một trả lời có mã, không bao giờ ném. */
export function transcribeWithin(p: Promise<TranscribeReply>, ms = TRANSCRIBE_TIMEOUT_MS): Promise<TranscribeReply> {
  return new Promise((res) => {
    const t = setTimeout(() => res({ ok: false, code: "timeout" }), ms);
    p.then((r) => { clearTimeout(t); res(r); }, (e) => { clearTimeout(t); res({ ok: false, code: "stt-failed", message: String((e as Error)?.message ?? e) }); });
  });
}
/**
 * Lượt một câu tự mở mic: lấy lại đoạn trong lúc chờ tiếng bíp để người nói sớm không mất âm đầu.
 * Ngắn hơn 192 ms (mức tối thiểu để tính là "đang nói" khi chưa có Silero) nên tiếng bíp một mình không mở lượt nói.
 */
const PRE_OWN_MS = 140;
/** Bộ đệm của phiên mic giữ ngần này âm thanh gần nhất (đủ cho trường hợp nói chen, xem core/preroll.ts). */
const KEEP_MS = 4000;

/**
 * Mic đang mở: 16 kHz mono, khối 1024 mẫu (64 ms), luôn giữ vài giây gần nhất trong bộ đệm vòng.
 * Chế độ nói trực tiếp mở MỘT phiên suốt cuộc nói chuyện (như ChatGPT): không phải mở lại mic mỗi lượt (mất 0,3–1 s),
 * và mỗi lượt lấy lại được đoạn ngay trước lúc bắt đầu nghe. Ngoài chế độ đó, record() tự mở phiên riêng rồi đóng ngay.
 */
export class MicSession {
  private ring: PreRoll;
  private subs = new Set<(d: Float32Array) => void>();
  private enders = new Set<() => void>();
  closed = false;
  private constructor(private stream: MediaStream, private ctx: AudioContext, private src: MediaStreamAudioSourceNode, private proc: ScriptProcessorNode, private an: AnalyserNode) {
    this.ring = new PreRoll(ctx.sampleRate, KEEP_MS);
  }

  /** Ném lỗi "denied" / "missing" nếu không mở được mic, "stalled" nếu Windows không trả lời. */
  static async open(p: MicPrefs): Promise<MicSession> {
    let stream: MediaStream;
    // Dựng AudioContext SONG SONG với lúc xin mic: khởi động nó mất 150–400 ms (lâu hơn khi máy bận); nếu dựng sau thì
    // đoạn âm thanh mic đã thu trong lúc đó bị bỏ → ai nói ngay khi vừa bấm mất "Bây giờ…" ở đầu câu.
    const ctx = new AudioContext({ sampleRate: 16000 });
    const proc = ctx.createScriptProcessor(1024, 1, 1);
    proc.connect(ctx.destination); // cần để ScriptProcessor chạy; không ghi gì ra loa
    let timer: ReturnType<typeof setTimeout> | undefined, gaveUp = false;
    const request = (async () => navigator.mediaDevices.getUserMedia({ audio: await micConstraints(p) }))();
    // Luồng tới sau khi đã thôi chờ: tắt ngay, không để mic sáng đèn mà không ai dùng.
    void request.then((s) => { if (gaveUp) s.getTracks().forEach((t) => t.stop()); }, () => undefined);
    try { stream = await Promise.race([request, new Promise<never>((_r, rej) => { timer = setTimeout(() => { gaveUp = true; rej(Object.assign(new Error("stalled"), { name: "StallError" })); }, GUM_TIMEOUT_MS); })]); }
    catch (e) { proc.disconnect(); void ctx.close(); const n = (e as { name?: string })?.name; throw new Error(n === "StallError" ? "stalled" : n === "NotFoundError" || n === "OverconstrainedError" ? "missing" : "denied"); }
    finally { clearTimeout(timer); }
    const src = ctx.createMediaStreamSource(stream);
    // Bộ phân tích phổ trên CHÍNH luồng này (không mở mic thứ hai) để quả cầu trò chuyện chuyển động theo giọng thật.
    const an = ctx.createAnalyser();
    an.fftSize = 512; an.smoothingTimeConstant = 0.4;
    src.connect(an);
    orbAudio.setMic(an);
    const s = new MicSession(stream, ctx, src, proc, an);
    proc.onaudioprocess = (e) => {
      const d = new Float32Array(e.inputBuffer.getChannelData(0));
      s.ring.push(d);
      s.subs.forEach((f) => f(d));
    };
    src.connect(proc);
    // Rút mic / đổi thiết bị: coi như đã đóng, lượt sau tự mở lại.
    stream.getAudioTracks().forEach((t) => t.addEventListener("ended", () => s.close()));
    s.resume();
    return s;
  }

  /** AudioContext bị treo/ngắt (đổi thiết bị ra, máy ngủ): không có khối âm thanh nào tới nếu không đánh thức. */
  resume() { if (!this.closed && (this.ctx.state as string | undefined) !== undefined && this.ctx.state !== "running") void this.ctx.resume?.().catch(() => undefined); }

  get rate() { return this.ctx.sampleRate; }
  /** Bản sao `ms` mili-giây âm thanh ngay trước lúc này. */
  preroll(ms: number) { return this.ring.take(ms); }
  /** Nhận từng khối mới; `onEnd` chạy nếu phiên bị đóng (rút mic) trong lúc đang nghe. */
  subscribe(f: (d: Float32Array) => void, onEnd?: () => void) {
    this.subs.add(f);
    if (onEnd) this.enders.add(onEnd);
    return () => { this.subs.delete(f); if (onEnd) this.enders.delete(onEnd); };
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.subs.clear();
    const e = [...this.enders]; this.enders.clear();
    this.proc.onaudioprocess = null;
    orbAudio.clearMic(this.an);
    this.proc.disconnect(); this.src.disconnect();
    this.stream.getTracks().forEach((t) => t.stop());
    void this.ctx.close();
    e.forEach((f) => f());
  }
}

export interface Recording {
  wav: ArrayBuffer; heard: boolean; ms: number;
  /** Mic ngừng đưa âm thanh giữa chừng: lượt do đồng hồ canh kết thúc và phiên mic đã bị đóng. */
  stalled?: boolean;
  /** Kết quả nhận dạng chạy sớm (khi bạn vừa ngừng nói) còn đúng với bản ghi cuối: dùng luôn, khỏi chờ nhận dạng sau khi dừng. */
  spec?: Promise<TranscribeReply>;
}
export interface RecordHandle { done: Promise<Recording | null>; stop(): void; cancel(): void; /** Đã nghe thấy tiếng nói chưa. */ heard(): boolean }
/**
 * Nhận dạng "chạy trước" (speculative): bạn vừa im lặng một nhịp sau khi đã nói thì gửi bản ghi hiện có đi nhận dạng NGAY trong lúc còn chờ
 * cho chắc là bạn đã nói xong. Bạn nói tiếp → bỏ kết quả đó. Nói xong thật → chữ đã có sẵn khi bản ghi dừng.
 * Ở chế độ nói trực tiếp, chữ này còn quyết định chờ bao lâu (core/stt-turn.ts). Chỉ chạy cục bộ. Tắt: localStorage "ai.stt.spec" = "0".
 */
export interface RecordOpts {
  maxMs?: number;
  /** Bật nhận dạng chạy trước: hàm nhận WAV, trả kết quả (voice:transcribe). Không có → như cũ. */
  speculate?: (wav: ArrayBuffer) => Promise<TranscribeReply>;
  /** Phiên mic đang mở sẵn (chế độ nói trực tiếp). Không có / đã đóng → tự mở phiên riêng, xong là đóng. */
  session?: MicSession | null;
  /** Lấy thêm ngần này ms âm thanh TRƯỚC lúc gọi (chỉ khi có phiên mở sẵn). */
  preMs?: number;
  /** Dừng theo nội dung: câu trọn ý dừng sớm, câu còn dở được chờ lâu hơn (nói trực tiếp). Không bật cho đọc chính tả/ghi chú. */
  smart?: boolean;
  /** Lượt Live đang chờ (phiên mở sẵn): chưa nghe ra tiếng nói thì âm báo của island được lấy lại mic (lượt bị hủy, vòng Live mở lại). */
  yieldable?: boolean;
}

/**
 * Ghi một câu → 16 kHz mono → tự dừng khi bạn ngừng nói.
 * Ném lỗi "denied" nếu không mở được mic. `done` trả null khi bị hủy.
 */
export async function record(p: MicPrefs, onLevel: (l: number) => void, opts: RecordOpts = {}): Promise<RecordHandle> {
  const maxMs = opts.maxMs ?? MAX_MS;
  // Nạp mô hình nhận dạng sẵn trong lúc bạn nói (không chờ; lỗi thì lúc nhận dạng tự xử lý).
  listenForVad();
  void window.island.invoke("voice:warm").catch(() => {});
  const shared = opts.session && !opts.session.closed ? opts.session : null;
  // Đang thu một lượt: âm báo của island chờ (không lọt vào bản ghi). Nhả khi lượt kết thúc (xong hoặc hủy).
  const release = holdAudio(shared && opts.yieldable ? () => { if (turn.heard) return false; finish(true); return true; } : undefined);
  const session = shared ?? await MicSession.open(p).catch((e) => { release(); throw e; });
  const rate = session.rate;
  const chunks: Float32Array[] = [];
  // Thời gian tính theo số mẫu đã nhận (kể cả đoạn lấy lại phía trước), không theo đồng hồ.
  let samples = 0;
  // Tự dừng khi bạn ngừng nói (core/stt-turn.ts).
  let stream: VadStream | null = null;
  const track = () => {
    stream?.end();
    stream = vadHost?.settled && rate === VAD_RATE ? vadHost.open() : null;
    return new TurnTracker({ maxMs, smart: !!opts.smart && !!opts.speculate, voiceLevel: opts.smart ? voiceLevel : 0, vad: stream?.vad ?? null });
  };
  let turn = track(), withVad = !!vadHost?.settled;
  /** Khối đã thu nhưng bộ dò (luồng riêng) chưa tính xong. */
  const waiting: Float32Array[] = [];
  let finished = false;
  let unsub = () => {};
  let watch: ReturnType<typeof setInterval> | undefined, quiet = 0, ticks = 0, stalled = false;
  let resolve!: (r: Recording | null) => void;
  const done = new Promise<Recording | null>((r) => (resolve = r));
  void done.then(release);

  // Nhận dạng chạy trước: chỉ giữ kết quả khi từ lúc gửi đến lúc dừng người nói KHÔNG nói thêm (`turn.valid`).
  let specP: Promise<TranscribeReply> | null = null;
  const finish = (cancel = false, manual = true) => {
    if (finished) return;
    finished = true;
    clearInterval(watch);
    unsub();
    stream?.end();
    // Bấm dừng tay lúc còn khối chờ dò: vẫn phải có trong bản ghi. Tự dừng thì giữ đúng tới khối quyết định dừng, như khi dò tại chỗ.
    // Phần đó chưa được dò nên chưa biết có tiếng nói hay không: coi như có, và bỏ kết quả nhận dạng chạy trước (nó thiếu phần này).
    const late = manual && waiting.length > 0;
    if (late) for (const d of waiting) { chunks.push(d); samples += d.length; }
    if (!shared) session.close();
    onLevel(0);
    if (withVad && opts.smart) voiceLevel = turn.nextVoiceLevel;
    resolve(cancel ? null : { wav: wav16(chunks, rate), heard: turn.heard || late, ms: (samples / rate) * 1000, ...(stalled ? { stalled: true } : {}), ...(specP && turn.valid && !late ? { spec: specP } : {}) });
  };
  const feed = (d: Float32Array, live: boolean) => {
    if (finished) return;
    let sum = 0;
    for (let i = 0; i < d.length; i++) sum += d[i]! * d[i]!;
    const rms = Math.sqrt(sum / d.length);
    if (live) onLevel(Math.min(1, rms * 8));
    if (!withVad && vadHost?.settled && !specP) {
      // Mô hình vừa tới giữa lượt: nghe lại phần đã ghi bằng bộ dò tốt hơn.
      withVad = true; turn = track();
      for (const c of chunks) { const t = turn; if (stream) (stream as VadStream).push(c, () => { t.push(c); }); else t.push(c); }
    }
    waiting.push(d);
    if (stream) stream.push(d, () => heardBlock(d)); else heardBlock(d);
  };
  /** Khối `d` đã dò xong: ghi vào bản thu rồi quyết định dừng / gửi nhận dạng chạy trước. */
  const heardBlock = (d: Float32Array) => {
    if (finished) return;
    waiting.shift();
    chunks.push(d);
    samples += d.length;
    if (turn.push(d) === "stop") { finish(false, false); return; }
    const id = opts.speculate ? turn.fire() : 0;
    if (id && opts.speculate) {
      const t = turn, p = opts.speculate(wav16(chunks, rate));
      // Lỗi: lúc dừng sẽ nhận dạng lại như thường.
      p.then((r) => t.onSpec(id, r.ok ? r.text ?? "" : ""), () => t.onSpec(id, ""));
      specP = p;
    }
  };

  if (shared && opts.preMs) for (const d of shared.preroll(opts.preMs)) feed(d, false);
  if (!finished) {
    unsub = session.subscribe((d) => { quiet = 0; feed(d, true); }, () => finish());
    // Không có đồng hồ này thì AudioContext bị treo làm lượt nghe đứng mãi: mọi hạn trong TurnTracker đều tính theo số mẫu đã nhận.
    const limit = Math.ceil((maxMs + WATCH_SLACK_MS) / WATCH_TICK_MS);
    watch = setInterval(() => {
      quiet++; ticks++;
      if (quiet === RESUME_AFTER_TICKS) session.resume?.();
      if (quiet >= STALL_AFTER_TICKS) { stalled = true; finish(false, true); session.close(); } // phiên đã chết: lượt sau mở phiên mới
      else if (ticks >= limit) finish(false, true);
    }, WATCH_TICK_MS);
  }
  return { done, stop: () => finish(), cancel: () => finish(true), heard: () => turn.heard };
}

export interface LevelStore { get(): number; set(v: number): void; subscribe(cb: () => void): () => void }
export function createLevelStore(): LevelStore {
  let level = 0;
  const subs = new Set<() => void>();
  return {
    get: () => level,
    set: (v) => { if (v === level) return; level = v; subs.forEach((f) => f()); },
    subscribe: (cb) => { subs.add(cb); return () => { subs.delete(cb); }; },
  };
}
/** Chỉ phần con này render lại khi mức mic đổi. */
export function MicLevel({ store, children }: { store: LevelStore; children: (level: number) => ReactNode }) {
  return children(useSyncExternalStore(store.subscribe, store.get, store.get));
}

/** Vì sao một lượt không ra chữ. "silence" với `transcribed` = whisper chạy được nhưng không nghe ra gì. */
export interface VoiceProblem { kind: "mic" | "silence" | "stt" | "stalled"; code?: SttErrorCode; transcribed?: boolean }

/**
 * Thu giọng nói khi bạn bấm nút rồi nhận dạng trên máy.
 */
export function useVoice(onText: (text: string, meta?: { lowTrust: boolean; longOnly?: boolean }) => void, onProblem: (msg: string, problem: VoiceProblem) => void) {
  const [state, setState] = useState<VoiceState>("idle");
  // Mức mic đổi ~12 lần/giây: để ở kho riêng, chỉ phần vẽ mức âm đăng ký (MicLevel), không render lại cả màn trợ lý.
  const [levelStore] = useState(createLevelStore);
  const handle = useRef<RecordHandle | null>(null);
  const busy = useRef(false);
  /** Số thế hệ: hủy/gỡ trong lúc còn đang mở mic thì lượt đó tự bỏ sau mỗi `await`. */
  const gen = useRef(0);
  const opening = useRef(false);
  const abort = useCallback(() => {
    gen.current++;
    busy.current = false; opening.current = false;
    handle.current?.cancel(); handle.current = null;
    setState("idle");
  }, []);

  /** Dừng ghi và nhận dạng; mic còn đang mở (chưa ghi gì) thì là hủy. */
  const stop = useCallback(() => { if (opening.current) abort(); else handle.current?.stop(); }, [abort]);
  /** Lượt đang nghe đã nghe thấy tiếng nói chưa. */
  const heard = useCallback(() => handle.current?.heard() ?? false, []);
  /** Hủy thu âm, không nhận dạng. */
  const cancel = abort;
  useEffect(() => abort, [abort]);

  const start = useCallback(async (problemTexts: { micDenied: string; micMissing?: string; micStalled?: string; noSpeech: string }, opts: { session?: MicSession | null; preMs?: number; /** Dừng theo nội dung câu (ra lệnh); đọc chính tả thì không. */ smart?: boolean; yieldable?: boolean } = {}) => {
    if (busy.current) return;
    busy.current = true; opening.current = true;
    const g = gen.current;
    const stale = () => g !== gen.current;
    let own: MicSession | null = null;
    let opened = () => {};
    const stalledText = problemTexts.micStalled ?? problemTexts.micDenied;
    const micProblem = (why: string) => why === "stalled" ? onProblem(stalledText, { kind: "stalled" }) : onProblem(why === "missing" && problemTexts.micMissing ? problemTexts.micMissing : problemTexts.micDenied, { kind: "mic" });
    try {
      const live = opts.session && !opts.session.closed ? opts.session : null;
      const prefs = live ? { mic: "", noise: false } : await window.island.invoke<MicPrefs>("voice:prefs").catch(() => ({ mic: "", noise: false }));
      if (stale()) return;
      if (!live) {
        // Giữ âm báo từ đây: nó không được đè lên tiếng bíp "nói đi" rồi bị cắt giữa chừng khi mic bắt đầu ghi.
        opened = holdAudio();
        // Phím tắt / nút mic: mở mic (mất 0,3–1 s) XONG mới báo "nói đi" bằng một tiếng bíp ngắn, rồi mới ghi —
        // trước đây không có tín hiệu nào nên người dùng nói ngay khi island mở và mất chữ đầu câu.
        try { own = await MicSession.open(prefs); }
        catch (e) { if (!stale()) micProblem((e as Error).message); return; }
        if (stale()) return;
        chime("listen");
        await new Promise((r) => setTimeout(r, 140)); // tiếng bíp dài 110 ms: không lọt vào bản ghi
        if (stale()) return;
      }
      let h: RecordHandle;
      const gate = new LevelGate();
      try { h = await record(prefs, (l) => { const v = gate.push(l, performance.now()); if (v !== null) levelStore.set(v); }, { session: live ?? own, preMs: live ? opts.preMs : PRE_OWN_MS, smart: !!live || opts.smart === true, yieldable: opts.yieldable, speculate: speculateOn() ? (wav) => window.island.invoke<TranscribeReply>("voice:transcribe", wav) : undefined }); }
      catch (e) { if (!stale()) micProblem((e as Error).message); return; }
      opened(); // record() đã tự giữ
      if (stale()) { h.cancel(); return; }
      opening.current = false;
      handle.current = h;
      setState("listening");
      const rec = await h.done;
      if (stale()) return;
      handle.current = null;
      if (!rec) { setState("idle"); return; }
      if (!rec.heard) { setState("idle"); if (rec.stalled) onProblem(stalledText, { kind: "stalled" }); else onProblem(problemTexts.noSpeech, { kind: "silence" }); return; }
      setState("transcribing");
      // Có chữ chạy trước còn đúng → dùng; hỏng/không có → nhận dạng như thường. Cả hai nằm trong MỘT hạn tổng thể.
      const r = await transcribeWithin((async () => {
        const early = rec.spec ? await rec.spec.catch(() => null) : null;
        return early?.ok ? early : window.island.invoke<TranscribeReply>("voice:transcribe", rec.wav);
      })());
      if (stale()) return;
      setState("idle");
      if (!r.ok) onProblem(r.message ?? "Voice error", { kind: "stt", code: r.code ?? "stt-failed" });
      else if (r.text) { if (r.lowTrust) onText(r.text, { lowTrust: true, ...(r.longOnly ? { longOnly: true } : {}) }); else onText(r.text); }
      else onProblem(problemTexts.noSpeech, { kind: "silence", transcribed: true });
    } finally { opened(); own?.close(); if (!stale()) { busy.current = false; opening.current = false; } }
  }, [onText, onProblem]);

  return { state, levelStore, start, stop, cancel, heard };
}

/** Đọc to nếu hệ điều hành có giọng đúng ngôn ngữ. Trả false khi không có. */
export function speak(text: string, lang: "vi" | "en"): boolean {
  const voices = window.speechSynthesis?.getVoices() ?? [];
  const v = voices.find((x) => x.lang.toLowerCase().startsWith(lang));
  if (!v) return false;
  const u = new SpeechSynthesisUtterance(text);
  u.voice = v; u.lang = v.lang;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(u);
  return true;
}
