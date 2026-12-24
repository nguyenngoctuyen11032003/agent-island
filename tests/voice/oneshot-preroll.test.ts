import { afterEach, describe, expect, it, vi } from "vitest";

// Hook chạy như hàm thường: đủ cho useVoice (chỉ dùng ref/state/callback).
vi.mock("react", () => ({
  useCallback: (f: unknown) => f, useRef: (v: unknown) => ({ current: v }), useEffect: () => undefined, useSyncExternalStore: () => 0,
  useState: (v: unknown) => [typeof v === "function" ? (v as () => unknown)() : v, () => undefined],
}));
vi.mock("../../src/renderer/sound", () => ({ chime: vi.fn() }));
vi.mock("../../src/renderer/orbAudio", () => ({ orbAudio: { setMic: () => undefined, clearMic: () => undefined } }));

import { MicSession, useVoice } from "../../src/renderer/voiceClient";
import { subscribeAudioBusy } from "../../src/renderer/audio-busy";
import { chime } from "../../src/renderer/sound";

const g = globalThis as unknown as Record<string, unknown>;
afterEach(() => { vi.restoreAllMocks(); delete g.window; });

/** Một lượt bấm phím tắt: mic tự mở, nói một câu rồi im; `reply` là kết quả voice:transcribe. */
async function oneShot(reply: Record<string, unknown>) {
  g.window = { island: { invoke: async (c: string) => (c === "voice:transcribe" ? reply : { mic: "", noise: false }), onVoice: () => () => {} } };
  let push: (d: Float32Array) => void = () => {};
  const preroll = vi.fn((_ms: number) => [] as Float32Array[]);
  const session = { closed: false, rate: 16000, preroll, close: vi.fn(), subscribe: (f: (d: Float32Array) => void) => { push = f; return () => { push = () => {}; }; } };
  vi.spyOn(MicSession, "open").mockResolvedValue(session as never);
  const onText = vi.fn(), onProblem = vi.fn();
  let done = false;
  const p = useVoice(onText, onProblem).start({ micDenied: "d", noSpeech: "n" }).then(() => { done = true; });
  await new Promise((r) => setTimeout(r, 220));
  const play = (ms: number, rms: number) => { for (let t = 0; t < ms && !done; t += 64) push(new Float32Array(1024).map((_, i) => (i % 2 ? rms : -rms))); };
  play(512, 0.002); play(2048, 0.08); play(4000, 0.002);
  await p;
  return { preroll, session, onText };
}

describe("lượt một câu (phím tắt / nút mic)", () => {
  it("lấy lại một đoạn ngắn trước lúc bắt đầu ghi để không mất âm đầu câu", async () => {
    const r = await oneShot({ ok: true, text: "Mở Notepad" });
    expect(r.preroll).toHaveBeenCalledTimes(1);
    const ms = r.preroll.mock.calls[0]![0];
    expect(ms).toBeGreaterThanOrEqual(80);
    expect(ms).toBeLessThanOrEqual(140); // ngắn hơn ngưỡng 192 ms: tiếng bíp một mình không thể được tính là đã nói
    expect(r.session.close).toHaveBeenCalled();
    expect(r.onText.mock.calls[0]).toEqual(["Mở Notepad"]);
  });
  it("âm báo của island bị giữ từ lúc mở mic: không đè lên tiếng bíp 'nói đi'", async () => {
    let busy = false;
    const off = subscribeAudioBusy((b) => { busy = b; });
    const at: boolean[] = [];
    vi.mocked(chime).mockImplementation(() => { at.push(busy); });
    await oneShot({ ok: true, text: "Mở Notepad" });
    expect(at).toEqual([true]);
    expect(busy).toBe(false);
    off();
  });
  it("câu nghe không chắc: chuyển cờ lowTrust cho giao diện", async () => {
    const r = await oneShot({ ok: true, text: "Mở Notepad", lowTrust: true });
    expect(r.onText.mock.calls[0]).toEqual(["Mở Notepad", { lowTrust: true }]);
  });
});
