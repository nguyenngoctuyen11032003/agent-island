import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Phiên mic giả: đẩy từng khối 64 ms vào `record()` như MicSession, không mở mic. */
function fakeSession() {
  let push: (d: Float32Array) => void = () => {};
  return {
    closed: false, rate: 16000, preroll: () => [], close() {},
    subscribe(f: (d: Float32Array) => void) { push = f; return () => { push = () => {}; }; },
    async play(ms: number, rms: number) { for (let t = 0; t < ms; t += 64) { push(new Float32Array(1024).map((_, i) => (i % 2 ? rms : -rms))); await Promise.resolve(); } },
  };
}
type Cb = (ev: unknown) => void;
const invoked: string[] = [];
const subs: Cb[] = [];
beforeEach(() => {
  vi.resetModules(); invoked.length = 0; subs.length = 0;
  vi.stubGlobal("window", { island: { invoke: async (c: string) => { invoked.push(c); return true; }, onVoice: (f: Cb) => { subs.push(f); return () => {}; } } });
});
afterEach(() => vi.unstubAllGlobals());

async function turn(smart: boolean, text: string) {
  const { record } = await import("../../src/renderer/voiceClient");
  const s = fakeSession();
  const speculate = vi.fn(async () => ({ ok: true, text }));
  const h = await record({ mic: "", noise: false }, () => {}, { session: s as never, smart, speculate });
  let ended = false;
  void h.done.then(() => { ended = true; });
  await s.play(512, 0.002); await s.play(2048, 0.08);
  let quiet = 0;
  while (!ended && quiet < 5000) { await s.play(64, 0.002); quiet += 64; await new Promise((r) => setImmediate(r)); }
  return { quiet, rec: await h.done, calls: speculate.mock.calls.length };
}

describe("record(): một lượt nói trọn vẹn qua phiên mic giả", () => {
  it("nói trực tiếp, câu đã trọn: dừng sớm và dùng luôn chữ chạy trước", async () => {
    const r = await turn(true, "Dừng lại.");
    expect(r.quiet).toBeLessThan(1400);
    expect(r.quiet).toBeGreaterThan(1000);
    expect(r.calls).toBe(1);
    expect(await r.rec!.spec).toEqual({ ok: true, text: "Dừng lại." });
  });
  it("đọc chính tả: vẫn chờ 1,5 s", async () => {
    expect((await turn(false, "Dừng lại.")).quiet).toBeGreaterThan(1450);
  });
  it("chỉ đăng ký nhận mô hình một lần; gói hỏng không làm hỏng lượt ghi", async () => {
    await turn(true, "Dừng lại.");
    expect(subs.length).toBe(1);
    expect(() => subs[0]!({ type: "vad-model", bytes: new Uint8Array(10) })).not.toThrow();
  });
});

describe("voice.warm(): gửi mô hình dò tiếng nói cho cửa sổ", () => {
  it("có tệp → phát sự kiện vad-model kèm nội dung; chưa có → im lặng", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vad-warm-"));
    vi.stubEnv("AGENT_ISLAND_VOICE_DIR", dir);
    try {
      const { createVoice } = await import("../../src/main/modules/voice");
      const evs: Array<{ type: string; bytes?: Uint8Array }> = [];
      const v = createVoice((e) => evs.push(e as never));
      const prefs = { lang: "vi", quality: "auto", gpu: false } as const;
      v.warm(prefs);
      expect(evs.filter((e) => e.type === "vad-model")).toEqual([]);
      writeFileSync(join(dir, "ggml-silero-v6.2.0.bin"), Buffer.from([1, 2, 3]));
      v.warm(prefs);
      expect([...evs.find((e) => e.type === "vad-model")!.bytes!]).toEqual([1, 2, 3]);
    } finally { vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }); }
  });
});
