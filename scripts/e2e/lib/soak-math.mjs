// Toán thuần của soak (M11): gom mẫu cây tiến trình, tính CPU, so nửa đầu/nửa cuối (drift) và kết luận theo ngưỡng 10% (Prompt mục 3).
// Không đụng đĩa/tiến trình: có test ở tests/qa/e2e-lib/soak-math.test.ts.

const MB = 1024 * 1024;
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const percentile = (xs, p) => { if (!xs.length) return 0; const a = [...xs].sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.max(0, Math.ceil((p / 100) * a.length) - 1))]; };
export { mean, percentile };

/** Chuẩn hóa kết quả JSON của sample-tree.ps1 (PowerShell 5.1 có thể đưa một phần tử thành đối tượng đơn). */
export function normalizeSample(raw) {
  const procs = raw?.procs == null ? [] : Array.isArray(raw.procs) ? raw.procs : [raw.procs];
  return { t: Number(raw?.t) || 0, procs: procs.map((p) => ({ pid: p.pid, ppid: p.ppid, name: String(p.name ?? ""), type: String(p.type ?? ""), ws: +p.ws || 0, priv: +p.priv || 0, wsPriv: +p.wsPriv || 0, handles: +p.handles || 0, cpu: +p.cpu || 0, script: String(p.script ?? ""), born: +p.born || 0 })) };
}

/** Một dòng số liệu của mẫu: tổng bộ nhớ/handle/số tiến trình + thời gian CPU lũy kế (100 ns). */
export function summarizeSample(s) {
  const byType = {};
  const cpuByPid = {};
  let ws = 0, priv = 0, wsPriv = 0, handles = 0, cpu = 0;
  for (const p of s.procs) {
    ws += p.ws; priv += p.priv; wsPriv += p.wsPriv; handles += p.handles; cpu += p.cpu; cpuByPid[p.pid] = p.cpu;
    const e = (byType[p.type] ??= { count: 0, wsPrivMB: 0 });
    e.count++; e.wsPrivMB += p.wsPriv / MB;
  }
  return { t: s.t, procs: s.procs.length, wsMB: ws / MB, privMB: priv / MB, wsPrivMB: wsPriv / MB, handles, cpuTime100ns: cpu, cpuByPid, typeByPid: Object.fromEntries(s.procs.map((p) => [p.pid, p.script ? `${p.type}:${p.script}` : p.type])), pids: s.procs.map((p) => p.pid), byType,
    // Tiến trình phụ theo script (PowerShell…): để thấy helper nào sinh thêm / khởi động lại giữa các mẫu.
    kids: s.procs.filter((p) => p.script).map((p) => ({ pid: p.pid, script: p.script, born: p.born })) };
}

/**
 * Thêm `cpuPct` (% của MỘT lõi) vào từng mẫu. Tính THEO TỪNG PID: tiến trình có ở cả hai mẫu → hiệu thời gian CPU lũy kế;
 * tiến trình MỚI xuất hiện giữa hai mẫu → toàn bộ CPU của nó (nó chỉ mới sống trong khoảng này); tiến trình đã chết thì
 * phần CPU cuối đời không đo được (đo thiếu, không bao giờ đo thừa). Hiệu âm (PID tái sử dụng) → 0.
 */
export function withCpu(rows) {
  return rows.map((r, i) => {
    if (i === 0) return { ...r, cpuPct: 0 };
    const p = rows[i - 1];
    const dt = r.t - p.t;
    let dc = 0;
    for (const [pid, c] of Object.entries(r.cpuByPid ?? {})) {
      const before = p.cpuByPid?.[pid];
      dc += before === undefined ? c : Math.max(0, c - before);
    }
    return { ...r, cpuPct: dt > 0 ? (dc / 1e4 / dt) * 100 : 0 };
  });
}

/** Hồi quy tuyến tính y theo x (giờ); trả độ dốc theo đơn vị y/giờ. */
export function slopePerHour(xsMs, ys) {
  const n = xsMs.length; if (n < 2) return 0;
  const x = xsMs.map((v) => (v - xsMs[0]) / 3_600_000);
  const mx = mean(x), my = mean(ys);
  let num = 0, den = 0;
  for (let i = 0; i < n; i++) { num += (x[i] - mx) * (ys[i] - my); den += (x[i] - mx) ** 2; }
  return den === 0 ? 0 : num / den;
}

/** Bỏ `warmMs` đầu (ổn định sau khởi động) rồi tách phần còn lại làm hai nửa theo thời gian. */
export function splitHalves(rows, warmMs) {
  if (!rows.length) return { warm: [], first: [], second: [] };
  const t0 = rows[0].t;
  const warm = rows.filter((r) => r.t - t0 < warmMs);
  const rest = rows.filter((r) => r.t - t0 >= warmMs);
  const h = Math.floor(rest.length / 2);
  return { warm, first: rest.slice(0, h), second: rest.slice(rest.length - h) };
}

/** Ngưỡng và "sàn nhiễu" cho từng chỉ số. Drift hỏng khi VƯỢT ngưỡng % VÀ chênh tuyệt đối VƯỢT sàn (xem docs/soak.md). */
export const DRIFT_LIMIT_PCT = 10;
export const NOISE_FLOOR = { wsPrivMB: 8, privMB: 8, wsMB: 8, handles: 25, procs: 0.5, cpuPct: 0.3, postMs: 20 };

export function driftOf(first, second, key, { limitPct = DRIFT_LIMIT_PCT, floor = NOISE_FLOOR[key] ?? 0 } = {}) {
  const a = mean(first.map((r) => r[key])), b = mean(second.map((r) => r[key]));
  const delta = b - a;
  const pct = a === 0 ? (b === 0 ? 0 : Infinity) : (delta / a) * 100;
  const exceeds = pct > limitPct;
  const aboveFloor = Math.abs(delta) > floor;
  return { key, first: a, second: b, delta, pct, limitPct, floor, verdict: !exceeds ? "ok" : aboveFloor ? "drift" : "noise" };
}

/**
 * Kết luận drift cho một lần soak.
 * @param rows mẫu đã có cpuPct (withCpu)
 * @param opts { warmMs, keys }
 */
export function evaluateDrift(rows, { warmMs, keys = ["wsPrivMB", "privMB", "handles", "procs", "cpuPct"], limitPct = DRIFT_LIMIT_PCT } = {}) {
  const { warm, first, second } = splitHalves(rows, warmMs);
  if (first.length < 3 || second.length < 3) return { enough: false, reason: `quá ít mẫu sau khởi động (nửa đầu ${first.length}, nửa cuối ${second.length}; cần ≥ 3 mỗi nửa)`, metrics: [], pass: false, warmSamples: warm.length };
  const metrics = keys.map((k) => ({ ...driftOf(first, second, k, { limitPct }), slopePerHour: slopePerHour(first.concat(second).map((r) => r.t), first.concat(second).map((r) => r[k])) }));
  return { enough: true, metrics, pass: metrics.every((m) => m.verdict !== "drift"), warmSamples: warm.length, firstN: first.length, secondN: second.length };
}

/** Độ trễ gửi sự kiện (ms): so nửa đầu/nửa cuối theo thời điểm gửi. `lat` = [{ t, ms }]. */
export function latencyDrift(lat, warmMs, t0) {
  const rest = lat.filter((x) => x.t - t0 >= warmMs).sort((a, b) => a.t - b.t);
  const h = Math.floor(rest.length / 2);
  if (h < 20) return { enough: false };
  const a = rest.slice(0, h).map((x) => x.ms), b = rest.slice(rest.length - h).map((x) => x.ms);
  const p95a = percentile(a, 95), p95b = percentile(b, 95);
  const pct = p95a === 0 ? 0 : ((p95b - p95a) / p95a) * 100;
  const delta = p95b - p95a;
  return { enough: true, p50: [percentile(a, 50), percentile(b, 50)], p95: [p95a, p95b], p99: [percentile(a, 99), percentile(b, 99)], pct, delta, verdict: pct > DRIFT_LIMIT_PCT && Math.abs(delta) > NOISE_FLOOR.postMs ? "drift" : pct > DRIFT_LIMIT_PCT ? "noise" : "ok" };
}

/** Phân tích đối số `--hours`/`--minutes` thành mili giây (hours thắng; mặc định 20 phút). */
export function durationMs({ hours, minutes } = {}) {
  const h = Number(hours), m = Number(minutes);
  if (Number.isFinite(h) && h > 0) return h * 3_600_000;
  if (Number.isFinite(m) && m > 0) return m * 60_000;
  return 20 * 60_000;
}
/** Thời gian khởi động ổn định: tối thiểu 3 phút hoặc 10% thời lượng (tối đa 30 phút). */
export function warmupMs(totalMs, override) {
  if (Number.isFinite(override) && override >= 0) return override;
  return Math.min(totalMs * 0.4, 30 * 60_000, Math.max(3 * 60_000, Math.round(totalMs * 0.1)));
}

/** CPU (% một lõi, trung bình trên khoảng [t đầu, t cuối] của `rows`) theo loại tiến trình (main/renderer/gpu/… hoặc powershell:script). Cộng theo từng PID như `withCpu`. */
export function cpuByType(rows) {
  const out = {};
  if (rows.length < 2) return out;
  for (let i = 1; i < rows.length; i++) {
    const p = rows[i - 1], r = rows[i];
    for (const [pid, c] of Object.entries(r.cpuByPid ?? {})) {
      const before = p.cpuByPid?.[pid];
      const d = before === undefined ? c : Math.max(0, c - before);
      const ty = r.typeByPid?.[pid] ?? "?";
      out[ty] = (out[ty] ?? 0) + d;
    }
  }
  const span = rows.at(-1).t - rows[0].t;
  for (const k of Object.keys(out)) out[k] = span > 0 ? (out[k] / 1e4 / span) * 100 : 0;
  return out;
}

/** PowerShell phụ thường trú của app (mỗi loại đúng 1 bản). */
export const RESIDENT_HELPERS = ["media.ps1", "profile-foreground.ps1", "smart-capture-keys.ps1"];
/**
 * Dấu hiệu "có tương tác từ ngoài" tới app cô lập: soak KHÔNG bao giờ rê chuột/bấm phím vào island, nên các helper dựng khi
 * hover/bung island (focus.ps1: hover; top.ps1: tab Hệ thống khi bung) hoặc khi bấm mic (whisper-server.exe, tar.exe giải nén runtime)
 * chỉ xuất hiện khi người dùng/tiến trình khác trên cùng màn hình đang chạm vào cửa sổ island hoặc nhấn phím tắt toàn cục.
 * Chúng tự tắt (focus.ps1 sau 120 s rảnh) nên không phải rò rỉ, nhưng làm số đo vô giá trị ⇒ phải chạy lại, không kết luận.
 */
export const INTERFERENCE_SCRIPTS = ["focus.ps1", "top.ps1"];
export const INTERFERENCE_PROCS = ["whisper-server.exe", "whisper-cli.exe", "tar.exe", "piper.exe"];
/** Script khác của app (module tùy chọn, chạy một lần hoặc tự tắt khi rảnh): cho phép xuất hiện, không coi là "lạ". */
export const OTHER_KNOWN_HELPERS = ["clip-fg.ps1", "input-fg.ps1", "battery.ps1", "peeks.ps1", "ctrl-tap.ps1", "controls.ps1", "game-xinput.ps1", "notifications.ps1", "audio-helper.ps1", "profile-idle.ps1", "profile.ps1", "inbox-test-toast.ps1", "-Command"];

/**
 * Kiểm tra họ tiến trình con PowerShell qua cả phiên soak.
 *  - `dup`: script thường trú xuất hiện > 1 bản trong cùng một mẫu (rò/sinh đôi) ⇒ lỗi.
 *  - `unknown`: script lạ (không thuộc danh sách đã biết) ⇒ lỗi.
 *  - `interference`: dấu hiệu tương tác ngoài (xem trên) ⇒ kết quả KHÔNG dùng được (`clean: false`), chạy lại.
 * `typeByPid` của mẫu cho tên tiến trình không phải PowerShell (whisper-server.exe…).
 */
export function checkHelpers(rows, { resident = RESIDENT_HELPERS, other = OTHER_KNOWN_HELPERS } = {}) {
  const dup = new Map(), unknown = new Set(), interference = new Set();
  for (const r of rows) {
    const c = {};
    for (const k of r.kids ?? []) {
      c[k.script] = (c[k.script] ?? 0) + 1;
      if (INTERFERENCE_SCRIPTS.includes(k.script)) interference.add(k.script);
      else if (!resident.includes(k.script) && !other.includes(k.script)) unknown.add(k.script);
    }
    for (const s of resident) if ((c[s] ?? 0) > 1) dup.set(s, Math.max(dup.get(s) ?? 0, c[s]));
    for (const ty of Object.values(r.typeByPid ?? {})) if (INTERFERENCE_PROCS.includes(String(ty).toLowerCase())) interference.add(String(ty));
  }
  return { ok: dup.size === 0 && unknown.size === 0, clean: interference.size === 0, dup: Object.fromEntries(dup), unknown: [...unknown], interference: [...interference] };
}
