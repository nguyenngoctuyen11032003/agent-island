import { existsSync } from "node:fs";
import { basename } from "node:path";
import type { ShelfMode, ShelfSettings } from "../../core/m8-types";
import { SHELF_MAX_ITEMS, type ShelfView } from "../../core/shelf-core";
import { sanitize } from "./paths";
import type { FeatureContext } from "../ipc-registry";
import type { Shelf, ShelfRecord } from "../shelf";
import type { Settings } from "../settings";

/** Tiêu chí của feature shf, tách khỏi electron để test bằng Shelf thật trong thư mục tạm. */
export interface ShfDeps {
  shelf: Shelf;
  /** Lấy mảnh cài đặt shelf từ cài đặt đầy đủ. */
  fragment(s: Settings): ShelfSettings;
  vi(): boolean;
  /** Hiện tệp trong Explorer. */
  reveal(path: string): void;
}

export function toView(r: ShelfRecord): ShelfView {
  return {
    id: r.id, name: r.name, path: r.path, mode: r.mode, size: r.size, addedAt: r.addedAt, expiresAt: r.expiresAt,
    ...(r.missing ? { missing: true } : {}), dir: r.dir, source: r.source, ...(r.note ? { note: r.note } : {}),
  };
}

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const asMode = (v: unknown): ShelfMode | undefined => (v === "path" || v === "copy" ? v : undefined);
/** id do Shelf tự sinh: chuỗi ngắn, ký tự an toàn (không dùng làm đường dẫn trước khi kiểm lại ở store). */
const asId = (v: unknown): string | null => (typeof v === "string" && v.length > 0 && v.length <= 64 ? v : null);

/**
 * Kênh `shf:*` (SHF_CHANNELS). Mọi tham số là `unknown` và được kiểm chặt:
 *  list → ShelfView[] · add(paths, {mode?}) → {ok, added, skipped, rejected} · remove(id) → boolean · clear → true
 *  setMode(id, mode) → {ok, entry?|reason} · reveal(id) → boolean · share(id) → {ok, url, qr, expiresAt}|{ok:false,message} · stats → ShelfStats
 * Sự kiện: `shf:changed` (ShelfView[]) mỗi khi kệ đổi (thêm/xóa/đổi chế độ/tự dọn). Trả hàm hủy đăng ký nghe.
 */
export function registerShf(f: FeatureContext, d: ShfDeps): () => void {
  const views = () => d.shelf.list().map(toView);
  f.handle("shf:list", () => views());
  f.handle("shf:add", async (_e, paths: unknown, opts?: unknown) => {
    const { paths: ok, rejected } = sanitize(paths, SHELF_MAX_ITEMS);
    const r = await d.shelf.add(ok, { mode: asMode(rec(opts).mode) });
    return {
      ok: true as const,
      added: r.added.map(toView),
      skipped: r.skipped.map((s) => ({ name: basename(s.path), reason: s.reason })),
      rejected,
    };
  });
  f.handle("shf:remove", (_e, id: unknown) => { const i = asId(id); if (!i || !d.shelf.get(i)) return false; d.shelf.remove(i); return true; });
  f.handle("shf:clear", () => { d.shelf.clear(); return true; });
  f.handle("shf:setMode", async (_e, id: unknown, mode: unknown) => {
    const i = asId(id), m = asMode(mode);
    if (!i || !m) return { ok: false as const, reason: "invalid" as const };
    const r = await d.shelf.setMode(i, m);
    return r.ok ? { ok: true as const, entry: toView(r.entry) } : r;
  });
  f.handle("shf:reveal", (_e, id: unknown) => {
    const i = asId(id), e = i ? d.shelf.get(i) : undefined;
    if (!e || !existsSync(e.path)) return false;
    d.reveal(e.path);
    return true;
  });
  f.handle("shf:share", async (_e, id: unknown) => {
    const i = asId(id);
    if (!i) return { ok: false as const, message: d.vi() ? "Không thấy mục này." : "Item not found." };
    try { return { ok: true as const, ...(await d.shelf.share(i, d.vi())) }; }
    catch (e) { return { ok: false as const, message: (e as Error).message }; }
  });
  f.handle("shf:stats", () => d.shelf.stats());

  const off = d.shelf.subscribe(() => f.send("shf:changed", views()));
  const offSettings = f.onSettings((next, prev) => {
    if (JSON.stringify(d.fragment(next)) !== JSON.stringify(d.fragment(prev))) d.shelf.applySettings();
  });
  return () => { off(); offSettings(); };
}
