/**
 * Phát hiện người dùng nói chen khi trợ lý đang đọc. Tiếng loa lọt vào mic tạo một "nền" ổn định; giọng người nói gần mic
 * vượt hẳn nền đó. Chỉ kích hoạt khi mức âm vượt ngưỡng liên tục đủ lâu, để tiếng gõ phím/ho một cái không ngắt lời.
 */
export interface BargeOptions { calibrateMs: number; holdMs: number; ratio: number; minRms: number }
export const BARGE_DEFAULTS: BargeOptions = { calibrateMs: 350, holdMs: 320, ratio: 2.6, minRms: 0.03 };

export class BargeDetector {
  private t = 0;
  private floor = 0;
  private n = 0;
  private above = 0;
  constructor(private o: BargeOptions = BARGE_DEFAULTS) {}

  get threshold() { return Math.max(this.o.minRms, this.floor * this.o.ratio); }

  /** Đưa một mẫu mức âm (RMS 0–1) kéo dài `dt` ms; trả true khi xác định là người đang nói chen. */
  push(rms: number, dt: number): boolean {
    this.t += dt;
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
}
