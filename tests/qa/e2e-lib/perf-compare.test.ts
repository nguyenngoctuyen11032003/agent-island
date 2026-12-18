import { describe, expect, it } from "vitest";
import { forAll, g, envSeed } from "../_pbt";
// @ts-expect-error script .mjs không có khai báo kiểu
import { LIMIT_PCT, METRICS, compare, judge, machineInfo, makeBaseline, medianResult, sameMachine } from "../../../scripts/e2e/lib/perf-compare.mjs";

const SEED = envSeed() ?? 20261218;
const summary = (o: Record<string, unknown> = {}) => ({ memoryBasis: "private", privateMB: { mean: 400, max: 420 }, cpuPercentMean: 2, idleWakeupsPerSecMean: 3, processCount: 5, byType: {}, samples: 30, ...o });
const machine = { cpu: "Intel(R) Core(TM) i5", logicalCores: 12, ramGB: 16, os: "win32 10.0", arch: "x64" };
const baseline = { measured: summary(), machine };
const result = (s: Record<string, unknown>, m = machine) => ({ summary: summary(s), machine: m, when: "2026-12-18T00:00:00Z", app: "0.1.0", electron: "45.0.0", platform: "win32", arch: "x64", warmSeconds: 20, spanSeconds: 60, violations: [] });

describe("judge", () => {
  it("bằng nhau/giảm ⇒ ok hoặc better", () => {
    expect(judge(100, 100).verdict).toBe("ok");
    expect(judge(100, 95).verdict).toBe("ok");
    expect(judge(100, 50).verdict).toBe("better");
  });
  it("xấu đi ≤ 10% ⇒ ok; > 10% và vượt sàn ⇒ worse; > 10% dưới sàn ⇒ noise", () => {
    expect(judge(100, 110, { floor: 1 }).verdict).toBe("ok");
    expect(judge(100, 111, { floor: 5 }).verdict).toBe("worse");
    expect(judge(0.2, 0.3, { floor: 0.15 }).verdict).toBe("noise");
  });
  it("thiếu số liệu ⇒ n/a (không báo hồi quy bừa)", () => {
    expect(judge(null, 3).verdict).toBe("n/a");
    expect(judge(3, undefined).verdict).toBe("n/a");
    expect(judge(NaN, 1).verdict).toBe("n/a");
  });
  it("cơ sở 0: giá trị > sàn ⇒ worse", () => { expect(judge(0, 3, { floor: 0.5 }).verdict).toBe("worse"); });
  it("thuộc tính: không bao giờ 'worse' khi value ≤ base; luôn 'worse' khi value > 1,1×base và chênh > sàn", async () => {
    await forAll(g.record({ base: g.int(1, 5000), up: g.int(0, 300), floor: g.int(0, 10) }), ({ base, up, floor }) => {
      const down = judge(base, base - Math.min(base, up), { floor }).verdict;
      if (down === "worse") return false;
      const value = base * (1 + (10 + up) / 100) + 0.001;
      const v = judge(base, value, { floor }).verdict;
      return value - base > floor ? v === "worse" : v === "noise";
    }, { seed: SEED, name: "judge đơn điệu" });
  });
});

describe("compare", () => {
  it("giống hệt ⇒ không hồi quy", () => { const c = compare(result({}), baseline); expect(c.worse).toEqual([]); expect(c.machineMatch).toBe(true); });
  it("RAM tăng 20% ⇒ hồi quy RAM; CPU +0,1 pp (dưới sàn) ⇒ không", () => {
    const c = compare(result({ privateMB: { mean: 480, max: 500 }, cpuPercentMean: 2.1 }), baseline);
    expect(c.worse.map((r: { key: string }) => r.key)).toEqual(expect.arrayContaining(["privateMB.mean"]));
    expect(c.worse.find((r: { key: string }) => r.key === "cpuPercentMean")).toBeUndefined();
  });
  it("thêm 1 tiến trình (5→6 = +20%, sàn 0) ⇒ hồi quy", () => {
    expect(compare(result({ processCount: 6 }), baseline).worse.map((r: { key: string }) => r.key)).toEqual(["processCount"]);
  });
  it("đánh thức CPU không đo được (null) ở một bên ⇒ n/a, không hồi quy", () => {
    const c = compare(result({ idleWakeupsPerSecMean: null }), baseline);
    expect(c.rows.find((r: { key: string }) => r.key === "idleWakeupsPerSecMean").verdict).toBe("n/a");
    expect(c.worse).toEqual([]);
  });
  it("ngưỡng tham số hóa: 4% xấu đi là hồi quy khi --limit 3", () => {
    expect(compare(result({ privateMB: { mean: 420, max: 430 } }), baseline, { limitPct: 3 }).worse.length).toBeGreaterThan(0);
  });
  it("khác máy ⇒ machineMatch=false (cảnh báo, vẫn so)", () => {
    expect(compare(result({}, { ...machine, logicalCores: 4 }), baseline).machineMatch).toBe(false);
  });
  it("mọi chỉ số đã khai báo đều có nhãn + hàm lấy + sàn", () => {
    for (const m of METRICS) { expect(m.label).toBeTruthy(); expect(typeof m.get).toBe("function"); expect(m.floor).toBeGreaterThanOrEqual(0); }
    expect(LIMIT_PCT).toBe(10);
  });
});

describe("makeBaseline / machineInfo / sameMachine", () => {
  it("đường cơ sở ghi máy đo + số đo + ghi chú, không chứa tên máy/người dùng", () => {
    const b = makeBaseline(result({}), machine, { commit: "abc1234" });
    expect(b.machine).toEqual(machine);
    expect(b.measured.privateMB.mean).toBe(400);
    expect(b.commit).toBe("abc1234");
    expect(JSON.stringify(b)).not.toMatch(/hostname|username|USERPROFILE/i);
    expect(compare(result({}), b).worse).toEqual([]); // so với chính nó: không hồi quy
  });
  it("machineInfo chỉ lấy kiểu CPU/số lõi/RAM/HĐH", () => {
    const m = machineInfo({ cpus: () => [{ model: "  AMD  Ryzen 7 " }, { model: "x" }], totalmem: () => 16 * 2 ** 30, platform: () => "win32", release: () => "10.0.26300", arch: () => "x64" });
    expect(m).toEqual({ cpu: "AMD Ryzen 7", logicalCores: 2, ramGB: 16, os: "win32 10.0.26300", arch: "x64" });
  });
  it("sameMachine: RAM chênh ≤ 1 GB vẫn cùng máy; khác CPU thì không", () => {
    expect(sameMachine(machine, { ...machine, ramGB: 15 })).toBe(true);
    expect(sameMachine(machine, { ...machine, cpu: "khác" })).toBe(false);
    expect(sameMachine(undefined, machine)).toBe(false);
  });
});

describe("medianResult (nhiều lần đo → trung vị)", () => {
  const mk = (ram: number, max: number, cpu: number, procs = 4) => ({ when: "w" + ram, summary: { privateMB: { mean: ram, max }, cpuPercentMean: cpu, idleWakeupsPerSecMean: 0, processCount: procs, byType: { Browser: { count: 1, privateMB: ram / 2 } } } });
  it("lấy trung vị từng chỉ số, loại bỏ lần đo ngoại lai", () => {
    const m = medianResult([mk(185, 200, 2.3), mk(209, 243, 3.7), mk(400, 900, 40)]);
    expect(m.summary.privateMB.mean).toBe(209);
    expect(m.summary.privateMB.max).toBe(243);
    expect(m.summary.cpuPercentMean).toBe(3.7);
    expect(m.runs).toBe(3);
  });
  it("một lần đo ⇒ giữ nguyên; hai lần ⇒ trung bình hai giá trị giữa; không mutate đầu vào", () => {
    const a = mk(100, 120, 1), b = mk(200, 260, 3);
    expect(medianResult([a]).summary.privateMB.mean).toBe(100);
    const m = medianResult([a, b]);
    expect(m.summary.privateMB.mean).toBe(150);
    expect(m.summary.cpuPercentMean).toBe(2);
    expect(a.summary.privateMB.mean).toBe(100);
  });
  it("rỗng ⇒ ném lỗi rõ ràng", () => { expect(() => medianResult([])).toThrow(); });
  it("thuộc tính: trung vị luôn nằm trong [min, max] của các lần đo", async () => {
    await forAll(g.array(g.int(50, 500), 1, 9), (xs: number[]) => {
      const m = medianResult(xs.map((x) => mk(x, x + 10, x / 100)));
      return m.summary.privateMB.mean >= Math.min(...xs) && m.summary.privateMB.mean <= Math.max(...xs);
    }, { seed: SEED, name: "median trong biên", runs: 100 });
  });
});
