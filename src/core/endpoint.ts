/**
 * Quyết định lúc nào ngừng ghi âm (thuần, không I/O — dễ kiểm thử). Đưa vào mức RMS (0..1) của từng khối âm thanh.
 *
 * - Mức nền = phân vị 10% các khối trong 3 s gần nhất: tự theo khi phòng ồn lên/xuống, không cần "đo nền" ở đầu bản ghi
 *   (ai nói ngay khi vừa bấm mic thì khi có khoảng ngắt đầu tiên mức nền mới lộ ra, các khối trước đó được xét lại).
 * - Ngưỡng tiếng nói = 3,5× nền nhưng không quá 30% khối to nhất đã nghe; luôn trên 2× nền và minRms.
 * - Chỉ tính là "đang nói" khi có ≥ 192 ms vượt ngưỡng trong 500 ms: một tiếng lạch cạch / quạt rít lên 64 ms không còn
 *   bị coi là bạn đã nói (trước đây: tiếng đó → "đã nói xong" sau 1,5 s, dừng ghi trước khi bạn kịp mở miệng),
 *   và tiếng ồn lác đác sau câu không giữ bản ghi kéo dài thêm vài giây.
 */
export interface EndpointOptions {
  /** Dưới mức này luôn là im lặng (≈ -40 dBFS). */
  minRms?: number;
  /** Im lặng ngần này sau khi đã nghe thấy tiếng nói → dừng. */
  silenceMs?: number;
  /** Chưa nghe thấy tiếng nói nào sau ngần này → dừng. */
  noSpeechMs?: number;
  maxMs?: number;
  /**
   * Dừng thích nghi (chế độ trò chuyện trực tiếp): thời gian im lặng cần để kết thúc câu phụ thuộc độ dài lời đã nói và khoảng ngắt
   * dài nhất của chính người nói trong câu này. Câu dài dừng sớm hơn (≈ 1,35 s), câu rất ngắn chờ nguyên 1,5 s, ai hay ngắt quãng
   * (ngập ngừng) thì được chờ ≥ 1,5× khoảng ngắt dài nhất đã thấy. Mặc định tắt: giữ silenceMs cố định (đọc chính tả).
   */
  adaptive?: boolean;
}

const HIST_MS = 3000;
const DENSE_WIN_MS = 500;
const DENSE_MIN_MS = 192;

export class SpeechEndpointer {
  heard = false;
  private peak = 0;
  private lastVoice = 0;
  private firstVoice = 0;
  private maxPause = 0;
  private hist: Array<{ rms: number; t: number; ms: number }> = [];
  private readonly o: Required<EndpointOptions>;

  constructor(o: EndpointOptions = {}) {
    this.o = { minRms: 0.01, silenceMs: 1500, noSpeechMs: 8000, maxMs: 30_000, adaptive: false, ...o };
  }

  /** Mức nền hiện tại: phân vị 10% của 3 s gần nhất. */
  floor(): number {
    if (!this.hist.length) return 0;
    const s = this.hist.map((b) => b.rms).sort((a, b) => a - b);
    return s[Math.floor((s.length - 1) * 0.1)]!;
  }

  /** Lúc (ms từ khi mở mic) có tiếng nói gần nhất; 0 nếu chưa nghe thấy. Đổi giá trị = người nói đã nói tiếp. */
  get lastVoiceAt(): number { return this.lastVoice; }
  /** Đã im lặng bao lâu (ms) tính đến `elapsedMs`; -1 nếu chưa nghe thấy tiếng nói nào. */
  quietFor(elapsedMs: number): number { return this.heard ? Math.max(0, elapsedMs - this.lastVoice) : -1; }
  /** Đã nói được bao lâu (ms) từ chữ đầu đến lúc có tiếng nói gần nhất. */
  get spokenMs(): number { return this.heard ? this.lastVoice - this.firstVoice : 0; }

  /** Im lặng cần có (ms) để coi là hết câu ở thời điểm này. */
  silenceNeeded(): number {
    if (!this.o.adaptive) return this.o.silenceMs;
    const span = this.lastVoice - this.firstVoice;
    const base = span < 800 ? 1500 : span < 2500 ? 1450 : 1350;
    return Math.min(2000, Math.max(base, this.maxPause * 1.5));
  }

  /** Ngưỡng hiện tại (để vẽ/gỡ lỗi). */
  threshold(): number {
    const f = this.floor();
    return Math.max(this.o.minRms, f * 2, Math.min(f * 3.5, this.peak * 0.3));
  }

  /** `rms` của khối vừa nhận, `elapsedMs` tính từ lúc mở mic (cuối khối). Trả "stop" khi nên dừng ghi. */
  push(rms: number, elapsedMs: number): "continue" | "stop" {
    const prev = this.hist.length ? this.hist[this.hist.length - 1]!.t : 0;
    const ms = Math.max(1, elapsedMs - prev);
    this.hist.push({ rms, t: elapsedMs, ms });
    while (this.hist.length > 1 && elapsedMs - this.hist[0]!.t > HIST_MS) this.hist.shift();
    const thr = this.threshold();
    // Xét lại cả 3 s gần nhất theo ngưỡng mới: lúc "đang nói" muộn nhất có đủ mật độ tiếng nói.
    const voiced = this.hist.filter((b) => b.rms > thr);
    for (const b of voiced) {
      if (b.t <= this.lastVoice) continue;
      let sum = 0;
      for (const c of voiced) if (c.t <= b.t && c.t > b.t - DENSE_WIN_MS) sum += c.ms;
      if (sum >= DENSE_MIN_MS) {
        if (this.heard) { const gap = b.t - this.lastVoice; if (gap > 250 && gap < 3000) this.maxPause = Math.max(this.maxPause, gap); } else this.firstVoice = b.t;
        this.heard = true; this.lastVoice = b.t;
      }
    }
    // Đỉnh chỉ tính từ tiếng nói thật: tiếng lạch cạch không đẩy ngưỡng lên.
    if (this.heard && rms > thr && this.lastVoice === elapsedMs && rms > this.peak) this.peak = rms;
    if (this.heard && elapsedMs - this.lastVoice > this.silenceNeeded()) return "stop";
    if (!this.heard && elapsedMs >= this.o.noSpeechMs) return "stop";
    return elapsedMs >= this.o.maxMs ? "stop" : "continue";
  }
}

/**
 * Khi nào gửi nhận dạng "chạy trước" (thuần, dùng chung cho voiceClient và bộ đo): người nói đã nói (≥ `minSpokenMs`; mặc định chỉ cần đã nghe thấy tiếng, vì main bỏ qua bản ghi < 0,25 s có tiếng nên lần gửi thừa gần như miễn phí), rồi im lặng ≥ `afterMs`
 * (còn xa mức `silenceMs` để kết thúc câu) → gửi bản ghi hiện có đi nhận dạng ngay, không đợi tới lúc dừng.
 * Nếu người nói nói tiếp (lastVoiceAt đổi) thì kết quả đó không còn đúng → `valid()` trả false và có thể gửi lần nữa ở lần im lặng sau (tối đa `maxRuns`).
 * Không đổi lúc dừng ghi âm: không thể cắt ngang người nói; chỉ giấu thời gian nhận dạng vào khoảng chờ.
 */
export class SpeculationPlanner {
  runs = 0;
  private voiceAt = -1;
  constructor(private readonly afterMs = 650, private readonly minSpokenMs = 0, private readonly maxRuns = 3) {}

  shouldFire(ep: SpeechEndpointer, nowMs: number): boolean {
    if (this.runs >= this.maxRuns || ep.quietFor(nowMs) < this.afterMs || ep.spokenMs < this.minSpokenMs || ep.lastVoiceAt === this.voiceAt) return false;
    this.runs++;
    this.voiceAt = ep.lastVoiceAt;
    return true;
  }
  /** Lần gửi gần nhất còn đúng với bản ghi lúc này (người nói không nói thêm kể từ đó)? */
  valid(ep: SpeechEndpointer): boolean { return this.voiceAt >= 0 && this.voiceAt === ep.lastVoiceAt; }
}
