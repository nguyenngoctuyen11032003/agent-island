import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Hook chạy như hàm thường: đủ cho useVoice (chỉ dùng ref/state/callback).
const states: unknown[] = [];
vi.mock("react", () => ({
  useCallback: (f: unknown) => f, useRef: (v: unknown) => ({ current: v }), useEffect: () => undefined, useSyncExternalStore: () => 0,
  useState: (v: unknown) => [typeof v === "function" ? (v as () => unknown)() : v, (n: unknown) => { states.push(n); }],
}));
vi.mock("../../src/renderer/sound", () => ({ chime: vi.fn() }));
vi.mock("../../src/renderer/orbAudio", () => ({ orbAudio: { setMic: () => undefined, clearMic: () => undefined, tapAudio: async () => undefined, setTtsSim: () => undefined, boundary: () => undefined } }));

import { MicSession, record, TRANSCRIBE_TIMEOUT_MS, useVoice } from "../../src/renderer/voiceClient";

beforeEach(() => { states.length = 0; vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const block = (rms: number) => new Float32Array(1024).map((_, i) => (i % 2 ? rms : -rms));
function fakeSession() {
  let push: ((d: Float32Array) => void) | null = null;
  const s = {
    closed: false, rate: 16000, preroll: () => [] as Float32Array[], resume: vi.fn(), close: vi.fn(() => { s.closed = true; }),
    subscribe(f: (d: Float32Array) => void) { push = f; return () => { push = null; }; },
    /** Phát `ms` âm thanh đúng nhịp đồng hồ giả (một khối mỗi 64 ms). */
    async play(ms: number, rms: number) { for (let t = 0; t < ms; t += 64) { push?.(block(rms)); await vi.advanceTimersByTimeAsync(64); } },
  };
  return s;
}
const island = (transcribe: () => Promise<unknown> = async () => ({ ok: true, text: "" })) =>
  vi.stubGlobal("window", { island: { invoke: (c: string) => (c === "voice:transcribe" ? transcribe() : Promise.resolve({ mic: "", noise: false })), onVoice: () => () => {} } });

describe("record(): đồng hồ canh khi âm thanh không tới", () => {
  const start = async (s: ReturnType<typeof fakeSession>) => {
    island();
    const h = await record({ mic: "", noise: false }, () => {}, { session: s as never });
    const out: { rec?: unknown } = {};
    void h.done.then((r) => { out.rec = r; });
    return { h, out };
  };
  it("không một khối nào: thử đánh thức AudioContext, rồi kết thúc lượt với stalled và bỏ phiên mic", async () => {
    const s = fakeSession(), { out } = await start(s);
    await vi.advanceTimersByTimeAsync(2500);
    expect(s.resume).toHaveBeenCalled();
    expect(out.rec).toBeUndefined();
    await vi.advanceTimersByTimeAsync(3000);
    expect(out.rec).toMatchObject({ stalled: true, heard: false });
    expect(s.close).toHaveBeenCalled();
  });
  it("đang nói thì âm thanh ngừng tới: vẫn kết thúc và giữ phần đã nghe", async () => {
    const s = fakeSession(), { out } = await start(s);
    await s.play(512, 0.002); await s.play(1024, 0.08);
    await vi.advanceTimersByTimeAsync(5000);
    expect(out.rec).toMatchObject({ stalled: true, heard: true });
  });
  it("mic im lặng nhưng khối vẫn tới: KHÔNG bị coi là đứng (hạn thường lệ 8 s tự dừng)", async () => {
    const s = fakeSession(), { out } = await start(s);
    await s.play(9000, 0.001);
    expect(out.rec).toMatchObject({ heard: false });
    expect((out.rec as { stalled?: boolean }).stalled).toBeUndefined();
    expect(s.close).not.toHaveBeenCalled();
  });
  it("lượt đã kết thúc thì không còn đồng hồ nào chạy", async () => {
    const s = fakeSession(), { h } = await start(s);
    h.cancel();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("useVoice: lỗi có loại, không bao giờ kẹt", () => {
  async function turn(transcribe: () => Promise<unknown>, s = fakeSession(), say = true) {
    island(transcribe);
    const onText = vi.fn(), onProblem = vi.fn();
    const p = useVoice(onText, onProblem).start({ micDenied: "d", micStalled: "đứng", noSpeech: "n" }, { session: s as never });
    await vi.advanceTimersByTimeAsync(1);
    if (say) { await s.play(512, 0.002); await s.play(2048, 0.08); await s.play(4000, 0.002); }
    return { p, onText, onProblem };
  }
  it("main báo lỗi có mã → onProblem loại 'stt' kèm mã", async () => {
    const r = await turn(async () => ({ ok: false, code: "runtime-missing", message: "thiếu" }));
    await r.p;
    expect(r.onProblem).toHaveBeenCalledWith("thiếu", { kind: "stt", code: "runtime-missing" });
  });
  it("kênh IPC ném lỗi → vẫn báo, không kẹt ở 'đang chép lời'", async () => {
    const r = await turn(async () => { throw new Error("mất kênh"); });
    await r.p;
    expect(r.onProblem.mock.calls[0]![1]).toEqual({ kind: "stt", code: "stt-failed" });
    expect(states.at(-1)).toBe("idle");
  });
  it("nhận dạng không bao giờ trả lời → hết hạn tổng thể, báo 'timeout'", async () => {
    const r = await turn(() => new Promise(() => {}));
    await vi.advanceTimersByTimeAsync(TRANSCRIBE_TIMEOUT_MS + 100);
    await r.p;
    expect(r.onProblem.mock.calls[0]![1]).toEqual({ kind: "stt", code: "timeout" });
    expect(states.at(-1)).toBe("idle");
  });
  it("nhận dạng ra rỗng → 'silence' nhưng đánh dấu là whisper đã chạy", async () => {
    const r = await turn(async () => ({ ok: true, text: "" }));
    await r.p;
    expect(r.onProblem).toHaveBeenCalledWith("n", { kind: "silence", transcribed: true });
  });
  it("mic đứng, chưa nghe gì → 'stalled'", async () => {
    const r = await turn(async () => ({ ok: true, text: "x" }), fakeSession(), false);
    await vi.advanceTimersByTimeAsync(6000);
    await r.p;
    expect(r.onProblem).toHaveBeenCalledWith("đứng", { kind: "stalled" });
  });
});

describe("MicSession.open: getUserMedia treo", () => {
  const audio = (getUserMedia: () => Promise<unknown>) => {
    const node = () => ({ connect: () => {}, disconnect: () => {}, onaudioprocess: null, fftSize: 0, smoothingTimeConstant: 0 });
    const ctx = { state: "suspended", sampleRate: 16000, destination: {}, resume: vi.fn(async () => {}), close: vi.fn(async () => {}), createScriptProcessor: node, createAnalyser: node, createMediaStreamSource: node };
    vi.stubGlobal("AudioContext", class { constructor() { return ctx; } });
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia, enumerateDevices: async () => [] } });
    return ctx;
  };
  it("quá 10 s: báo 'stalled', đóng AudioContext; luồng mic tới muộn bị tắt ngay", async () => {
    let give!: (s: unknown) => void;
    const ctx = audio(() => new Promise((r) => (give = r)));
    const p = MicSession.open({ mic: "", noise: false });
    const failed = expect(p).rejects.toThrow("stalled");
    await vi.advanceTimersByTimeAsync(10_500);
    await failed;
    expect(ctx.close).toHaveBeenCalled();
    const stop = vi.fn();
    give({ getTracks: () => [{ stop }], getAudioTracks: () => [] });
    await vi.advanceTimersByTimeAsync(1);
    expect(stop).toHaveBeenCalled();
  });
  it("AudioContext đang treo (suspended) thì đánh thức", async () => {
    const ctx = audio(async () => ({ getTracks: () => [], getAudioTracks: () => [] }));
    const s = await MicSession.open({ mic: "", noise: false });
    expect(ctx.resume).toHaveBeenCalled();
    s.close();
  });
});
