// Namespace i18n "orbchat" (bóng trò chuyện với AI, phím tắt toàn cục). Dùng qua src/renderer/orb/useOrbChat.ts (tự chứa như "orb").
import { defineNs } from "./define";

export default defineNs({
  vi: {
    name: "Trò chuyện với AI (bóng)",
    hint: "Bấm để mở khung chat đầy đủ, kéo để đổi chỗ",
    listening: "Đang nghe…",
    thinking: "Đang nghĩ…",
    speaking: "Đang nói…",
    idle: "Sẵn sàng",
    error: "Có lỗi",
    micFailed: "Không mở được micro. Bấm bóng để mở khung chat.",
    ended: "Đã kết thúc trò chuyện.",
    placeholder: "Hỏi AI điều gì đó…",
    send: "Gửi",
    textNote: "Chưa có giọng nói: gõ câu hỏi, Enter để gửi, Esc để đóng.",
    tipKey: "Bóng trò chuyện",
    you: "Bạn",
    ai: "AI",
  },
  en: {
    name: "Chat with AI (orb)",
    hint: "Click to open the full chat, drag to move",
    listening: "Listening…",
    thinking: "Thinking…",
    speaking: "Speaking…",
    idle: "Ready",
    error: "Something went wrong",
    micFailed: "Could not open the microphone. Click the orb to open the chat.",
    ended: "Conversation ended.",
    placeholder: "Ask the AI something…",
    send: "Send",
    textNote: "No voice available: type your question, Enter to send, Esc to close.",
    tipKey: "Chat orb",
    you: "You",
    ai: "AI",
  },
});
