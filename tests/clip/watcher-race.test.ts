// Clipboard đổi hoặc bận GIỮA lúc theo dõi đang xét một bản copy. Yêu cầu: chữ của trình quản lý mật khẩu không bao giờ vào lịch sử vì bị xét
// theo cờ (hoặc ứng dụng nguồn) của bản copy khác; bản copy thường gặp lúc clipboard bận không bị mất oan.
import { describe, expect, it } from "vitest";
import { createClipController } from "../../src/main/clip/controller";
import { createClipWatcher, type ClipboardLike } from "../../src/main/clip/watcher";
import { clock, fakeTimers, memFs, settings } from "./helpers";

const EXCLUDE = "ExcludeClipboardContentFromMonitorProcessing";

function setup(o: { over?: object; fg?: () => Promise<string | undefined> } = {}) {
  const st = { text: "", formats: new Set<string>(), busyHas: 0, afterText: undefined as undefined | (() => void) };
  const clip: ClipboardLike = {
    readText: async () => { const t = st.text; const f = st.afterText; st.afterText = undefined; f?.(); return t; },
    has: async (f) => { if (st.busyHas > 0) { st.busyHas--; throw new Error("busy"); } return st.formats.has(f); },
  };
  const copy = (text: string, ...formats: string[]) => { st.text = text; st.formats = new Set(formats); };
  const c = clock(), tm = fakeTimers(), m = memFs();
  const ctl = createClipController({ now: c.now, settings: () => settings(o.over), fs: m.fs, file: "clip.bin", setTimer: tm.setTimer, clearTimer: tm.clearTimer });
  ctl.start();
  const w = createClipWatcher({ clip, controller: ctl, ...(o.fg ? { foreground: { appName: o.fg } } : {}), baseMs: () => 1000, setTimer: tm.setTimer, clearTimer: tm.clearTimer, excludedApps: () => settings(o.over).excludedApps });
  const flush = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); };
  const step = async () => { tm.run(); await flush(); };
  return { st, copy, ctl, w, tm, step, flush, texts: () => ctl.list().map((i) => i.text) };
}

describe("clipboard đổi giữa lúc đang xét", () => {
  it("chữ mật khẩu đọc xong rồi mới bị bản copy thường đè → KHÔNG lưu chữ mật khẩu; bản thường vẫn được lưu", async () => {
    const t = setup(); t.w.start(); await t.flush();
    t.copy("ngựa pin ghim đúng", EXCLUDE);
    t.st.afterText = () => t.copy("ghi chú họp chiều nay"); // người dùng copy tiếp ngay sau khi app đọc xong chữ
    await t.step();
    expect(t.texts()).toEqual([]);
    await t.step();
    expect(t.texts()).toEqual(["ghi chú họp chiều nay"]);
  });
  it("clipboard đổi trong lúc hỏi ứng dụng nguồn → câu trả lời không còn thuộc bản copy cũ: bỏ bản cũ, lưu bản mới", async () => {
    let release: (v: string) => void = () => {};
    let n = 0;
    const t = setup({ fg: () => (n++ === 0 ? new Promise<string>((r) => { release = r; }) : Promise.resolve("notepad.exe")) });
    t.w.start(); await t.flush();
    t.copy("ngựa pin ghim đúng"); // KeePass.exe đời cũ, không đặt cờ riêng tư
    await t.step();
    t.copy("ghi chú họp chiều nay"); release("notepad.exe"); await t.flush();
    expect(t.texts()).toEqual([]);
    await t.step();
    expect(t.texts()).toEqual(["ghi chú họp chiều nay"]);
  });
});

describe("hỏi ứng dụng nguồn chậm (PowerShell khởi động nguội)", () => {
  it("có danh sách loại trừ → chờ đủ lâu, bản copy từ KeePass không lọt chỉ vì trả lời sau 400 ms", async () => {
    let release: (v: string) => void = () => {};
    const t = setup({ fg: () => new Promise<string>((r) => { release = r; }) });
    t.w.start(); await t.flush();
    t.copy("ngựa pin ghim đúng");
    await t.step();
    expect(Math.max(...t.tm.delays())).toBeGreaterThanOrEqual(5000);
    release("KeePass.exe"); await t.flush();
    expect(t.texts()).toEqual([]);
    expect(t.ctl.status(true).lastSkip).toBe("excluded-app");
  });
  it("danh sách loại trừ trống → chỉ chờ ngắn (tên ứng dụng chỉ để hiển thị)", async () => {
    const t = setup({ over: { excludedApps: [] }, fg: () => new Promise<string>(() => {}) });
    t.w.start(); await t.flush();
    t.copy("ngựa pin ghim đúng"); await t.step();
    expect(t.tm.delays()).toEqual([400]);
  });
  it("bộ hỏi hỏng hẳn (máy công ty chặn PowerShell) → lần đầu chờ lâu, các lần sau chỉ chờ ngắn, vẫn lưu", async () => {
    const t = setup({ fg: () => new Promise<string>(() => {}) });
    t.w.start(); await t.flush();
    t.copy("đoạn chữ thứ nhất"); await t.step(); await t.step();
    expect(t.texts()).toEqual(["đoạn chữ thứ nhất"]);
    t.copy("đoạn chữ thứ hai"); await t.step();
    expect(t.tm.delays()).toEqual([400]);
    await t.step();
    expect(t.texts()).toEqual(["đoạn chữ thứ hai", "đoạn chữ thứ nhất"]);
  });
});

describe("clipboard bận", () => {
  it("bận đúng lúc hỏi định dạng → thử lại nhịp sau, bản copy thường không bị bỏ oan là 'riêng tư'", async () => {
    const t = setup(); t.w.start(); await t.flush();
    t.copy("ghi chú họp chiều nay"); t.st.busyHas = 1;
    await t.step();
    expect(t.texts()).toEqual([]);
    await t.step();
    expect(t.texts()).toEqual(["ghi chú họp chiều nay"]);
  });
  it("hỏi định dạng luôn lỗi → coi là riêng tư sau vài lần, không lưu, không thử mãi", async () => {
    const t = setup(); t.w.start(); await t.flush();
    t.copy("ngựa pin ghim đúng"); t.st.busyHas = 1e9;
    for (let i = 0; i < 6; i++) await t.step();
    const left = t.st.busyHas; await t.step(); await t.step();
    expect(t.st.busyHas).toBe(left);
    expect(t.texts()).toEqual([]);
    expect(t.ctl.status(true).lastSkip).toBe("private-format");
  });
});
