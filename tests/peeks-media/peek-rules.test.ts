import { describe, expect, it } from "vitest";
import { diffPeeks, PeekScheduler, type PeekConfig, type RawState } from "../../src/core/peek-rules";

const base: RawState = { ac: true, batt: 80, caps: false, num: true, vol: 40, mute: false, devId: "a", devName: "Loa" };
const cfg = (over: Partial<PeekConfig> = {}): PeekConfig => ({ enabled: { power: true, audio: true, lock: true, volume: true }, showMs: 2500, quiet: false, ...over });

describe("diffPeeks", () => {
  it("lần đọc đầu không sinh peek", () => { expect(diffPeeks(undefined, base)).toEqual([]); });
  it("rút sạc kèm % pin", () => {
    const [p] = diffPeeks(base, { ...base, ac: false, batt: 79 });
    expect(p).toMatchObject({ kind: "power", data: { kind: "power", plugged: false, pct: 79 } });
  });
  it("chỉ % pin đổi: không peek", () => { expect(diffPeeks(base, { ...base, batt: 70 })).toEqual([]); });
  it("Caps và Num cùng đổi → hai peek riêng", () => {
    const ps = diffPeeks(base, { ...base, caps: true, num: false });
    expect(ps.map((p) => p.key)).toEqual(["lock:caps", "lock:num"]);
  });
  it("đổi thiết bị âm thanh: peek thiết bị, KHÔNG kèm peek âm lượng", () => {
    const ps = diffPeeks(base, { ...base, devId: "b", devName: "Tai nghe", vol: 20 });
    expect(ps).toHaveLength(1);
    expect(ps[0]).toMatchObject({ kind: "audio", data: { name: "Tai nghe" } });
  });
  it("âm lượng / tắt tiếng", () => {
    expect(diffPeeks(base, { ...base, vol: 41 })[0]).toMatchObject({ kind: "volume", data: { level: 41, muted: false } });
    expect(diffPeeks(base, { ...base, mute: true })[0]).toMatchObject({ kind: "volume", data: { muted: true } });
  });
  it("trường thiếu (không có pin / không đọc được) không sinh peek", () => {
    expect(diffPeeks({ caps: false }, { caps: false, ac: true })).toEqual([]);
    expect(diffPeeks(base, { ...base, devId: "" })).toEqual([]);
  });
});

describe("PeekScheduler", () => {
  const vol = (level: number) => diffPeeks(base, { ...base, vol: level })[0]!;
  const caps = (on: boolean) => diffPeeks({ ...base, caps: !on }, { ...base, caps: on })[0]!;
  const unplug = diffPeeks(base, { ...base, ac: false })[0]!;
  const replug = diffPeeks({ ...base, ac: false }, base)[0]!;
  const dev = (id: string) => diffPeeks(base, { ...base, devId: id, devName: id })[0]!;

  it("hiện ngay rồi tự thu sau showMs", () => {
    const s = new PeekScheduler();
    s.push(caps(true), 0, cfg());
    expect(s.step(0, cfg()).show?.key).toBe("lock:caps");
    expect(s.step(2499, cfg())).toEqual({});
    expect(s.step(2500, cfg())).toEqual({ hide: true });
    expect(s.current()).toBeUndefined();
  });
  it("âm lượng liên tục: cập nhật tại chỗ, kéo dài thời gian, không xếp hàng", () => {
    const s = new PeekScheduler();
    s.push(vol(41), 0, cfg()); s.step(0, cfg());
    s.push(vol(45), 300, cfg());
    const r = s.step(300, cfg());
    expect(r.show?.data).toMatchObject({ level: 45 });
    expect(s.current()?.until).toBe(2800);
    expect(s.pending()).toBe(0);
  });
  it("loại bị tắt hoặc đang Không làm phiền: bỏ", () => {
    const s = new PeekScheduler();
    s.push(vol(41), 0, cfg({ enabled: { power: true, audio: true, lock: true, volume: false } }));
    s.push(caps(true), 0, cfg({ quiet: true }));
    expect(s.step(0, cfg())).toEqual({});
    expect(s.pending()).toBe(0);
  });
  it("sạc chập chờn (rút rồi cắm lại trong lúc chờ ổn định) → không hiện gì", () => {
    const s = new PeekScheduler();
    s.push(unplug, 0, cfg());
    expect(s.step(0, cfg())).toEqual({});
    s.push(replug, 300, cfg());
    expect(s.step(2000, cfg())).toEqual({});
    expect(s.pending()).toBe(0);
  });
  it("sạc ổn định sau thời gian chờ → hiện", () => {
    const s = new PeekScheduler();
    s.push(unplug, 0, cfg());
    expect(s.nextWake(0)).toBe(800);
    expect(s.step(800, cfg()).show?.kind).toBe("power");
  });
  it("thiết bị âm thanh đổi nhiều lần liên tiếp → chỉ hiện thiết bị cuối", () => {
    const s = new PeekScheduler();
    s.push(dev("b"), 0, cfg()); s.push(dev("c"), 500, cfg());
    expect(s.step(1300, cfg())).toEqual({});
    expect(s.step(1700, cfg()).show?.data).toMatchObject({ name: "c" });
  });
  it("không chồng chéo: ưu tiên thấp hơn chờ; ưu tiên cao hơn thay ngay", () => {
    const s = new PeekScheduler();
    s.push(unplug, 0, cfg()); s.step(800, cfg());
    s.push(caps(true), 900, cfg());
    expect(s.step(900, cfg())).toEqual({});
    expect(s.step(3300, cfg()).show?.key).toBe("lock:caps");
    const s2 = new PeekScheduler();
    s2.push(caps(true), 0, cfg()); s2.step(0, cfg());
    s2.push(unplug, 100, cfg());
    expect(s2.step(900, cfg()).show?.kind).toBe("power");
  });
  it("peek chờ quá lâu thì bỏ (không hiện tin cũ)", () => {
    const s = new PeekScheduler();
    s.push(unplug, 0, cfg()); s.step(800, cfg());
    s.push(caps(true), 900, cfg());
    s.push(vol(10), 901, cfg());
    // power đang hiện tới 3300; caps/volume chờ. Giả lập power bị kéo dài (máy ngủ) → tin cũ quá 5 s bị bỏ.
    expect(s.step(7000, cfg())).toEqual({ hide: true });
    expect(s.pending()).toBe(0);
  });
});
