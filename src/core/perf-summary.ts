/**
 * Tóm tắt số đo hiệu năng (hàm thuần, không phụ thuộc Electron).
 * Đầu vào là mẫu của `app.getAppMetrics()`: bộ nhớ tính bằng KB (`privateBytes` chỉ có trên Windows), CPU là % của một lõi.
 * Chỉ thấy các tiến trình của Electron; tiến trình con (PowerShell…) KHÔNG nằm trong số này, đo riêng bằng
 * scripts/measure-process-tree.ps1.
 */

export interface ProcMetric {
  pid: number;
  type: string;
  memory: { privateBytes?: number; workingSetSize?: number };
  cpu: { percentCPUUsage?: number; idleWakeupsPerSecond?: number };
}
export interface MetricSample { t: number; procs: ProcMetric[] }

export interface PerfSummary {
  /** "private" = đúng định nghĩa của ngân sách; "workingSet" = dự phòng khi không có privateBytes (bị đếm trùng, cao hơn thực). */
  memoryBasis: "private" | "workingSet";
  privateMB: { mean: number; max: number };
  cpuPercentMean: number;
  /** null = hệ điều hành không cung cấp số này. */
  idleWakeupsPerSecMean: number | null;
  processCount: number;
  byType: Record<string, { count: number; privateMB: number }>;
  samples: number;
}

const fin = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const mb = (kb: number) => kb / 1024;

export function summarize(samples: MetricSample[]): PerfSummary {
  const allPrivate = samples.every((s) => s.procs.every((p) => fin(p.memory.privateBytes)));
  const memOf = (p: ProcMetric) => (allPrivate ? p.memory.privateBytes! : p.memory.workingSetSize ?? 0);
  const totals = samples.map((s) => mb(s.procs.reduce((a, p) => a + memOf(p), 0)));
  const cpus = samples.map((s) => s.procs.reduce((a, p) => a + (fin(p.cpu.percentCPUUsage) ? p.cpu.percentCPUUsage : 0), 0));
  const anyWake = samples.some((s) => s.procs.some((p) => fin(p.cpu.idleWakeupsPerSecond)));
  const wakes = samples.map((s) => s.procs.reduce((a, p) => a + (fin(p.cpu.idleWakeupsPerSecond) ? p.cpu.idleWakeupsPerSecond : 0), 0));
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

  const last = samples[samples.length - 1];
  const byType: PerfSummary["byType"] = {};
  for (const p of last?.procs ?? []) {
    const e = (byType[p.type] ??= { count: 0, privateMB: 0 });
    e.count++;
    e.privateMB += mb(memOf(p));
  }
  return {
    memoryBasis: allPrivate ? "private" : "workingSet",
    privateMB: { mean: mean(totals), max: totals.length ? Math.max(...totals) : 0 },
    cpuPercentMean: mean(cpus),
    idleWakeupsPerSecMean: anyWake ? mean(wakes) : null,
    processCount: last?.procs.length ?? 0,
    byType,
    samples: samples.length,
  };
}

/** Ngân sách (Prompt mục 3.3). Chỉ áp cho các tiến trình Electron nhìn thấy qua getAppMetrics. */
export const BUDGETS = { privateMB: 150, cpuPercentMean: 0.3, idleWakeupsPerSecMean: 2, processCount: 4 } as const;
export type Budgets = { [K in keyof typeof BUDGETS]: number };

export interface Violation { metric: "privateMB" | "cpuPercentMean" | "idleWakeupsPerSecMean" | "processCount"; value: number; limit: number }

export function checkBudgets(s: PerfSummary, b: Budgets = BUDGETS): Violation[] {
  const out: Violation[] = [];
  const add = (metric: Violation["metric"], value: number | null, limit: number) => { if (value !== null && value > limit) out.push({ metric, value, limit }); };
  add("privateMB", s.privateMB.mean, b.privateMB);
  add("cpuPercentMean", s.cpuPercentMean, b.cpuPercentMean);
  add("idleWakeupsPerSecMean", s.idleWakeupsPerSecMean, b.idleWakeupsPerSecMean);
  add("processCount", s.processCount, b.processCount);
  return out;
}
