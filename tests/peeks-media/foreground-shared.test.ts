import { describe, expect, it, vi } from "vitest";
import { createSharedProbe } from "../../src/main/profiles/foreground-shared";
import { foregroundBackedProbe, factsFromSample } from "../../src/main/modules/fullscreen-watch";
import { parseForeground, type ForegroundProbe } from "../../src/main/profiles/foreground";

function fakeInner() {
  const started: Array<{ intervalMs: number; line(l: string): void; exit(e: Error): void; stop: ReturnType<typeof vi.fn> }> = [];
  const probe: ForegroundProbe = {
    start(o, onLine, onExit) { const stop = vi.fn(); started.push({ intervalMs: o.intervalMs, line: onLine, exit: onExit, stop }); return stop; },
  };
  return { probe, started };
}
const LINE = '{"exe":"game","path":"C:\\\\g.exe","cls":"X","covers":true,"zoomed":false,"ignored":false,"qns":3,"mon":[0,0,1920,1080]}';

describe("createSharedProbe", () => {
  it("hai người nghe dùng chung một tiến trình; dừng khi người cuối rời đi", () => {
    const { probe, started } = fakeInner();
    const sp = createSharedProbe(probe);
    const a = vi.fn(), b = vi.fn();
    const stopA = sp.start({ intervalMs: 500 }, a, () => {});
    const stopB = sp.start({ intervalMs: 500 }, b, () => {});
    expect(started).toHaveLength(1);
    started[0]!.line(LINE);
    expect(a).toHaveBeenCalledWith(LINE); expect(b).toHaveBeenCalledWith(LINE);
    stopA();
    expect(started[0]!.stop).not.toHaveBeenCalled();
    stopB();
    expect(started[0]!.stop).toHaveBeenCalledTimes(1);
  });
  it("người đến sau nhận lại dòng cuối", async () => {
    const { probe, started } = fakeInner();
    const sp = createSharedProbe(probe);
    sp.start({ intervalMs: 500 }, () => {}, () => {});
    started[0]!.line(LINE);
    const late = vi.fn();
    sp.start({ intervalMs: 500 }, late, () => {});
    await Promise.resolve();
    expect(late).toHaveBeenCalledWith(LINE);
  });
  it("người nghe cần nhịp nhanh hơn thì khởi động lại probe với nhịp nhỏ nhất", () => {
    const { probe, started } = fakeInner();
    const sp = createSharedProbe(probe);
    sp.start({ intervalMs: 2000 }, () => {}, () => {});
    sp.start({ intervalMs: 500 }, () => {}, () => {});
    expect(started.map((s) => s.intervalMs)).toEqual([2000, 500]);
    expect(started[0]!.stop).toHaveBeenCalled();
  });
  it("probe chết → mọi người nghe nhận onExit; đăng ký lại dựng probe mới", () => {
    const { probe, started } = fakeInner();
    const sp = createSharedProbe(probe);
    const e1 = vi.fn(), e2 = vi.fn();
    sp.start({ intervalMs: 500 }, () => {}, e1);
    sp.start({ intervalMs: 500 }, () => {}, e2);
    started[0]!.exit(new Error("x"));
    expect(e1).toHaveBeenCalled(); expect(e2).toHaveBeenCalled();
    sp.start({ intervalMs: 500 }, () => {}, () => {});
    expect(started).toHaveLength(2);
  });
});

describe("foregroundBackedProbe", () => {
  it("đổi mẫu tiền cảnh thành sự kiện toàn màn hình (qns 3 = độc quyền, có khung màn hình)", () => {
    const f = factsFromSample(parseForeground(LINE)!)!;
    expect(f).toMatchObject({ covers: true, exclusive: true, exe: "game", monitor: { x: 0, y: 0, w: 1920, h: 1080 } });
    expect(factsFromSample(parseForeground('{"none":true,"qns":1}')!)).toBeNull();
  });
  it("chuyển dòng JSON sang onFacts, bỏ dòng hỏng", () => {
    const { probe, started } = fakeInner();
    const onFacts = vi.fn();
    foregroundBackedProbe(probe).start(onFacts, () => {});
    expect(started[0]!.intervalMs).toBe(500);
    started[0]!.line("rác"); started[0]!.line('{"none":true,"qns":1}');
    expect(onFacts).toHaveBeenCalledTimes(1); expect(onFacts).toHaveBeenCalledWith(null);
  });
});
