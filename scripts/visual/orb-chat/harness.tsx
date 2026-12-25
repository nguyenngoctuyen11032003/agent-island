// Harness ảnh chuẩn của bóng trò chuyện với AI: gắn Orb + OrbBubble THẬT (CSS thật, token thật) cho từng trạng thái, mỗi ô là một "cửa sổ orb" 520×424 (hoặc thấp hơn như trên màn hình thấp).
// Dùng bởi scripts/visual/orb-chat-sheet.mjs. Không dữ liệu người dùng, không IPC (oc là đối tượng giả).
import { createRoot } from "react-dom/client";
import { createElement } from "react";
import { Orb } from "../../../src/renderer/orb/Orb";
import { OrbBubble } from "../../../src/renderer/orb/OrbBubble";
import type { OrbChatCtl } from "../../../src/renderer/orb/useOrbChat";
import type { CuPromptView } from "../../../src/core/cu/types";
import { LangContext, type Lang } from "../../../src/renderer/i18n";
import { type Caption } from "../../../src/core/orb-chat";

interface Cell { title: string; assistant: "idle" | "listening" | "speaking" | "thinking"; level: number; status: OrbChatCtl["status"]; caption: Caption | null; text?: boolean; lang?: Lang; reduced?: boolean; side?: "below" | "above"; room?: { left: number; right: number }; perm?: boolean; control?: "working" | "paused"; ask?: Partial<CuPromptView>; height?: number; bg: "dark" | "light" }

const SEND: Partial<CuPromptView> = { title: "Nhấn phím enter để gửi tin nhắn", reasons: ["high:send"], previewOf: "send", preview: "Chào Lan, chiều nay mình gửi báo cáo tuần trước 5 giờ nhé. Nếu cần thêm số liệu quý thì nhắn mình.", textLength: 92, app: { name: "Zalo", window: "Lan Nguyễn" }, to: "Nhập @, tin nhắn tới Lan Nguyễn", voiceHint: true };

const CELLS: Cell[] = [
  { title: "Nghe — nền tối, tiếng nhỏ", assistant: "listening", level: 0.15, status: "listening", caption: { who: "you", text: "Hôm nay tôi có lịch gì?" }, bg: "dark" },
  { title: "Nghe — nền sáng, tiếng to", assistant: "listening", level: 0.9, status: "listening", caption: { who: "you", text: "Nhắc tôi gọi cho bác sĩ lúc ba giờ chiều nhé" }, bg: "light" },
  { title: "Nghĩ", assistant: "thinking", level: 0, status: "thinking", caption: { who: "you", text: "Tóm tắt giúp tôi email mới nhất" }, bg: "dark" },
  { title: "Nói — câu dài (vài câu cuối)", assistant: "speaking", level: 0.6, status: "speaking", caption: { who: "ai", text: "Bạn có hai cuộc họp: họp nhóm lúc 9:30 và duyệt thiết kế lúc 14:00. Buổi chiều còn trống từ 15:00 đến hết ngày, bạn muốn tôi đặt lịch gì không?" }, bg: "light" },
  { title: "Lỗi micro", assistant: "idle", level: 0, status: "error", caption: { who: "error", text: "" }, bg: "dark" },
  { title: "Không có giọng: ô nhập gọn", assistant: "idle", level: 0, status: "idle", caption: null, text: true, bg: "dark" },
  { title: "English — speaking, text above the orb", assistant: "speaking", level: 0.5, status: "speaking", caption: { who: "ai", text: "You have two meetings today. The first one starts at 9:30." }, lang: "en", side: "above", bg: "light" },
  { title: "Giảm chuyển động — nói", assistant: "speaking", level: 0.5, status: "speaking", caption: { who: "ai", text: "Mình đang đọc câu trả lời đây." }, reduced: true, bg: "dark" },
  { title: "Nói — hai câu ngắn", assistant: "speaking", level: 0.6, status: "speaking", caption: { who: "ai", text: "Biểu đồ đã xong. Bạn muốn xem ngay không?" }, bg: "dark" },
  { title: "Nói — ảnh người dùng gửi", assistant: "speaking", level: 0.6, status: "speaking", caption: { who: "ai", text: "Buổi chiều gửi báo cáo tuần cho phòng kế hoạch. Cuối ngày nhớ kiểm tra lại hộp thư nhé." }, bg: "dark" },
  { title: "Sát mép phải màn hình", assistant: "speaking", level: 0.6, status: "speaking", caption: { who: "ai", text: "Buổi chiều gửi báo cáo tuần cho phòng kế hoạch. Cuối ngày nhớ kiểm tra lại hộp thư nhé." }, room: { left: 260, right: 52 }, bg: "dark" },
  { title: "Nói — trả lời nhiều đoạn (cuộn trong khung)", assistant: "speaking", level: 0.6, status: "speaking", caption: { who: "ai", text: "Hôm nay bạn có **hai cuộc họp**.\n\n- 09:30 họp nhóm\n- 14:00 duyệt thiết kế\n\nBuổi chiều còn trống từ 15:00 đến hết ngày.\n\nNhớ gửi báo cáo tuần trước 17:00 cho phòng kế hoạch, kèm bảng số liệu quý này." }, bg: "dark" },
  { title: "Xin quyền", assistant: "thinking", level: 0, status: "thinking", caption: null, perm: true, bg: "light" },
  { title: "Đang thao tác máy (chỉ còn viên bấm để dừng)", assistant: "thinking", level: 0, status: "working", control: "working", caption: { who: "ai", text: "không được hiện" }, bg: "dark" },
  { title: "Đang nhường người dùng", assistant: "idle", level: 0, status: "paused", control: "paused", caption: null, bg: "light" },
  { title: "Chờ duyệt: gửi tin (nền tối)", assistant: "thinking", level: 0, status: "working", control: "working", caption: null, ask: SEND, bg: "dark" },
  { title: "Chờ duyệt: lô nhiều bước, phía trên Orb (nền sáng)", assistant: "thinking", level: 0, status: "working", control: "working", caption: null, side: "above", ask: { risk: "high", title: "Làm 6 thao tác liền", reasons: ["high:delete"], steps: ["Nhấp chuột trái tại (412, 233) trên tệp báo cáo cũ", "Nhấn phím shift+delete", "Chờ hộp xác nhận", "Nhấp nút “Có”", "Đóng cửa sổ thư mục"], moreSteps: 1 }, bg: "light" },
  { title: "Waiting for approval — English, low screen (340 px)", assistant: "thinking", level: 0, status: "working", control: "working", caption: null, lang: "en", height: 340, ask: { ...SEND, title: "Press Enter to send the message" }, bg: "dark" },
];

// Ô nhập mở sẵn gọi main xin bàn phím: ở đây không có main.
(window as unknown as { island: unknown }).island = { invoke: async () => null };

function Box({ c }: { c: Cell }) {
  const side = c.side ?? "below";
  const caption = c.caption;
  const oc = { open: true, on: true, canEnd: true, end() {}, interrupt() {}, dismiss() {}, hold() {}, closing: false, mode: c.text ? "text" : "live", control: c.control ?? "idle", status: c.status, caption, captionShown: !!c.caption, toggle() {}, close() {}, release() {}, handleEnd: () => false, submit() {}, tip: "" } as OrbChatCtl;
  return createElement(LangContext.Provider, { value: c.lang ?? "vi" }, createElement("div", { className: `cell${c.reduced ? " rm" : ""}` },
    createElement("div", { className: "t" }, c.title),
    createElement("div", { className: `win stage ${c.reduced ? "rm" : ""} ${c.bg}`, style: c.height ? { height: c.height } : undefined },
      createElement(Orb, { mode: "orb", assistant: c.assistant, level: c.level, attention: c.status === "error" ? 3 : 0, reducedMotion: !!c.reduced, chat: true, shown: true, place: "windowed", side }),
      createElement(OrbBubble, { oc, spot: { side, room: c.room ?? { left: 260, right: 260 } }, ask: c.ask ? { id: c.title, kind: "action", risk: "high", title: "", reasons: [], preview: null, textLength: null, expiresAt: Date.now() + 57_000, ...c.ask } : null, perms: c.perm ? [{ id: 1, tool: "Bash", target: "npm run build" } as never] : [] }))));
}
createRoot(document.getElementById("root")!).render(createElement("div", { className: "grid" }, CELLS.map((c, i) => createElement(Box, { c, key: i }))));
