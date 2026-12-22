import { shell } from "electron";
import { isBlockedOpenPath, type IslandAction } from "../../core/actions";
import { launchAgent, resolveProject } from "../launch";
import { runComputerTask, runWorkTask, type TaskFrom } from "./computer-task";
import { searchEntries } from "../launcher-index";
import { saveNote } from "../modules/notes";
import { ctx, launcherIndex, memoryStore, mods, store } from "./context";
import { memoryOptIn } from "../chat-context";

/** Tìm ứng dụng trước (ưu tiên "Chrome" là app, không phải tệp tên chrome), rồi mới tới tệp. */
export function findOnPc(query: string) {
  return searchEntries(launcherIndex.apps, query, { limit: 1 })[0] ?? searchEntries(launcherIndex.files, query, { limit: 1 })[0];
}

/** Chạy một hành động đã được người dùng xác nhận (từ island hoặc cửa sổ trò chuyện). Luôn kiểm tra lại ở đây. */
export async function runAction(a: IslandAction, from: TaskFrom = {}): Promise<{ ok: boolean; message?: string }> {
  switch (a.type) {
    case "remind": case "ask": mods.scheduleMod.add({ kind: a.type, at: a.at, text: a.text, repeat: a.type === "ask" ? a.repeat : "none" }); return { ok: true, message: "Đã đặt lịch" };
    case "timer": mods.pomodoroMod.begin("timer", a.minutes, a.label); return { ok: true, message: "Đã bắt đầu hẹn giờ" };
    case "note": try { saveNote(ctx.settings.notesDir, a.text); return { ok: true, message: "Đã lưu ghi chú" }; } catch (e) { return { ok: false, message: (e as Error).message }; }
    case "agent": { const r = await launchAgent(a.agent, a.task, store.all(), a.project); return { ok: r.ok, message: r.message }; }
    case "open": {
      // Chỉ mở ĐÚNG đường dẫn đã xem trước lúc tạo thẻ (không tìm lại): tránh mở thứ khác với thứ người dùng đã thấy.
      if (!a.path) return { ok: false, message: "Chưa xem trước được đích cần mở." };
      if (isBlockedOpenPath(a.path)) return { ok: false, message: "Trợ lý không mở tệp thực thi/kịch bản; hãy tự mở nếu bạn tin tưởng." };
      const err = await shell.openPath(a.path);
      return err ? { ok: false, message: err } : { ok: true, message: `Đã mở ${a.path.split(/[\\/]/).pop() ?? a.path}` };
    }
    case "computer": return runComputerTask(a.task, from);
    case "work": {
      // Dự án chỉ theo TÊN đã thấy trên máy (tra ra thư mục ở đây); không nói dự án thì làm ở thư mục làm việc mặc định.
      let cwd: string | undefined;
      if (a.project) {
        const found = resolveProject(a.project, store.all());
        if (!found) return { ok: false, message: `Không biết dự án “${a.project}”. Hãy nói tên dự án đã từng mở bằng Claude/Codex trên máy này.` };
        cwd = found;
      }
      return runWorkTask(a.task, { ...from, ...(cwd ? { cwd } : {}) });
    }
    case "remember": {
      const r = memoryStore.add(a.text);
      if (!r.ok) return { ok: false, message: r.message };
      return { ok: true, message: memoryOptIn(ctx.settings) ? "Đã ghi nhớ" : "Đã ghi nhớ (nguồn \"Ghi nhớ\" đang tắt nên chưa gửi cho trợ lý; bật ở Cài đặt › Trợ lý)" };
    }
    case "search": void shell.openExternal(`https://duckduckgo.com/?q=${encodeURIComponent(a.query)}`); return { ok: true, message: "Đã mở trình duyệt" };
  }
}
