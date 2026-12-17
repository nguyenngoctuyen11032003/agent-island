import { detectByCommands, type AgentAdapter } from "./agent-adapter";

/**
 * Adapter OpenCode (mức "process"). Nguồn: https://opencode.ai/docs/plugins/ , https://opencode.ai/docs/build/plugins ,
 * https://opencode.ai/docs/build/plugins/server (đọc 2026-12-17).
 * Tài liệu chỉ có plugin chạy TRONG tiến trình OpenCode (JS/TS: `Plugin.define`, `ctx.<domain>.hook`, `ctx.event.subscribe`);
 * KHÔNG có hook dạng lệnh nhận JSON qua stdin, và tài liệu chưa liệt kê tên sự kiện/schema payload (chỉ liên kết sang
 * `V2EventEncoded`). Hai thế hệ API (V1 `"tool.execute.before"`, V2 `ctx.session.hook`) cùng tồn tại. Vì vậy không dựng hook;
 * chỉ theo dõi tiến trình. Nếu sau này tài liệu nêu rõ schema sự kiện, có thể thêm plugin riêng ở đây.
 */
export const opencodeAdapter: AgentAdapter = {
  id: "opencode",
  name: "OpenCode",
  docsUrl: "https://opencode.ai/docs/plugins/",
  caps: { level: "process", permissions: false, usage: false, install: false, limitation: "adapters.limit_process" },
  detectCommands: [{ cmd: "opencode", args: ["--version"] }],
  processNames: ["opencode.exe"],
  normalize: () => null,
  detect(io) { return detectByCommands(opencodeAdapter, io); },
};
