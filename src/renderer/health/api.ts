// Client IPC "health" (kênh = HEALTH_CHANNELS trong core/health-diag.ts). Dùng cầu window.island.health; thiếu cầu → mọi lời gọi reject (giao diện hiện lỗi + Thử lại).
// Mọi kết quả được kiểm lại dạng ở đây: dữ liệu lạ không làm vỡ giao diện.
import type { DiagOptions, HealthAlert, HealthExportResult, HealthPreview, HealthSnapshot } from "../../core/health-diag";

export type Invoke = (name: string, ...args: unknown[]) => Promise<unknown>;
type Bridge = { invoke?: Invoke; on?: (event: string, cb: (d: unknown) => void) => () => void };

export interface HealthApi {
  snapshot(fps?: number): Promise<HealthSnapshot>;
  preview(o: DiagOptions): Promise<HealthPreview | null>;
  /** Mở hộp thoại chọn nơi lưu (do main). */
  exportReport(o: DiagOptions): Promise<HealthExportResult>;
  /** Một kho dữ liệu vừa tự khôi phục. Trả hàm hủy. */
  onRecovered(cb: () => void): () => void;
}

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown, max = 300): string => (typeof v === "string" ? v.slice(0, max) : "");
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v.slice(0, 200) : []);
const opt = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

const ALERT_IDS = new Set(["ram-total", "process-count", "module-error", "source-failing", "source-needs-auth", "data-recovered", "data-lost", "fps-low"]);

export function parseSnapshot(v: unknown): HealthSnapshot {
  const r = rec(v);
  if (Object.keys(r).length === 0) throw new Error("bad snapshot");
  const a = rec(r.app);
  const alerts: HealthAlert[] = [];
  for (const x of arr(r.alerts)) {
    const o = rec(x);
    if (typeof o.id === "string" && ALERT_IDS.has(o.id) && (o.level === "warn" || o.level === "bad")) alerts.push({ id: o.id as HealthAlert["id"], level: o.level, ...(typeof o.subject === "string" ? { subject: str(o.subject, 80) } : {}), ...(opt(o.value) !== undefined ? { value: opt(o.value)! } : {}), ...(opt(o.limit) !== undefined ? { limit: opt(o.limit)! } : {}) });
  }
  const fps = opt(r.fps);
  return {
    at: num(r.at),
    app: { version: str(a.version, 40), electron: str(a.electron, 40), chrome: str(a.chrome, 40), node: str(a.node, 40), platform: str(a.platform, 20), osRelease: str(a.osRelease, 60), arch: str(a.arch, 20), locale: str(a.locale, 20), uptimeSec: num(a.uptimeSec) },
    processes: arr(r.processes).map((x) => { const o = rec(x); return { pid: num(o.pid), type: str(o.type, 24), workingSetMB: num(o.workingSetMB), cpuPercent: num(o.cpuPercent), ...(opt(o.idleWakeups) !== undefined ? { idleWakeups: num(o.idleWakeups) } : {}) }; }),
    totalWorkingSetMB: num(r.totalWorkingSetMB),
    modules: arr(r.modules).map((x) => { const o = rec(x); return { id: str(o.id, 40), status: str(o.status, 16), ...(typeof o.error === "string" && o.error ? { error: str(o.error, 240) } : {}), busyMsPerMin: num(o.busyMsPerMin), permissions: arr(o.permissions).map((p) => str(p, 40)) }; }),
    sources: arr(r.sources).map((x) => { const o = rec(x); return { id: str(o.id, 60), label: str(o.label, 60), status: str(o.status, 16), ...(typeof o.reason === "string" && o.reason ? { reason: str(o.reason, 40) } : {}), ...(typeof o.message === "string" && o.message ? { message: str(o.message, 240) } : {}), ...(opt(o.lastSuccessAt) !== undefined ? { lastSuccessAt: opt(o.lastSuccessAt)! } : {}), ...(opt(o.lastEventAt) !== undefined ? { lastEventAt: opt(o.lastEventAt)! } : {}) }; }),
    recoveries: arr(r.recoveries).map((x) => { const o = rec(x); return { at: num(o.at), label: str(o.label, 40), kind: o.kind === "lost" ? "lost" as const : "restored" as const, ...(typeof o.from === "string" ? { from: str(o.from, 8) } : {}), problem: str(o.problem, 24) }; }),
    ...(fps !== undefined ? { fps } : {}),
    alerts,
  };
}

export function parsePreview(v: unknown): HealthPreview | null {
  const r = rec(v);
  if (r.ok !== true || typeof r.excerpt !== "string") return null;
  const d = rec(r.redaction);
  return { ok: true, bytes: num(r.bytes), truncated: r.truncated === true, excerpt: str(r.excerpt, 20_000), redaction: { strings: num(d.strings), masked: num(d.masked), droppedKeys: num(d.droppedKeys), byKind: {} } };
}

export function parseExport(v: unknown): HealthExportResult {
  const r = rec(v);
  if (r.ok === true && typeof r.path === "string") return { ok: true, path: str(r.path, 1000), bytes: num(r.bytes) };
  if (r.canceled === true) return { ok: false, canceled: true };
  const e = r.error;
  return { ok: false, error: e === "bad-arg" || e === "busy" || e === "write-failed" || e === "no-dialog" ? e : "write-failed" };
}

function bridge(): Bridge | undefined {
  return (globalThis as unknown as { window?: { island?: { health?: Bridge } } }).window?.island?.health;
}

export function createHealthApi(invoke?: Invoke): HealthApi {
  const call: Invoke = invoke ?? ((name, ...a) => { const b = bridge(); return b && typeof b.invoke === "function" ? b.invoke(name, ...a) : Promise.reject(new Error("bridge missing")); });
  return {
    snapshot: async (fps) => parseSnapshot(await call("snapshot", fps !== undefined ? { fps } : {})),
    preview: async (o) => parsePreview(await call("preview", o)),
    exportReport: async (o) => parseExport(await call("export", o)),
    onRecovered: (cb) => { const b = bridge(); return b && typeof b.on === "function" ? b.on("recovered", () => cb()) : () => {}; },
  };
}
