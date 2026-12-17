import { shell } from "electron";
import type { IslandAction } from "../../core/actions";
import { launchAgent } from "../launch";
import { searchEntries } from "../launcher-index";
import { saveNote } from "../modules/notes";
import { ctx, launcherIndex, mods, store } from "./context";

/** Tìm ứng dụng trước (ưu tiên "Chrome" là app, không phải tệp tên chrome), rồi mới tới tệp. */
export function findOnPc(query: string) {
  return searchEntries(launcherIndex.apps, query, { limit: 1 })[0] ?? searchEntries(launcherIndex.files, query, { limit: 1 })[0];
}

/** Chạy một hành động đã được người dùng xác nhận (từ island hoặc cửa sổ trò chuyện). Luôn kiểm tra lại ở đây. */
export async function runAction(a: IslandAction): Promise<{ ok: boolean; message?: string }> {
  switch (a.type) {
    case "remind": case "ask": mods.scheduleMod.add({ kind: a.type, at: a.at, text: a.text, repeat: a.type === "ask" ? a.repeat : "none" }); return { ok: true, message: "Đã đặt lịch" };
    case "timer": mods.pomodoroMod.begin("timer", a.minutes, a.label); return { ok: true, message: "Đã bắt đầu hẹn giờ" };
    case "note": try { saveNote(ctx.settings.notesDir, a.text); return { ok: true, message: "Đã lưu ghi chú" }; } catch (e) { return { ok: false, message: (e as Error).message }; }
    case "agent": { const r = await launchAgent(a.agent, a.task, store.all(), a.project); return { ok: r.ok, message: r.message }; }
    case "open": {
      // Chỉ mục có thể chưa dựng (launcher chưa mở lần nào): dựng ngay rồi mới tìm.
      if (!launcherIndex.ready()) { launcherIndex.resume(); await launcherIndex.refresh(); }
      const hit = findOnPc(a.query);
      if (!hit) return { ok: false, message: `Không tìm thấy “${a.query}” trên máy.` };
      const err = await shell.openPath(hit.path);
      return err ? { ok: false, message: err } : { ok: true, message: `Đã mở ${hit.name}` };
    }
    case "search": void shell.openExternal(`https://duckduckgo.com/?q=${encodeURIComponent(a.query)}`); return { ok: true, message: "Đã mở trình duyệt" };
  }
}
