import { closeSync, ftruncateSync, mkdirSync, mkdtempSync, openSync, rmSync, writeFileSync } from "node:fs";
import { EventEmitter } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { encodeWav16 } from "../../src/core/audio";

/** Lời thật của người dùng không được bị các bộ lọc bỏ mất. */

/** WAV: `lead` giây lặng, `sec` giây tiếng, 0,3 s lặng. */
function wav(sec: number, lead = 0.3): Buffer {
  const rate = 16000, s = new Int16Array(Math.round((lead + sec + 0.3) * rate));
  for (let i = Math.round(lead * rate); i < (lead + sec) * rate; i++) s[i] = Math.round(0.4 * 32767 * Math.sin((2 * Math.PI * 180 * i) / rate));
  return Buffer.from(encodeWav16({ rate, samples: s }));
}

let dir = "";
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.doUnmock("node:child_process"); vi.resetModules(); if (dir) rmSync(dir, { recursive: true, force: true }); });

/** whisper-server giả: `heard(prompt)` là chữ nó trả về. */
async function fakeVoice(heard: (prompt: string) => string) {
  dir = mkdtempSync(join(tmpdir(), "stt-heard-"));
  mkdirSync(join(dir, "whisper"));
  for (const f of ["whisper-cli.exe", "whisper-cli", "whisper-server.exe", "whisper-server"]) writeFileSync(join(dir, "whisper", f), "");
  const fd = openSync(join(dir, "ggml-small-q5_1.bin"), "w"); ftruncateSync(fd, 100_000_001); closeSync(fd);
  vi.stubEnv("AGENT_ISLAND_VOICE_DIR", dir);
  vi.resetModules();
  vi.doMock("node:child_process", async (orig) => ({ ...(await orig<object>()), spawn: () => Object.assign(new EventEmitter(), { kill: () => true }) }));
  vi.stubGlobal("fetch", async (url: string, o?: { body?: FormData }) => {
    if (String(url).endsWith("/health")) return { ok: true };
    const text = heard(String(o?.body?.get("prompt") ?? ""));
    return { ok: true, status: 200, json: async () => ({ text, segments: text ? [{ text, avg_logprob: -0.2, no_speech_prob: 0.01 }] : [] }) };
  });
  const { createVoice } = await import("../../src/main/modules/voice");
  return createVoice(() => {});
}
const prefs = { lang: "vi", quality: "fast", gpu: false } as const;

describe("câu ngắn trùng chữ trong gợi ý từ vựng", () => {
  it("nói thật ('hẹn giờ', dưới 0,8 s): nghe lại không gợi ý vẫn ra chữ đó → giữ", async () => {
    const v = await fakeVoice(() => "Hẹn giờ.");
    try { expect((await v.transcribe(wav(0.6), prefs)).text).toBe("Hẹn giờ."); } finally { v.stop(); }
  });
  it("whisper chỉ chép lại gợi ý (không gợi ý thì không ra gì) → bỏ", async () => {
    const v = await fakeVoice((prompt) => (prompt ? "Hẹn giờ." : ""));
    try { expect((await v.transcribe(wav(0.6), prefs)).text).toBe(""); } finally { v.stop(); }
  });
});

describe("lọc tiếng vọng theo lúc lời nói bắt đầu", () => {
  const ack = "Mình mở YouTube phim hoạt hình cho bé nhé.";
  const command = "Mở YouTube phim hoạt hình cho bé";
  it("đọc xong rồi người dùng nhắc lại câu lệnh → không bị nuốt", async () => {
    const v = await fakeVoice(() => command);
    let now = 1_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    try {
      v.noteSpoken(ack, 3000);
      now += 10_000; // đọc xong từ lâu; bản ghi dài 2,6 s bắt đầu sau đó
      expect((await v.transcribe(wav(2), prefs)).text).toBe(command);
    } finally { v.stop(); }
  });
  it("bản ghi thu lúc loa còn đang đọc câu đó → bỏ", async () => {
    const v = await fakeVoice(() => command);
    let now = 1_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    try {
      v.noteSpoken(ack, 3000);
      now += 3000;
      expect((await v.transcribe(wav(2), prefs)).text).toBe("");
    } finally { v.stop(); }
  });
});
