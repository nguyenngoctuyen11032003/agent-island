import { describe, expect, it } from "vitest";
import { BUDGETS, checkBudgets, summarize, type MetricSample } from "../../src/core/perf-summary";

const proc = (type: string, privateKB: number, cpu = 0, wake = 0) => ({ pid: 1, type, memory: { privateBytes: privateKB, workingSetSize: privateKB * 2 }, cpu: { percentCPUUsage: cpu, idleWakeupsPerSecond: wake } });
const sample = (t: number, ...procs: ReturnType<typeof proc>[]): MetricSample => ({ t, procs });

describe("summarize", () => {
  it("tổng private bytes theo mẫu, rồi trung bình và đỉnh; đổi KB sang MB", () => {
    const r = summarize([
      sample(0, proc("Browser", 100 * 1024), proc("Tab", 50 * 1024)),
      sample(5000, proc("Browser", 110 * 1024), proc("Tab", 70 * 1024)),
    ]);
    expect(r.privateMB.mean).toBeCloseTo(165, 5);
    expect(r.privateMB.max).toBeCloseTo(180, 5);
    expect(r.processCount).toBe(2);
  });

  it("CPU và số lần đánh thức cộng theo mẫu rồi lấy trung bình", () => {
    const r = summarize([sample(0, proc("Browser", 1, 1.0, 2), proc("Tab", 1, 0.5, 1)), sample(1, proc("Browser", 1, 0.5, 4), proc("Tab", 1, 0.5, 1))]);
    expect(r.cpuPercentMean).toBeCloseTo(1.25, 5);
    expect(r.idleWakeupsPerSecMean).toBeCloseTo(4, 5);
  });

  it("gom theo loại tiến trình", () => {
    const r = summarize([sample(0, proc("Browser", 1024), proc("Tab", 2048), proc("Tab", 1024))]);
    expect(r.byType.Tab).toEqual({ count: 2, privateMB: 3 });
  });

  it("không mẫu nào thì trả 0, không NaN; thiếu privateBytes (không phải Windows) thì dùng working set và báo rõ", () => {
    const empty = summarize([]);
    expect(empty.privateMB.mean).toBe(0);
    expect(Number.isNaN(empty.cpuPercentMean)).toBe(false);
    const r = summarize([{ t: 0, procs: [{ pid: 1, type: "Browser", memory: { workingSetSize: 2048 }, cpu: { percentCPUUsage: 0, idleWakeupsPerSecond: 0 } }] }]);
    expect(r.privateMB.mean).toBe(2);
    expect(r.memoryBasis).toBe("workingSet");
  });
});

describe("checkBudgets", () => {
  const ok = summarize([sample(0, proc("Browser", 100 * 1024, 0.1, 1))]);
  it("trong ngân sách thì không vi phạm", () => expect(checkBudgets(ok, BUDGETS)).toEqual([]));
  it("vượt RAM, CPU, tiến trình, đánh thức thì nêu từng chỉ số", () => {
    const bad = summarize([sample(0, ...Array.from({ length: 6 }, () => proc("Tab", 60 * 1024, 1, 5)))]);
    const keys = checkBudgets(bad, BUDGETS).map((v) => v.metric).sort();
    expect(keys).toEqual(["cpuPercentMean", "idleWakeupsPerSecMean", "privateMB", "processCount"]);
  });
  it("chỉ số chưa đo được (null) không bị coi là đạt hay vượt", () => {
    const r = { ...ok, idleWakeupsPerSecMean: null };
    expect(checkBudgets(r, BUDGETS).some((v) => v.metric === "idleWakeupsPerSecMean")).toBe(false);
  });
});
