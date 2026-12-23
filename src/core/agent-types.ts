/**
 * Hợp đồng M6 (nâng cấp theo dõi AI agent; Prompt mục 10). CHỈ KIỂU và hằng số.
 * File CHUNG do người tích hợp giữ: agent cần đổi hợp đồng thì ghi vào "YÊU CẦU CHO NGƯỜI TÍCH HỢP" trong NOTES của vùng mình.
 * Thời gian là mili-giây UTC. Mọi chuỗi hiển thị cho người dùng đi qua i18n (ở đây chỉ có KHÓA/ID).
 */

// ---------------------------------------------------------------- Agent và adapter (10.3)

/** Mọi agent mà island có thể theo dõi. "claude" và "codex" có sẵn; các id còn lại chỉ bật khi tài liệu chính thức có cơ chế hook/sự kiện. */
export type AgentId = "claude" | "codex" | "gemini" | "cursor" | "copilot" | "opencode" | "aider";
export const AGENT_IDS: readonly AgentId[] = ["claude", "codex", "gemini", "cursor", "copilot", "opencode", "aider"];
export const isAgentId = (v: unknown): v is AgentId => typeof v === "string" && (AGENT_IDS as readonly string[]).includes(v);

/**
 * Mức hỗ trợ của một agent. "hooks" = có hook chính thức (theo dõi đầy đủ); "process" = chỉ theo dõi tiến trình + thông báo hoàn tất
 * (KHÔNG đọc màn hình, KHÔNG bắt phím); "none" = chưa hỗ trợ.
 */
export type AdapterLevel = "hooks" | "process" | "none";

export interface AdapterCaps {
  level: AdapterLevel;
  /** Island trả lời được yêu cầu quyền của agent này (duyệt từ island). */
  permissions: boolean;
  /** Có đọc được mức dùng / ngữ cảnh. */
  usage: boolean;
  /** Có cài hook tự động từ Cài đặt (ghi file cấu hình của công cụ, luôn có bản sao lưu). */
  install: boolean;
  /** Khóa i18n giải thích hạn chế (hiện cạnh agent trong Cài đặt); thiếu = không có hạn chế đáng kể. */
  limitation?: string;
}

/** Trạng thái hiển thị trong Cài đặt cho từng adapter. */
export interface AdapterStatus {
  id: AgentId;
  /** Tên hiển thị (không dịch): "Claude Code", "Codex", "Gemini CLI"… */
  name: string;
  caps: AdapterCaps;
  /** Tìm thấy công cụ trên máy (null = chưa kiểm). */
  found: boolean | null;
  /** Phiên bản công cụ nếu đọc được (đã cắt, không chứa đường dẫn người dùng). */
  version?: string | null;
  /** Hook đã cài vào cấu hình của công cụ. */
  hooksInstalled: boolean;
  /** URL tài liệu chính thức làm căn cứ (để người dùng kiểm). */
  docsUrl?: string;
  /** Lỗi gần nhất (đã che đường dẫn nhạy cảm). */
  error?: string;
}

export const ADAPTERS_CHANNELS = ["status", "install", "uninstall", "refresh"] as const;

// ---------------------------------------------------------------- Phân loại nguy hiểm (10.2)

/** Nhóm nguy hiểm. Lệnh thuộc BẤT KỲ nhóm nào đều luôn cần xác nhận từng lần và không bao giờ tạo quy tắc "luôn cho phép". */
export type DangerCategory =
  | "mass-delete"         // rm -rf, Remove-Item -Recurse, rd /s, format, dd…
  | "force-push"          // git push --force, reset --hard, clean -fd, branch -D…
  | "pipe-to-shell"       // curl | sh, iex (iwr…), eval "$(curl …)", base64 -d | sh
  | "permission-change"   // chmod 777, chown, icacls /grant, takeown, runas, Set-ExecutionPolicy…
  | "write-outside"       // ghi/xóa ngoài thư mục dự án (cwd), ghi vào thư mục hệ thống, ~/.ssh, profile shell…
  | "read-secret"         // đọc .env, id_rsa, .aws/credentials, token store, ổ khóa trình duyệt…
  | "network-out"         // lệnh gửi dữ liệu ra ngoài (curl -d/-T, scp, nc, Invoke-WebRequest -Method Post…)
  | "system-config"       // bcdedit, vssadmin delete, reg delete, sc/schtasks tạo dịch vụ, Defender…
  | "obfuscated"          // lệnh mã hóa/ghép chuỗi để che ý định
  | "too-long";           // quá dài để phân tích đáng tin → coi là nguy hiểm

export const DANGER_CATEGORIES: readonly DangerCategory[] = [
  "mass-delete", "force-push", "pipe-to-shell", "permission-change", "write-outside", "read-secret", "network-out", "system-config", "obfuscated", "too-long",
];

/** Kết quả phân loại. `dangerous` luôn khớp `isDangerous()` cũ hoặc chặt hơn (không bao giờ lỏng hơn). */
export interface DangerReport {
  dangerous: boolean;
  categories: DangerCategory[];
}

// ---------------------------------------------------------------- Quy tắc "Luôn cho phép" (10.2)

/** Phạm vi: càng hẹp càng an toàn. Mặc định đề nghị là "command" (đúng lệnh này trong dự án này). */
export type RuleScopeKind =
  | "command"      // đúng lệnh (hoặc tiền tố lệnh + tham số bất kỳ) trong thư mục dự án của phiên
  | "tool-project" // mọi lệnh của công cụ này trong thư mục dự án của phiên
  | "tool-dir";    // mọi lệnh của công cụ này trong một thư mục chỉ định (cwd bắt đầu bằng đường dẫn đó)

/** Hạn dùng. "forever" = vĩnh viễn nhưng nhắc xem lại sau `FOREVER_REMIND_DAYS` ngày. */
export type RuleExpiry = "session" | "1h" | "1d" | "forever";
export const RULE_EXPIRIES: readonly RuleExpiry[] = ["session", "1h", "1d", "forever"];
export const FOREVER_REMIND_DAYS = 30;
/** Số quy tắc tối đa lưu; vượt thì từ chối tạo mới (người dùng phải thu hồi bớt). */
export const MAX_PERM_RULES = 200;

export interface PermRuleScope {
  kind: RuleScopeKind;
  /** Tên công cụ (Bash, PowerShell, Edit, Write, WebFetch, …). Khớp chính xác. */
  tool: string;
  /** Chỉ khi kind = "command": văn bản lệnh đã chuẩn hóa (cắt khoảng trắng thừa). */
  command?: string;
  /** "exact" = đúng cả lệnh; "prefix" = lệnh bắt đầu bằng văn bản này, theo ranh giới từ (ví dụ "npm test"). */
  match?: "exact" | "prefix";
  /** Thư mục dự án (kind "command" | "tool-project") hoặc thư mục chỉ định (kind "tool-dir"). Đường dẫn tuyệt đối, so sánh không phân biệt hoa thường trên Windows. */
  dir: string;
}

export interface PermRule {
  id: string;
  createdAt: number;
  scope: PermRuleScope;
  expiry: RuleExpiry;
  /** Mốc hết hạn (1h/1d); vắng với "session" và "forever". */
  expiresAt?: number;
  /** Chỉ với expiry = "session": phiên sinh ra quy tắc; hết hiệu lực khi phiên kết thúc. */
  sessionId?: string;
  /** Agent áp dụng; "any" hiếm khi dùng. */
  agent: AgentId | "any";
  /** Mốc nhắc xem lại (forever). */
  remindAt?: number;
  /** Số lần đã tự duyệt, lần gần nhất. */
  uses: number;
  lastUsedAt?: number;
  /** Ai tạo. */
  by: "island" | "phone";
}

/** Người dùng bấm "Luôn cho phép" ở thẻ: chọn phạm vi + hạn. */
export interface AlwaysChoice { scope: RuleScopeKind; expiry: RuleExpiry }

/** Danh sách lệnh an toàn tự duyệt (mặc định TẮT). Khớp theo từ đầu của từng đoạn lệnh; lệnh có chuyển hướng/ghép nguy hiểm không bao giờ khớp. */
export interface SafeListSettings { enabled: boolean; commands: string[] }
export const DEFAULT_SAFE_COMMANDS: readonly string[] = [
  "git status", "git diff", "git log", "git branch", "git show", "ls", "dir", "pwd", "cd", "cat", "type", "head", "tail", "wc", "echo", "which", "where", "whoami",
];

// ---------------------------------------------------------------- Nhật ký quyết định (10.2)

export type DecisionResult = "allow" | "deny" | "terminal" | "closed" | "auto-rule" | "auto-safe" | "expired" | "released";
/** Ai quyết: island, điện thoại, terminal (hook đóng vì đã trả lời ở terminal), quy tắc/danh sách an toàn, hệ thống (hết giờ, tắt app). */
export type DecisionBy = "island" | "phone" | "terminal" | "rule" | "safe-list" | "system";

export interface DecisionLogEntry {
  id: string;
  ts: number;
  agent: AgentId;
  sessionId: string;
  project: string;
  tool: string;
  /** Lệnh/mục tiêu đã che bí mật và cắt (≤ 400 ký tự). */
  command: string;
  danger: DangerCategory[];
  result: DecisionResult;
  by: DecisionBy;
  ruleId?: string;
  /** Nhãn môi trường (WSL: Ubuntu, ssh: host…) nếu có. */
  env?: string;
}
export const DEFAULT_LOG_KEEP_DAYS = 30;

// ---------------------------------------------------------------- IPC mới

/** `perm:*` — tiền tố IPC `perm:`; window.island.perm.invoke("rules"). Hàng đợi/duyệt hàng loạt dùng `decideBatch`. */
export const PERM_CHANNELS = [
  "rules",        // () → PermRule[]
  "ruleRevoke",   // (id) → boolean
  "ruleExpiry",   // (id, RuleExpiry) → boolean  (gia hạn/rút ngắn; không đổi phạm vi)
  "ruleRemind",   // (id) → boolean  (xác nhận đã xem lại quy tắc vĩnh viễn; đẩy nhắc sang kỳ sau)
  "log",          // ({ limit?, before?, result?, agent? }) → DecisionLogEntry[]
  "logExport",    // () → { ok, path?, count }  (ghi JSON vào thư mục người dùng chọn/Downloads)
  "logClear",     // () → number
  "safeList",     // () → SafeListSettings (+ commands mặc định)
  "decideBatch",  // (ids: number[], "allow"|"deny", confirm: true) → { done: number[]; skipped: number[] }
] as const;

/** `adapters:*` — thêm/gỡ hook của từng agent. */
// (ADAPTERS_CHANNELS ở trên)

/**
 * `agentx:ack` — người dùng NHẤP vào một thông báo trên island/roster = đã đọc (hộp thư đánh dấu đã đọc, huy hiệu giảm, popup đóng).
 * Thẻ quyền/câu hỏi chưa quyết định chỉ được đánh dấu "đã xem" (vẫn chờ).
 */
export type AckPayload =
  | { kind: "agent"; sessionId: string; ackKey?: string }
  | { kind: "activity"; moduleId: string; key: string; createdAt: number; id?: string };

/** `remote:*` — môi trường WSL2/SSH/container gửi sự kiện về island. */
export const REMOTE_CHANNELS = ["list", "create", "revoke", "script", "status"] as const;

/** `agentx:*` — trải nghiệm phiên. */
export const AGENTX_CHANNELS = ["insights", "pin", "rename", "hideOld", "dismissInsight", "setView", "detail", "ack", "snooze", "launchTargets", "launchFolder"] as const;

/** Giao việc từ island: thư mục và phiên chọn được (main dựng, renderer chỉ gửi lại giá trị trong danh sách). */
export interface LaunchFolder { path: string; name: string; /** Lần cuối mỗi agent chạy ở đây (ms). */ last: { claude?: number; codex?: number }; /** Chọn bằng hộp thoại hệ thống. */ picked?: true }
export interface LaunchSession { id: string; agent: "claude" | "codex"; folder: string; name: string; at: number; /** Phiên có thể còn mở: tiếp tục bằng bản nhánh để không ghi đè lên nhau. */ fork: boolean }
export interface LaunchTargets { folders: LaunchFolder[]; sessions: LaunchSession[]; home: string }
/** Lựa chọn kèm `agent:launch`; thiếu = mặc định. */
export interface LaunchOptions { folder?: string; sessionId?: string; model?: string }

// ---------------------------------------------------------------- Môi trường từ xa (10.4)

export type RemoteKind = "wsl" | "ssh" | "container";
/** Mật khẩu/token KHÔNG nằm ở đây: chỉ băm SHA-256 lưu ở DATA_DIR/remote-envs.json; token gốc hiện đúng một lần khi tạo. */
export interface RemoteEnv {
  id: string;
  kind: RemoteKind;
  /** Nhãn hiện trên thẻ phiên: "WSL: Ubuntu", "ssh: máy-chủ". */
  label: string;
  createdAt: number;
  lastSeenAt?: number;
  revoked?: boolean;
}
export const MAX_REMOTE_ENVS = 20;
/** Header mang token riêng của môi trường (token chính của máy vẫn dùng `x-agent-island-token`). */
export const ENV_TOKEN_HEADER = "x-agent-island-env-token";

// ---------------------------------------------------------------- Trải nghiệm phiên (10.5)

export type InsightKind = "context-high" | "usage-high" | "usage-fast" | "repeat-fail" | "long-run";
export interface SessionInsight {
  id: string;
  kind: InsightKind;
  sessionId: string;
  ts: number;
  /** Số liệu để giao diện nói rõ (đúng điều có thật): % ngữ cảnh, số lần lặp, phút… */
  value?: number;
  /** Tên công cụ/lệnh liên quan (đã che). */
  detail?: string;
  /** Nguồn dữ liệu và độ trễ, hiện cạnh cảnh báo (khóa i18n): "statusline" | "transcript" | "hook". */
  source?: "statusline" | "transcript" | "hook";
}

/** Tóm tắt khi xong một lượt. Chỉ điều CÓ THẬT; trường thiếu = không hiện. */
export interface TurnSummary {
  sessionId: string;
  at: number;
  outcome: "success" | "error" | "needs-you" | "unknown";
  filesChanged?: number;
  durationMs?: number;
  toolCalls?: number;
  /** Dòng kết quả thật (từ hook), đã che và cắt. */
  line?: string;
}

// ---------------------------------------------------------------- Cài đặt (settings.features.agents)

export interface AgentsSettings {
  rules: {
    /** Hạn mặc định đề nghị khi bấm "Luôn cho phép". */
    defaultExpiry: RuleExpiry;
    defaultScope: RuleScopeKind;
  };
  safeList: SafeListSettings;
  decisionLog: { enabled: boolean; keepDays: number };
  insight: {
    completionSummary: boolean;
    /** Ngưỡng cảnh báo cửa sổ ngữ cảnh (%), 50–99. */
    contextWarnPct: number;
    usageWarn: boolean;
    anomaly: { enabled: boolean; repeatFail: number; longRunMin: number };
  };
  sessions: {
    pinned: string[];
    /** Tên do người dùng đặt: sessionId → tên (≤ 60 ký tự). */
    aliases: Record<string, string>;
    groupByProject: boolean;
    /** Ẩn phiên đã kết thúc quá số giờ này khỏi danh sách (0 = không ẩn). */
    hideOlderHours: number;
    onlyNeedsMe: boolean;
    /** Cách xếp bảng Agent: theo trạng thái (mặc định) / nhóm theo dự án / phiên gần nhất trước. */
    sortMode: "status" | "project" | "recent";
    /** Phím tắt toàn cục "nhảy tới phiên Cần bạn kế tiếp" (rỗng = tắt). */
    nextNeedsHotkey: string;
  };
  remote: { enabled: boolean; wslMode: "auto" | "mirrored" | "nat" };
  adapters: Record<AgentId, boolean>;
  /**
   * Thông báo của agent. Mặc định island CHỈ báo điều thật sự cần bạn: agent đang chặn chờ (quyền/câu hỏi/kế hoạch) hoặc đã dừng mà đang hỏi/đề nghị bước tiếp.
   * `onDone` = báo cả khi agent chạy xong mà không cần bạn (popup + âm thanh + mục hộp thư). Mặc định TẮT.
   */
  notify: { onDone: boolean };
}

export const DEFAULT_AGENTS_SETTINGS: AgentsSettings = {
  rules: { defaultExpiry: "1h", defaultScope: "command" },
  safeList: { enabled: false, commands: [] },
  decisionLog: { enabled: true, keepDays: DEFAULT_LOG_KEEP_DAYS },
  insight: { completionSummary: true, contextWarnPct: 80, usageWarn: true, anomaly: { enabled: true, repeatFail: 3, longRunMin: 20 } },
  sessions: { pinned: [], aliases: {}, groupByProject: true, hideOlderHours: 0, onlyNeedsMe: false, sortMode: "status", nextNeedsHotkey: "CommandOrControl+Alt+Shift+J" },
  remote: { enabled: false, wslMode: "auto" },
  adapters: { claude: true, codex: true, gemini: false, cursor: false, copilot: false, opencode: false, aider: false },
  notify: { onDone: false },
};

// ---------------------------------------------------------------- Chuyển tiếp qua phong bì hook

/** Nhãn môi trường gắn vào phong bì (hook từ xa); island kiểm token rồi gắn `envLabel` vào AgentEvent. */
export interface EnvelopeRemote { envId?: string }
