// Hoãn âm báo khi mic đang thu hoặc máy đang đọc to (core/cue-defer.ts) và sổ "đang bận âm thanh" của giao diện.
import { describe, expect, it } from "vitest";
import { createCueDefer, CUE_SETTLE_MS } from "../../src/core/cue-defer";
import { holdAudio, subscribeAudioBusy, yieldSoftHolds } from "../../src/renderer/audio-busy";

function rig() {
  const st = { now: 0, timers: [] as Array<{ at: number; fn: () => void; dead: boolean }>, played: [] as string[], stopped: [] as string[] };
  const q = createCueDefer({
    clearMic: yieldSoftHolds,
    now: () => st.now,
    setTimer: (fn, ms) => { const t = { at: st.now + ms, fn, dead: false }; st.timers.push(t); return t; },
    clearTimer: (h) => { (h as { dead: boolean }).dead = true; },
    play: (cue) => { st.played.push(cue); return () => st.stopped.push(cue); },
  });
  const advance = (ms: number) => { st.now += ms; for (const t of st.timers) if (!t.dead && t.at <= st.now) { t.dead = true; t.fn(); } };
  return { st, q, advance };
}

describe("không phát âm báo vào mic đang mở", () => {
  it("rảnh thì phát ngay", () => {
    const { st, q } = rig();
    q.request("need", 0.5);
    expect(st.played).toEqual(["need"]);
  });
  it("đang bận thì giữ, rảnh một nhịp mới phát; bận lại giữa nhịp thì chờ tiếp", () => {
    const { st, q, advance } = rig();
    q.setBusy(true);
    q.request("done", 0.5);
    expect(st.played).toEqual([]);
    q.setBusy(false);
    advance(CUE_SETTLE_MS - 1);
    q.setBusy(true);
    advance(5_000);
    expect(st.played).toEqual([]);
    q.setBusy(false);
    advance(CUE_SETTLE_MS);
    expect(st.played).toEqual(["done"]);
  });
  it("nhiều âm bị giữ: chỉ phát âm quan trọng nhất", () => {
    const { st, q, advance } = rig();
    q.setBusy(true);
    q.request("done", 0.5); q.request("need", 0.5); q.request("limit", 0.5);
    q.setBusy(false); advance(CUE_SETTLE_MS);
    expect(st.played).toEqual(["need"]);
  });
  it("âm “cần bạn” được trả lời trong lúc đang giữ không làm mất lời nhắc cũng đang giữ", () => {
    const { st, q, advance } = rig();
    q.setBusy(true);
    q.request("reminder", 0.5); q.request("need", 0.5); q.cancel("need");
    q.setBusy(false); advance(CUE_SETTLE_MS);
    expect(st.played).toEqual(["reminder"]);
  });
  it("mic mở khi âm đang phát thì cắt tiếng ngay", () => {
    const { st, q } = rig();
    q.request("need", 0.5);
    q.setBusy(true);
    expect(st.stopped).toEqual(["need"]);
  });
  it("đã trả lời (cancel) thì bỏ âm đang giữ và dừng âm đang phát", () => {
    const { st, q, advance } = rig();
    q.request("need", 0.5);
    q.cancel("need");
    expect(st.stopped).toEqual(["need"]);
    q.setBusy(true); q.request("need", 0.5); q.cancel("need"); q.setBusy(false); advance(10_000);
    expect(st.played).toEqual(["need"]);
  });
  it("tin “xong” cũ quá thì bỏ; “cần bạn” thì không bao giờ tự bỏ", () => {
    const a = rig();
    a.q.setBusy(true); a.q.request("done", 0.5); a.advance(10 * 60_000); a.q.setBusy(false); a.advance(CUE_SETTLE_MS);
    expect(a.st.played).toEqual([]);
    const b = rig();
    b.q.setBusy(true); b.q.request("need", 0.5); b.advance(10 * 60_000); b.q.setBusy(false); b.advance(CUE_SETTLE_MS);
    expect(b.st.played).toEqual(["need"]);
  });
});

describe("sổ bận âm thanh", () => {
  it("đếm lồng nhau; nhả hai lần không làm sai số đếm", () => {
    const seen: boolean[] = [];
    const off = subscribeAudioBusy((b) => seen.push(b));
    const a = holdAudio(), b = holdAudio();
    a(); a();
    expect(seen).toEqual([false, true]);
    b();
    expect(seen).toEqual([false, true, false]);
    off();
  });
});

describe("Live đang chờ nghe mà chưa ai nói: nhường mic cho âm báo", () => {
  it("lượt nghe chưa có tiếng nói bị bỏ rồi âm mới phát", () => {
    const { st, q } = rig();
    let cancelled = 0;
    const off = subscribeAudioBusy((b) => q.setBusy(b));
    const release = holdAudio(() => { cancelled++; return true; });
    q.request("need", 0.5);
    expect([cancelled, st.played]).toEqual([1, ["need"]]);
    release(); off();
  });
  it("đã nghe thấy tiếng nói thì thành bận thật: âm chờ tới khi lượt xong", () => {
    const { st, q, advance } = rig();
    const off = subscribeAudioBusy((b) => q.setBusy(b));
    const release = holdAudio(() => false);
    q.request("reminder", 0.5);
    advance(60_000);
    expect(st.played).toEqual([]);
    release();
    advance(CUE_SETTLE_MS);
    expect(st.played).toEqual(["reminder"]);
    off();
  });
  it("âm đang giữ sau lúc giọng đọc xong: tới hạn phát thì cũng lấy lại mic từ lượt nghe rỗng", () => {
    const { st, q, advance } = rig();
    const off = subscribeAudioBusy((b) => q.setBusy(b));
    const tts = holdAudio();
    q.request("done", 0.5);
    tts();
    const release = holdAudio(() => true);
    advance(CUE_SETTLE_MS);
    expect(st.played).toEqual(["done"]);
    release(); off();
  });
});
