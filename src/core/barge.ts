/**
 * Phát hiện người dùng nói chen khi trợ lý đang đọc. Tiếng loa lọt vào mic tạo một "nền" ổn định; giọng người nói gần mic
 * vượt hẳn nền đó. Chỉ kích hoạt khi mức âm vượt ngưỡng liên tục đủ lâu, để tiếng gõ phím/ho một cái không ngắt lời.
 */
export interface BargeOptions { calibrateMs: number; holdMs: number; ratio: number; minRms: number }
/** Hệ số trên (nền ồn + tiếng vọng dự đoán): hệ số vọng đã học nên không cần dư địa lớn như khi chỉ đoán theo nền. */
const ECHO_RATIO = 1.6;
/**
 * Sàn khi biết mức loa: tiếng vọng đã được trừ theo dự đoán nên không cần sàn cao 0,03. Ghi âm thật của máy này: lời nói bình thường chỉ
 * RMS 0,01–0,09, tức phần lớn không vượt nổi 0,03 và người dùng không chen được.
 */
const ECHO_MIN_RMS = 0.012;
export const BARGE_DEFAULTS: BargeOptions = { calibrateMs: 350, holdMs: 320, ratio: 2.6, minRms: 0.03 };

export class BargeDetector {
  private t = 0;
  private floor = 0;
  private n = 0;
  private above = 0;
  // Chế độ nhận biết tiếng vọng (có tham chiếu mức loa): hệ số vọng mic/loa ước lượng liên tục + nền ồn lúc loa im.
  private coup = 0;
  private coupN = 0;
  private noise = 0;
  private refEnv = 0;
  constructor(private o: BargeOptions = BARGE_DEFAULTS) {}

  get threshold() { return Math.max(this.o.minRms, this.floor * this.o.ratio); }

  /** Ngưỡng khi biết mức loa hiện tại `ref` (RMS 0–1): tiếng vọng dự kiến = hệ số × ref, theo kịp loa to/nhỏ đột ngột. */
  thresholdWith(ref: number) { return Math.max(Math.min(this.o.minRms, ECHO_MIN_RMS), ECHO_RATIO * (this.noise + this.coup * ref)); }

  /**
   * Đưa một mẫu mức âm (RMS 0–1) kéo dài `dt` ms; trả true khi xác định là người đang nói chen.
   * `ref` (tuỳ chọn): mức RMS tiếng loa đang phát đo trực tiếp ở đầu ra — khi có, tiếng vọng được dự đoán theo ref nên loa đổi âm lượng đột ngột không bị nhầm là người nói. */
  push(rms: number, dt: number, ref?: number): boolean {
    this.t += dt;
    if (ref !== undefined) return this.pushEcho(rms, dt, ref);
    if (this.t <= this.o.calibrateMs) { this.floor = (this.floor * this.n + rms) / (this.n + 1); this.n++; return false; }
    if (rms > this.threshold) {
      this.above += dt;
      return this.above >= this.o.holdMs;
    }
    this.above = Math.max(0, this.above - dt * 2);
    // Nền theo dõi chậm (tiếng loa to/nhỏ dần) nhưng không học từ những đoạn vượt ngưỡng.
    this.floor = this.floor * 0.97 + rms * 0.03;
    return false;
  }

  private pushEcho(rms: number, dt: number, ref0: number): boolean {
    // Đường bao giữ đỉnh của mức loa: mic nghe tiếng loa trễ chút (không khí + bộ đệm) nên không so từng khối một.
    this.refEnv = Math.max(ref0, this.refEnv * 0.8);
    const ref = this.refEnv;
    const learn = (above: boolean) => {
      if (above) return;
      if (ref > 0.004) { this.coupN++; this.coup += (rms / ref - this.coup) * Math.max(0.04, 1 / this.coupN); }
      else this.noise += (rms - this.noise) * 0.1;
    };
    if (this.t <= this.o.calibrateMs) { learn(false); return false; }
    if (rms > this.thresholdWith(ref)) { this.above += dt; learn(true); return this.above >= this.o.holdMs; }
    this.above = Math.max(0, this.above - dt * 2);
    learn(false);
    return false;
  }
}
