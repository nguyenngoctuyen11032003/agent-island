// Client IPC "place" (kênh = PLACE_CHANNELS trong core/m7-types.ts). Dùng cầu window.island.place trực tiếp:
// namespace "place" chưa có trong IslandNsName/NAMESPACES (file chung do người tích hợp giữ). Thiếu cầu → mọi lời gọi reject (giao diện hiện lỗi).
import type { DisplayInfo } from "../../core/m7-types";
import type { DisplayChoice, PlacementPrefs, PlaceResult } from "../../core/placement";

export type Invoke = (name: string, ...args: unknown[]) => Promise<unknown>;
export type Subscribe = (event: string, cb: (data: unknown) => void) => () => void;

export type PlacePrefsArg = Partial<PlacementPrefs> & { pushWindows?: boolean };
export interface PlaceReplyOk { ok: true; placement: PlacementPrefs; display: DisplayChoice; result: PlaceResult | null; applied?: boolean }
export type PlaceReplyAny = PlaceReplyOk | { ok: false; error: string };

export interface PlaceApi {
  displays(): Promise<DisplayInfo[]>;
  preview(p: PlacePrefsArg, display?: DisplayChoice): Promise<PlaceReplyAny>;
  apply(p: PlacePrefsArg, display?: DisplayChoice): Promise<PlaceReplyAny>;
  /** Danh sách màn hình đổi (cắm/rút/đổi DPI). Trả hàm hủy. */
  onDisplays(cb: (l: DisplayInfo[]) => void): () => void;
}

type Bridge = { invoke?: Invoke; on?: Subscribe };
export function bridge(): Bridge | null {
  const b = (globalThis as unknown as { window?: { island?: { place?: Bridge } } }).window?.island?.place;
  return b && typeof b.invoke === "function" ? b : null;
}

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
function isRect(v: unknown): boolean { const r = rec(v); return num(r.x) && num(r.y) && num(r.width) && num(r.height); }

export function parseDisplays(v: unknown): DisplayInfo[] {
  if (!Array.isArray(v)) throw new Error("bad displays");
  return v.filter((d) => { const r = rec(d); return num(r.id) && typeof r.label === "string" && typeof r.primary === "boolean" && num(r.scaleFactor) && r.scaleFactor > 0 && isRect(r.bounds) && typeof r.internal === "boolean"; }) as DisplayInfo[];
}
function parseReply(v: unknown): PlaceReplyAny {
  const r = rec(v);
  if (r.ok === false) return { ok: false, error: typeof r.error === "string" ? r.error : "error" };
  if (r.ok !== true) throw new Error("bad reply");
  const res = r.result === null || r.result === undefined ? null : rec(r.result);
  if (res && !(isRect(res.bounds) && isRect(res.hotZone) && num(res.displayId))) throw new Error("bad result");
  return { ok: true, placement: r.placement as PlacementPrefs, display: r.display as DisplayChoice, result: res as unknown as PlaceResult | null, ...(typeof r.applied === "boolean" ? { applied: r.applied } : {}) };
}

export function createPlaceApi(get: () => Bridge | null = bridge): PlaceApi {
  const call = (name: string, ...args: unknown[]): Promise<unknown> => {
    const b = get();
    return b?.invoke ? b.invoke(name, ...args) : Promise.reject(new Error("place bridge missing"));
  };
  return {
    displays: async () => parseDisplays(await call("displays")),
    preview: async (p, d) => parseReply(await call("preview", p, d)),
    apply: async (p, d) => parseReply(await call("apply", p, d)),
    onDisplays: (cb) => { const b = get(); return b?.on ? b.on("displays", (d) => { try { cb(parseDisplays(d)); } catch { /* bỏ qua gói hỏng */ } }) : () => {}; },
  };
}
