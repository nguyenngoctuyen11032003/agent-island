import type { ClipImage, ClipItem, ClipSkipReason } from "../../core/m8-types";

/** Trạng thái từ clip:status (ClipStatus + trường phụ của main/clip/types.ts; kiểu khai báo lại để renderer không import main). */
export interface ClipStatusView {
  enabled: boolean;
  count: number;
  pinned: number;
  persisted: boolean;
  encrypted: boolean;
  persistWanted: boolean;
  watching: boolean;
  lastSkip?: ClipSkipReason;
}
export type PasteMessage = "pasted" | "copied" | "missing";
export interface PasteResult { ok: boolean; pasted: boolean; message: PasteMessage }

export type Invoke = (name: string, ...args: unknown[]) => Promise<unknown>;
export type Subscribe = (event: string, cb: (data: unknown) => void) => () => void;
type Bridge = { invoke?: Invoke; on?: Subscribe };

/** Cầu window.island.clip (kênh clip:*). Thiếu cầu → null: mọi lời gọi reject và giao diện hiện lỗi thay vì vỡ. */
export function bridge(): Bridge | null {
  const b = (globalThis as unknown as { window?: { island?: { clip?: Bridge } } }).window?.island?.clip;
  return b && typeof b.invoke === "function" ? b : null;
}

const SKIPS: readonly string[] = ["private-format", "excluded-app", "password-like", "otp", "secret", "too-long", "too-large", "duplicate", "disabled"];
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/** Chỉ nhận ảnh xem trước dạng data URL: không bao giờ nạp địa chỉ ngoài. */
function parseImage(v: unknown): ClipImage | undefined {
  const o = rec(v);
  const pos = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x > 0;
  if (!pos(o.w) || !pos(o.h) || typeof o.thumb !== "string" || !/^data:image\/(jpeg|png);base64,/.test(o.thumb)) return undefined;
  return { w: o.w, h: o.h, thumb: o.thumb, bytes: pos(o.bytes) ? o.bytes : 0, hash: typeof o.hash === "string" ? o.hash : "" };
}

export function parseItems(v: unknown): ClipItem[] {
  if (!Array.isArray(v)) return [];
  const out: ClipItem[] = [];
  for (const r of v) {
    const o = rec(r);
    if (typeof o.id !== "number" || !Number.isFinite(o.id) || typeof o.text !== "string" || typeof o.ts !== "number" || !Number.isFinite(o.ts)) continue;
    const image = parseImage(o.image);
    out.push({ id: o.id, text: o.text, ts: o.ts, pinned: o.pinned === true, ...(typeof o.app === "string" && o.app ? { app: o.app } : {}), ...(image ? { image } : {}) });
  }
  return out;
}

export function parseStatus(v: unknown): ClipStatusView {
  const o = rec(v);
  const b = (x: unknown) => x === true;
  const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? Math.floor(x) : 0);
  return {
    enabled: b(o.enabled), count: n(o.count), pinned: n(o.pinned), persisted: b(o.persisted), encrypted: b(o.encrypted), persistWanted: b(o.persistWanted), watching: b(o.watching),
    ...(typeof o.lastSkip === "string" && SKIPS.includes(o.lastSkip) ? { lastSkip: o.lastSkip as ClipSkipReason } : {}),
  };
}

export function parsePaste(v: unknown): PasteResult {
  const o = rec(v);
  const m = o.message === "pasted" || o.message === "copied" || o.message === "missing" ? o.message : "missing";
  return { ok: o.ok === true, pasted: o.pasted === true, message: m };
}

export interface ClipApi {
  status(): Promise<ClipStatusView>;
  list(): Promise<ClipItem[]>;
  search(q: string): Promise<ClipItem[]>;
  copy(id: number): Promise<boolean>;
  pastePlain(id: number): Promise<PasteResult>;
  pin(id: number, on: boolean): Promise<boolean>;
  remove(id: number): Promise<boolean>;
  clear(): Promise<void>;
  /** Sự kiện đổi (không kèm nội dung). Trả hàm hủy. */
  onChanged(cb: () => void): () => void;
}

export function createClipApi(b: Bridge | null = bridge()): ClipApi {
  const call = (name: string, ...args: unknown[]): Promise<unknown> => (b?.invoke ? b.invoke(name, ...args) : Promise.reject(new Error("clip: không có cầu IPC")));
  const ok = (v: unknown) => rec(v).ok === true;
  return {
    status: async () => parseStatus(await call("status")),
    list: async () => parseItems(await call("list")),
    search: async (q) => parseItems(await call("search", q)),
    copy: async (id) => ok(await call("copy", id)),
    pastePlain: async (id) => parsePaste(await call("pastePlain", id)),
    pin: async (id, on) => ok(await call("pin", id, on)),
    remove: async (id) => ok(await call("remove", id)),
    clear: async () => { await call("clear"); },
    onChanged: (cb) => (b?.on ? b.on("changed", () => cb()) : () => {}),
  };
}
