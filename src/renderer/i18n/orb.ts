// Namespace i18n "orb" (ux-smart-ui). Dùng qua src/renderer/orb/labels.ts (tự chứa, không cần đăng ký trong i18n.ts);
// người tích hợp có thể đăng ký vào NAMESPACES để dùng t("orb.<khóa>"). Khóa không chứa dấu chấm.
import { defineNs } from "./define";

export default defineNs({
  vi: {
    name: "Agent Island",
    open: "Mở Agent Island",
    hint: "Bấm để mở, kéo để đổi chỗ",
    idle: "Đang nghỉ",
    listening: "Đang nghe",
    speaking: "Đang nói",
    thinking: "Đang nghĩ",
    attention1: "Có thông báo",
    attention2: "Có thông báo quan trọng",
    attention3: "Cần bạn chú ý",
    attention4: "Cần xử lý ngay",
    capture: "Đang ẩn khỏi ảnh chụp màn hình",
  },
  en: {
    name: "Agent Island",
    open: "Open Agent Island",
    hint: "Click to open, drag to move",
    idle: "Resting",
    listening: "Listening",
    speaking: "Speaking",
    thinking: "Thinking",
    attention1: "New notification",
    attention2: "Important notification",
    attention3: "Needs your attention",
    attention4: "Needs action now",
    capture: "Hidden from screen capture",
  },
});
