/**
 * Theo dõi MỘT lượt nói (thuần, dùng chung cho voiceClient và bộ đo scripts/stt-bench/live-eval.mjs): đã nói chưa, lúc nào gửi nhận dạng
 * chạy trước, lúc nào dừng ghi.
 *
 * Khác SpeechEndpointer (chỉ so mức âm) ở hai điểm:
 *  1. Có mô hình Silero VAD (core/stt-vad.ts) thì "đang nói" do mạng quyết định, nên giọng nhỏ không bị coi là im lặng và tiếng ồn to
 *     không bị coi là lời nói. Chưa có mô hình → dùng SpeechEndpointer như cũ.
 *  2. `smart` (nói trực tiếp): chữ chạy trước về rồi thì thời gian chờ phụ thuộc nội dung: câu trọn ý dừng sau 1,1 s, câu còn dở
 *     ("… và", "nhắc tôi") được chờ 2,3 s. Đọc chính tả và ghi chú giữ 1,5 s cố định.
 */
import { SpeechEndpointer } from "./endpoint";
import { VAD_FRAME, VAD_FRAME_MS, VAD_RATE } from "./stt-vad";

export interface FrameVad { frame(pcm: Float32Array): number; reset(): void }

const SILENCE_MS = 1500;
/** Câu trọn ý. Không thấp hơn: người dùng máy này ngừng tới ≈ 0,8 s giữa câu (ghi âm thật), 0,9 s đã cắt 2/8 câu có quãng nghĩ. */
const DONE_MS = 1100;
const DANGLING_MS = 2300;
/** "Phản hồi nhanh" (cài đặt, bật sẵn ở app): câu trọn ý chỉ chờ 0,9 s, đổi lại có lúc cắt câu có quãng nghĩ dài. */
const QUICK_DONE_MS = 900;
let doneMs = DONE_MS;
export function setDoneSilence(quick: boolean): void { doneMs = quick ? QUICK_DONE_MS : DONE_MS; }

/** Từ cuối câu cho thấy người nói còn nói tiếp. Chỉ gồm từ gần như không bao giờ kết thúc một câu lệnh. */
const DANGLING = /(^|\s)(và|với|của|là|thì|mà|để|cho|hoặc|nhưng|vì|nếu|những|các|một|trong|ở|như|bằng|rằng|muốn|hãy|nhắc tôi|nhắc mình|ừm|ờ|and|or|but|the|a|an|to|of|for|with|my|if|because|um|uh)$/iu;
/** Cả câu chỉ có một động từ cần bổ ngữ. */
const LONE_VERB = /^(mở|vẽ|tìm|viết|gửi|bật|tạo|thêm|xóa|xoá|nhắc|gọi|vẽ thêm|tìm kiếm|open|draw|find|write|send|play|search)$/iu;

/**
 * "… cho tôi", "… giúp mình (với)": lời nhờ đứng cuối. Câu đã đủ ý ("Mở Chrome cho tôi.") thì trọn; chỉ còn dở khi gần như cả câu là lời nhờ
 * ("Giúp tôi", "Mở giúp tôi"), tính sau khi bỏ lời mở đầu ("bạn có thể…", "trợ lý ơi…").
 */
const PLEASE = /(^|\s)(cho|giúp) (tôi|mình)( với)?$/iu;
const PLEASE_LEAD = /^((bạn|ơi|này|ờ|ừm|à|hãy|có thể|trợ lý)[,\s]+)+/iu;
const PLEASE_MAX_WORDS = 3;

/** Cần im lặng bao lâu (ms) sau câu `text` để coi là đã nói xong. */
export function silenceFor(text: string): number {
  const t = text.trim();
  if (!t) return SILENCE_MS;
  if (/(\.\.\.|…)$/.test(t)) return DANGLING_MS;
  if (/[,:;-]$/.test(t)) return SILENCE_MS; // whisper hay đặt dấu phẩy ở chỗ câu đã hết: không đủ chắc để kéo dài
  const core = t.replace(/[.!?。\s]+$/g, "");
  if (PLEASE.test(core)) return core.replace(PLEASE_LEAD, "").split(/\s+/).length <= PLEASE_MAX_WORDS ? DANGLING_MS : doneMs;
  if (DANGLING.test(core) || LONE_VERB.test(core)) return DANGLING_MS;
  return doneMs;
}

export interface TurnOptions {
  maxMs: number;
  /** Chưa nghe thấy lời nào sau ngần này → dừng. */
  noSpeechMs?: number;
  /** Bật dừng theo nội dung chữ chạy trước. */
  smart?: boolean;
  /** Mạng dò tiếng nói; null = đo mức âm như cũ. */
  vad?: FrameVad | null;
  /** Mức giọng (RMS) của người dùng ở các lượt trước (0 = chưa biết), xem `nextVoiceLevel`. Tiếng nói nhỏ hơn hẳn mức này là của tivi/người khác. */
  voiceLevel?: number;
}

/** Bắt đầu coi là lời nói: ≥ 6 khung (192 ms) chắc chắn trong 16 khung (512 ms) gần nhất. */
const ON_P = 0.5, ON_FRAMES = 6, ON_WINDOW = 16;
/** Đã nói rồi: ngưỡng thấp hơn để giữ được âm cuối và chữ nói nhỏ; cần 3 trong 8 khung. */
const KEEP_P = 0.25, KEEP_FRAMES = 3, KEEP_WINDOW = 8;
/** Nhỏ hơn mức giọng người đang nói ngần này lần (≈ −14 dB) thì là tiếng người/tivi ở xa. */
const FAR_RATIO = 0.2;
/** Để MỞ lượt nói khi đã biết mức giọng người dùng thì cần gần hơn (≈ −9 dB): tivi/người khác không tự mở lượt. */
const OPEN_RATIO = 0.35;
/** Im lặng ngần này thì gửi nhận dạng chạy trước: chữ (≈ 0,4–0,6 s trên GPU) về kịp trước mức chờ ngắn nhất. */
const FIRE_MS = 350;
const MAX_FIRES = 8;

export class TurnTracker {
  private readonly rms: SpeechEndpointer;
  private readonly vad: FrameVad | null;
  private readonly smart: boolean;
  private readonly noSpeechMs: number;
  private readonly maxMs: number;
  private rest = new Float32Array(0);
  private samples = 0;
  private frames = 0;
  private strong: number[] = [];
  private weak: number[] = [];
  private level: number;
  private readonly known: boolean;
  private far = 0;
  private vHeard = false;
  private vLast = 0;
  private fired = 0;
  private firedAt = -1;
  private pending = false;
  private need = SILENCE_MS;

  constructor(o: TurnOptions) {
    this.maxMs = o.maxMs; this.noSpeechMs = o.noSpeechMs ?? 8000; this.smart = !!o.smart; this.vad = o.vad ?? null;
    this.level = o.voiceLevel ?? 0; this.known = this.level > 0;
    this.rms = new SpeechEndpointer({ maxMs: o.maxMs, noSpeechMs: this.noSpeechMs });
  }

  get heard(): boolean { return this.vad ? this.vHeard : this.rms.heard; }
  /** Lúc (ms) có tiếng nói gần nhất. Đổi = người nói đã nói tiếp. */
  get lastVoiceAt(): number { return this.vad ? this.vLast : this.rms.lastVoiceAt; }
  get nowMs(): number { return (this.samples * 1000) / VAD_RATE; }

  /** Đưa vào âm thanh 16 kHz mới nhận. */
  push(d: Float32Array): "continue" | "stop" {
    this.samples += d.length;
    const now = this.nowMs;
    if (!this.vad) {
      let s = 0;
      for (let i = 0; i < d.length; i++) s += d[i]! * d[i]!;
      const r = this.rms.push(Math.sqrt(s / Math.max(1, d.length)), now);
      return r === "stop" || this.quietEnough(now) ? "stop" : "continue";
    }
    const x = new Float32Array(this.rest.length + d.length);
    x.set(this.rest); x.set(d, this.rest.length);
    let o = 0;
    for (; o + VAD_FRAME <= x.length; o += VAD_FRAME) this.frame(x.subarray(o, o + VAD_FRAME));
    this.rest = x.slice(o);
    if (now >= this.maxMs) return "stop";
    if (!this.vHeard) return now >= this.noSpeechMs ? "stop" : "continue";
    return this.quietEnough(now) ? "stop" : "continue";
  }

  private frame(f: Float32Array): void {
    const p = this.vad!.frame(f);
    const k = ++this.frames, at = k * VAD_FRAME_MS;
    let s = 0;
    for (let i = 0; i < f.length; i++) s += f[i]! * f[i]!;
    const rms = Math.sqrt(s / f.length);
    const near = rms >= this.level * (this.known && !this.vHeard ? OPEN_RATIO : FAR_RATIO);
    if (p >= ON_P && !near) this.far++;
    if (p >= ON_P && near) { this.strong.push(k); this.follow(rms); }
    while (this.strong.length && this.strong[0]! <= k - ON_WINDOW) this.strong.shift();
    if (!this.vHeard) {
      if (this.strong.length >= ON_FRAMES) { this.vHeard = true; this.vLast = at; }
      return;
    }
    if (p >= KEEP_P && near) this.weak.push(k);
    while (this.weak.length && this.weak[0]! <= k - KEEP_WINDOW) this.weak.shift();
    if (this.weak.length >= KEEP_FRAMES && this.weak[this.weak.length - 1] === k) this.vLast = at;
  }
  /** Mức giọng để mang sang lượt sau. Lượt này chỉ có tiếng nói ở xa: hạ dần, để người dùng ngồi lùi ra vẫn được nghe lại sau vài lượt. */
  get nextVoiceLevel(): number { return !this.vHeard && this.far >= ON_FRAMES ? this.level * 0.92 : this.level; }
  /** Mức giọng người đang nói: lên nhanh, xuống rất chậm. */
  private follow(rms: number): void { this.level += (rms - this.level) * (rms > this.level ? 0.3 : 0.01); }

  private quietEnough(now: number): boolean {
    if (!this.heard) return false;
    const quiet = now - this.lastVoiceAt;
    const known = this.smart && this.valid && !this.pending;
    // Không có mạng dò: SpeechEndpointer tự dừng ở 1,5 s, ở đây chỉ rút ngắn khi biết câu đã trọn.
    return quiet > (known ? this.need : SILENCE_MS) && (!!this.vad || known);
  }

  /** Nên gửi nhận dạng chạy trước ngay bây giờ? Trả mã lần gửi (> 0) hoặc 0. Gọi `onSpec` khi chữ về (kể cả lỗi). */
  fire(): number {
    if (!this.heard || this.pending || this.fired >= MAX_FIRES || this.firedAt === this.lastVoiceAt) return 0;
    if (this.nowMs - this.lastVoiceAt < (this.vad ? FIRE_MS : 650)) return 0;
    this.firedAt = this.lastVoiceAt; this.pending = true; this.need = SILENCE_MS;
    return ++this.fired;
  }
  /** Chữ của lần gửi `id` đã về ("" nếu lỗi/không ra chữ). */
  onSpec(id: number, text: string): void {
    if (id !== this.fired) return;
    this.pending = false;
    if (this.valid) this.need = silenceFor(text);
  }
  /** Lần gửi gần nhất còn đúng: từ lúc gửi tới giờ người nói chưa nói thêm. */
  get valid(): boolean { return this.firedAt >= 0 && this.firedAt === this.lastVoiceAt; }
}
