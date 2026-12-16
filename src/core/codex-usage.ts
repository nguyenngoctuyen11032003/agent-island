import type { UsageWindow } from "./usage";

/**
 * Giới hạn dùng của Codex, từ bản ghi phiên của chính Codex (~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl).
 * Chỉ đọc SỐ: bản ghi `event_msg` / `token_count` có `payload.rate_limits.{primary,secondary}` và `payload.info`
 * (đã kiểm trên codex-cli 0.166.0). Dòng hội thoại không bao giờ được giải mã.
 */

export interface CodexUsage {
  windows: UsageWindow[];
  /** Thời điểm của bản ghi (epoch ms), nếu có. */
  at?: number;
  /** % cửa sổ context của lượt gần nhất. */
  context?: number;
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/** `rate_limits` → cửa sổ (primary thường là 5 giờ, secondary là tuần; độ dài lấy từ window_minutes). */
export function codexUsageWindows(limits: unknown): UsageWindow[] {
  const l = obj(limits);
  const out: UsageWindow[] = [];
  for (const key of ["primary", "secondary"]) {
    const w = obj(l[key]);
    const used = num(w.used_percent);
    const minutes = num(w.window_minutes);
    if (used === undefined || used < 0 || minutes === undefined || minutes <= 0) continue;
    const r = num(w.resets_at);
    out.push({ minutes: Math.round(minutes), used: Math.min(used, 999), ...(r !== undefined && r > 0 ? { resetsAt: r } : {}) });
  }
  return out;
}

/** % context: token của lượt gần nhất / cửa sổ context của model. */
export function codexContext(info: unknown): number | undefined {
  const i = obj(info);
  const used = num(obj(i.last_token_usage).total_tokens);
  const win = num(i.model_context_window);
  if (used === undefined || win === undefined || win <= 0 || used < 0) return undefined;
  return Math.min(100, Math.round((used / win) * 1000) / 10);
}

/** Đuôi file rollout (có thể cắt giữa dòng) → giới hạn mới nhất, hoặc null. */
export function parseCodexUsageTail(text: string): CodexUsage | null {
  const lines = text.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]!;
    // Lọc thô trước khi giải mã: chỉ bản ghi token_count có khóa rate_limits thật.
    if (!line.includes('"rate_limits"') || !line.includes('"token_count"')) continue;
    let rec: Record<string, unknown>;
    try { rec = obj(JSON.parse(line)); } catch { continue; }
    const p = obj(rec.payload);
    if (rec.type !== "event_msg" || p.type !== "token_count") continue;
    const windows = codexUsageWindows(p.rate_limits);
    if (!windows.length) continue;
    const at = typeof rec.timestamp === "string" ? Date.parse(rec.timestamp) : NaN;
    const context = codexContext(p.info);
    return { windows, ...(Number.isFinite(at) ? { at } : {}), ...(context !== undefined ? { context } : {}) };
  }
  return null;
}

const MIN_ELAPSED = 5 * 60_000;

/**
 * "Đầy sau…" từ MỘT lần đọc: tốc độ trung bình kể từ đầu cửa sổ (window_minutes − thời gian còn tới reset).
 * Không đủ dữ kiện, chưa đủ 5 phút, đã đầy hoặc sẽ reset trước thì trả undefined (không đoán).
 */
export function paceFullIn(w: UsageWindow, now: number): number | undefined {
  if (w.resetsAt === undefined || w.used <= 0 || w.used >= 100) return undefined;
  const resetIn = w.resetsAt * 1000 - now;
  const elapsed = w.minutes * 60_000 - resetIn;
  if (resetIn <= 0 || elapsed < MIN_ELAPSED) return undefined;
  const minutes = Math.ceil((100 - w.used) / (w.used / elapsed) / 60_000);
  return minutes < resetIn / 60_000 ? minutes : undefined;
}

/** Thêm ước tính fullIn cho từng cửa sổ (giữ fullIn có sẵn nếu đã tính từ nhiều lần đọc). */
export function withPace(windows: UsageWindow[], now: number): UsageWindow[] {
  return windows.map((w) => {
    if (w.fullIn !== undefined) return w;
    const f = paceFullIn(w, now);
    return f === undefined ? w : { ...w, fullIn: f };
  });
}

/**
 * Cửa sổ còn hiệu lực lúc `now` (cửa sổ đã qua giờ reset thì bỏ: số cũ không còn đúng), kèm ước tính "đầy sau…".
 * Đây là thứ island hiển thị cho Codex.
 */
export function liveCodexWindows(windows: UsageWindow[], now: number): UsageWindow[] {
  return withPace(windows.filter((w) => w.resetsAt === undefined || w.resetsAt * 1000 > now), now);
}
