// So sánh số đo hiệu năng với đường cơ sở đã commit (M11). THUẦN: không đọc đĩa; có test ở tests/qa/e2e-lib/perf-compare.test.ts.
// `perf-result.json` do scripts/perf-run.mjs sinh (src/main/app/perf.ts); mọi chỉ số "càng thấp càng tốt".

export const LIMIT_PCT = 10;
/** Chỉ số được so và "sàn nhiễu" tuyệt đối: xấu đi > 10% VÀ chênh tuyệt đối > sàn mới tính là hồi quy (số đo nhỏ dao động theo máy). */
export const METRICS = [
  { key: "privateMB.mean", label: "RAM riêng, trung bình (MB)", get: (s) => s.privateMB?.mean, floor: 5, dp: 1 },
  { key: "privateMB.max", label: "RAM riêng, đỉnh (MB)", get: (s) => s.privateMB?.max, floor: 8, dp: 1 },
  { key: "cpuPercentMean", label: "CPU trung bình (% một lõi)", get: (s) => s.cpuPercentMean, floor: 0.15, dp: 2 },
  { key: "idleWakeupsPerSecMean", label: "Đánh thức CPU (/giây)", get: (s) => s.idleWakeupsPerSecMean, floor: 0.5, dp: 2 },
  { key: "processCount", label: "Số tiến trình Electron", get: (s) => s.processCount, floor: 0, dp: 0 },
];

/** Tóm tắt máy đo (không có tên máy/người dùng). */
export function machineInfo(os) {
  const cpus = os.cpus?.() ?? [];
  return { cpu: (cpus[0]?.model ?? "không rõ").replace(/\s+/g, " ").trim(), logicalCores: cpus.length, ramGB: Math.round((os.totalmem?.() ?? 0) / 2 ** 30), os: `${os.platform?.()} ${os.release?.()}`, arch: os.arch?.() };
}
/** Hai máy đủ giống để so số đo? (cùng kiểu CPU, cùng số lõi, RAM chênh ≤ 1 GB). */
export function sameMachine(a, b) {
  if (!a || !b) return false;
  return a.cpu === b.cpu && a.logicalCores === b.logicalCores && Math.abs((a.ramGB ?? 0) - (b.ramGB ?? 0)) <= 1;
}

/** `value` xấu đi so với `base`? Trả { delta, pct, verdict: "ok"|"better"|"noise"|"worse"|"n/a" }. */
export function judge(base, value, { floor = 0, limitPct = LIMIT_PCT } = {}) {
  if (base == null || value == null || !Number.isFinite(base) || !Number.isFinite(value)) return { delta: null, pct: null, verdict: "n/a" };
  const delta = value - base;
  const pct = base === 0 ? (value === 0 ? 0 : Infinity) : (delta / base) * 100;
  if (delta <= 0) return { delta, pct, verdict: pct < -limitPct ? "better" : "ok" };
  if (pct <= limitPct) return { delta, pct, verdict: "ok" };
  return { delta, pct, verdict: delta > floor ? "worse" : "noise" };
}

/** @returns {{rows: object[], worse: object[], machineMatch: boolean}} */
export function compare(result, baseline, { limitPct = LIMIT_PCT } = {}) {
  const cur = result.summary ?? {}, base = baseline.measured ?? {};
  const rows = METRICS.map((m) => ({ key: m.key, label: m.label, dp: m.dp, floor: m.floor, base: m.get(base) ?? null, cur: m.get(cur) ?? null, ...judge(m.get(base), m.get(cur), { floor: m.floor, limitPct }) }));
  return { rows, worse: rows.filter((r) => r.verdict === "worse"), machineMatch: sameMachine(baseline.machine, result.machine) };
}

/** Đường cơ sở mới từ MỘT lần đo thật. */
export function makeBaseline(result, machine, extra = {}) {
  const s = result.summary;
  return {
    version: 1,
    when: result.when, app: result.app, electron: result.electron, platform: result.platform, arch: result.arch,
    machine, warmSeconds: result.warmSeconds, spanSeconds: result.spanSeconds,
    profile: "hồ sơ sạch (scripts/perf-run.mjs: chỉ { onboarded: true }, mọi thứ khác mặc định)",
    measured: { memoryBasis: s.memoryBasis, privateMB: s.privateMB, cpuPercentMean: s.cpuPercentMean, idleWakeupsPerSecMean: s.idleWakeupsPerSecMean, processCount: s.processCount, byType: s.byType, samples: s.samples },
    budgets: result.violations ?? [],
    note: "Đường cơ sở hồi quy (KHÔNG phải ngân sách): perf:check chỉ fail khi xấu đi > 10% so với số này trên máy tương tự. Ngân sách Prompt mục 3.3 xem NOTES/perf-baseline.md.",
    ...extra,
  };
}

/** Trung vị từng chỉ số của nhiều lần đo (giảm nhiễu máy dùng chung); lấy nền (byType, when…) từ lần đo có RAM trung bình ở giữa. */
export function medianResult(results) {
  if (!results.length) throw new Error("không có lần đo nào");
  const med = (a) => { const v = a.filter((x) => Number.isFinite(x)).sort((x, y) => x - y); if (!v.length) return 0; const m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
  const byRam = [...results].sort((a, b) => a.summary.privateMB.mean - b.summary.privateMB.mean);
  const base = structuredClone(byRam[(byRam.length - 1) >> 1]);
  const S = (r) => r.summary;
  S(base).privateMB = { ...S(base).privateMB, mean: med(results.map((r) => S(r).privateMB.mean)), max: med(results.map((r) => S(r).privateMB.max)) };
  S(base).cpuPercentMean = med(results.map((r) => S(r).cpuPercentMean));
  S(base).idleWakeupsPerSecMean = med(results.map((r) => S(r).idleWakeupsPerSecMean ?? 0));
  S(base).processCount = med(results.map((r) => S(r).processCount));
  base.runs = results.length;
  return base;
}
