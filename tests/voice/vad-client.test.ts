import { describe, expect, it, vi } from "vitest";
import { VadHost, type VadWorkerLike } from "../../src/renderer/vad-client";
import type { VadIn, VadOut } from "../../src/renderer/vad-worker";
import type { VadModel } from "../../src/core/stt-vad";

const z = (n: number) => new Float32Array(n);
/** Mô hình toàn số 0 (đúng kích thước): đủ để tính tại chỗ mà không cần tệp thật. */
const model: VadModel = { stft: z(256 * 129 * 2), conv: [[129, 128], [128, 64], [64, 64], [64, 128]].map(([i, o]) => ({ w: z(3 * i! * o!), b: z(o!) })), wih: z(128 * 128 * 4), whh: z(128 * 128 * 4), bih: z(512), bhh: z(512), outW: z(128), outB: 0 };
function fake() {
  const sent: VadIn[] = [];
  const w: VadWorkerLike = { postMessage: (m) => { sent.push(m); }, onmessage: null, onerror: null };
  const reply = (d: VadOut) => w.onmessage?.({ data: d } as MessageEvent<VadOut>);
  return { w, sent, reply };
}
const block = () => z(1024);

describe("VadHost: dò tiếng nói ở luồng riêng", () => {
  it("chưa sẵn sàng / không có Worker / tạo Worker ném lỗi → tính tại chỗ, chạy ngay", () => {
    const f = fake();
    for (const make of [() => f.w, () => null, () => { throw new Error("csp"); }]) {
      const s = new VadHost(model, new Uint8Array(1), make).open(), run = vi.fn();
      s.push(block(), run);
      expect(run).toHaveBeenCalledTimes(1);
      expect(s.vad.frame(z(512))).toBeCloseTo(0.5);
    }
  });
  it("luồng riêng: chạy đúng thứ tự và đúng xác suất của từng khối; hai lượt không lẫn nhau", () => {
    const f = fake(), h = new VadHost(model, new Uint8Array(1), () => f.w), log: string[] = [];
    f.reply({ type: "ready", ok: true });
    const a = h.open(), b = h.open();
    const take = (s: typeof a, n: string) => () => { log.push(`${n}:${s.vad.frame(z(512))},${s.vad.frame(z(512))}`); };
    a.push(block(), take(a, "a1")); b.push(block(), take(b, "b1")); a.push(block(), take(a, "a2"));
    expect(log).toEqual([]);
    const ids = f.sent.flatMap((m) => (m.type === "push" ? [m.id] : []));
    f.reply({ type: "probs", id: ids[0]!, p: [0.1, 0.2] }); f.reply({ type: "probs", id: ids[1]!, p: [0.7, 0.8] }); f.reply({ type: "probs", id: ids[0]!, p: [0.3, 0.4] });
    expect(log).toEqual(["a1:0.1,0.2", "b1:0.7,0.8", "a2:0.3,0.4"]);
  });
  it("kết thúc lượt rồi thì kết quả về muộn bị bỏ", () => {
    const f = fake(), h = new VadHost(model, new Uint8Array(1), () => f.w), run = vi.fn();
    f.reply({ type: "ready", ok: true });
    const s = h.open(); s.push(block(), run); s.end(); s.end();
    f.reply({ type: "probs", id: 1, p: [1, 1] });
    expect(run).not.toHaveBeenCalled();
    expect(f.sent.filter((m) => m.type === "end")).toHaveLength(1);
  });
  it("luồng riêng chết giữa lượt: khối đang chờ được tính tại chỗ, các lượt sau cũng vậy", () => {
    const f = fake(), h = new VadHost(model, new Uint8Array(1), () => f.w), seen: number[] = [];
    f.reply({ type: "ready", ok: true });
    const s = h.open(), run = () => { seen.push(s.vad.frame(z(512))); };
    s.push(block(), run); s.push(block(), run);
    f.w.onerror?.(undefined as never);
    expect(seen).toHaveLength(2);
    s.push(block(), run);
    expect(seen).toHaveLength(3);
    const n = f.sent.length, r2 = vi.fn();
    h.open().push(block(), r2);
    expect(r2).toHaveBeenCalled();
    expect(f.sent.length).toBe(n);
  });
  it("luồng riêng im lặng quá 2 giây mà không báo lỗi: chuyển sang tính tại chỗ, không treo lượt nói", () => {
    let now = 0;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
    try {
      const f = fake(), end = vi.fn(), h = new VadHost(model, new Uint8Array(1), () => ({ ...f.w, terminate: end, set onmessage(v: VadWorkerLike["onmessage"]) { f.w.onmessage = v; } })), run = vi.fn();
      f.reply({ type: "ready", ok: true });
      const s = h.open();
      now = 60_000; s.push(block(), run); // im lặng TRƯỚC khi có khối chờ không tính
      now += 1500; s.push(block(), run);
      expect(run).not.toHaveBeenCalled();
      now += 600; s.push(block(), run);
      expect(run).toHaveBeenCalledTimes(3);
      expect(end).toHaveBeenCalledTimes(1);
    } finally { clock.mockRestore(); }
  });
  it("luồng riêng không đọc được mô hình → không dùng", () => {
    const f = fake(), h = new VadHost(model, new Uint8Array(1), () => f.w), run = vi.fn();
    f.reply({ type: "ready", ok: false });
    h.open().push(block(), run);
    expect(run).toHaveBeenCalled();
  });
});
