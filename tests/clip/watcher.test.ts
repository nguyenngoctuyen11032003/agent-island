import { describe, expect, it } from "vitest";
import { createClipController } from "../../src/main/clip/controller";
import { createClipWatcher, idleFactor, type ClipboardLike } from "../../src/main/clip/watcher";
import { clock, fakeTimers, memFs, settings } from "./helpers";

/** Clipboard giả: formats + text + bộ đếm lần đọc. */
function fakeClip() {
  const st = { text: "", formats: [] as string[], extra: {} as Record<string, number[]>, reads: 0, fmtReads: 0, busy: false };
  const clip: ClipboardLike = {
    readText: () => { st.reads++; if (st.busy) throw new Error("busy"); return st.text; },
    availableFormats: () => { st.fmtReads++; if (st.busy) throw new Error("busy"); return st.formats; },
    has: (f) => f in st.extra,
    readBuffer: (f) => Buffer.from(st.extra[f] ?? []),
  };
  const copy = (text: string, extra: Record<string, number[]> = {}) => { st.text = text; st.extra = extra; st.formats = text ? ["text/plain"] : []; };
  return { clip, st, copy };
}

function setup(over = {}, fg?: (() => Promise<string | undefined>) | undefined, transient?: (t: string) => boolean) {
  const c = clock(), tm = fakeTimers(), fc = fakeClip(), m = memFs();
  const ctl = createClipController({ now: c.now, settings: () => settings(over), fs: m.fs, file: "clip.bin", setTimer: tm.setTimer, clearTimer: tm.clearTimer });
  ctl.start();
  const w = createClipWatcher({ clip: fc.clip, controller: ctl, ...(fg ? { foreground: { appName: fg } } : {}), baseMs: () => 1000, setTimer: tm.setTimer, clearTimer: tm.clearTimer, ...(transient ? { consumeTransient: transient } : {}) });
  /** Chạy một nhịp và chờ xong việc bất đồng bộ. */
  const step = async () => { tm.run(); await new Promise((r) => setTimeout(r, 0)); };
  return { c, tm, fc, ctl, w, step };
}

describe("watcher", () => {
  it("chưa start: không timer, không đọc clipboard", () => {
    const { tm, fc } = setup();
    expect(tm.pending()).toBe(0);
    expect(fc.st.reads + fc.st.fmtReads).toBe(0);
  });
  it("stop: gỡ hết timer và không đọc nữa", async () => {
    const { w, tm, fc, step } = setup();
    w.start(); expect(tm.pending()).toBe(1);
    w.stop(); expect(tm.pending()).toBe(0);
    const n = fc.st.reads + fc.st.fmtReads;
    await step();
    expect(fc.st.reads + fc.st.fmtReads).toBe(n);
  });
  it("nội dung có sẵn lúc bật KHÔNG được lưu; bản copy sau đó thì có", async () => {
    const { w, fc, ctl, step } = setup();
    fc.copy("có sẵn từ trước");
    w.start();
    await step();
    expect(ctl.list()).toEqual([]);
    fc.copy("bản copy mới");
    await step();
    expect(ctl.list().map((i) => i.text)).toEqual(["bản copy mới"]);
  });
  it("không đổi → không lưu lại; copy cùng chữ sau khi đổi sang chữ khác → đưa lên đầu", async () => {
    const { w, fc, ctl, step } = setup();
    w.start();
    fc.copy("a b"); await step(); await step();
    fc.copy("c d"); await step();
    fc.copy("a b"); await step();
    expect(ctl.list().map((i) => i.text)).toEqual(["a b", "c d"]);
  });
  it("định dạng riêng tư (KeePass/Bitwarden/1Password): KHÔNG lưu; bản thường sau đó thì lưu", async () => {
    const { w, fc, ctl, step } = setup();
    w.start();
    fc.copy("văn bản giả lập từ trình quản lý mật khẩu", { ExcludeClipboardContentFromMonitorProcessing: [1] }); await step();
    fc.copy("mục khác giả lập", { "Clipboard Viewer Ignore": [] }); await step();
    fc.copy("mục thứ ba giả lập", { CanIncludeInClipboardHistory: [0, 0, 0, 0] }); await step();
    expect(ctl.list()).toEqual([]);
    expect(ctl.status(true).lastSkip).toBe("private-format");
    fc.copy("văn bản bình thường"); await step();
    expect(ctl.list().map((i) => i.text)).toEqual(["văn bản bình thường"]);
  });
  it("clipboard bận (ném lỗi) → bỏ nhịp, nhịp sau đọc lại bình thường, không văng ngoại lệ", async () => {
    const { w, fc, ctl, step, tm } = setup();
    w.start();
    fc.st.busy = true; fc.copy("a b"); fc.st.busy = true;
    await step();
    expect(tm.pending()).toBe(1);
    fc.st.busy = false; await step();
    expect(ctl.list().map((i) => i.text)).toEqual(["a b"]);
  });
  it("ứng dụng nguồn lấy từ tracker; ứng dụng loại trừ → không lưu", async () => {
    let app: string | undefined = "KeePass.exe";
    const { w, fc, ctl, step } = setup({}, async () => app);
    w.start();
    fc.copy("xin chào đây"); await step();
    expect(ctl.list()).toEqual([]);
    expect(ctl.status(true).lastSkip).toBe("excluded-app");
    app = "notepad.exe"; fc.copy("xin chào hai"); await step();
    expect(ctl.list()[0]).toMatchObject({ text: "xin chào hai", app: "notepad.exe" });
  });
  it("tracker treo / ném lỗi → vẫn lưu (nguồn không rõ), không treo bộ theo dõi", async () => {
    for (const fg of [() => new Promise<string | undefined>(() => {}), () => Promise.reject(new Error("x"))]) {
      const { w, fc, ctl, tm } = setup({}, fg);
      w.start();
      fc.copy("xin chào mọi người");
      tm.run(); await new Promise((r) => setTimeout(r, 0));
      tm.run(); await new Promise((r) => setTimeout(r, 0)); // chạy hẹn giờ 400 ms của tracker treo
      await new Promise((r) => setTimeout(r, 0));
      expect(ctl.list().map((i) => i.text)).toEqual(["xin chào mọi người"]);
      expect(tm.pending()).toBeGreaterThan(0);
    }
  });
  it("chữ island tự chép (transient) không vào lịch sử", async () => {
    const seen = new Set(["482913"]);
    const { w, fc, ctl, step } = setup({ skipOtp: false }, undefined, (t) => seen.delete(t));
    w.start();
    fc.copy("482913"); await step();
    expect(ctl.list()).toEqual([]);
    fc.copy("482913"); fc.copy("khác"); await step(); fc.copy("482913"); await step();
    expect(ctl.list().map((i) => i.text)).toContain("482913"); // lần thứ hai người dùng tự chép → được lưu
  });
  it("ảnh/không có văn bản: không đọc readText, không lưu", async () => {
    const { w, fc, ctl, step } = setup();
    w.start();
    fc.st.formats = ["image/png"]; fc.st.text = "không được đọc";
    await step();
    expect(fc.st.reads).toBe(0);
    expect(ctl.list()).toEqual([]);
  });
  it("thích nghi: rảnh lâu → thăm dò thưa đi; có thay đổi → về chu kỳ gốc", async () => {
    const { w, fc, tm, step } = setup();
    w.start();
    expect(tm.delays()).toEqual([1000]);
    for (let i = 0; i < 25; i++) await step();
    expect(tm.delays()).toEqual([2000]);
    for (let i = 0; i < 60; i++) await step();
    expect(tm.delays()).toEqual([3000]);
    fc.copy("có đổi rồi"); await step();
    expect(tm.delays()).toEqual([1000]);
    expect(idleFactor(0)).toBe(1);
  });
  it("noteSelfWrite: island tự ghi thì không nhận lại như bản copy mới", async () => {
    const { w, fc, ctl, step } = setup();
    w.start();
    fc.copy("island tự ghi"); w.noteSelfWrite(); await step();
    expect(ctl.list()).toEqual([]);
  });
  it("tắt trong lúc đang chờ ứng dụng nguồn → không lưu sau khi stop", async () => {
    let release: (v: string | undefined) => void = () => {};
    const { w, fc, ctl, tm } = setup({}, () => new Promise((r) => { release = r; }));
    w.start();
    fc.copy("xin chào bạn");
    tm.run(); await new Promise((r) => setTimeout(r, 0));
    w.stop(); release("notepad.exe"); await new Promise((r) => setTimeout(r, 0));
    expect(ctl.list()).toEqual([]);
    expect(tm.pending()).toBe(0);
  });
});
