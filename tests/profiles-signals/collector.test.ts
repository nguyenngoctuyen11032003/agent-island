import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ForegroundFacts, Signals } from "../../src/core/profile-types";
import { createSignalCollector } from "../../src/main/profiles/collector";
import type { CaptureResult } from "../../src/main/profiles/capture";
import type { ForegroundProbe } from "../../src/main/profiles/foreground";
import type { GameLibrary } from "../../src/main/profiles/game-library";

const T0 = new Date(2026, 11, 17, 22, 30, 0).getTime(); // 22:30 thứ Năm (giờ máy)

function setup(over: { inputs?: Parameters<typeof createSignalCollector>[0]["inputs"]; capture?: (m: readonly string[]) => Promise<CaptureResult>; lib?: string[] } = {}) {
  const out: Signals[] = [];
  let line!: (l: string) => void;
  let probeStops = 0;
  const probe: ForegroundProbe = { start: (_o, onLine) => { line = onLine; return () => { probeStops++; }; } };
  let libs = over.lib ?? [];
  const lib: GameLibrary = { get: vi.fn(async () => libs), refresh: vi.fn(async () => libs), cached: () => libs };
  const readCapture = vi.fn(over.capture ?? (async () => ({ screenShare: "no", apps: [] }) as CaptureResult));
  let t = T0;
  const c = createSignalCollector({
    probe, library: lib, readCapture, onSignals: (s) => out.push(s),
    inputs: { now: () => t, ...over.inputs },
    heartbeatMs: 2000, captureEveryMs: 5000,
  });
  return { c, out, push: (l: string) => line(l), lib, readCapture, probeStops: () => probeStops, tick: (ms: number) => { t += ms; vi.advanceTimersByTime(ms); }, setLibs: (l: string[]) => { libs = l; } };
}

describe("createSignalCollector", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("snapshot mặc định trung tính, giờ/thứ theo giờ máy", () => {
    const { c } = setup();
    expect(c.snapshot()).toEqual({
      now: T0, minuteOfDay: 22 * 60 + 30, weekday: 4, calendarMeeting: "none", callApps: [], foreground: null, qns: 0, media: null,
      focusSession: false, screenShare: "no", captureApps: [], idleSec: null, locked: false, battery: null, manualPrivacy: false,
    });
  });

  it("hợp nhất đầu vào tiêm + tiền cảnh + chụp màn hình", async () => {
    const s = setup({
      inputs: {
        calendarMeeting: () => "certain", callApps: () => [{ exe: "ms-teams", kind: "mic" }], media: () => ({ playing: true, exe: "vlc", hasVideo: true }),
        focusSession: () => true, idleSec: () => 3.7, locked: () => false, battery: () => ({ percent: 15, charging: false }), manualPrivacy: () => true,
      },
      capture: async () => ({ screenShare: "yes", apps: ["ms-teams"] }),
    });
    s.c.start();
    await vi.advanceTimersByTimeAsync(0);
    s.push('{"exe":"ms-teams","path":"C:\\\\x\\\\ms-teams.exe","cls":"TeamsWebView","covers":false,"zoomed":true,"ignored":false,"qns":6}');
    const snap = s.c.snapshot();
    expect(snap).toMatchObject({
      calendarMeeting: "certain", callApps: [{ exe: "ms-teams", kind: "mic" }], media: { playing: true, exe: "vlc", hasVideo: true }, focusSession: true,
      idleSec: 3, battery: { percent: 15, charging: false }, manualPrivacy: true, screenShare: "yes", captureApps: ["ms-teams"], qns: 6,
    });
    expect((snap.foreground as ForegroundFacts).exe).toBe("ms-teams");
    expect(s.out.at(-1)).toEqual(snap);
    s.c.stop();
  });

  it("phát ngay khi tiền cảnh đổi (không phát khi trùng), và nhịp tim mỗi 2 s", () => {
    const s = setup();
    s.c.start();
    const n0 = s.out.length; // phát khởi đầu
    s.push('{"exe":"a"}'); s.push('{"exe":"a"}');
    expect(s.out.length).toBe(n0 + 1);
    s.tick(2000); expect(s.out.length).toBe(n0 + 2);
    s.tick(2000); expect(s.out.length).toBe(n0 + 3);
    s.c.stop();
  });

  it("phát khi kết quả chụp màn hình đổi; không đọc chồng lấn", async () => {
    let res: CaptureResult = { screenShare: "no", apps: [] };
    const s = setup({ capture: async () => res });
    s.c.start();
    await vi.advanceTimersByTimeAsync(0);
    const n = s.out.length;
    res = { screenShare: "maybe", apps: ["obs64"] };
    await vi.advanceTimersByTimeAsync(5000);
    expect(s.out.some((x) => x.screenShare === "maybe" && x.captureApps[0] === "obs64")).toBe(true);
    expect(s.out.length).toBeGreaterThan(n);
    s.c.stop();
  });

  it("truyền danh sách app họp từ đầu vào cho đọc chụp màn hình", async () => {
    const s = setup({ inputs: { meetingApps: () => ["webex"] } });
    s.c.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(s.readCapture).toHaveBeenCalledWith(["webex"]);
    s.c.stop();
  });

  it("captureEnabled=false thì không đọc registry", async () => {
    const out: Signals[] = [];
    const readCapture = vi.fn(async () => ({ screenShare: "no", apps: [] }) as CaptureResult);
    const c = createSignalCollector({ probe: { start: () => () => {} }, readCapture, onSignals: (s) => out.push(s), captureEnabled: () => false, library: { get: async () => [], refresh: async () => [], cached: () => [] } });
    c.start();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(readCapture).not.toHaveBeenCalled();
    c.stop();
  });

  it("đang chia sẻ màn hình thì rút sạc (tiết kiệm pin ngừng đọc): vẫn theo tới lúc chia sẻ xong, không kẹt 'đang chia sẻ'", async () => {
    let saving = false;
    let cap: CaptureResult = { screenShare: "yes", apps: ["ms-teams"] };
    const readCapture = vi.fn(async () => cap);
    const c = createSignalCollector({ probe: { start: () => () => {} }, readCapture, onSignals: () => {}, captureEnabled: () => !saving, library: { get: async () => [], refresh: async () => [], cached: () => [] } });
    c.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(c.snapshot().screenShare).toBe("yes");
    saving = true;
    cap = { screenShare: "no", apps: [] };
    await vi.advanceTimersByTimeAsync(10_000);
    expect(c.snapshot().screenShare).toBe("no");
    const n = readCapture.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(readCapture.mock.calls.length).toBe(n); // hết chia sẻ rồi thì lại nghỉ như cũ
    c.stop();
  });

  it("thư viện game: quét khi khởi động, getLibraries trả cache, tắt quét thì rỗng", () => {
    let scan = true;
    const s = setup({ lib: ["d:/steam/steamapps/common"], inputs: { scanLibraries: () => scan } });
    s.c.start();
    expect(s.lib.get).toHaveBeenCalledTimes(1);
    expect(s.c.getLibraries()).toEqual(["d:/steam/steamapps/common"]);
    scan = false;
    expect(s.c.getLibraries()).toEqual([]);
    s.c.stop();
  });

  it("đầu vào ném lỗi → giá trị trung tính, không sập; onSignals ném lỗi cũng không sập", () => {
    const out: Signals[] = [];
    const c = createSignalCollector({
      probe: { start: () => () => {} }, library: { get: async () => [], refresh: async () => [], cached: () => [] }, readCapture: async () => ({ screenShare: "no", apps: [] }),
      inputs: { calendarMeeting: () => { throw new Error("x"); }, idleSec: () => { throw new Error("x"); }, battery: () => { throw new Error("x"); } },
      onSignals: (s) => { out.push(s); throw new Error("nghe hỏng"); },
    });
    expect(() => c.start()).not.toThrow();
    expect(out[0]).toMatchObject({ calendarMeeting: "none", idleSec: null, battery: null });
    c.stop();
  });

  it("poke() phát ngay; idle âm/NaN → null", () => {
    let idle: number | null = -5;
    const s = setup({ inputs: { idleSec: () => idle } });
    s.c.start();
    const n = s.out.length;
    s.c.poke();
    expect(s.out.length).toBe(n + 1);
    expect(s.out.at(-1)!.idleSec).toBeNull();
    idle = 61; s.c.poke();
    expect(s.out.at(-1)!.idleSec).toBe(61);
    s.c.stop();
  });

  it("refreshForeground tính lại onIslandMonitor khi island đổi màn hình", () => {
    let isl = { x: 0, y: 0, w: 1920, h: 1080 };
    const out: Signals[] = [];
    let line!: (l: string) => void;
    const c = createSignalCollector({
      probe: { start: (_o, l) => { line = l; return () => {}; } }, islandMonitor: () => isl, onSignals: (s) => out.push(s),
      library: { get: async () => [], refresh: async () => [], cached: () => [] }, readCapture: async () => ({ screenShare: "no", apps: [] }),
    });
    c.start();
    line('{"exe":"a","mon":[0,0,1920,1080]}');
    expect(c.snapshot().foreground!.onIslandMonitor).toBe(true);
    isl = { x: 1920, y: 0, w: 1920, h: 1080 };
    c.refreshForeground();
    expect(c.snapshot().foreground!.onIslandMonitor).toBe(false);
    c.stop();
  });

  it("stop(): dừng probe và mọi bộ hẹn giờ, không phát nữa", async () => {
    const s = setup();
    s.c.start();
    await vi.advanceTimersByTimeAsync(0);
    s.c.stop();
    expect(s.probeStops()).toBe(1);
    const n = s.out.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(s.out.length).toBe(n);
    expect(vi.getTimerCount()).toBe(0);
  });
});
