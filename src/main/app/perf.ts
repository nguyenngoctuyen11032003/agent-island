import { app } from "electron";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { BUDGETS, checkBudgets, summarize, type MetricSample } from "../../core/perf-summary";

/**
 * Chế độ đo hiệu năng cho `npm run perf` (scripts/perf-run.mjs). Chỉ chạy khi có AGENT_ISLAND_PERF_OUT;
 * bình thường không có gì chạy và không tốn gì. Sau thời gian khởi động, lấy mẫu app.getAppMetrics() mỗi 2 s,
 * ghi báo cáo JSON rồi thoát app. Không gửi gì ra ngoài.
 */
const num = (v: string | undefined, d: number, lo: number, hi: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

export function startPerfReport(env: NodeJS.ProcessEnv = process.env): void {
  const out = env.AGENT_ISLAND_PERF_OUT;
  if (!out) return;
  const warmMs = num(env.AGENT_ISLAND_PERF_WARM, 20, 0, 600) * 1000;
  const spanMs = num(env.AGENT_ISLAND_PERF_SECS, 60, 4, 3600) * 1000;
  const t0 = Date.now();
  const samples: MetricSample[] = [];
  setTimeout(() => {
    app.getAppMetrics(); // lần đầu chỉ để đặt mốc cho percentCPUUsage / idleWakeups (tính từ lần gọi trước)
    const timer = setInterval(() => {
      samples.push({ t: Date.now() - t0, procs: app.getAppMetrics().map((m) => ({ pid: m.pid, type: m.type, memory: { privateBytes: m.memory.privateBytes, workingSetSize: m.memory.workingSetSize }, cpu: { percentCPUUsage: m.cpu.percentCPUUsage, idleWakeupsPerSecond: m.cpu.idleWakeupsPerSecond } })) });
      if (Date.now() - t0 < warmMs + spanMs) return;
      clearInterval(timer);
      const summary = summarize(samples);
      const report = {
        when: new Date().toISOString(), app: app.getVersion(), electron: process.versions.electron, arch: process.arch, platform: process.platform,
        warmSeconds: warmMs / 1000, spanSeconds: spanMs / 1000, summary, violations: checkBudgets(summary, BUDGETS),
        note: "Chỉ gồm tiến trình Electron (getAppMetrics). PowerShell/helper con đo riêng bằng scripts/measure-process-tree.ps1.",
      };
      try { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out + ".tmp", JSON.stringify(report, null, 2)); renameSync(out + ".tmp", out); }
      catch (e) { console.error("perf: không ghi được báo cáo:", (e as Error).message); }
      app.exit(0);
    }, 2000);
  }, warmMs);
}
