import { describe, expect, it } from "vitest";
import { createClipController } from "../../src/main/clip/controller";
import { createClipWatcher, type ClipboardLike } from "../../src/main/clip/watcher";
import { clock, fakeTimers, memFs, settings } from "./helpers";

describe("rv7: stop() rồi start() lúc một nhịp đang đọc clipboard", () => {
  it("nhịp cũ không được tự đặt thêm timer: chỉ còn MỘT chuỗi thăm dò", async () => {
    const c = clock(), tm = fakeTimers(), m = memFs();
    const gate: { release: () => void } = { release: () => {} };
    let hold = false;
    const clip: ClipboardLike = {
      readText: async () => { if (hold) await new Promise<void>((r) => { gate.release = r; }); return ""; },
      has: async () => false,
    };
    const ctl = createClipController({ now: c.now, settings: () => settings(), fs: m.fs, file: "clip.bin", setTimer: tm.setTimer, clearTimer: tm.clearTimer });
    ctl.start();
    const w = createClipWatcher({ clip, controller: ctl, baseMs: () => 1000, setTimer: tm.setTimer, clearTimer: tm.clearTimer });
    w.start();
    await new Promise((r) => setTimeout(r, 0));
    hold = true;
    tm.run();                       // nhịp 1 bắt đầu, kẹt ở readText
    await new Promise((r) => setTimeout(r, 0));
    w.stop();                       // tắt rồi bật lại ngay (đổi cài đặt)
    hold = false;
    w.start();
    expect(tm.pending()).toBe(1);   // chuỗi mới
    gate.release();                 // nhịp cũ đọc xong
    await new Promise((r) => setTimeout(r, 0));
    expect(tm.pending()).toBe(1);   // trước đây: 2 (chuỗi cũ sống tiếp, stop() sau đó không gỡ hết)
    w.stop();
    expect(tm.pending()).toBe(0);
  });
});
