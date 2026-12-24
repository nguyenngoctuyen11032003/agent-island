import { describe, expect, it } from "vitest";
import { silenceFor, TurnTracker, type FrameVad } from "../../src/core/stt-turn";

const BLOCK = 1024, MS = 64;
/** VAD giả: "biên độ" mẫu đầu khung quyết định xác suất, để thử riêng phần quyết định. Dấu âm = không phải tiếng nói (ồn, nhạc). */
const vad: FrameVad = { frame: (x) => (x[0]! > 0 ? 0.9 : 0.05), reset() {} };
const block = (rms: number, speech: boolean) => { const b = new Float32Array(BLOCK).fill(rms); if (!speech) b.fill(-rms); return b; };
type Part = [ms: number, rms: number, speech: boolean];
function run(parts: Part[], o: Partial<ConstructorParameters<typeof TurnTracker>[0]> = {}, onFire?: (t: TurnTracker, id: number, now: number) => void) {
  const t = new TurnTracker({ maxMs: 30_000, vad, ...o });
  let now = 0;
  const fires: number[] = [];
  for (const [ms, rms, sp] of parts) for (let k = 0; k < Math.round(ms / MS); k++) {
    now += MS;
    if (t.push(block(rms, sp)) === "stop") return { t, stop: now, fires };
    const id = t.fire();
    if (id) { fires.push(now); onFire?.(t, id, now); }
  }
  return { t, stop: -1, fires };
}
const QUIET: Part = [6000, 0.004, false];

describe("TurnTracker: điểm dừng theo Silero VAD", () => {
  it("giọng rất nhỏ (RMS 0,008, dưới ngưỡng mức âm cũ 0,01) vẫn được nghe trọn câu", () => {
    const r = run([[400, 0.004, false], [3000, 0.008, true], QUIET]);
    expect(r.t.heard).toBe(true);
    expect(r.stop).toBeGreaterThan(3400 + 1400);
    expect(r.stop).toBeLessThan(3400 + 1700);
  });
  it("đoạn nói nhỏ dần giữa câu không bị coi là im lặng", () => {
    const r = run([[1000, 0.05, true], [2500, 0.012, true], [1000, 0.05, true], QUIET]);
    expect(r.stop).toBeGreaterThan(4500 + 1400);
  });
  it("tiếng ồn to nhưng không phải lời nói: không tính là đã nói, dừng sau noSpeechMs", () => {
    const r = run([[12_000, 0.08, false]]);
    expect(r.t.heard).toBe(false);
    expect(r.stop).toBeGreaterThanOrEqual(8000);
    expect(r.stop).toBeLessThan(8000 + 2 * MS);
  });
  it("một tiếng bật ngắn (< 190 ms) không mở lượt nói", () => {
    expect(run([[300, 0.004, false], [128, 0.1, true], [3000, 0.004, false]]).t.heard).toBe(false);
  });
  it("nói xong mà phía sau còn tiếng tivi nhỏ hơn hẳn: vẫn dừng, không ghi tới hết giờ", () => {
    const r = run([[400, 0.004, false], [2500, 0.05, true], [10_000, 0.006, true]]);
    expect(r.stop).toBeGreaterThan(0);
    expect(r.stop).toBeLessThan(2900 + 2200);
  });
  it("đã biết mức giọng người dùng từ lượt trước: tiếng tivi nhỏ hơn hẳn không mở lượt nói", () => {
    const r = run([[9000, 0.015, true]], { voiceLevel: 0.05 });
    expect(r.t.heard).toBe(false);
    expect(r.t.nextVoiceLevel).toBeLessThan(0.05); // người dùng ngồi lùi ra thật thì vài lượt sau vẫn nghe lại được
    expect(run([[400, 0.004, false], [2000, 0.025, true], QUIET], { voiceLevel: 0.05 }).t.heard).toBe(true);
  });
  it("quãng nghĩ 1 giây giữa câu không cắt câu, kể cả khi phần đầu đã trọn ý", () => {
    const r = run([[400, 0.004, false], [1000, 0.05, true], [1000, 0.004, false], [1000, 0.05, true], QUIET], { smart: true }, (t, id) => t.onSpec(id, "Mở YouTube."));
    expect(r.stop).toBeGreaterThan(3400);
  });
  it("tivi nói trước, người dùng nói một câu ngắn to hơn rồi thôi: dừng theo người dùng", () => {
    const r = run([[1500, 0.007, true], [600, 0.06, true], [15_000, 0.007, true]]);
    expect(r.stop).toBeGreaterThan(2100 + 1000);
    expect(r.stop).toBeLessThan(2100 + 1800);
  });
  it("chưa có mô hình VAD: dùng cách đo mức âm như trước", () => {
    const r = run([[400, 0.002, false], [2500, 0.08, true], QUIET], { vad: null });
    expect(r.t.heard).toBe(true);
    expect(r.stop).toBeGreaterThan(2900 + 1400);
  });
  it("khối âm thanh lẻ (không chia hết cho 512) vẫn tính đúng thời gian", () => {
    const t = new TurnTracker({ maxMs: 30_000, vad });
    let n = 0, stop = -1;
    while (n < 16000 * 8) { const d = new Float32Array(700).fill(n < 16000 * 2 ? 0.05 : -0.004); n += 700; if (t.push(d) === "stop") { stop = n / 16; break; } }
    expect(stop).toBeGreaterThan(2000 + 1400);
    expect(stop).toBeLessThan(2000 + 1700);
  });
});

describe("TurnTracker: nhận dạng chạy trước và dừng theo nội dung (chế độ nói trực tiếp)", () => {
  const say: Part[] = [[400, 0.004, false], [2000, 0.05, true]];
  it("câu đã trọn ý và im lặng đủ → dừng sớm hơn hẳn 1,5 s", () => {
    const r = run([...say, QUIET], { smart: true }, (t, id) => t.onSpec(id, "Mở YouTube bật phim hoạt hình."));
    expect(r.t.valid).toBe(true);
    expect(r.stop - 2400).toBeGreaterThanOrEqual(1050);
    expect(r.stop - 2400).toBeLessThan(1300);
  });
  it("câu còn dở (“… và”) → chờ lâu hơn mức thường để người nói nghĩ tiếp", () => {
    const r = run([...say, QUIET], { smart: true }, (t, id) => t.onSpec(id, "Xóa con mèo đi và"));
    expect(r.stop - 2400).toBeGreaterThan(2000);
    expect(r.stop - 2400).toBeLessThan(2700);
  });
  it("người nói nói tiếp sau khi chữ chạy trước đã về: bỏ chữ cũ, không dừng, gửi lại ở lần ngừng sau", () => {
    const r = run([...say, [700, 0.004, false], [1500, 0.05, true], QUIET], { smart: true }, (t, id) => t.onSpec(id, "Mở Chrome."));
    expect(r.fires.length).toBe(2);
    expect(r.stop).toBeGreaterThan(400 + 2000 + 700 + 1500 + 850);
  });
  it("kết quả của lần gửi cũ về muộn không được dùng cho câu đã nói thêm", () => {
    const t = new TurnTracker({ maxMs: 30_000, vad, smart: true });
    const feed = (ms: number, rms: number, sp: boolean) => { let id = 0; for (let k = 0; k < Math.round(ms / MS); k++) { t.push(block(rms, sp)); id = t.fire() || id; } return id; };
    feed(2000, 0.05, true);
    const id = feed(500, 0.004, false);
    expect(id).toBeGreaterThan(0);
    feed(1000, 0.05, true);
    t.onSpec(id, "Mở Chrome.");
    expect(t.valid).toBe(false);
  });
  it("lần gửi trước chưa về thì chưa gửi tiếp (máy chậm không bị dồn việc)", () => {
    const r = run([...say, [600, 0.004, false], [800, 0.05, true], [600, 0.004, false], [800, 0.05, true], QUIET], { smart: true });
    expect(r.fires.length).toBe(1);
  });
  it("không bật smart (đọc chính tả, ghi chú): giữ nguyên 1,5 s dù câu đã trọn", () => {
    const r = run([...say, QUIET], {}, (t, id) => t.onSpec(id, "Mở YouTube."));
    expect(r.stop - 2400).toBeGreaterThan(1400);
  });
});

describe("silenceFor: cần chờ bao lâu sau câu này", () => {
  it.each(["Dừng lại.", "Vẽ thêm con gà", "Mở Notepad.", "Hôm nay thời tiết thế nào?", "Stop."])("trọn ý: %s", (s) => expect(silenceFor(s)).toBeLessThan(1200));
  it.each(["Xóa con mèo đi và", "Nhắc tôi", "Mở", "Tôi muốn", "Gửi cho mẹ là", "Để mình xem...", "Open the"])("còn dở: %s", (s) => expect(silenceFor(s)).toBeGreaterThan(2000));
  // "cho tôi / giúp mình" ở cuối một câu đã đủ ý không phải là câu dở: trước đây "Mở Chrome cho tôi." chờ tới 2,3 s.
  it.each(["Mở Chrome cho tôi.", "Dọn nhánh và worktree cho tôi.", "Mở Zalo giúp tôi.", "Tắt nhạc giúp mình", "Chạy kiểm thử cho mình.", "Mở Chrome giúp tôi với.", "Bạn mở Zalo giúp mình"])("lời nhờ ở cuối câu đủ ý: %s", (s) => expect(silenceFor(s)).toBeLessThan(1200));
  it.each(["Giúp tôi", "Mở giúp tôi", "Gửi cho mình", "Bạn có thể giúp tôi", "Trợ lý ơi giúp mình với", "Nhắc mình"])("câu chỉ có lời nhờ → còn dở: %s", (s) => expect(silenceFor(s)).toBeGreaterThan(2000));
  it.each(["", "Mở Chrome,"])("không chắc → mức thường: %s", (s) => expect(silenceFor(s)).toBe(1500));
});
