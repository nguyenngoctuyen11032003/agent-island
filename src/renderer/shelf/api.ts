// Client IPC của Shelf: dùng window.island.shf (kênh SHF_CHANNELS); nếu feature shf chưa đăng ký thì rơi về kênh cũ `shelf:*`.
import type { ShelfMode } from "../../core/m8-types";
import type { ShelfNote, ShelfView } from "../../core/shelf-core";
import type { ShelfItem } from "../../core/types";

export interface AddOutcome { added: number; /** Các mục buộc phải giữ đường dẫn thay vì sao chép, kèm lý do. */ fellBack: { name: string; note: ShelfNote }[]; skipped: { name: string; reason: string }[]; rejected: number }
export type PasteData = { text: string } | { image: Uint8Array };
export interface ShareReply { ok: boolean; message?: string; url?: string; qr?: string; expiresAt?: number }
export type SwitchReply = { ok: true } | { ok: false; reason: string };

export interface ShelfApi {
  /** null = kênh mới không dùng được (dùng dữ liệu snapshot). */
  list(): Promise<ShelfView[] | null>;
  add(paths: string[], mode?: ShelfMode): Promise<AddOutcome>;
  /** Thêm nội dung dán không có đường dẫn (đoạn chữ hoặc ảnh). */
  paste(data: PasteData, mode?: ShelfMode): Promise<AddOutcome>;
  /** Nhờ main chạy lệnh Dán trên cửa sổ này (sự kiện `paste` sẽ tới document). */
  pasteNow(): Promise<void>;
  remove(id: string): Promise<void>;
  clear(): Promise<void>;
  setMode(id: string, mode: ShelfMode): Promise<SwitchReply>;
  reveal(id: string): Promise<void>;
  share(id: string): Promise<ShareReply>;
  onChanged(cb: (list: ShelfView[]) => void): () => void;
}

type Invoke = (name: string, ...args: unknown[]) => Promise<unknown>;
export interface IslandLike {
  shf?: { invoke?: Invoke; on?: (event: string, cb: (data: unknown) => void) => () => void };
  invoke?: (channel: string, ...args: unknown[]) => Promise<unknown>;
}

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const MISSING = /No handler registered|Tên kênh không hợp lệ|bridge missing/i;

function outcome(r: unknown): AddOutcome {
  const o = rec(r);
  const added = Array.isArray(o.added) ? (o.added as ShelfView[]) : [];
  return {
    added: added.length,
    fellBack: added.filter((e) => e.note).map((e) => ({ name: e.name, note: e.note! })),
    skipped: Array.isArray(o.skipped) ? (o.skipped as { name: string; reason: string }[]) : [],
    rejected: typeof o.rejected === "number" ? o.rejected : 0,
  };
}

/** Danh sách từ snapshot cũ (ShelfItem) → ShelfView (mặc định giữ đường dẫn). */
export function fromSnapshot(i: ShelfItem & Partial<ShelfView>): ShelfView {
  return {
    id: i.id, name: i.name, path: i.path, mode: i.mode === "copy" ? "copy" : "path", size: i.size, addedAt: i.addedAt, expiresAt: i.expiresAt ?? 0,
    ...(i.missing ? { missing: true } : {}), dir: !!i.dir, source: i.source ?? i.path, ...(i.note ? { note: i.note } : {}),
  };
}

export function parseViews(v: unknown): ShelfView[] {
  if (!Array.isArray(v)) throw new Error("bad list");
  return v.filter((e) => { const r = rec(e); return typeof r.id === "string" && typeof r.name === "string" && typeof r.path === "string"; }).map((e) => fromSnapshot(e as ShelfView));
}

export function createShelfApi(get: () => IslandLike | undefined = () => (globalThis as unknown as { window?: { island?: IslandLike } }).window?.island): ShelfApi {
  const shf = (name: string, ...args: unknown[]): Promise<unknown> => {
    const b = get()?.shf;
    return b?.invoke ? b.invoke(name, ...args) : Promise.reject(new Error("shf bridge missing"));
  };
  const legacy = (channel: string, ...args: unknown[]): Promise<unknown> => { const i = get()?.invoke; return i ? i(channel, ...args) : Promise.reject(new Error("bridge missing")); };
  /** Gọi kênh mới; chỉ khi kênh không tồn tại mới rơi về kênh cũ (tránh làm hai lần một thao tác). */
  const either = async (name: string, legacyChannel: string | null, ...args: unknown[]): Promise<unknown> => {
    try { return await shf(name, ...args); }
    catch (e) { if (legacyChannel && MISSING.test((e as Error).message)) return legacy(legacyChannel, ...args); throw e; }
  };
  return {
    list: async () => { try { return parseViews(await shf("list")); } catch (e) { if (MISSING.test((e as Error).message)) return null; throw e; } },
    add: async (paths, mode) => {
      let r: unknown;
      try { r = await shf("add", paths, mode ? { mode } : {}); }
      catch (e) { if (!MISSING.test((e as Error).message)) throw e; const n = await legacy("shelf:add", paths); return { added: typeof n === "number" ? n : 0, fellBack: [], skipped: [], rejected: 0 }; }
      return outcome(r);
    },
    paste: async (data, mode) => outcome(await shf("paste", data, mode ? { mode } : {})),
    pasteNow: async () => { await shf("pasteNow"); },
    remove: async (id) => { await either("remove", "shelf:remove", id); },
    clear: async () => { await either("clear", "shelf:clear"); },
    setMode: async (id, mode) => {
      try { const r = rec(await shf("setMode", id, mode)); return r.ok === true ? { ok: true } : { ok: false, reason: typeof r.reason === "string" ? r.reason : "error" }; }
      catch (e) { return { ok: false, reason: MISSING.test((e as Error).message) ? "unsupported" : "error" }; }
    },
    reveal: async (id) => { await either("reveal", "shelf:reveal", id); },
    share: async (id) => {
      try { return rec(await either("share", "shelf:share", id)) as unknown as ShareReply; }
      catch { return { ok: false }; }
    },
    onChanged: (cb) => {
      const b = get()?.shf;
      return b?.on ? b.on("changed", (d) => { try { cb(parseViews(d)); } catch { /* bỏ qua gói hỏng */ } }) : () => {};
    },
  };
}
