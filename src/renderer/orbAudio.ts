import { bandsFromSpectrum, NoiseFloor, ORB_BARS, simulatedSpeech, type Bands } from "../core/orb-model";

/**
 * Cầu nối âm thanh THẬT cho quả cầu trò chuyện (không có React, không re-render):
 *  - "mic": AnalyserNode gắn vào luồng mic ĐANG MỞ của MicSession (không mở mic thứ hai).
 *  - "tts": AnalyserNode trên đầu ra của giọng Piper (<audio> qua MediaElementSource) — phổ THẬT của tiếng đang phát.
 *  - giọng hệ điều hành (speechSynthesis) KHÔNG tách được luồng ra phân tích: dùng đường bao GIẢ LẬP (simulatedSpeech) bật/tắt
 *    theo onstart/onend, mỗi ranh giới từ (onboundary) làm "nảy" thêm. Đây là xấp xỉ có kiểm soát, không phải âm thật.
 *  - Thử nghiệm: window.__AGENT_ISLAND_MOCK_AUDIO__ = (tSec, role) => Bands & { bars? } (chỉ do harness/test gán).
 */
export type OrbRole = "mic" | "tts";
export interface OrbSample { bands: Bands; bars: Float32Array; source: "analyser" | "sim" | "mock" | "none" }
type MockFn = (t: number, role: OrbRole, bars: Float32Array) => Bands;

class OrbAudioBus {
  private mic: AnalyserNode | null = null;
  private tts: AnalyserNode | null = null;
  private ttsSim = false;
  private boundaryAt = -9;
  private bytes = { mic: new Uint8Array(0), tts: new Uint8Array(0) };
  private ttsCtx: AudioContext | null = null;
  private gates = { mic: new NoiseFloor(4 + ORB_BARS), tts: new NoiseFloor(4 + ORB_BARS) };
  private lastRead = 0;

  setMic(a: AnalyserNode | null) { this.mic = a; if (a) this.bytes.mic = new Uint8Array(a.frequencyBinCount); }
  clearMic(a: AnalyserNode) { if (this.mic === a) this.mic = null; }
  setTtsSim(on: boolean) { this.ttsSim = on; }
  /** Một ranh giới từ của giọng hệ điều hành: nhịp nảy. */
  boundary() { this.boundaryAt = performance.now() / 1000; }
  get hasMic() { return !!this.mic; }

  /**
   * Gắn bộ phân tích vào <audio> đang phát (Piper). Chỉ khi AudioContext thật sự "running" mới nối (nối vào ctx đang treo sẽ câm tiếng);
   * không được thì để <audio> phát thẳng như cũ và quả cầu dùng đường bao giả lập.
   */
  async tapAudio(el: HTMLAudioElement): Promise<void> {
    try {
      this.ttsCtx ??= new AudioContext();
      const ctx = this.ttsCtx;
      if (ctx.state !== "running") await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 250))]);
      if (ctx.state !== "running") { this.ttsSim = true; return; }
      const src = ctx.createMediaElementSource(el);
      const an = ctx.createAnalyser();
      an.fftSize = 512; an.smoothingTimeConstant = 0.35;
      src.connect(an); an.connect(ctx.destination);
      this.tts = an; this.bytes.tts = new Uint8Array(an.frequencyBinCount);
      this.ttsSim = false;
      const off = () => { if (this.tts === an) this.tts = null; try { src.disconnect(); an.disconnect(); } catch { /* đã gỡ */ } };
      el.addEventListener("ended", off, { once: true }); el.addEventListener("error", off, { once: true }); el.addEventListener("pause", off, { once: true });
    } catch { this.ttsSim = true; }
  }

  private td: Float32Array | null = null;
  /** RMS thời gian thực (0..1) của tiếng loa đang phát ở ĐẦU RA (chỉ có với giọng Piper); undefined nếu không đo được. Dùng cho nói chen có nhận biết tiếng vọng. */
  ttsRms(): number | undefined {
    const an = this.tts;
    if (!an) return undefined;
    if (!this.td || this.td.length !== an.fftSize) this.td = new Float32Array(an.fftSize);
    an.getFloatTimeDomainData(this.td as Float32Array<ArrayBuffer>);
    let sum = 0;
    for (let i = 0; i < this.td.length; i++) sum += this.td[i]! * this.td[i]!;
    return Math.sqrt(sum / this.td.length);
  }

  private readonly sample: OrbSample = { bands: { level: 0, low: 0, mid: 0, high: 0 }, bars: new Float32Array(ORB_BARS), source: "none" };
  /** Đọc mẫu hiện tại (đối tượng dùng lại; gọi tối đa 1 lần/khung). */
  read(role: OrbRole, tSec: number): OrbSample {
    const s = this.sample;
    const mock = (globalThis as { __AGENT_ISLAND_MOCK_AUDIO__?: MockFn }).__AGENT_ISLAND_MOCK_AUDIO__;
    if (mock) { s.bands = mock(tSec, role, s.bars); s.source = "mock"; return s; }
    const an = role === "mic" ? this.mic : this.tts;
    if (an) {
      const buf = role === "mic" ? this.bytes.mic : this.bytes.tts;
      an.getByteFrequencyData(buf as Uint8Array<ArrayBuffer>);
      bandsFromSpectrum(buf, an.context.sampleRate, an.fftSize, s.bars, s.bands);
      // Cổng ồn nền thích nghi: im lặng thì đứng yên, giọng nói mới nổi lên.
      const now = performance.now(), dt = Math.min(0.2, Math.max(0.001, (now - this.lastRead) / 1000)); this.lastRead = now;
      const g = this.gates[role], b = s.bands;
      b.low = g.gate(0, b.low, dt); b.mid = g.gate(1, b.mid, dt); b.high = g.gate(2, b.high, dt); b.level = g.gate(3, b.level, dt);
      for (let i = 0; i < s.bars.length; i++) s.bars[i] = g.gate(4 + i, s.bars[i]!, dt);
      s.source = "analyser";
      return s;
    }
    if (role === "tts" && this.ttsSim) {
      simulatedSpeech(tSec, s.bands);
      const kick = Math.max(0, 1 - (performance.now() / 1000 - this.boundaryAt) / 0.18);
      s.bands.level = Math.min(1, s.bands.level * 0.8 + kick * 0.45); s.bands.low = Math.min(1, s.bands.low + kick * 0.3);
      for (let i = 0; i < s.bars.length; i++) s.bars[i] = Math.min(1, s.bands.level * (1 - (i / s.bars.length) * 0.75) * (0.7 + 0.3 * Math.sin(tSec * 9 + i * 1.7)));
      s.source = "sim";
      return s;
    }
    s.bands.level = s.bands.low = s.bands.mid = s.bands.high = 0; s.bars.fill(0); s.source = "none";
    return s;
  }
}

export const orbAudio = new OrbAudioBus();
