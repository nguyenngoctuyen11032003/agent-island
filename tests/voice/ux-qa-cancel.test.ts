import { afterEach, describe, expect, it, vi } from "vitest";

// Hook chạy như hàm thường: đủ cho useVoice (chỉ dùng ref/state/callback).
vi.mock("react", () => ({
  useCallback: (f: unknown) => f, useRef: (v: unknown) => ({ current: v }), useEffect: () => undefined, useSyncExternalStore: () => 0,
  useState: (v: unknown) => [typeof v === "function" ? (v as () => unknown)() : v, () => undefined],
}));
let release!: () => void;
vi.mock("../../src/renderer/sound", () => ({ chime: vi.fn() }));
vi.mock("../../src/renderer/orbAudio", () => ({ orbAudio: { tapAudio: () => new Promise<void>((r) => (release = r)), setTtsSim: () => undefined, boundary: () => undefined, setMic: () => undefined, clearMic: () => undefined } }));
vi.mock("../../src/renderer/assistant/voice-trace", () => ({ traceMark: () => undefined }));

import { chime } from "../../src/renderer/sound";
import { Speaker } from "../../src/renderer/speaker";
import { MicSession, useVoice } from "../../src/renderer/voiceClient";

const g = globalThis as unknown as Record<string, unknown>;
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
afterEach(() => { vi.restoreAllMocks(); delete g.window; delete g.Audio; delete g.localStorage; Speaker.piperReady = false; });

describe("AS-13: hủy trong lúc đang mở mic", () => {
  for (const how of ["cancel", "stop"] as const) {
    it(`${how}: đóng phiên, không bíp, không ghi`, async () => {
      g.window = { island: { invoke: () => Promise.resolve({ mic: "", noise: false }) } };
      let open!: (s: unknown) => void;
      const session = { closed: false, close: vi.fn(), rate: 16000, subscribe: vi.fn(() => () => undefined) };
      vi.spyOn(MicSession, "open").mockImplementation(() => new Promise((r) => (open = r as never)));
      const onText = vi.fn(), onProblem = vi.fn();
      const v = useVoice(onText, onProblem);
      const p = v.start({ micDenied: "d", noSpeech: "n" });
      await tick();
      v[how]();
      open(session);
      await p;
      expect(session.close).toHaveBeenCalled();
      expect(session.subscribe).not.toHaveBeenCalled();
      expect(chime).not.toHaveBeenCalled();
      expect(onText).not.toHaveBeenCalled();
      expect(onProblem).not.toHaveBeenCalled();
    });
  }
});

describe("AS-15: giọng Piper đã hủy không được phát", () => {
  it("cancel() lúc đang nối bộ phân tích phổ: play() không chạy", async () => {
    const play = vi.fn(() => Promise.resolve());
    g.Audio = class { currentTime = 0; duration = 1; playbackRate = 1; addEventListener() {} pause() {} play = play; };
    g.window = { island: { invoke: () => Promise.resolve({ ok: true, wav: new Uint8Array([1]) }) } };
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:x");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    Speaker.piperReady = true;
    const s = new Speaker("vi");
    s.say("Một câu.");
    await tick();
    s.cancel();
    release();
    await tick();
    expect(play).not.toHaveBeenCalled();
  });
});
