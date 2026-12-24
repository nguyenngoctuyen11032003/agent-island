import { net, shell } from "electron";
import { isBlockedOpenPath, type IslandAction } from "../../core/actions";
import { runDevice } from "./device";
import { launchAgent, resolveProject } from "../launch";
import { activeChatTask, runComputerTask, runWorkTask, steerChatTask, stopChatTask, type TaskFrom } from "./computer-task";
import { stopControl } from "./stop-all";
import { controlView } from "../cu/control";
import { findOnYouTube } from "../modules/youtube";
import { openExternalSafe } from "../security/install";
import { controlsService } from "../modules/controls";
import { saveNote } from "../modules/notes";
import { ctx, launcherIndex, memoryStore, mods, modOn, store } from "./context";
import { memoryOptIn } from "../chat-context";
import { appLabelOf, openAppByLabel } from "./open-target";
import { findSessionId, focusSession } from "./session-focus";

/** Tính năng đang tắt: nói thật và chỉ chỗ bật, thay vì báo "đã đặt" mà không bao giờ reo. */
const OFF = {
  schedule: "Lịch nhắc đang tắt nên không thể đặt. Bật ở Cài đặt › Tính năng.",
  pomodoro: "Đồng hồ hẹn giờ đang tắt. Bật ở Cài đặt › Tính năng.",
};

/** Chạy một hành động đã được người dùng xác nhận (từ island hoặc cửa sổ trò chuyện). Luôn kiểm tra lại ở đây. */
export async function runAction(a: IslandAction, from: TaskFrom = {}): Promise<{ ok: boolean; message?: string; /** Điều cần nói lại cho người dùng (thành tin trả lời, đọc to khi đang nói chuyện). */ say?: string }> {
  switch (a.type) {
    case "remind": case "ask": if (!modOn("schedule")) return { ok: false, message: OFF.schedule };
      mods.scheduleMod.add({ kind: a.type, at: a.at, text: a.text, repeat: a.type === "ask" ? a.repeat : "none" }); return { ok: true, message: "Đã đặt lịch" };
    case "timer": {
      // Đồng hồ chỉ chạy một thứ: đang tập trung/hẹn giờ khác (hoặc đồng hồ tắt) thì đặt thành lời nhắc, không xóa cái đang chạy.
      const on = modOn("pomodoro");
      if (on && mods.pomodoroMod.state().mode === "idle") { mods.pomodoroMod.begin("timer", a.minutes, a.label); return { ok: true, message: `Đã hẹn giờ ${a.minutes} phút` }; }
      if (!modOn("schedule")) return { ok: false, message: on ? "Đồng hồ đang chạy một phiên khác; hãy dừng phiên đó trước." : OFF.pomodoro };
      const at = Date.now() + a.minutes * 60_000;
      mods.scheduleMod.add({ kind: "remind", at, text: /^\d+′?$/.test(a.label) ? `Hết ${a.minutes} phút` : a.label, repeat: "none" });
      const hm = new Date(at).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", hour12: false });
      const message = `${on ? "Đồng hồ đang chạy phiên khác" : "Đồng hồ đang tắt"} nên mình đặt lời nhắc lúc ${hm}`;
      return { ok: true, message, say: `${message}.` };
    }
    case "note": try { saveNote(ctx.settings.notesDir, a.text); return { ok: true, message: "Đã lưu ghi chú" }; } catch (e) { return { ok: false, message: (e as Error).message }; }
    case "agent": { const r = await launchAgent(a.agent, a.task, store.all(), a.project); return { ok: r.ok, message: r.message }; }
    case "open": {
      // Chỉ mở ĐÚNG đường dẫn đã xem trước lúc tạo thẻ (không tìm lại): tránh mở thứ khác với thứ người dùng đã thấy.
      if (!a.path) return { ok: false, message: "Chưa xem trước được đích cần mở." };
      const app = appLabelOf(a.path);
      if (app !== null) return (await openAppByLabel(app)) ? { ok: true, message: `Đã mở ${app}` } : { ok: false, message: `Không mở được ${app}.` };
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
    case "web": return openExternalSafe(a.url, { schemes: ["https:", "http:"] }) ? { ok: true, message: `Đã mở ${new URL(a.url).hostname}` } : { ok: false, message: "Địa chỉ này không mở được." };
    case "play": {
      const r = await findOnYouTube(a.query, (u, i) => net.fetch(u, i));
      if (!openExternalSafe(r.url, { schemes: ["https:"] })) return { ok: false, message: "Không mở được trình duyệt." };
      if (r.title) return { ok: true, message: `Đang mở “${r.title}”${r.channel ? ` (${r.channel})` : ""}` };
      const say = r.why === "network" ? "Mình chưa đọc được kết quả của YouTube nên đã mở trang tìm kiếm, bạn chọn giúp mình nhé." : "Mình không chắc video nào đúng nên đã mở trang kết quả YouTube, bạn chọn giúp mình nhé.";
      return { ok: true, message: "Đã mở trang kết quả YouTube", say };
    }
    // Việc đang chạy: chỉ có một bộ chạy. Người dùng có thể đang nói ở cuộc trò chuyện khác nên đi theo cuộc đã giao việc.
    case "steer": { const t = activeChatTask(); return t ? steerChatTask(a.text, t.convId) : { ok: false, message: "Không có việc nào đang chạy để thêm yêu cầu." }; }
    case "session": {
      const id = findSessionId(a.id, store.all());
      if (!id) return { ok: false, message: "Không tìm thấy phiên này; có thể nó đã đóng." };
      const r = await focusSession(id);
      return { ok: r.ok, message: r.message ?? (r.ok ? "Đã mở cửa sổ của phiên" : "Không mở được cửa sổ của phiên này.") };
    }
    case "device": return runDevice(a, {
      media: modOn("media") ? { command: (c) => mods.mediaMod.command(c), sessions: () => mods.mediaMod.sessions(), select: (id) => mods.mediaMod.select(id), primary: () => (mods.host.dataOf("media") as { id?: string; pinned?: boolean } | undefined) ?? null } : null,
      controls: controlsService(),
    });
    case "stop_task": {
      // Đang điều khiển máy thì "dừng lại" phải dừng đủ: chỉ dừng việc của cuộc này thì chữ đang gõ vẫn chạy và việc xếp hàng lại giành chuột.
      if (controlView().phase !== "idle") { stopControl(); return { ok: true, message: "Đã dừng việc đang chạy" }; }
      const t = activeChatTask(); return t && stopChatTask(t.convId) ? { ok: true, message: "Đã dừng việc đang chạy" } : { ok: false, message: "Không có việc nào đang chạy." };
    }
    case "search": void shell.openExternal(`https://duckduckgo.com/?q=${encodeURIComponent(a.query)}`); return { ok: true, message: "Đã mở trình duyệt" };
  }
}
