// Client IPC "priv" (kênh = PRIV_CHANNELS trong core/m10-types.ts). Dùng cầu window.island.priv; thiếu cầu → mọi lời gọi reject (giao diện hiện lỗi + Thử lại).
// Mọi kết quả đều được kiểm lại dạng ở đây: dữ liệu lạ không làm vỡ giao diện.
import type { PrivExportResult, PrivWipeResult } from "../../core/m10-types";
import type { ConnSettingsSnapshot, NetConnectionViewX } from "../../core/priv-connections";
import type { PrivDataItemX } from "../../core/priv-data";

export type Invoke = (name: string, ...args: unknown[]) => Promise<unknown>;

export interface PrivApi {
  connections(): Promise<NetConnectionViewX[]>;
  inventory(): Promise<PrivDataItemX[]>;
  wipePreview(): Promise<PrivDataItemX[]>;
  /** Không truyền `dir` → app mở hộp thoại chọn thư mục. */
  exportData(dir?: string): Promise<PrivExportResult>;
  /** Luôn gửi `{confirm:true}`; giao diện chỉ gọi sau khi người dùng xác nhận hai bước. */
  wipe(): Promise<PrivWipeResult>;
  /** Ảnh chụp cài đặt (modules + features) để tóm tắt nguồn dữ liệu. null nếu không đọc được. */
  snapshot(): Promise<ConnSettingsSnapshot | null>;
}

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown, max = 500): string => (typeof v === "string" ? v.slice(0, max) : "");
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);

type Bridge = { invoke?: Invoke };
function bridge(ns: "priv" | "root"): Invoke {
  const w = (globalThis as unknown as { window?: { island?: Record<string, unknown> & Bridge } }).window?.island;
  const b = ns === "priv" ? (w?.priv as Bridge | undefined) : w;
  if (!b || typeof b.invoke !== "function") return () => Promise.reject(new Error("bridge missing"));
  return b.invoke.bind(b);
}
export const defaultInvoke = (): Invoke => bridge("priv");
export const rootInvoke = (): Invoke => bridge("root");

const DIRS = new Set(["out", "in-lan", "in-loopback"]);
export function parseConnections(v: unknown): NetConnectionViewX[] {
  if (!Array.isArray(v)) return [];
  const out: NetConnectionViewX[] = [];
  for (const x of v) {
    const r = rec(x);
    const label = str(r.label, 80);
    if (!label || !DIRS.has(r.direction as string)) continue;
    out.push({
      id: str(r.id, 40) as NetConnectionViewX["id"], label, direction: r.direction as NetConnectionViewX["direction"],
      hosts: Array.isArray(r.hosts) ? r.hosts.filter((h): h is string => typeof h === "string").slice(0, 40).map((h) => h.slice(0, 200)) : [],
      purpose: str(r.purpose, 120), sends: str(r.sends, 120), enabled: r.enabled === true,
      ...(typeof r.settingsPage === "string" ? { settingsPage: r.settingsPage } : {}), ...(r.local === true ? { local: true } : {}), ...(r.onDemand === true ? { onDemand: true } : {}),
    });
  }
  return out;
}
export function parseItems(v: unknown): PrivDataItemX[] {
  if (!Array.isArray(v)) return [];
  const out: PrivDataItemX[] = [];
  for (const x of v) {
    const r = rec(x);
    const path = str(r.path, 400);
    if (!path) continue;
    out.push({
      kind: str(r.kind, 20) as PrivDataItemX["kind"], path, bytes: num(r.bytes), secret: r.secret === true,
      ...(r.action === "delete" || r.action === "keep" || r.action === "elsewhere" ? { action: r.action } : {}),
      ...(typeof r.exportable === "boolean" ? { exportable: r.exportable } : {}), ...(r.dir === true ? { dir: true } : {}),
      ...(typeof r.files === "number" && Number.isFinite(r.files) ? { files: r.files } : {}), ...(typeof r.note === "string" ? { note: r.note.slice(0, 40) } : {}),
    });
  }
  return out;
}
export function parseExport(v: unknown): PrivExportResult {
  const r = rec(v);
  return { ok: r.ok === true, ...(typeof r.dir === "string" ? { dir: r.dir } : {}), ...(typeof r.files === "number" ? { files: num(r.files) } : {}), ...(typeof r.bytes === "number" ? { bytes: num(r.bytes) } : {}), ...(typeof r.error === "string" ? { error: r.error.slice(0, 60) } : {}) };
}
export function parseWipe(v: unknown): PrivWipeResult {
  const r = rec(v);
  return { ok: r.ok === true, removed: num(r.removed), bytes: num(r.bytes), restart: r.restart === true, ...(typeof r.error === "string" ? { error: r.error.slice(0, 60) } : {}) };
}
/** `settings:get` → chỉ phần cần để tóm tắt (modules, assistantProvider, approveFromIsland, features). Không lấy gì khác. */
export function parseSnapshot(v: unknown): ConnSettingsSnapshot | null {
  const s = rec(rec(v).settings);
  if (!Object.keys(s).length) return null;
  const mods = rec(s.modules);
  return {
    modules: Object.fromEntries(Object.entries(mods).filter(([, x]) => typeof x === "boolean")) as Record<string, boolean>,
    ...(typeof s.assistantProvider === "string" ? { assistantProvider: s.assistantProvider } : {}),
    ...(typeof s.approveFromIsland === "boolean" ? { approveFromIsland: s.approveFromIsland } : {}),
    features: rec(s.features),
  };
}

export function createPrivApi(priv: Invoke = defaultInvoke(), root: Invoke = rootInvoke()): PrivApi {
  return {
    connections: async () => parseConnections(await priv("connections")),
    inventory: async () => parseItems(await priv("dataInventory")),
    wipePreview: async () => parseItems(await priv("wipePreview")),
    exportData: async (dir) => parseExport(await priv("exportData", dir ? { dir } : {})),
    wipe: async () => parseWipe(await priv("wipe", { confirm: true })),
    snapshot: async () => { try { return parseSnapshot(await root("settings:get")); } catch { return null; } },
  };
}
