// Âm báo không bao giờ chen vào mic đang thu hay giọng đang đọc: record() và Speaker phải đánh dấu bận, và nhả đúng lúc.
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllGlobals());

async function busyLog() {
  vi.resetModules();
  const busy = await import("../../src/renderer/audio-busy");
  const seen: boolean[] = [];
  busy.subscribeAudioBusy((b) => seen.push(b));
  return seen;
}
const island = { invoke: async () => true, onVoice: () => () => {} };

describe("mic và giọng đọc đánh dấu bận", () => {
  it("một lượt record(): bận từ lúc bắt đầu tới khi lượt kết thúc (kể cả hủy)", async () => {
    vi.stubGlobal("window", { island });
    const seen = await busyLog();
    const { record } = await import("../../src/renderer/voiceClient");
    const session = { closed: false, rate: 16000, preroll: () => [], close() {}, subscribe: () => () => {} };
    const h = await record({ mic: "", noise: false }, () => {}, { session: session as never });
    expect(seen).toEqual([false, true]);
    h.cancel();
    await h.done;
    await new Promise((r) => setTimeout(r, 0));
    expect(seen).toEqual([false, true, false]);
  });
  it("lượt Live (yieldable): không tính là bận; âm báo tới thì bỏ lượt nếu chưa nghe thấy gì", async () => {
    vi.stubGlobal("window", { island });
    const seen = await busyLog();
    const { yieldSoftHolds } = await import("../../src/renderer/audio-busy");
    const { record } = await import("../../src/renderer/voiceClient");
    const session = { closed: false, rate: 16000, preroll: () => [], close() {}, subscribe: () => () => {} };
    const h = await record({ mic: "", noise: false }, () => {}, { session: session as never, yieldable: true });
    expect(seen).toEqual([false]);
    expect(yieldSoftHolds()).toBe(true);
    expect(await h.done).toBeNull();
    expect(seen).toEqual([false]);
  });
  it("đọc to bằng giọng hệ điều hành: bận tới khi đọc xong hoặc bị ngắt", async () => {
    const spoken: Array<{ onend?: () => void }> = [];
    vi.stubGlobal("SpeechSynthesisUtterance", class { constructor(public text: string) {} });
    vi.stubGlobal("window", { island, speechSynthesis: { getVoices: () => [{ lang: "en-US" }], speak: (u: { onend?: () => void }) => spoken.push(u), cancel: () => {} } });
    const seen = await busyLog();
    const { Speaker } = await import("../../src/renderer/speaker");
    const s = new Speaker("en");
    s.say("first sentence"); s.say("second sentence");
    expect(seen).toEqual([false, true]);
    spoken[0]!.onend!();
    expect(seen).toEqual([false, true]);
    spoken[1]!.onend!();
    expect(seen).toEqual([false, true, false]);
    s.say("third");
    s.cancel();
    expect(seen).toEqual([false, true, false, true, false]);
  });
});
