import { closeSync, ftruncateSync, mkdirSync, mkdtempSync, openSync, rmSync, writeFileSync } from "node:fs";
import { EventEmitter } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { encodeWav16 } from "../../src/core/audio";
import { doubtful, isLongOnly, isLowTrust, nextUserPeak, type TrustInput } from "../../src/core/stt-trust";

const clear: TrustInput = { peak: 0.4, speechMs: 2000, avgLogprob: -0.2, noSpeech: 0.02, userPeak: 0 };

describe("isLowTrust: câu nghe không chắc (nhỏ, xa, đoán, hoặc dài bất thường)", () => {
  it("câu rõ → tin được; giọng nhỏ thật (đỉnh 0,18) vẫn tin được", () => {
    expect(isLowTrust(clear)).toBe(false);
    expect(isLowTrust({ ...clear, peak: 0.18 })).toBe(false);
    expect(isLowTrust({ ...clear, peak: 0.18, userPeak: 0.52 })).toBe(false);
    expect(isLowTrust({ ...clear, avgLogprob: null, noSpeech: null })).toBe(false); // whisper-cli không báo độ tin cậy
  });
  it("tiếng nền ghi được thật (đỉnh 0,095, logprob -0,4) → không tin", () => {
    expect(isLowTrust({ ...clear, peak: 0.095, avgLogprob: -0.4, speechMs: 9000 })).toBe(true);
  });
  it("nhỏ hơn hẳn mức giọng gần đây của người dùng → không tin", () => {
    expect(isLowTrust({ ...clear, peak: 0.13 })).toBe(false);
    expect(isLowTrust({ ...clear, peak: 0.13, userPeak: 0.45 })).toBe(true);
  });
  it("whisper tự thấy đoán, hoặc nghi không có tiếng nói → không tin", () => {
    expect(isLowTrust({ ...clear, avgLogprob: -0.85 })).toBe(true);
    expect(isLowTrust({ ...clear, noSpeech: 0.7 })).toBe(true);
  });
  it("một lượt nói dài bất thường (≥ 12 s tiếng nói) → không tin", () => {
    expect(isLowTrust({ ...clear, speechMs: 13_000 })).toBe(true);
  });
  it("chỉ DÀI thôi (rõ, to) thì lượt người dùng tự mở vẫn tin được; lượt Live hay app tự mở thì không", () => {
    expect(isLongOnly({ ...clear, speechMs: 13_000 })).toBe(true);
    expect(isLongOnly({ ...clear, speechMs: 13_000, peak: 0.05 })).toBe(false);
    expect(isLongOnly(clear)).toBe(false);
    expect(doubtful({ lowTrust: true, longOnly: true }, true)).toBe(false);
    expect(doubtful({ lowTrust: true, longOnly: true }, false)).toBe(true);
    expect(doubtful({ lowTrust: true }, true)).toBe(true);
    expect(doubtful(undefined, false)).toBe(false);
  });
  it("mức giọng chỉ học từ câu tin được, và hạ dần khi người dùng ngồi lùi ra", () => {
    expect(nextUserPeak(0, clear, false)).toBeCloseTo(0.4);
    expect(nextUserPeak(0.4, { ...clear, peak: 0.3 }, false)).toBeCloseTo(0.38);
    expect(nextUserPeak(0.4, { ...clear, speechMs: 300 }, false)).toBe(0.4);
    const down = nextUserPeak(0.4, { ...clear, peak: 0.1 }, true);
    expect(down).toBeLessThan(0.4);
    expect(down).toBeGreaterThan(0.3);
  });
});

/** WAV giả: 0,3 s lặng, `sec` giây sin 180 Hz biên độ `amp` (0..1), 0,3 s lặng. */
function wav(amp: number, sec = 1.5): Buffer {
  const rate = 16000, n = Math.round((sec + 0.6) * rate);
  const s = new Int16Array(n);
  for (let i = 0; i < n; i++) if (i >= 0.3 * rate && i < (0.3 + sec) * rate) s[i] = Math.round(amp * 32767 * Math.sin((2 * Math.PI * 180 * i) / rate));
  return Buffer.from(encodeWav16({ rate, samples: s }));
}

describe("voice.transcribe(): trả cờ lowTrust, không bỏ chữ", () => {
  let dir = "";
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.doUnmock("node:child_process"); vi.resetModules(); if (dir) rmSync(dir, { recursive: true, force: true }); });

  it("qua whisper-server: câu rõ → false; câu quá nhỏ hoặc logprob thấp → true, chữ vẫn trả về", async () => {
    dir = mkdtempSync(join(tmpdir(), "stt-trust-"));
    mkdirSync(join(dir, "whisper"));
    for (const f of ["whisper-cli.exe", "whisper-server.exe", "whisper-server"]) writeFileSync(join(dir, "whisper", f), "");
    writeFileSync(join(dir, "whisper", "whisper-cli"), "");
    const fd = openSync(join(dir, "ggml-small-q5_1.bin"), "w"); ftruncateSync(fd, 100_000_001); closeSync(fd);
    vi.stubEnv("AGENT_ISLAND_VOICE_DIR", dir);
    vi.resetModules();
    vi.doMock("node:child_process", async (orig) => ({ ...(await orig<object>()), spawn: () => Object.assign(new EventEmitter(), { kill: () => true }) }));
    let logprob = -0.2;
    vi.stubGlobal("fetch", async (url: string) => (String(url).endsWith("/health") ? { ok: true } : { ok: true, status: 200, json: async () => ({ text: "Mở Notepad", segments: [{ text: "Mở Notepad", avg_logprob: logprob, no_speech_prob: 0.01 }] }) }));
    const { createVoice } = await import("../../src/main/modules/voice");
    const v = createVoice(() => {});
    const prefs = { lang: "vi", quality: "fast", gpu: false } as const;
    try {
      expect(await v.transcribe(wav(0.4), prefs)).toMatchObject({ text: "Mở Notepad", lowTrust: false });
      expect(await v.transcribe(wav(0.06), prefs)).toMatchObject({ text: "Mở Notepad", lowTrust: true });
      logprob = -0.9;
      expect(await v.transcribe(wav(0.4), prefs)).toMatchObject({ text: "Mở Notepad", lowTrust: true });
    } finally { v.stop(); }
  });
});
