import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/renderer/orbAudio", () => ({ orbAudio: { tapAudio: async () => undefined, setTtsSim: () => undefined, boundary: () => undefined } }));
vi.mock("../../src/renderer/assistant/voice-trace", () => ({ traceMark: () => undefined }));

import { Speaker } from "../../src/renderer/speaker";

/** Sự kiện kết thúc không bao giờ tới (đổi thiết bị ra, máy ngủ…): trước đây `speaking` kẹt mãi và mic không mở lại. */
const g = globalThis as unknown as Record<string, unknown>;
const saved: Record<string, unknown> = {};
const spoken: Array<{ onstart?: () => void; onend?: () => void }> = [];
beforeEach(() => {
  vi.useFakeTimers();
  spoken.length = 0;
  for (const k of ["window", "Audio", "SpeechSynthesisUtterance"]) saved[k] = g[k];
  g.SpeechSynthesisUtterance = class { constructor(public text: string) {} };
  g.window = { speechSynthesis: { getVoices: () => [{ lang: "en-US" }], speak: (u: never) => spoken.push(u), cancel: () => {} } };
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); for (const k of Object.keys(saved)) g[k] = saved[k]; Speaker.piperReady = false; });

describe("Speaker: đồng hồ canh câu đọc không bao giờ kết thúc", () => {
  it("giọng hệ điều hành không bắn onend → tự coi là đọc xong", async () => {
    const s = new Speaker("en");
    s.say("Hello there.");
    let idle = 0;
    s.whenIdle(() => { idle++; });
    await vi.advanceTimersByTimeAsync(5000);
    expect(s.busy).toBe(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(s.busy).toBe(false);
    expect(idle).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("nhiều câu đọc đúng nhịp: mỗi câu xong thì đồng hồ tính lại, không cắt ngang câu sau", async () => {
    const s = new Speaker("en");
    for (let i = 0; i < 6; i++) s.say("A sentence of the answer number " + i + ".");
    for (let i = 0; i < 6; i++) { await vi.advanceTimersByTimeAsync(12_000); expect(s.busy).toBe(true); spoken[i]!.onend!(); }
    expect(s.busy).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("<audio> Piper không bắn ended/error → tự coi là đọc xong", async () => {
    g.window = { island: { invoke: async () => ({ ok: true, wav: new Uint8Array([1]) }) }, speechSynthesis: undefined };
    g.Audio = class { currentTime = 0; duration = 1; playbackRate = 1; addEventListener() {} pause() {} play() { return Promise.resolve(); } };
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:x");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    Speaker.piperReady = true;
    const s = new Speaker("vi");
    s.say("Một câu trả lời.");
    let idle = 0;
    s.whenIdle(() => { idle++; });
    await vi.advanceTimersByTimeAsync(90_000);
    expect(s.busy).toBe(false);
    expect(idle).toBe(1);
  });
});
