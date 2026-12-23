import { app, net, powerMonitor, shell } from "electron";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildIcs, buildMailto } from "../../core/tools-compose";
import { fold } from "../../core/launcher";
import { convertUnits } from "../../core/lnc-units";
import { safeSend } from "../integrate";
import { noteService, saveQuickNote, configureNote } from "../features/note";
import { configureTasks, taskService } from "../features/task";
import { configureRmd, refreshRmd, stopRmd } from "../features/rmd";
import { connectLauncher } from "../features/lnc";
import { bindQuickDeps } from "../features/qt";
import { getInbox } from "../modules/inbox";
import { getClipService } from "../modules/clipboard";
import { launcherVisible, prefillLauncher, toggleLauncher } from "../launcher";
import { ctx, mods, modOn } from "./context";
import { getCalendarService } from "../modules/calendar";
import { pushNotification } from "../modules/notifications";
import { rendererUrl } from "./windows";

/**
 * Nối các vùng công cụ M8 với nhau (Prompt 12). Gọi MỘT lần trong boot(), TRƯỚC registerFeatures (cấu hình phải sẵn khi feature đăng ký).
 * Mọi nguồn đều chịu được thiếu: dịch vụ chưa sẵn sàng/tắt thì Launcher bỏ dòng đó, không lỗi.
 * Không gửi gì ngầm: thư/sự kiện chỉ MỞ cửa sổ soạn của ứng dụng mặc định, người dùng tự gửi/lưu.
 */
export function wireTools(): void {
  const vi = () => ctx.settings.language === "vi";
  const openTab = (id: string) => { safeSend(ctx.island, "open-tab", id); };
  const match = (title: string, q: string) => fold(title).includes(fold(q).trim());

  // Ghi nhanh: phím tắt ghi chú mở Launcher với "n " điền sẵn.
  const openQuickCapture = () => {
    if (launcherVisible()) prefillLauncher("n ");
    else toggleLauncher(rendererUrl("launcher.html"), "n ");
  };
  configureNote({ openQuickCapture });

  // Việc cần làm: nguồn ngoài dùng tài khoản đã đăng nhập ở mục Lịch; module Lịch tắt hoặc chưa đăng nhập → null ("cần đăng nhập", không gọi mạng).
  configureTasks({ getTokenFor: async (s) => (modOn("calendar") ? getCalendarService().taskToken(s === "google" ? "google" : "graph") : null), fetch: (url, init) => net.fetch(url, init) });

  // Nhắc: toast riêng của feature rmd bị thay bằng thông báo island (qua module Thông báo); tắt module thì rơi về toast Windows.
  configureRmd({
    notify: (n) => {
      // n.title đã là "Nhắc việc" (kèm "trễ …" nếu bắn bù): làm tên nguồn; nội dung nhắc là dòng chính.
      return pushNotification({ app: n.title, title: n.text, tone: "warn", reminder: true }) !== false;
    },
  });
  powerMonitor.on("resume", () => refreshRmd());
  app.on("before-quit", () => stopRmd());

  // Launcher: nguồn dữ liệu của các vùng khác.
  connectLauncher({
    tasks: {
      search: (q, limit) => (taskService()?.list() ?? []).filter((t) => !t.done && match(t.title, q)).slice(0, limit)
        .map((t) => ({ id: t.id, title: t.title, sub: t.due ? new Date(t.due).toLocaleDateString(vi() ? "vi-VN" : "en-US") : undefined, icon: "check" })),
      open: () => { openTab("timer"); return { ok: true, message: "" }; },
    },
    notes: {
      search: async (q, limit) => (await noteService()?.search(q, limit) ?? []).map((n) => ({ id: n.id, title: n.title, sub: n.snippet, icon: "note" })),
      open: async (id, alt) => { const ok = await noteService()?.openNote(id, alt); return { ok: !!ok, message: ok ? "" : vi() ? "Không mở được ghi chú." : "Could not open the note." }; },
    },
    inbox: {
      search: (q, limit) => {
        const r = getInbox()?.list({ filter: "all", limit: Math.max(limit, 1), text: q } as never) as { items?: Array<{ id: string; title: string; preview: string; sourceLabel: string; sensitive: boolean }> } | undefined;
        return (r?.items ?? []).filter((i) => !i.sensitive).slice(0, limit).map((i) => ({ id: i.id, title: i.title || i.sourceLabel, sub: i.sourceLabel, icon: "inbox" }));
      },
      open: (id) => { const ok = (getInbox() as unknown as { open?: (id: string) => boolean } | undefined)?.open?.(id) ?? false; return { ok, message: "" }; },
    },
    calendar: {
      search: (q, limit) => {
        const st = mods.host.dataOf("calendar") as { items?: Array<{ key: string; title: string; start: number; end: number }> } | undefined;
        const now = Date.now();
        return (st?.items ?? []).filter((e) => e.end >= now && match(e.title, q)).slice(0, limit)
          .map((e) => ({ id: e.key, title: e.title, sub: new Date(e.start).toLocaleString(vi() ? "vi-VN" : "en-US", { dateStyle: "short", timeStyle: "short" }), icon: "calendar" }));
      },
      open: () => { openTab("calendar"); return { ok: true, message: "" }; },
    },
    clipboard: {
      // Chỉ trả mục đã được lọc khi lưu (không có mật khẩu/OTP/khóa); tắt lịch sử thì rỗng.
      search: (q, limit) => (getClipService()?.search(q) ?? []).slice(0, limit).map((i) => ({ id: String(i.id), title: i.text.replace(/\s+/g, " ").trim().slice(0, 80), sub: i.app, icon: "clip" })),
      open: (id) => ({ ok: getClipService()?.copy(Number(id)) ?? false, message: "" }),
    },
    addTask: (title) => { const r = taskService()?.add({ title, quick: true }); return r?.ok ? { ok: true } : { ok: false, message: vi() ? "Không thêm được việc (tính năng đang tắt?)." : "Could not add the task (is it turned off?)." }; },
    addNote: async (text) => { const r = await saveQuickNote(text); return r.ok ? { ok: true } : { ok: false, message: r.message }; },
    confirmMail: async (f) => {
      const url = buildMailto(f);
      if (!url) return { ok: false, message: vi() ? "Địa chỉ người nhận không hợp lệ." : "The recipient address is not valid." };
      await shell.openExternal(url);
      return { ok: true, message: vi() ? "Đã mở cửa sổ soạn thư; bạn tự bấm Gửi." : "Opened the compose window; press Send yourself." };
    },
    confirmEvent: async (f) => {
      const ics = buildIcs(f);
      if (!ics) return { ok: false, message: vi() ? "Thiếu tiêu đề hoặc giờ không hợp lệ." : "Missing title or invalid time." };
      const dir = join(tmpdir(), "agent-island-ics");
      mkdirSync(dir, { recursive: true });
      const file = join(dir, `su-kien-${Date.now()}.ics`);
      writeFileSync(file, ics, "utf8");
      const err = await shell.openPath(file);
      return err ? { ok: false, message: err } : { ok: true, message: vi() ? "Đã mở sự kiện trong ứng dụng Lịch; bạn tự bấm Lưu." : "Opened the event in your Calendar app; press Save yourself." };
    },
  });
  bindQuickDeps({ convert: (q) => { const r = convertUnits(q); return r ? { ok: true, text: r.line } : null; } });
}
