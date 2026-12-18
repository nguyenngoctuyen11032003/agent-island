/**
 * Kênh `health:*` (HEALTH_CHANNELS trong core/health-diag.ts). KHÔNG import electron: số đo, hộp thoại, ghi file đều truyền vào (`HealthDeps`),
 * nên thử được trong thư mục tạm. Chỉ chạy khi người dùng mở trang hoặc bấm nút: không timer, không poll ở main.
 * Gói chẩn đoán KHÔNG tự gửi đi đâu: main chỉ ghi vào đường dẫn do người dùng chọn trong hộp thoại hệ thống (renderer không đưa được đường dẫn).
 */
import type { IpcMainInvokeEvent } from "electron";
import {
  buildDiagnostics, buildSnapshot, DEFAULT_DIAG_OPTIONS, diagFileName, HEALTH_CHANNELS, PREVIEW_EXCERPT,
  type DiagApp, type DiagInput, type DiagLog, type DiagModule, type DiagOptions, type DiagProcess, type DiagRecovery, type DiagSource,
  type HealthChannel, type HealthExportResult, type HealthPreview, type HealthSnapshot,
} from "../../core/health-diag";

export interface HealthDeps {
  now(): number;
  app(): DiagApp;
  /** Số đo từng tiến trình Electron (app.getAppMetrics). */
  processes(): DiagProcess[];
  /** Trạng thái và busyMsPerMin từng module (ModuleHost.status). */
  modules(): DiagModule[];
  /** Trạng thái từng nguồn dữ liệu (inbox). Không bao giờ ném lỗi. */
  sources(): DiagSource[] | Promise<DiagSource[]>;
  /** Cấu hình ĐÃ LỌC (core/settings-export exportConfig). */
  config(): unknown;
  logs(): DiagLog[] | Promise<DiagLog[]>;
  recoveries(): DiagRecovery[];
  homes(): string[];
  userName(): string;
  /** Hộp thoại "Lưu thành…" của hệ điều hành. null = người dùng hủy. */
  chooseSavePath(defaultName: string): Promise<string | null>;
  /** Ghi nguyên tử. Ném lỗi nếu thất bại. */
  writeFile(path: string, data: string): void;
  log(msg: string): void;
}

export interface HealthHost {
  handle(channel: string, fn: (e: IpcMainInvokeEvent, ...args: unknown[]) => unknown): void;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Tham số tùy chọn: không có / `{ includeLogs?: boolean, fps?: number 0..1000 }`. Khóa lạ hoặc sai kiểu → null (từ chối). */
export function parseDiagArg(arg: unknown): DiagOptions | null {
  if (arg === undefined || arg === null) return { ...DEFAULT_DIAG_OPTIONS };
  if (!isObj(arg)) return null;
  const out: DiagOptions = { ...DEFAULT_DIAG_OPTIONS };
  for (const [k, v] of Object.entries(arg)) {
    if (k === "includeLogs") { if (typeof v !== "boolean") return null; out.includeLogs = v; }
    else if (k === "fps") { if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 1000) return null; out.fps = v; }
    else return null;
  }
  return out;
}

export function registerHealthChannels(h: HealthHost, d: HealthDeps): { channels: readonly HealthChannel[] } {
  let busy = false;
  const safe = async <T>(fn: () => T | Promise<T>, fb: T): Promise<T> => { try { return await fn(); } catch (e) { d.log(`health: ${(e as Error).message?.slice(0, 120)}`); return fb; } };

  const gather = async (o: DiagOptions): Promise<DiagInput> => ({
    generatedAt: d.now(), app: d.app(),
    config: await safe(() => d.config(), {}),
    logs: o.includeLogs ? await safe(() => d.logs(), []) : [],
    sources: await safe(() => d.sources(), []),
    modules: await safe(() => d.modules(), []),
    processes: await safe(() => d.processes(), []),
    ...(o.fps !== undefined ? { fps: o.fps } : {}),
    recoveries: await safe(() => d.recoveries(), []),
    homes: await safe(() => d.homes(), []),
    userName: await safe(() => d.userName(), ""),
  });

  h.handle("health:snapshot", async (_e, arg: unknown): Promise<HealthSnapshot | null> => {
    const o = parseDiagArg(arg);
    if (!o) return null;
    return buildSnapshot(await gather({ ...o, includeLogs: false }));
  });

  h.handle("health:preview", async (_e, arg: unknown): Promise<HealthPreview | { ok: false; error: "bad-arg" }> => {
    const o = parseDiagArg(arg);
    if (!o) return { ok: false, error: "bad-arg" };
    const b = buildDiagnostics(await gather(o));
    return { ok: true, bytes: b.bytes, redaction: b.redaction, truncated: b.truncated, excerpt: b.json.slice(0, PREVIEW_EXCERPT) };
  });

  h.handle("health:export", async (_e, arg: unknown): Promise<HealthExportResult> => {
    const o = parseDiagArg(arg);
    if (!o) return { ok: false, error: "bad-arg" };
    if (busy) return { ok: false, error: "busy" };
    busy = true;
    try {
      const b = buildDiagnostics(await gather(o)); // dựng TRƯỚC khi hỏi nơi lưu: gói là ảnh chụp lúc bấm
      let path: string | null;
      try { path = await d.chooseSavePath(diagFileName(d.now())); } catch { return { ok: false, error: "no-dialog" }; }
      if (!path) return { ok: false, canceled: true };
      try { d.writeFile(path, b.json); } catch (e) { d.log(`health: không ghi được gói chẩn đoán (${(e as { code?: string }).code ?? "lỗi"})`); return { ok: false, error: "write-failed" }; }
      d.log(`health: đã xuất gói chẩn đoán ${Math.ceil(b.bytes / 1024)} KB (che ${b.redaction.strings} chỗ)`); // không ghi đường dẫn đầy đủ
      return { ok: true, path, bytes: b.bytes };
    } finally { busy = false; }
  });

  return { channels: HEALTH_CHANNELS };
}
