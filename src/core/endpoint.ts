/**
 * Quyết định lúc nào ngừng ghi âm (thuần, không I/O — dễ kiểm thử). Đưa vào mức RMS (0..1) của từng khối âm thanh.
 *
 * Ngưỡng tiếng nói = 3× mức nền nhưng không quá 25% khối to nhất đã nghe; luôn trên 1,5× nền và minRms.
 * Mức nền bám theo khối NHỎ NHẤT (xuống ngay, lên chậm khi đang im): không cần "đo nền" ở đầu bản ghi.
 * Trước đây 400 ms đầu luôn bị coi là tiếng nền, nên ai nói ngay khi vừa bấm mic thì ngưỡng thành 3× giọng
 * của chính họ → "không nghe thấy gì", hoặc chỉ khúc to nhất vượt ngưỡng → câu bị cắt giữa chừng.
 */
export interface EndpointOptions {
  /** Dưới mức này luôn là im lặng (≈ -40 dBFS). */
  minRms?: number;
  /** Im lặng ngần này sau khi đã nghe thấy tiếng nói → dừng. */
  silenceMs?: number;
  /** Chưa nghe thấy tiếng nói nào sau ngần này → dừng. */
  noSpeechMs?: number;
  maxMs?: number;
}

export class SpeechEndpointer {
  heard = false;
  private floor = Infinity;
  private peak = 0;
  private lastVoice = 0;
  private readonly o: Required<EndpointOptions>;

  constructor(o: EndpointOptions = {}) {
    this.o = { minRms: 0.01, silenceMs: 1500, noSpeechMs: 8000, maxMs: 30_000, ...o };
  }

  /** Ngưỡng hiện tại (để vẽ/gỡ lỗi). */
  threshold(): number {
    const f = Number.isFinite(this.floor) ? this.floor : 0;
    // Luôn phải to hơn nền 1,5×: phòng ồn đều (chưa ai nói) không bị coi là tiếng nói mãi tới maxMs.
    return Math.max(this.o.minRms, f * 1.5, Math.min(f * 3, this.peak * 0.25));
  }

  /** Các khối chưa được coi là tiếng nói: xét lại khi biết nền thật (nói ngay từ đầu thì lúc đó mới biết). */
  private pending: Array<{ rms: number; t: number }> = [];

  /** `rms` của khối vừa nhận, `elapsedMs` tính từ lúc mở mic. Trả "stop" khi nên dừng ghi. */
  push(rms: number, elapsedMs: number): "continue" | "stop" {
    if (rms > this.peak) this.peak = rms;
    if (rms < this.floor) this.floor = rms;
    const thr = this.threshold();
    if (rms <= thr) this.floor += (rms - this.floor) * 0.05; // phòng ồn dần lên: nền theo lên chậm
    // Nói ngay khi bấm mic: các khối đầu chỉ được nhận ra là tiếng nói khi nền thật (khoảng lặng) xuất hiện.
    this.pending.push({ rms, t: elapsedMs });
    if (this.pending.length > 256) this.pending.shift();
    for (const b of this.pending) if (b.rms > thr) { this.heard = true; if (b.t > this.lastVoice) this.lastVoice = b.t; }
    this.pending = this.pending.filter((b) => b.t > this.lastVoice || !this.heard);
    if (this.heard && elapsedMs - this.lastVoice > this.o.silenceMs) return "stop";
    if (!this.heard && elapsedMs >= this.o.noSpeechMs) return "stop";
    return elapsedMs >= this.o.maxMs ? "stop" : "continue";
  }
}
