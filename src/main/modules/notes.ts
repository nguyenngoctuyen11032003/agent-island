import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { MainModule } from "./host";
import type { NotesSettings } from "../../core/m8-types";

/** Ghi chú nhanh: mỗi ghi chú là một file Markdown trong thư mục người dùng chọn. */
export const defaultNotesDir = () => join(homedir(), "Documents", "AgentIsland-Notes");

/**
 * Thư mục ghi chú đang dùng: cài đặt mới (features.notes.dir) trước, rồi `settings.notesDir` cũ, rồi "" (= mặc định).
 * Kênh cũ `notes:save` và hành động "note" nên dùng hàm này để mọi đường ghi chú cùng một thư mục.
 */
export function notesDirOf(s: { notesDir?: string; features?: { notes?: unknown } }): string {
  const f = (s.features?.notes ?? {}) as Partial<NotesSettings>;
  return (typeof f.dir === "string" && f.dir.trim()) || s.notesDir || "";
}

export function saveNote(dir: string, text: string, now = new Date()): string {
  const d = dir || defaultNotesDir();
  mkdirSync(d, { recursive: true });
  const stamp = now.toISOString().replace(/[:T]/g, "-").slice(0, 19);
  const first = text.split(/\r?\n/).find((l) => l.trim())?.replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 40).replace(/\s+/g, "-");
  const file = join(d, `${stamp}${first ? "-" + first : ""}.md`);
  writeFileSync(file, text.endsWith("\n") ? text : text + "\n", { flag: "wx" });
  return file;
}

export const notes: MainModule = { id: "notes", requiredPermissions: ["Ghi file vào thư mục ghi chú bạn chọn"], start() {}, stop() {} };
