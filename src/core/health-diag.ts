/**
 * Trang Sức khỏe (M11, Prompt 5.1 + 15.4): lõi THUẦN dựng ảnh chụp sức khỏe và GÓI CHẨN ĐOÁN đã che bí mật.
 * Không import electron/fs: mọi số đo, cấu hình, nhật ký đều truyền vào (`DiagInput`). Gói chỉ do NGƯỜI DÙNG chọn nơi lưu; không bao giờ tự gửi đi.
 *
 * Che bí mật theo NHIỀU lớp, thất bại thì đóng (không bao giờ trả chuỗi gốc khi lọc lỗi):
 *  1. Khóa có tên nhạy cảm (token/secret/password/apiKey/cookie/email/account…) → bỏ GIÁ TRỊ, giữ tên khóa.
 *  2. Mọi chuỗi (giá trị VÀ tên khóa, dòng nhật ký, thông điệp lỗi) → `redact(…, { pii: true })` lặp tới khi không còn gì để che.
 *  3. Đường dẫn thư mục người dùng → `~`; tên người dùng đứng riêng → `<user>`; chuỗi mờ dài ≥ 40 ký tự (không phải UUID) → che.
 *  4. Chuỗi vẫn bị `redact` phát hiện sau 3 vòng → thay bằng "[đã che]".
 * Gói có mục `redaction` đếm số chỗ đã che theo loại (không chứa giá trị) để người dùng thấy gói đã được lọc.
 */
import { BUDGETS } from "./perf-summary";
import { isRebuildable } from "./safe-json";
import { redactWithReport } from "./redact";

export const DIAG_MASK = "[đã che]";
export const DIAG_VERSION = 1;
const MAX_STR = 600;
const MAX_LOG_LINES = 400;
const MAX_LOG_LINE = 1200;
const MAX_BYTES = 1_500_000;
const MAX_ITEMS = 200;
const MAX_DEPTH = 8;

// ---- kiểu dữ liệu -------------------------------------------------------------------------------------------------------

export interface DiagApp {
  version: string; electron: string; chrome: string; node: string;
  platform: string; osRelease: string; arch: string; locale: string; uptimeSec: number;
  totalMemMB?: number; freeMemMB?: number;
}
export interface DiagProcess { pid: number; type: string; workingSetMB: number; privateMB?: number; cpuPercent: number; idleWakeups?: number }
export interface DiagModule { id: string; status: string; error?: string; busyMsPerMin: number; permissions: string[] }
export interface DiagSource { id: string; label: string; status: string; reason?: string; reliability?: string; lastEventAt?: number; lastSuccessAt?: number; message?: string }
export interface DiagRecovery { at: number; label: string; kind: "restored" | "lost"; from?: string; problem: string }
export interface DiagLog { name: string; lines: readonly string[] }

export interface DiagInput {
  generatedAt: number;
  app: DiagApp;
  /** Cấu hình đã lọc theo danh sách cho phép ở nguồn (settings-export); hàm này vẫn quét lại. */
  config?: unknown;
  logs?: readonly DiagLog[];
  sources?: readonly DiagSource[];
  modules?: readonly DiagModule[];
  processes?: readonly DiagProcess[];
  fps?: number;
  recoveries?: readonly DiagRecovery[];
  /** Thư mục home/dữ liệu cần rút gọn thành "~" (cả `\` và `/`). */
  homes?: readonly string[];
  /** Tên người dùng Windows (để che khi đứng riêng trong log). */
  userName?: string;
}

export type AlertId = "ram-total" | "process-count" | "module-error" | "source-failing" | "source-needs-auth" | "data-recovered" | "data-lost" | "fps-low";
export interface HealthAlert { id: AlertId; level: "warn" | "bad"; /** Đối tượng liên quan (module/nguồn/dữ liệu) hoặc số liệu. */ subject?: string; value?: number; limit?: number }

export interface HealthSnapshot {
  at: number;
  app: DiagApp;
  processes: DiagProcess[];
  totalWorkingSetMB: number;
  modules: DiagModule[];
  sources: DiagSource[];
  recoveries: DiagRecovery[];
  fps?: number;
  alerts: HealthAlert[];
}

// ---- che bí mật -------------------------------------------------------------------------------------------------------------

const SECRET_KEY = /(?:secret|token|password|passwd|pwd|passphrase|credential|api[_-]?key|apikey|private|cookie|bearer|authorization|auth|session|otp|consent|account|email|iban|card|client[_-]?id|signature|pin|salt|cert|keychain)/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OPAQUE = /[A-Za-z0-9+/_=-]{40,}/g;
const USER_PATH = /(?:[A-Za-z]:[\\/]+Users[\\/]+|\/Users\/|\/home\/)[^\\/\s"'<>|:*?]+/gi;

export interface Scrub { hits: Map<string, number>; masked: number; droppedKeys: number; homes: RegExp[]; user: RegExp | null }

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function mkScrub(i: DiagInput): Scrub {
  const homes: RegExp[] = [];
  for (const h of i.homes ?? []) {
    const t = h.replace(/[\\/]+$/, "");
    if (t.length < 4) continue; // "C:" hay "/" sẽ che bừa bãi
    // Khớp cả `\` lẫn `/` và `\\` (đã escape trong JSON), không phân biệt hoa thường (Windows).
    homes.push(new RegExp(t.split(/[\\/]+/).map(escapeRe).join("[\\\\/]+"), "gi"));
  }
  const u = (i.userName ?? "").trim();
  return { hits: new Map(), masked: 0, droppedKeys: 0, homes, user: u.length >= 3 ? new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRe(u)}(?![\\p{L}\\p{N}_])`, "giu") : null };
}

function scrubOnce(s: string, c: Scrub): string {
  const r = redactWithReport(s, { pii: true });
  for (const h of r.hits) c.hits.set(h.kind, (c.hits.get(h.kind) ?? 0) + h.count);
  let out = r.text;
  for (const re of c.homes) out = out.replace(re, "~");
  out = out.replace(USER_PATH, (m) => m.replace(/[^\\/]+$/, "<user>"));
  if (c.user) out = out.replace(c.user, "<user>");
  out = out.replace(OPAQUE, (m) => {
    if (UUID.test(m) || !/\d/.test(m) || !/[A-Za-z]/.test(m)) return m;
    c.hits.set("opaque", (c.hits.get("opaque") ?? 0) + 1);
    return DIAG_MASK;
  });
  return out;
}

/** Che một chuỗi tới khi `redact` không còn tìm thấy gì; vẫn còn → che hết. Không bao giờ ném. */
export function scrubString(s: unknown, c: Scrub, max = MAX_STR): string {
  try {
    let cur = String(s);
    for (let n = 0; n < 3; n++) {
      const next = scrubOnce(cur, c);
      if (next === cur) break;
      cur = next;
    }
    // Cắt SAU khi che để không bao giờ để lại nửa khóa ở chỗ cắt.
    if (cur.length > max) cur = cur.slice(0, max - 1) + "…";
    if (redactWithReport(cur, { pii: true }).hits.length > 0) { c.masked++; return DIAG_MASK; }
    return cur;
  } catch { c.masked++; return DIAG_MASK; }
}

function scrubValue(v: unknown, c: Scrub, depth: number): unknown {
  if (v === null || typeof v === "boolean") return v;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string") return scrubString(v, c);
  if (depth >= MAX_DEPTH) return "[…]";
  if (Array.isArray(v)) return v.slice(0, MAX_ITEMS).map((x) => scrubValue(x, c, depth + 1));
  if (typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>).slice(0, MAX_ITEMS)) {
      let key = scrubString(k, c, 80);
      while (key in out) key += "_"; // tên khóa bị che trùng nhau
      if (SECRET_KEY.test(k)) { c.droppedKeys++; out[key] = DIAG_MASK; continue; }
      out[key] = scrubValue(val, c, depth + 1);
    }
    return out;
  }
  return undefined; // hàm, symbol, bigint: bỏ
}

// ---- ảnh chụp ---------------------------------------------------------------------------------------------------------------

const byteLen = (s: string): number => new TextEncoder().encode(s).length;
const round1 = (n: number) => (Number.isFinite(n) ? Math.round(n * 10) / 10 : 0);
const nonNeg = (n: unknown) => (typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : 0);

/** Cảnh báo từ số đo, theo ngân sách (Prompt mục 3). Thuần, thứ tự ổn định. */
export function evaluate(s: Pick<HealthSnapshot, "processes" | "totalWorkingSetMB" | "modules" | "sources" | "recoveries" | "fps">): HealthAlert[] {
  const out: HealthAlert[] = [];
  if (s.totalWorkingSetMB > BUDGETS.privateMB) out.push({ id: "ram-total", level: s.totalWorkingSetMB > BUDGETS.privateMB * 2 ? "bad" : "warn", value: round1(s.totalWorkingSetMB), limit: BUDGETS.privateMB });
  if (s.processes.length > BUDGETS.processCount) out.push({ id: "process-count", level: "warn", value: s.processes.length, limit: BUDGETS.processCount });
  for (const m of s.modules) if (m.status === "error") out.push({ id: "module-error", level: "bad", subject: m.id });
  for (const x of s.sources) {
    if (x.status === "failing") out.push({ id: "source-failing", level: "bad", subject: x.id });
    else if (x.status === "needs-auth") out.push({ id: "source-needs-auth", level: "warn", subject: x.id });
  }
  // Mất dữ liệu tạm dựng lại được (phiên agent) vì khóa đổi: chỉ nhắc nhẹ, không "bad".
  for (const r of s.recoveries) out.push({ id: r.kind === "lost" ? "data-lost" : "data-recovered", level: r.kind === "lost" && !(isRebuildable(r.label) && r.problem === "undecryptable") ? "bad" : "warn", subject: r.label });
  if (s.fps !== undefined && s.fps > 0 && s.fps < 30) out.push({ id: "fps-low", level: "warn", value: s.fps, limit: 30 });
  return out;
}

/** Ảnh chụp để HIỂN THỊ trong trang Sức khỏe: không cấu hình, không nhật ký; chuỗi tự do vẫn được che. */
export function buildSnapshot(i: DiagInput): HealthSnapshot {
  const c = mkScrub(i);
  const sc = (s: unknown, max = 200) => scrubString(s, c, max);
  const processes = (i.processes ?? []).slice(0, 50).map((p) => ({
    pid: Math.trunc(nonNeg(p.pid)), type: sc(p.type, 24), workingSetMB: round1(nonNeg(p.workingSetMB)), ...(p.privateMB !== undefined ? { privateMB: round1(nonNeg(p.privateMB)) } : {}),
    cpuPercent: round1(nonNeg(p.cpuPercent)), ...(p.idleWakeups !== undefined ? { idleWakeups: round1(nonNeg(p.idleWakeups)) } : {}),
  })).sort((a, b) => b.workingSetMB - a.workingSetMB);
  const modules = (i.modules ?? []).slice(0, MAX_ITEMS).map((m) => ({
    id: sc(m.id, 40), status: sc(m.status, 16), ...(m.error ? { error: sc(m.error, 240) } : {}), busyMsPerMin: round1(nonNeg(m.busyMsPerMin)), permissions: (m.permissions ?? []).slice(0, 20).map((p) => sc(p, 40)),
  })).sort((a, b) => b.busyMsPerMin - a.busyMsPerMin || a.id.localeCompare(b.id));
  const sources = (i.sources ?? []).slice(0, MAX_ITEMS).map((x) => ({
    id: sc(x.id, 60), label: sc(x.label, 60), status: sc(x.status, 16),
    ...(x.reason ? { reason: sc(x.reason, 40) } : {}), ...(x.reliability ? { reliability: sc(x.reliability, 16) } : {}),
    ...(typeof x.lastEventAt === "number" ? { lastEventAt: x.lastEventAt } : {}), ...(typeof x.lastSuccessAt === "number" ? { lastSuccessAt: x.lastSuccessAt } : {}),
    ...(x.message ? { message: sc(x.message, 240) } : {}),
  }));
  const recoveries = (i.recoveries ?? []).slice(-20).map((r) => ({ at: r.at, label: sc(r.label, 40), kind: r.kind, ...(r.from ? { from: sc(r.from, 8) } : {}), problem: sc(r.problem, 24) }));
  const totalWorkingSetMB = round1(processes.reduce((a, p) => a + p.workingSetMB, 0));
  const fps = typeof i.fps === "number" && Number.isFinite(i.fps) && i.fps >= 0 && i.fps <= 1000 ? round1(i.fps) : undefined;
  const base = { processes, totalWorkingSetMB, modules, sources, recoveries, ...(fps !== undefined ? { fps } : {}) };
  const app: DiagApp = {
    version: sc(i.app.version, 40), electron: sc(i.app.electron, 40), chrome: sc(i.app.chrome, 40), node: sc(i.app.node, 40), platform: sc(i.app.platform, 20),
    osRelease: sc(i.app.osRelease, 60), arch: sc(i.app.arch, 20), locale: sc(i.app.locale, 20), uptimeSec: Math.trunc(nonNeg(i.app.uptimeSec)),
    ...(i.app.totalMemMB !== undefined ? { totalMemMB: Math.round(nonNeg(i.app.totalMemMB)) } : {}), ...(i.app.freeMemMB !== undefined ? { freeMemMB: Math.round(nonNeg(i.app.freeMemMB)) } : {}),
  };
  return { at: i.generatedAt, app, ...base, alerts: evaluate(base) };
}

// ---- gói chẩn đoán ------------------------------------------------------------------------------------------------------------

export interface DiagBundle { json: string; bytes: number; redaction: { strings: number; masked: number; droppedKeys: number; byKind: Record<string, number> }; truncated: boolean }

/**
 * Dựng gói chẩn đoán dạng JSON (một văn bản). Người dùng xem trước rồi tự chọn nơi lưu. KHÔNG chứa: token/khóa/mật khẩu, nội dung tin nhắn,
 * đường dẫn thư mục người dùng, email/số điện thoại. Có: phiên bản app/Electron/HĐH, cấu hình đã lọc, nhật ký đã che, trạng thái nguồn/module, số đo.
 */
export function buildDiagnostics(i: DiagInput): DiagBundle {
  const c = mkScrub(i);
  const snap = buildSnapshot(i);
  const config = scrubValue(i.config ?? {}, c, 0);
  let truncated = false;
  const logs = (i.logs ?? []).slice(0, 6).map((l) => {
    const tail = l.lines.slice(-MAX_LOG_LINES);
    if (tail.length < l.lines.length) truncated = true;
    return { name: scrubString(l.name, c, 60), lines: tail.map((x) => scrubString(x, c, MAX_LOG_LINE)) };
  });
  const doc = {
    schema: "agent-island-diagnostics", v: DIAG_VERSION,
    note: "Gói này do bạn chủ động xuất, đã che bí mật, và KHÔNG được tự gửi đi đâu. Hãy xem lại trước khi chia sẻ. / Exported by you, secrets masked, never sent automatically. Review before sharing.",
    generatedAt: new Date(i.generatedAt).toISOString(),
    app: snap.app, alerts: snap.alerts,
    performance: { totalWorkingSetMB: snap.totalWorkingSetMB, processes: snap.processes, modules: snap.modules, ...(snap.fps !== undefined ? { fps: snap.fps } : {}), budget: BUDGETS },
    sources: snap.sources, dataRecoveries: snap.recoveries,
    config, logs,
    redaction: { strings: 0, masked: 0, droppedKeys: 0, byKind: {} as Record<string, number> },
  };
  doc.redaction = { strings: [...c.hits.values()].reduce((a, b) => a + b, 0), masked: c.masked, droppedKeys: c.droppedKeys, byKind: Object.fromEntries([...c.hits].sort(([a], [b]) => a.localeCompare(b))) };
  let json = JSON.stringify(doc, null, 2);
  // Quá lớn: bỏ bớt nhật ký cũ trước (phần cấu hình/số đo luôn giữ).
  while (byteLen(json) > MAX_BYTES && doc.logs.some((l) => l.lines.length > 20)) {
    truncated = true;
    for (const l of doc.logs) l.lines = l.lines.slice(Math.ceil(l.lines.length / 2));
    json = JSON.stringify(doc, null, 2);
  }
  return { json, bytes: byteLen(json), redaction: doc.redaction, truncated };
}

/** Tên file gợi ý: không chứa giờ/phút để không lộ múi giờ chính xác; chỉ ngày. */
export const diagFileName = (at: number): string => `agent-island-chan-doan-${new Date(at).toISOString().slice(0, 10)}.json`;

// ---- hợp đồng kênh IPC (tiền tố `health:`) -----------------------------------------------------------------------------------

/** Kênh invoke: snapshot · preview · export. Sự kiện main → renderer: `health:recovered` (DiagRecovery). */
export const HEALTH_CHANNELS = ["health:snapshot", "health:preview", "health:export"] as const;
export type HealthChannel = (typeof HEALTH_CHANNELS)[number];
export const HEALTH_EVENTS = ["health:recovered"] as const;

/** Tùy chọn người dùng chọn cho mỗi lần xem trước/xuất. */
export interface DiagOptions { includeLogs: boolean; fps?: number }
export const DEFAULT_DIAG_OPTIONS: DiagOptions = { includeLogs: true };

export interface HealthPreview { ok: true; bytes: number; redaction: DiagBundle["redaction"]; truncated: boolean; /** Phần đầu của gói (đúng nội dung sẽ ghi), tối đa 16 KB. */ excerpt: string }
export type HealthExportResult = { ok: true; path: string; bytes: number } | { ok: false; canceled: true } | { ok: false; error: "bad-arg" | "busy" | "write-failed" | "no-dialog" };
export const PREVIEW_EXCERPT = 16 * 1024;
