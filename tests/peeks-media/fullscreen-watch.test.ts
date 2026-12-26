import { describe, expect, it, vi } from "vitest";
import { createFullscreenWatch, decideFullscreen, parseFacts, type FgFacts, type FullscreenProbe } from "../../src/main/modules/fullscreen-watch";

const mon = { x: 0, y: 0, w: 1920, h: 1080 };
const game: FgFacts = { covers: true, zoomed: false, ignored: false, exclusive: false, exe: "game", monitor: mon };
const on = { enabled: true, exceptions: [] as string[] };

describe("decideFullscreen", () => {
  it("cửa sổ phủ kín màn hình, không phóng to, không phải shell → toàn màn hình", () => {
    expect(decideFullscreen(game, on)).toBe(true);
  });
  it("cửa sổ phóng to (taskbar tự ẩn), cửa sổ shell/tool, không có cửa sổ → không", () => {
    expect(decideFullscreen({ ...game, zoomed: true }, on)).toBe(false);
    expect(decideFullscreen({ ...game, ignored: true }, on)).toBe(false);
    expect(decideFullscreen({ ...game, covers: false }, on)).toBe(false);
    expect(decideFullscreen(undefined, on)).toBe(false);
  });
  it("Windows báo D3D độc quyền / trình chiếu → có, kể cả khi không đo được khung", () => {
    expect(decideFullscreen({ ...game, covers: false, exclusive: true }, on)).toBe(true);
  });
  it("công tắc tắt hoặc app trong danh sách ngoại lệ (không phân biệt hoa thường, có/không .exe) → không", () => {
    expect(decideFullscreen(game, { enabled: false, exceptions: [] })).toBe(false);
    expect(decideFullscreen({ ...game, exe: "VLC" }, { enabled: true, exceptions: ["vlc.exe"] })).toBe(false);
    expect(decideFullscreen({ ...game, exe: "vlc", exclusive: true }, { enabled: true, exceptions: ["Vlc"] })).toBe(false);
  });
  it("toàn màn hình ở màn hình KHÁC màn hình của island → island giữ nguyên", () => {
    expect(decideFullscreen(game, on, { x: 1920, y: 0, w: 2560, h: 1440 })).toBe(false);
    expect(decideFullscreen(game, on, { ...mon })).toBe(true);
    // phóng 125%: khung đổi ra điểm ảnh lệch 1 px vẫn là cùng một màn hình
    expect(decideFullscreen({ ...game, monitor: { x: 0, y: 0, w: 2560, h: 1440 } }, on, { x: 0, y: 0, w: 2561, h: 1441 })).toBe(true);
    expect(decideFullscreen({ ...game, monitor: undefined }, on, mon)).toBe(true);
  });
});

describe("YouTube / video / trình duyệt toàn màn hình: island KHÔNG bị ẩn mặc định", () => {
  const yt = (exe: string, o: Partial<FgFacts> = {}): FgFacts => ({ ...game, exe, ...o });
  it("trình duyệt F11 / nút toàn màn hình của YouTube (phủ kín, không phóng to) → không nhường chỗ dù tính năng đang bật", () => {
    for (const b of ["chrome", "msedge", "firefox", "brave", "opera", "vivaldi", "Chrome.exe"]) expect(decideFullscreen(yt(b), on), b).toBe(false);
  });
  it("trình phát video (VLC, mpv, PotPlayer…) cũng không", () => {
    for (const p of ["vlc", "mpv", "potplayermini64", "mpc-hc64"]) expect(decideFullscreen(yt(p), on), p).toBe(false);
  });
  it("kể cả khi Windows báo trạng thái độc quyền do trình duyệt (video bảo vệ nội dung)", () => {
    expect(decideFullscreen(yt("chrome", { exclusive: true }), on)).toBe(false);
  });
  it("người dùng bật tường minh 'cả trình duyệt và trình phát video' thì mới nhường chỗ", () => {
    const withMedia = { ...on, includeMedia: true };
    expect(decideFullscreen(yt("chrome"), withMedia)).toBe(true);
    expect(decideFullscreen(yt("vlc"), withMedia)).toBe(true);
    expect(decideFullscreen(yt("chrome"), { ...withMedia, exceptions: ["chrome"] })).toBe(false);
  });
  it("game thật vẫn nhường chỗ khi người dùng bật tính năng (hành vi cũ giữ nguyên)", () => {
    expect(decideFullscreen(yt("hades"), on)).toBe(true);
    expect(decideFullscreen(yt("hades", { covers: false, exclusive: true }), on)).toBe(true);
  });
  it("công tắc tắt (mặc định mới) → không bao giờ nhường chỗ, kể cả game", () => {
    expect(decideFullscreen(yt("hades"), { enabled: false, exceptions: [] })).toBe(false);
    expect(decideFullscreen(yt("chrome"), { enabled: false, exceptions: [], includeMedia: true })).toBe(false);
  });
});

describe("parseFacts", () => {
  it("nhận đúng kiểu, bỏ rác", () => {
    expect(parseFacts('{"covers":true,"zoomed":false,"ignored":false,"exclusive":false,"exe":"x","mon":[0,0,1920,1080]}')).toEqual({ covers: true, zoomed: false, ignored: false, exclusive: false, exe: "x", monitor: mon });
    expect(parseFacts('{"none":true}')).toBeNull();
    expect(parseFacts("rác")).toBeUndefined();
    expect(parseFacts('{"covers":"yes"}')).toEqual({ covers: false, zoomed: false, ignored: false, exclusive: false, exe: "" });
  });
});

function mockProbe() {
  let emit: ((f: FgFacts | null) => void) | undefined;
  let exit: ((e: Error) => void) | undefined;
  const stop = vi.fn();
  const probe: FullscreenProbe = { start(onFacts, onExit) { emit = onFacts; exit = onExit; return stop; } };
  return { probe, stop, emit: (f: FgFacts | null) => emit!(f), exit: (e: Error) => exit!(e) };
}

describe("createFullscreenWatch (adapter giả)", () => {
  it("chỉ báo khi chuyển trạng thái; dừng thì trả island về", () => {
    const m = mockProbe();
    const changes: boolean[] = [];
    const w = createFullscreenWatch({ probe: m.probe, config: () => on, onChange: (fs) => changes.push(fs) });
    w.start();
    m.emit({ ...game, covers: false });
    m.emit(game); m.emit(game);
    m.emit(null);
    expect(changes).toEqual([true, false]);
    m.emit(game);
    w.stop();
    expect(changes).toEqual([true, false, true, false]);
    expect(m.stop).toHaveBeenCalledOnce();
    expect(w.isFullscreen()).toBe(false);
  });
  it("đổi cấu hình (thêm ngoại lệ) → refresh() tính lại ngay", () => {
    const m = mockProbe();
    let cfg = on;
    const changes: boolean[] = [];
    const w = createFullscreenWatch({ probe: m.probe, config: () => cfg, onChange: (fs) => changes.push(fs) });
    w.start(); m.emit(game);
    cfg = { enabled: true, exceptions: ["game"] };
    w.refresh();
    expect(changes).toEqual([true, false]);
  });
  it("tiến trình dò chết → không kẹt ở trạng thái ẩn, ghi log", () => {
    const m = mockProbe();
    const changes: boolean[] = [];
    const log = vi.fn();
    const w = createFullscreenWatch({ probe: m.probe, config: () => on, onChange: (fs) => changes.push(fs), log });
    w.start(); m.emit(game); m.exit(new Error("chết"));
    expect(changes).toEqual([true, false]);
    expect(log).toHaveBeenCalled();
  });
});
