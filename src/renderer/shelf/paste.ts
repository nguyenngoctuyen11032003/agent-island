// Quyết định một lần dán vào kệ thành gì. Thuần (nhận sẵn dữ liệu đã đọc từ sự kiện) để test được không cần DOM.
import type { ShelfMode } from "../../core/m8-types";
import type { AddOutcome, ShelfApi } from "./api";

export interface PasteContent { files: File[]; text: string }

/**
 * Tệp chép từ Explorer (có đường dẫn) → thêm chính tệp đó; nếu không thì đoạn chữ (chép từ Word/web hay kèm ảnh kết xuất, chữ mới là thứ người dùng muốn);
 * cuối cùng là ảnh không có đường dẫn (ảnh chụp màn hình, "Sao chép ảnh"). null = không có gì dán được.
 */
export async function pasteToShelf(api: Pick<ShelfApi, "add" | "paste">, c: PasteContent, pathOf: (f: File) => string, mode: ShelfMode): Promise<AddOutcome | null> {
  const paths = c.files.map(pathOf).filter(Boolean);
  if (paths.length) return api.add(paths, mode);
  if (c.text.trim()) return api.paste({ text: c.text }, mode);
  const images = c.files.filter((f) => f.type.startsWith("image/"));
  if (!images.length) return null;
  const total: AddOutcome = { added: 0, fellBack: [], skipped: [], rejected: 0 };
  for (const f of images) {
    const r = await api.paste({ image: new Uint8Array(await f.arrayBuffer()) }, mode);
    total.added += r.added; total.fellBack.push(...r.fellBack); total.skipped.push(...r.skipped); total.rejected += r.rejected;
  }
  return total;
}
