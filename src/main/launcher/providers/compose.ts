/**
 * Tiền tố chữ cái: `t ` thêm việc, `n ` ghi chú, `m ` soạn thư nháp, `c ` tạo sự kiện lịch.
 * `m`/`c` chỉ SOẠN: dòng + LauncherDraft (needsConfirm). Chỉ khi chạy với confirm=true mới gọi deps.confirmMail/confirmEvent.
 */
import { eventFieldsToRecord, mailFieldsToRecord, parseEventDraft, parseMailDraft } from "../../../core/lnc-parse";
import type { LauncherProvider } from "../types";
import { msg, toResult } from "./util";

const clip = (s: string, n = 120) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export const taskProvider: LauncherProvider = {
  id: "compose-task", group: "tasks", modes: ["task"],
  search(ctx) {
    const { deps } = ctx, t = ctx.text;
    if (!t || !deps.addTask) return [];
    return [{ title: msg(ctx.vi, `Thêm việc: ${clip(t)}`, `Add task: ${clip(t)}`), sub: msg(ctx.vi, "Enter để thêm vào danh sách việc cần làm", "Enter to add to your tasks"), icon: "check", hint: msg(ctx.vi, "Thêm", "Add"), score: 100, run: async () => toResult(await deps.addTask!(t)) }];
  },
};

export const noteProvider: LauncherProvider = {
  id: "compose-note", group: "notes", modes: ["note"],
  search(ctx) {
    const { deps } = ctx, t = ctx.text;
    if (!t || !deps.addNote) return [];
    return [{ title: msg(ctx.vi, `Ghi chú: ${clip(t)}`, `Note: ${clip(t)}`), sub: msg(ctx.vi, "Enter để lưu ghi chú nhanh", "Enter to save a quick note"), icon: "note", hint: msg(ctx.vi, "Lưu", "Save"), score: 100, run: async () => toResult(await deps.addNote!(t)) }];
  },
};

export const mailDraftProvider: LauncherProvider = {
  id: "compose-mail", group: "draft", modes: ["mail"],
  search(ctx) {
    const f = parseMailDraft(ctx.text);
    if (!f.body && !f.subject) return [];
    const fields = mailFieldsToRecord(f);
    const { deps } = ctx;
    return [{
      title: f.to ? msg(ctx.vi, `Thư nháp tới ${f.to}`, `Draft mail to ${f.to}`) : msg(ctx.vi, "Thư nháp (chưa có người nhận)", "Draft mail (no recipient yet)"),
      sub: clip(f.subject ? `${f.subject} — ${f.body}` : f.body), icon: "compose", hint: msg(ctx.vi, "Xác nhận", "Confirm"), score: 100,
      needsConfirm: true, draft: { kind: "mail", fields, needsConfirm: true },
      run: async () => (deps.confirmMail ? toResult(await deps.confirmMail(fields)) : { ok: false, message: msg(ctx.vi, "Hộp thư chưa được kết nối.", "Mail is not connected.") }),
    }];
  },
};

export const eventDraftProvider: LauncherProvider = {
  id: "compose-event", group: "draft", modes: ["event"],
  search(ctx) {
    const f = parseEventDraft(ctx.text, new Date(ctx.now), { lang: ctx.vi ? "vi" : "en" });
    if (!f.title) return [];
    const fields = eventFieldsToRecord(f);
    if (f.date && f.time) fields.start = `${f.date}T${f.time}`;
    if (!f.time) delete fields.durationMin; // chưa có giờ: là sự kiện cả ngày (hoặc chưa rõ ngày), thời lượng mặc định 30 phút không có nghĩa
    const { deps } = ctx;
    const when = [f.date, f.time].filter(Boolean).join(" ");
    // Ngày dạng a/b nhập nhằng (3/4): nói rõ đã hiểu thế nào để người dùng sửa trước khi xác nhận.
    const orderNote = f.dateAmbiguous ? ` · ${f.dateOrder === "md" ? msg(ctx.vi, "đọc là tháng/ngày", "read as month/day") : msg(ctx.vi, "đọc là ngày/tháng", "read as day/month")}` : "";
    return [{
      title: msg(ctx.vi, `Sự kiện: ${clip(f.title)}`, `Event: ${clip(f.title)}`),
      sub: when ? `${when} · ${f.time ? `${f.durationMin} ${msg(ctx.vi, "phút", "min")}` : msg(ctx.vi, "cả ngày", "all day")}${orderNote}` : msg(ctx.vi, "Chưa rõ ngày giờ: thêm vào câu gõ (vd 3pm mai)", "No date/time yet: add one (e.g. 3pm tomorrow)"),
      icon: "calendar", hint: msg(ctx.vi, "Xác nhận", "Confirm"), score: 100,
      needsConfirm: true, draft: { kind: "event", fields, needsConfirm: true },
      run: async () => (deps.confirmEvent ? toResult(await deps.confirmEvent(fields)) : { ok: false, message: msg(ctx.vi, "Lịch chưa được kết nối.", "Calendar is not connected.") }),
    }];
  },
};
