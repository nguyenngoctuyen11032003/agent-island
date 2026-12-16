import { defineFragment } from "./types";
import { bool, int, record } from "./validate";

/**
 * Cài đặt "codex" — thuộc Agent C. Đọc ở main: fragmentOf(settings, codex); renderer: settings.features.codex.
 * - readUsage: đọc giới hạn dùng (chỉ con số) từ ~/.codex/sessions.
 * - quietMin: phiên Codex im lặng quá số phút này thì coi là đã kết thúc (trừ khi đang chờ duyệt).
 * - permissions: khi bấm Cài, thêm hook PermissionRequest (duyệt quyền từ island; vẫn cần bật "Duyệt từ island").
 */
export interface CodexSettings { readUsage: boolean; quietMin: number; permissions: boolean }

const codex = defineFragment<CodexSettings>({
  ns: "codex",
  defaults: { readUsage: true, quietMin: 30, permissions: true },
  validate: (raw, fb) => {
    const r = record(raw);
    return { readUsage: bool(r.readUsage, fb.readUsage), quietMin: int(r.quietMin, 5, 24 * 60, fb.quietMin), permissions: bool(r.permissions, fb.permissions) };
  },
  dataNotice: {
    vi: "Codex: đọc các con số giới hạn dùng trong ~/.codex/sessions (không đọc hội thoại); ghi hook vào ~/.codex/hooks.json khi bạn bấm Cài (có sao lưu). Không gọi mạng.",
    en: "Codex: reads only usage-limit numbers from ~/.codex/sessions (never the conversation); writes hooks to ~/.codex/hooks.json when you click Install (with a backup). No network calls.",
  },
});
export default codex;
