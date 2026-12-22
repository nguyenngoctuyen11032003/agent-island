import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/renderer/orbAudio", () => ({ orbAudio: { tapAudio: async () => undefined, setTtsSim: () => undefined, boundary: () => undefined } }));
vi.mock("../../src/renderer/assistant/voice-trace", () => ({ traceMark: () => undefined }));

import { Speaker } from "../../src/renderer/speaker";

/** Giả lập môi trường renderer: IPC tổng hợp giọng do test điều khiển, <audio> phát xong ngay. */
const pending: Array<{ text: string; resolve: (r: unknown) => void }> = [];
class FakeAudio {
  currentTime = 0; duration = 1; playbackRate = 1;
  onended: (() => void) | null = null; onerror: (() => void) | null = null; onpause: (() => void) | null = null;
  addEventListener() { /* không cần */ }
  play() { setTimeout(() => this.onended?.(), 0); return Promise.resolve(); }
  pause() { this.onpause?.(); }
}
const g = globalThis as unknown as Record<string, unknown>;
const saved: Record<string, unknown> = {};

beforeEach(() => {
  pending.length = 0;
  for (const k of ["window", "Audio", "Blob"]) saved[k] = g[k];
  g.window = { island: { invoke: (_c: string, text: string) => new Promise((resolve) => pending.push({ text, resolve })) }, speechSynthesis: undefined };
  g.Audio = FakeAudio;
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:x");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
  Speaker.piperReady = true;
});
afterEach(() => { vi.restoreAllMocks(); for (const k of Object.keys(saved)) g[k] = saved[k]; Speaker.piperReady = false; });

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const wav = { ok: true, wav: new Uint8Array([1]), ms: 1 };

describe("rv2: Speaker.cancel — lượt cũ về muộn không làm hỏng hàng đợi của lượt mới", () => {
  it("câu cũ (đã hủy) tổng hợp xong SAU khi câu mới đã xếp hàng: vẫn bận, chưa báo rảnh", async () => {
    const s = new Speaker("vi");
    s.say("Câu cũ đang tổng hợp.");
    s.cancel(); // người dùng nói chen
    let idle = 0;
    s.say("Câu mới sau khi nói chen.");
    s.whenIdle(() => { idle++; });
    expect(s.busy).toBe(true);
    pending[0]!.resolve(wav); // lượt cũ về muộn
    await tick();
    expect(s.busy).toBe(true);
    expect(idle).toBe(0);
    pending[1]!.resolve(wav);
    await tick(20);
    expect(s.busy).toBe(false);
    expect(idle).toBe(1);
  });
});
