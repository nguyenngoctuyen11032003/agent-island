import { orbAudio } from "./orbAudio";
import { holdAudio } from "./audio-busy";
import { traceMark } from "./assistant/voice-trace";
import { prepareForSpeech } from "../core/tts-normalize-vi";

/**
 * Đọc to từng câu, xếp hàng; báo khi đã đọc xong hết.
 * Tiếng Việt: dùng giọng Piper offline (nếu đã cài) qua IPC, phát bằng <audio>. Còn lại: giọng của hệ điều hành.
 * Câu kế tiếp được tổng hợp trước trong lúc câu hiện tại đang phát, nên không có khoảng lặng giữa câu.
 */
export class Speaker {
  /** Cập nhật từ snapshot: giọng Piper tiếng Việt đã sẵn sàng. */
  static piperReady = false;
  /** Công tắc khẩn AGENT_ISLAND_TTS_RAW=1 (main báo qua snapshot): giọng hệ điều hành cũng đọc nguyên văn. Piper do main tự xử lý. */
  static rawText = false;
  private queue = 0;
  private idleCbs: Array<() => void> = [];
  private gen = 0;
  private chain: Promise<void> = Promise.resolve();
  private audio: HTMLAudioElement | null = null;
  rate = 1;
  /** Đang đọc: âm báo của island chờ tới khi đọc xong. */
  private release: (() => void) | undefined;
  private busyMark() {
    if (this.queue > 0) this.release ??= holdAudio();
    else { this.release?.(); this.release = undefined; }
  }
  constructor(private lang: "vi" | "en") {}

  private usePiper() { return this.lang === "vi" && Speaker.piperReady; }
  voice(): SpeechSynthesisVoice | undefined {
    return (window.speechSynthesis?.getVoices() ?? []).find((v) => v.lang.toLowerCase().startsWith(this.lang));
  }
  available() { return this.usePiper() || !!this.voice(); }
  get busy() { return this.queue > 0; }

  say(text: string) {
    if (!text.trim()) return;
    if (this.usePiper()) return this.sayPiper(text);
    const v = this.voice();
    if (!v) return;
    // Giọng hệ điều hành tự đọc số/từ đúng ngôn ngữ của nó; chỉ dọn ký hiệu, markdown, emoji, URL (cổng chung với Piper).
    const spoken = prepareForSpeech(text, this.lang, { os: true, raw: Speaker.rawText });
    if (!spoken) return;
    const u = new SpeechSynthesisUtterance(spoken);
    u.voice = v; u.lang = v.lang; u.rate = this.rate;
    this.queue++;
    this.busyMark();
    // Sự kiện của câu thuộc thế hệ đã bị cancel() đến muộn thì bỏ qua: cancel() đã đặt lại hàng đợi, trừ thêm sẽ làm hàng đợi của câu MỚI bị hụt.
    const gen = this.gen;
    const end = () => { if (gen === this.gen) this.done(); };
    // Giọng hệ điều hành không tách được luồng âm thanh: quả cầu dùng đường bao GIẢ LẬP, nảy theo ranh giới từ (xem orbAudio.ts).
    u.onstart = () => { if (gen !== this.gen) return; traceMark("play"); orbAudio.setTtsSim(true); };
    u.onboundary = () => orbAudio.boundary();
    u.onend = () => { if (gen === this.gen && this.queue <= 1) orbAudio.setTtsSim(false); end(); };
    u.onerror = () => { if (gen === this.gen && this.queue <= 1) orbAudio.setTtsSim(false); end(); };
    window.speechSynthesis.speak(u);
  }

  private sayPiper(text: string) {
    const g = this.gen;
    this.queue++;
    this.busyMark();
    // Tổng hợp ngay (song song với câu đang phát), phát theo đúng thứ tự.
    const wav = window.island.invoke<{ ok: boolean; wav?: Uint8Array; ms?: number }>("tts:speak", text)
      .then((r) => { traceMark("wav", r.ms !== undefined ? { synthMs: r.ms, chars: text.length } : undefined); return r; })
      .catch(() => ({ ok: false } as { ok: boolean; wav?: Uint8Array }));
    this.chain = this.chain.then(async () => {
      const r = await wav;
      if (g !== this.gen) return; // đã cancel(): hàng đợi đã được đặt lại, không trừ nữa
      if (!r.ok || !r.wav) return this.done();
      const url = URL.createObjectURL(new Blob([r.wav as BlobPart], { type: "audio/wav" }));
      await new Promise<void>((res) => {
        const a = new Audio(url);
        a.playbackRate = this.rate;
        this.audio = a;
        const fin = () => {
          // Nhả bộ giải mã và bộ đệm ngay: thẻ đã nối vào AudioContext được giữ rất lâu, mỗi câu đọc để lại gần 1 MB.
          a.onended = a.onerror = a.onpause = null;
          a.removeAttribute?.("src"); a.load?.();
          URL.revokeObjectURL(url); if (this.audio === a) this.audio = null; res();
        };
        a.onended = fin; a.onerror = fin; a.onpause = () => { if (a.currentTime < a.duration) fin(); };
        // Nối bộ phân tích phổ THẬT của tiếng đang phát cho quả cầu TRƯỚC khi phát (không nối được thì <audio> phát thẳng như cũ).
        a.addEventListener("playing", () => traceMark("play"), { once: true });
        // cancel() trong lúc đang nối bộ phân tích: pause() trên tiếng chưa phát không có tác dụng, phải chặn play() ở đây.
        void orbAudio.tapAudio(a).then(() => (g === this.gen ? a.play() : fin())).catch(fin);
      });
      if (g === this.gen) this.done();
    });
  }

  private done() { this.queue = Math.max(0, this.queue - 1); this.busyMark(); if (this.queue === 0) this.notify(); }

  /** Ngắt ngay (người dùng chạm để nói chen / đóng chế độ giọng nói). */
  cancel() {
    this.gen++;
    this.queue = 0;
    this.busyMark();
    this.audio?.pause(); this.audio = null;
    this.chain = Promise.resolve();
    window.speechSynthesis?.cancel();
    orbAudio.setTtsSim(false);
    this.notify();
  }

  /** Gọi một lần khi hàng đợi trống (ngay nếu đang trống). */
  whenIdle(cb: () => void) { if (this.queue === 0) cb(); else this.idleCbs.push(cb); }
  private notify() { const c = this.idleCbs; this.idleCbs = []; c.forEach((f) => f()); }
}
