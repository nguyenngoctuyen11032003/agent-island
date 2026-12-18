import { describe, expect, it } from "vitest";
import { forAll, g, envSeed } from "../_pbt";
// @ts-expect-error script .mjs không có khai báo kiểu
import { DRIFT_LIMIT_PCT, NOISE_FLOOR, checkHelpers, cpuByType, driftOf, durationMs, evaluateDrift, latencyDrift, normalizeSample, slopePerHour, splitHalves, summarizeSample, warmupMs, withCpu } from "../../../scripts/e2e/lib/soak-math.mjs";

const SEED = envSeed() ?? 20261218;
const MB = 1024 * 1024;
const proc = (pid: number, o: Record<string, unknown> = {}) => ({ pid, ppid: 1, name: "electron.exe", type: "renderer", ws: 100 * MB, priv: 150 * MB, wsPriv: 60 * MB, handles: 300, cpu: 0, ...o });
const row = (t: number, o: Record<string, number> = {}) => ({ t, wsPrivMB: 200, privMB: 300, wsMB: 400, handles: 4000, procs: 9, cpuPct: 5, ...o });
const series = (n: number, f: (i: number) => Record<string, number>, stepMs = 15000) => Array.from({ length: n }, (_, i) => row(i * stepMs, f(i)));

describe("normalizeSample / summarizeSample", () => {
  it("PowerShell 5.1 trả một tiến trình dạng đối tượng đơn ⇒ vẫn thành mảng", () => {
    expect(normalizeSample({ t: 5, procs: { pid: 1, ppid: 0, name: "a", type: "main", ws: 1, priv: 2, wsPriv: 3, handles: 4, cpu: 5 } }).procs).toHaveLength(1);
    expect(normalizeSample({ t: 5 }).procs).toEqual([]);
    expect(normalizeSample(null).procs).toEqual([]);
  });
  it("tổng hợp bộ nhớ/handle/số tiến trình + phân rã theo loại", () => {
    const s = summarizeSample(normalizeSample({ t: 10, procs: [proc(1, { type: "main" }), proc(2), proc(3)] }));
    expect(s.procs).toBe(3);
    expect(s.handles).toBe(900);
    expect(s.wsPrivMB).toBeCloseTo(180, 5);
    expect(s.byType.renderer.count).toBe(2);
    expect(s.pids).toEqual([1, 2, 3]);
  });
  it("giá trị lạ (NaN/chuỗi) về 0, không làm hỏng tổng", () => {
    const s = summarizeSample(normalizeSample({ t: 1, procs: [{ pid: 1, ws: "x", priv: null, wsPriv: undefined, handles: NaN, cpu: "7" }] }));
    expect(s.wsMB).toBe(0); expect(s.handles).toBe(0); expect(s.cpuTime100ns).toBe(7);
  });
});

describe("withCpu: CPU theo từng PID", () => {
  const mk = (t: number, cpuByPid: Record<number, number>) => ({ t, cpuByPid, cpuTime100ns: Object.values(cpuByPid).reduce((a, b) => a + b, 0) });
  it("hiệu CPU lũy kế / thời gian = % một lõi", () => {
    // 1 s thực, tiến trình dùng thêm 0,5 s CPU (5.000.000 × 100 ns) ⇒ 50%
    const r = withCpu([mk(0, { 1: 0 }), mk(1000, { 1: 5_000_000 })]);
    expect(r[1].cpuPct).toBeCloseTo(50, 5);
  });
  it("tiến trình MỚI tính toàn bộ CPU của nó; tiến trình CHẾT không làm tổng âm", () => {
    const r = withCpu([mk(0, { 1: 10_000_000, 2: 10_000_000 }), mk(1000, { 1: 10_000_000, 3: 1_000_000 })]);
    expect(r[1].cpuPct).toBeCloseTo(10, 5); // chỉ PID 3 mới (0,1 s trên 1 s)
    expect(r[1].cpuPct).toBeGreaterThanOrEqual(0);
  });
  it("PID tái sử dụng với CPU nhỏ hơn ⇒ 0, không âm", () => {
    const r = withCpu([mk(0, { 1: 9_000_000 }), mk(1000, { 1: 100 })]);
    expect(r[1].cpuPct).toBe(0);
  });
  it("khoảng thời gian bằng 0 ⇒ 0 (không chia cho 0)", () => {
    expect(withCpu([mk(5, { 1: 0 }), mk(5, { 1: 99 })])[1].cpuPct).toBe(0);
  });
});

describe("splitHalves / durationMs / warmupMs", () => {
  it("bỏ phần khởi động rồi chia đôi theo thứ tự thời gian", () => {
    const rows = series(20, () => ({}));
    const { warm, first, second } = splitHalves(rows, 60_000);
    expect(warm).toHaveLength(4);
    expect(first.length).toBe(8); expect(second.length).toBe(8);
    expect(first.at(-1)!.t).toBeLessThan(second[0].t);
  });
  it("tham số thời lượng: giờ thắng phút; mặc định 20 phút; giá trị xấu ⇒ mặc định", () => {
    expect(durationMs({ hours: "72" })).toBe(72 * 3_600_000);
    expect(durationMs({ hours: "1", minutes: "5" })).toBe(3_600_000);
    expect(durationMs({ minutes: "25" })).toBe(25 * 60_000);
    expect(durationMs({})).toBe(20 * 60_000);
    expect(durationMs({ hours: "abc", minutes: "-3" })).toBe(20 * 60_000);
  });
  it("khởi động ổn định: ≥ 3 phút, ≈ 10% thời lượng, tối đa 30 phút, không quá 40% bản ngắn", () => {
    expect(warmupMs(25 * 60_000)).toBe(3 * 60_000);
    expect(warmupMs(72 * 3_600_000)).toBe(30 * 60_000);
    expect(warmupMs(2 * 60_000)).toBeLessThanOrEqual(0.4 * 2 * 60_000);
    expect(warmupMs(100 * 60_000, 0)).toBe(0);
  });
});

describe("driftOf: ngưỡng 10% + sàn nhiễu", () => {
  it("chênh ≤ 10% ⇒ ok", () => { expect(driftOf([row(0, { wsPrivMB: 200 })], [row(1, { wsPrivMB: 219 })], "wsPrivMB").verdict).toBe("ok"); });
  it("> 10% và vượt sàn ⇒ drift", () => {
    const d = driftOf([row(0, { wsPrivMB: 200 })], [row(1, { wsPrivMB: 230 })], "wsPrivMB");
    expect(d.verdict).toBe("drift"); expect(d.pct).toBeCloseTo(15, 5);
  });
  it("> 10% nhưng dưới sàn nhiễu ⇒ noise (vẫn đạt)", () => {
    expect(driftOf([row(0, { cpuPct: 1 })], [row(1, { cpuPct: 1.2 })], "cpuPct").verdict).toBe("noise");
    expect(driftOf([row(0, { handles: 100 })], [row(1, { handles: 120 })], "handles").verdict).toBe("noise");
  });
  it("giảm mạnh không bao giờ là drift", () => { expect(driftOf([row(0, { wsPrivMB: 400 })], [row(1, { wsPrivMB: 100 })], "wsPrivMB").verdict).toBe("ok"); });
  it("từ 0 lên có giá trị: vượt sàn ⇒ drift", () => { expect(driftOf([row(0, { procs: 0 })], [row(1, { procs: 5 })], "procs").verdict).toBe("drift"); });
  it("thuộc tính: chuỗi hằng ⇒ drift 0 ở mọi chỉ số; nhân cả hai nửa với k>0 không đổi phần trăm", async () => {
    await forAll(g.record({ v: g.int(1, 5000), k: g.int(1, 20) }), ({ v, k }) => {
      const a = [row(0, { wsPrivMB: v })], b = [row(1, { wsPrivMB: v })];
      if (driftOf(a, b, "wsPrivMB").pct !== 0) return false;
      const d1 = driftOf([row(0, { wsPrivMB: v })], [row(1, { wsPrivMB: v * 1.5 })], "wsPrivMB").pct;
      const d2 = driftOf([row(0, { wsPrivMB: v * k })], [row(1, { wsPrivMB: v * 1.5 * k })], "wsPrivMB").pct;
      return Math.abs(d1 - d2) < 1e-6;
    }, { seed: SEED, name: "driftOf bất biến theo tỉ lệ" });
  });
});

describe("evaluateDrift: kết luận cả lần soak", () => {
  const WARM = 60_000;
  it("chuỗi phẳng có nhiễu nhỏ ⇒ ĐẠT", () => {
    const rows = series(60, (i) => ({ wsPrivMB: 200 + (i % 3), handles: 4000 + (i % 5), cpuPct: 5 + (i % 2) * 0.1 }));
    const ev = evaluateDrift(rows, { warmMs: WARM });
    expect(ev.enough).toBe(true); expect(ev.pass).toBe(true);
  });
  it("rò rỉ bộ nhớ (tăng đều 1 MB/mẫu) ⇒ KHÔNG ĐẠT ở wsPrivMB, dốc dương", () => {
    const rows = series(60, (i) => ({ wsPrivMB: 200 + i }));
    const ev = evaluateDrift(rows, { warmMs: WARM });
    expect(ev.pass).toBe(false);
    const m = ev.metrics.find((x: { key: string }) => x.key === "wsPrivMB");
    expect(m.verdict).toBe("drift"); expect(m.slopePerHour).toBeGreaterThan(0);
  });
  it("rò handle ⇒ không đạt; số tiến trình tăng 9→12 ⇒ không đạt", () => {
    expect(evaluateDrift(series(60, (i) => ({ handles: 4000 + i * 30 })), { warmMs: WARM }).pass).toBe(false);
    expect(evaluateDrift(series(60, (i) => ({ procs: i < 35 ? 9 : 12 })), { warmMs: WARM }).pass).toBe(false);
  });
  it("tăng trong lúc KHỞI ĐỘNG (bị bỏ qua) không tính là drift", () => {
    const rows = series(60, (i) => ({ wsPrivMB: i < 4 ? 100 + i * 25 : 200 }));
    expect(evaluateDrift(rows, { warmMs: WARM }).pass).toBe(true);
  });
  it("quá ít mẫu ⇒ enough=false và pass=false (không kết luận bừa)", () => {
    const ev = evaluateDrift(series(6, () => ({})), { warmMs: WARM });
    expect(ev.enough).toBe(false); expect(ev.pass).toBe(false); expect(ev.reason).toMatch(/quá ít mẫu/);
  });
  it("ngưỡng và sàn đã công bố", () => { expect(DRIFT_LIMIT_PCT).toBe(10); expect(NOISE_FLOOR.wsPrivMB).toBeGreaterThan(0); });
});

describe("slopePerHour / latencyDrift", () => {
  it("độ dốc tuyến tính", () => {
    const ts = [0, 1, 2, 3].map((h) => h * 3_600_000);
    expect(slopePerHour(ts, [10, 20, 30, 40])).toBeCloseTo(10, 6);
    expect(slopePerHour([0], [1])).toBe(0);
    expect(slopePerHour(ts, [5, 5, 5, 5])).toBe(0);
  });
  it("độ trễ p95 tăng gấp đôi và vượt sàn ⇒ drift; dao động nhỏ ⇒ ok", () => {
    const mkLat = (f: (i: number) => number) => Array.from({ length: 400 }, (_, i) => ({ t: 1000 + i * 100, ms: f(i) }));
    expect(latencyDrift(mkLat((i) => (i < 200 ? 10 : 60)), 0, 1000).verdict).toBe("drift");
    expect(latencyDrift(mkLat((i) => 10 + (i % 4)), 0, 1000).verdict).toBe("ok");
    expect(latencyDrift([], 0, 0).enough).toBe(false);
  });
});

describe("cpuByType / script PowerShell phụ", () => {
  it("normalizeSample + summarizeSample giữ tên script và thời điểm sinh của tiến trình PowerShell phụ", () => {
    const s = summarizeSample(normalizeSample({ t: 10, procs: [proc(1, { type: "main" }), proc(7, { name: "powershell.exe", type: "powershell", script: "media.ps1", born: 1234 })] }));
    expect(s.kids).toEqual([{ pid: 7, script: "media.ps1", born: 1234 }]);
    expect(s.typeByPid[7]).toBe("powershell:media.ps1");
  });
  it("CPU % theo loại: cộng theo từng PID, tiến trình mới sinh tính từ 0, tiến trình đã thoát không âm", () => {
    const rows = [
      { t: 0, cpuByPid: { 1: 0, 2: 0 }, typeByPid: { 1: "main", 2: "renderer" } },
      // 1 s sau: main dùng 0,5 s CPU; renderer 0,25 s; PID 3 (gpu) mới sinh đã dùng 0,1 s.
      { t: 1000, cpuByPid: { 1: 5e6, 2: 2.5e6, 3: 1e6 }, typeByPid: { 1: "main", 2: "renderer", 3: "gpu-process" } },
      // PID 2 thoát (không còn trong mẫu), PID 1 thêm 0,5 s.
      { t: 2000, cpuByPid: { 1: 1e7, 3: 1e6 }, typeByPid: { 1: "main", 3: "gpu-process" } },
    ];
    const c = cpuByType(rows);
    expect(c.main).toBeCloseTo(50, 5);
    expect(c.renderer).toBeCloseTo(12.5, 5);
    expect(c["gpu-process"]).toBeCloseTo(5, 5);
  });
  it("ít hơn 2 mẫu ⇒ rỗng", () => {
    expect(cpuByType([])).toEqual({});
    expect(cpuByType([{ t: 0, cpuByPid: { 1: 1 }, typeByPid: { 1: "main" } }])).toEqual({});
  });
});

describe("checkHelpers: họ PowerShell phụ", () => {
  const kid = (script: string, pid: number) => ({ pid, script, born: 0 });
  const RES = ["media.ps1", "profile-foreground.ps1", "smart-capture-keys.ps1"];
  const base = () => RES.map((s, i) => kid(s, 10 + i));
  it("đủ 3 helper thường trú, mỗi loại 1 bản ⇒ ổn và sạch", () => {
    const r = checkHelpers([{ kids: base() }, { kids: base() }]);
    expect(r.ok).toBe(true); expect(r.clean).toBe(true);
  });
  it("sinh đôi một helper thường trú ⇒ lỗi (đây là rò thật)", () => {
    const r = checkHelpers([{ kids: base() }, { kids: [...base(), kid("media.ps1", 99)] }]);
    expect(r.ok).toBe(false);
    expect(r.dup).toEqual({ "media.ps1": 2 });
  });
  it("script lạ ⇒ lỗi; script đã biết của module tùy chọn thì không", () => {
    const r = checkHelpers([{ kids: [...base(), kid("evil.ps1", 5)] }]);
    expect(r.ok).toBe(false);
    expect(r.unknown).toEqual(["evil.ps1"]);
    expect(checkHelpers([{ kids: [...base(), kid("battery.ps1", 6), kid("-Command", 7)] }]).ok).toBe(true);
  });
  it("focus.ps1/top.ps1 xuất hiện ⇒ nhiễu từ ngoài (clean=false), không bị tính là rò", () => {
    const r = checkHelpers([{ kids: base() }, { kids: [...base(), kid("focus.ps1", 50), kid("top.ps1", 51)] }, { kids: base() }]);
    expect(r.ok).toBe(true);
    expect(r.clean).toBe(false);
    expect(r.interference.sort()).toEqual(["focus.ps1", "top.ps1"]);
  });
  it("whisper-server.exe / tar.exe trong cây tiến trình ⇒ nhiễu từ ngoài", () => {
    const r = checkHelpers([{ kids: base(), typeByPid: { 1: "main", 2: "whisper-server.exe" } }]);
    expect(r.clean).toBe(false);
    expect(r.interference).toEqual(["whisper-server.exe"]);
    expect(checkHelpers([{ kids: base(), typeByPid: { 1: "main", 2: "renderer", 3: "conhost.exe" } }]).clean).toBe(true);
  });
});
