import { existsSync } from "node:fs";
import { basename } from "node:path";
import type { ShelfMode, ShelfSettings } from "../../core/m8-types";
import { pasteFileName, SHELF_MAX_ITEMS, sniffImageExt, type ShelfView } from "../../core/shelf-core";
import { classify, sanitize } from "./paths";
import type { FeatureContext } from "../ipc-registry";
import type { AddResult, Shelf, ShelfRecord } from "../shelf";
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
 * Đoạn chữ chỉ gồm đường dẫn có thật (vd "Sao chép dưới dạng đường dẫn" của Explorer) → danh sách đường dẫn; khác đi → null.
 * Chỉ nhận ổ đĩa: chữ dán có thể đến từ thư/chat, hỏi tới `\\\\máy\\…` sẽ treo main và gửi xác thực Windows tới máy đó.
 */
export function pathsInText(text: string, exists: (p: string) => boolean = existsSync): string[] | null {
  if (text.length > SHELF_MAX_ITEMS * 1024) return null;
  const lines = text.split(/\r?\n/).map((l) => l.trim().replace(/^"(.*)"$/, "$1")).filter(Boolean);
  if (!lines.length || lines.length > SHELF_MAX_ITEMS) return null;
  const { paths } = sanitize(lines, SHELF_MAX_ITEMS);
  return paths.length === lines.length && paths.every((p) => classify(p) === "drive" && exists(p)) ? paths : null;
}

/**
 * Kênh `shf:*` (SHF_CHANNELS). Mọi tham số là `unknown` và được kiểm chặt:
 *  list → ShelfView[] · add(paths, {mode?}) → {ok, added, skipped, rejected} · remove(id) → boolean · clear → true
 *  paste({text}|{image}, {mode?}) → như add · pasteNow() → boolean (chạy lệnh Dán trên cửa sổ gọi, để renderer nhận sự kiện `paste`)
 *  setMode(id, mode) → {ok, entry?|reason} · reveal(id) → boolean · share(id) → {ok, url, qr, expiresAt}|{ok:false,message} · stats → ShelfStats
 * Sự kiện: `shf:changed` (ShelfView[]) mỗi khi kệ đổi (thêm/xóa/đổi chế độ/tự dọn). Trả hàm hủy đăng ký nghe.
 */
export function registerShf(f: FeatureContext, d: ShfDeps): () => void {
  const views = () => d.shelf.list().map(toView);
  f.handle("shf:list", () => views());
  const reply = (r: AddResult, rejected = 0) => ({
    ok: true as const,
    added: r.added.map(toView),
    skipped: r.skipped.map((s) => ({ name: basename(s.path), reason: s.reason })),
    rejected,
  });
  f.handle("shf:add", async (_e, paths: unknown, opts?: unknown) => {
    const { paths: ok, rejected } = sanitize(paths, SHELF_MAX_ITEMS);
    return reply(await d.shelf.add(ok, { mode: asMode(rec(opts).mode) }), rejected);
  });
  f.handle("shf:paste", async (_e, data: unknown, opts?: unknown) => {
    const { text, image } = rec(data);
    const save = (ext: string, bytes: Uint8Array) => d.shelf.addBytes(pasteFileName(ext, Date.now(), d.vi()), bytes);
    if (typeof text === "string" && text.trim()) {
      const paths = pathsInText(text);
      return reply(paths ? await d.shelf.add(paths, { mode: asMode(rec(opts).mode) }) : await save(".txt", Buffer.from(text, "utf8")));
    }
    const ext = image instanceof Uint8Array ? sniffImageExt(image) : null;
    if (ext) return reply(await save(ext, image as Uint8Array));
    return reply({ added: [], skipped: [{ path: "", reason: "invalid" }] });
  });
  // Island không tự nhận bàn phím nên nút "Dán" nhờ main chạy lệnh Dán: renderer nhận đúng sự kiện `paste` như khi nhấn Ctrl+V.
  f.handle("shf:pasteNow", (e) => {
    const sender = (e as { sender?: { paste?(): void } } | undefined)?.sender;
    if (!sender?.paste) return false;
    sender.paste();
    return true;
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
