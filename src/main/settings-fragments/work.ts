import { AGENT_DEFAULTS, AGENT_LEVELS, AGENT_LIMIT_BOUNDS, type AgentModeSettings } from "../../core/agent-mode";
import { CLAUDE_EFFORT_LEVELS } from "../../core/agent-mode-args";
import { defineFragment } from "./types";
import { bool, int, oneOf, record, str } from "./validate";

/**
 * Cài đặt "work" — CHẾ ĐỘ LÀM VIỆC của trợ lý (agent mode; gói H / h-agent). Mặc định TẮT (`enabled:false`); KHÔNG đường mã nào tự bật.
 * Chủ sở hữu: h-agent. Main: fragmentOf(settings, work); renderer: settings.features.work, lưu bằng settings:set { features: { work: { …phần đổi } } }.
 */
const ID = /^[A-Za-z0-9][A-Za-z0-9._:\-/[\]]{0,99}$/;
const dirOf = (v: unknown, d: string): string => {
  const s = str(v, 400, d).trim();
  // Chỉ đường dẫn tuyệt đối, không ký tự điều khiển / dấu nháy.
  return s === "" || (/^([A-Za-z]:[\\/]|\/)/.test(s) && !/[\u0000-\u001f"<>|]/.test(s)) ? s : d;
};

const work = defineFragment<AgentModeSettings>({
  ns: "work",
  defaults: AGENT_DEFAULTS,
  validate: (raw, fb) => {
    const r = record(raw);
    const a = record(r.api);
    const B = AGENT_LIMIT_BOUNDS;
    // Khóa API chỉ chạy khi đã xác nhận chi phí: `enabled` bị ép false nếu chưa `acknowledged`.
    const acknowledged = bool(a.acknowledged, fb.api.acknowledged);
    const model = typeof r.model === "string" && (r.model === "" || ID.test(r.model)) ? r.model : fb.model;
    const apiModel = typeof a.model === "string" && ID.test(a.model) ? a.model : fb.api.model;
    return {
      enabled: bool(r.enabled, fb.enabled),
      level: oneOf(r.level, AGENT_LEVELS, fb.level),
      provider: oneOf(r.provider, ["auto", "claude", "codex"] as const, fb.provider),
      model,
      effort: typeof r.effort === "string" && (r.effort === "" || (CLAUDE_EFFORT_LEVELS as readonly string[]).includes(r.effort)) ? r.effort : fb.effort,
      cwd: dirOf(r.cwd, fb.cwd),
      userConfig: bool(r.userConfig, fb.userConfig),
      userMcp: bool(r.userMcp, fb.userMcp),
      maxMinutes: int(r.maxMinutes, B.maxMinutes.min, B.maxMinutes.max, fb.maxMinutes),
      maxSteps: int(r.maxSteps, B.maxSteps.min, B.maxSteps.max, fb.maxSteps),
      maxScreenshots: int(r.maxScreenshots, B.maxScreenshots.min, B.maxScreenshots.max, fb.maxScreenshots),
      approvalSec: int(r.approvalSec, B.approvalSec.min, B.approvalSec.max, fb.approvalSec),
      api: {
        acknowledged,
        enabled: acknowledged && bool(a.enabled, fb.api.enabled),
        model: apiModel,
        maxTokens: int(a.maxTokens, 20_000, 4_000_000, fb.api.maxTokens),
        maxCostUsd: Math.min(50, Math.max(0.1, typeof a.maxCostUsd === "number" && Number.isFinite(a.maxCostUsd) ? a.maxCostUsd : fb.api.maxCostUsd)),
      },
    };
  },
  dataNotice: {
    vi: "Chế độ làm việc (mặc định TẮT): khi bạn giao việc, Agent Island chạy `claude`/`codex` đã đăng nhập trên máy bạn với quyền làm việc thật trong thư mục bạn chọn (đọc/sửa tệp, chạy lệnh theo mức quyền), nội dung việc và kết quả công cụ đi tới Anthropic/OpenAI qua CLI đó. Điều khiển máy gửi ảnh chụp màn hình. Không lưu nhật ký xuống đĩa.",
    en: "Work mode (OFF by default): when you give it a task, Agent Island runs the `claude`/`codex` you are signed in to, with real working access in the folder you pick (read/edit files, run commands per the permission level); the task and tool results go to Anthropic/OpenAI through that CLI. Computer control sends screenshots. No session log is written to disk.",
  },
});
export default work;
