import { detectByCommands, type AgentAdapter } from "./agent-adapter";

/**
 * Adapter Aider (mức "process"). Nguồn: https://aider.chat/docs/config/options.html và /docs/usage/notifications.html (đọc 2026-12-17).
 * Tài liệu KHÔNG có hook/sự kiện. Chỉ có `--notifications` / `--notifications-command` (chạy một lệnh khi LLM trả lời xong và chờ bạn),
 * và tài liệu nêu rõ lệnh KHÔNG nhận dữ liệu nào (không phiên, không thư mục, không nội dung) nên không đủ để dựng phiên đúng.
 * Vì vậy chỉ theo dõi tiến trình; không sửa .aider.conf.yml của bạn.
 */
export const aiderAdapter: AgentAdapter = {
  id: "aider",
  name: "Aider",
  docsUrl: "https://aider.chat/docs/usage/notifications.html",
  caps: { level: "process", permissions: false, usage: false, install: false, limitation: "adapters.limit_process" },
  detectCommands: [{ cmd: "aider", args: ["--version"] }],
  processNames: ["aider.exe"],
  normalize: () => null,
  detect(io) { return detectByCommands(aiderAdapter, io); },
};
