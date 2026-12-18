// Harness ảnh chuẩn của bóng trò chuyện với AI: gắn Orb + OrbBubble THẬT (CSS thật, token thật) cho từng trạng thái, mỗi ô là một "cửa sổ orb" 352×104.
// Dùng bởi scripts/visual/orb-chat-sheet.mjs. Không dữ liệu người dùng, không IPC (oc là đối tượng giả).
import { createRoot } from "react-dom/client";
import { createElement } from "react";
import { Orb } from "../../../src/renderer/orb/Orb";
import { OrbBubble } from "../../../src/renderer/orb/OrbBubble";
import type { OrbChatCtl } from "../../../src/renderer/orb/useOrbChat";
import { LangContext, type Lang } from "../../../src/renderer/i18n";
import { tailText, type Caption } from "../../../src/core/orb-chat";

interface Cell { title: string; assistant: "idle" | "listening" | "speaking" | "thinking"; level: number; status: OrbChatCtl["status"]; caption: Caption | null; text?: boolean; lang?: Lang; reduced?: boolean; side?: "left" | "right"; bg: "dark" | "light" }

const CELLS: Cell[] = [
  { title: "Nghe — nền tối, tiếng nhỏ", assistant: "listening", level: 0.15, status: "listening", caption: { who: "you", text: "Hôm nay tôi có lịch gì?" }, bg: "dark" },
  { title: "Nghe — nền sáng, tiếng to", assistant: "listening", level: 0.9, status: "listening", caption: { who: "you", text: "Nhắc tôi gọi cho bác sĩ lúc ba giờ chiều nhé" }, bg: "light" },
  { title: "Nghĩ", assistant: "thinking", level: 0, status: "thinking", caption: { who: "you", text: "Tóm tắt giúp tôi email mới nhất" }, bg: "dark" },
  { title: "Nói — câu dài (vài câu cuối)", assistant: "speaking", level: 0.6, status: "speaking", caption: { who: "ai", text: "Bạn có hai cuộc họp: họp nhóm lúc 9:30 và duyệt thiết kế lúc 14:00. Buổi chiều còn trống từ 15:00 đến hết ngày, bạn muốn tôi đặt lịch gì không?" }, bg: "light" },
  { title: "Lỗi micro", assistant: "idle", level: 0, status: "error", caption: { who: "error", text: "" }, bg: "dark" },
  { title: "Không có giọng: ô nhập gọn", assistant: "idle", level: 0, status: "idle", caption: null, text: true, bg: "dark" },
  { title: "English — speaking, bubble on the left", assistant: "speaking", level: 0.5, status: "speaking", caption: { who: "ai", text: "You have two meetings today. The first one starts at 9:30." }, lang: "en", side: "left", bg: "light" },
  { title: "Giảm chuyển động — nói", assistant: "speaking", level: 0.5, status: "speaking", caption: { who: "ai", text: "Mình đang đọc câu trả lời đây." }, reduced: true, bg: "dark" },
];

function Box({ c }: { c: Cell }) {
  const side = c.side ?? "right";
  const caption = c.caption && c.caption.who !== "error" ? { ...c.caption, text: tailText(c.caption.text, 96) } : c.caption; // đúng như pickCaption
  const oc = { open: true, closing: false, mode: c.text ? "text" : "live", status: c.status, caption, captionShown: !!c.caption, toggle() {}, close() {}, release() {}, handleEnd: () => false, submit() {}, tip: "" } as OrbChatCtl;
  return createElement(LangContext.Provider, { value: c.lang ?? "vi" }, createElement("div", { className: `cell${c.reduced ? " rm" : ""}` },
    createElement("div", { className: "t" }, c.title),
    createElement("div", { className: `win stage ${c.reduced ? "rm" : ""} ${c.bg}` },
      createElement(Orb, { mode: "orb", assistant: c.assistant, level: c.level, attention: c.status === "error" ? 3 : 0, reducedMotion: !!c.reduced, chat: true, shown: true, place: "windowed", side }),
      createElement(OrbBubble, { oc, side }))));
}
createRoot(document.getElementById("root")!).render(createElement("div", { className: "grid" }, CELLS.map((c, i) => createElement(Box, { c, key: i }))));
