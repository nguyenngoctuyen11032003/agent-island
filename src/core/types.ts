export type AgentSource = "cli" | "vscode" | "desktop" | "codex" | "unknown";
export type AgentState = "idle" | "running" | "waiting" | "done" | "stale" | "ended";

export type EventType =
  | "session_start"
  | "prompt"
  | "tool_start"
  | "tool_end"
  | "notification"
  | "turn_stop"
  | "interrupt"
  | "subagent_start"
  | "subagent_stop"
  | "session_end";

/** Sự kiện chuẩn hóa từ mọi adapter. */
export interface AgentEvent {
  sessionId: string;
  type: EventType;
  /** epoch ms */
  ts: number;
  cwd?: string;
  source: AgentSource;
  /** PID tiến trình Claude, dùng để kiểm tra còn sống. */
  pid?: number;
  transcriptPath?: string;
  toolName?: string;
  toolUseId?: string;
  /** Đã rút gọn (<= 80 ký tự) và đã che dữ liệu nhạy cảm. */
  toolSummary?: string;
  /** Thứ bước này mở được (đường dẫn file, URL, truy vấn): chỉ giữ trong bộ nhớ/phiên, đã che bí mật. */
  toolLink?: string;
  /** Prompt rút gọn, hoặc nội dung thông báo. */
  message?: string;
  notificationType?: string;
  ok?: boolean;
  durationMs?: number;
  /** Có khi sự kiện đến từ một subagent. */
  agentId?: string;
  agentType?: string;
  /** Tên phiên do Claude đặt (nếu có). */
  title?: string;
  /** Thông tin môi trường để gắn nhãn nguồn / focus cửa sổ. */
  host?: HostInfo;
  /** Agent gửi sự kiện (M6); thiếu = "claude". */
  agent?: import("./agent-types").AgentId;
  /** Nhãn môi trường từ xa đã xác thực (WSL: Ubuntu, ssh: máy-chủ); chỉ island gắn sau khi kiểm token môi trường. */
  envLabel?: string;
}

export interface HostInfo {
  entrypoint?: string;
  termProgram?: string;
  wtSession?: boolean;
  vscode?: boolean;
}

export interface TimelineItem {
  id: string;
  kind: "prompt" | "tool" | "notification" | "stop" | "subagent" | "interrupt";
  ts: number;
  endTs?: number;
  label: string;
  toolName?: string;
  toolUseId?: string;
  /** Mở được: file (hiện trong thư mục) hoặc URL. */
  link?: string;
  ok?: boolean;
  /** 0 = phiên chính, 1 = trong subagent. */
  depth: number;
  open?: boolean;
}

export interface Subagent {
  id: string;
  type?: string;
  startedAt: number;
  endedAt?: number;
}

export interface SessionStats {
  toolCalls: number;
  /** Số file KHÁC NHAU đã sửa (không phải số lần sửa). */
  filesEdited: number;
  /** Danh sách file đã sửa (giới hạn), để đếm không trùng. */
  editedFiles?: string[];
  tokens?: number;
}

export interface Session {
  id: string;
  projectName: string;
  cwd: string;
  source: AgentSource;
  state: AgentState;
  pid?: number;
  transcriptPath?: string;
  currentAction?: string;
  taskTitle?: string;
  title?: string;
  waitingMessage?: string;
  startedAt: number;
  lastEventAt: number;
  turnStartedAt?: number;
  endedAt?: number;
  doneAt?: number;
  timeline: TimelineItem[];
  subagents: Subagent[];
  stats: SessionStats;
  host?: HostInfo;
  /** Chuỗi khóa (ts|type|tool) đã xử lý gần đây, để loại sự kiện trùng. */
  seen: string[];
  /** true nếu người dùng ẩn dòng này. */
  hidden?: boolean;
  /** Agent của phiên (M6); thiếu = suy từ `source`. */
  agent?: import("./agent-types").AgentId;
  /** Nhãn môi trường từ xa (M6). */
  envLabel?: string;
}

export const MAX_TIMELINE = 200;
export const MAX_SEEN = 64;
export const HISTORY_MS = 24 * 60 * 60 * 1000;

/** Phiên gửi sang renderer (bỏ trường nội bộ `seen`). */
export type SessionView = Omit<Session, "seen"> & { displayName: string; /** % đầy của cửa sổ context (từ status line). */ context?: number };

export interface PermissionView {
  id: number;
  sessionId: string;
  tool: string;
  target: string;
  detail: string;
  danger: boolean;
  /** Lệnh quá dài đã bị cắt khi hiển thị: chỉ được duyệt ở terminal. */
  truncated?: boolean;
  createdAt: number;
  /** Diff cho Edit/Write/MultiEdit (đã che bí mật, tối đa 40 dòng). */
  diff?: import("./permission-info").DiffLine[];
  added?: number;
  removed?: number;
  /** AskUserQuestion: trả lời bằng cách chọn lựa chọn. */
  questions?: import("./permission-info").Question[];
  /** Claude Code đề xuất quy tắc "đừng hỏi lại": hiện nút Luôn cho phép. */
  always?: boolean;
  /** Tool đang xin: để biết là kế hoạch (ExitPlanMode) hay câu hỏi. */
  link?: string;
  /** Phân loại nguy hiểm chi tiết (M6): nhóm để giao diện giải thích lý do. `danger` luôn bằng `dangerInfo.dangerous` khi có. */
  dangerInfo?: import("./agent-types").DangerReport;
  /** Agent và nhãn môi trường của yêu cầu (M6). */
  agent?: import("./agent-types").AgentId;
  envLabel?: string;
  /** Mốc hook hết giờ (ms UTC); sau mốc này island không còn giữ yêu cầu (M6). */
  expiresAt?: number;
}

/** Một mục trên kệ (tham chiếu tệp, không sao chép). */
export interface ShelfItem { id: string; name: string; path: string; size: number; dir: boolean; addedAt: number; missing?: boolean }

export interface IslandLayout { marginTop: number; floating: boolean; notchWidth: number }

export interface ModuleInfo { status: "off" | "running" | "error"; error?: string; busyMsPerMin: number; permissions: string[] }

export interface Snapshot {
  sessions: SessionView[];
  permissions: PermissionView[];
  settings: {
    sound: boolean; collapseSec: number; dnd: boolean; dndUntil: number; approveFromIsland: boolean;
    language: "vi" | "en"; accent: string; modules: Record<string, boolean>; privacy: boolean; assistantHotkey: string;
    hasApiKey: boolean; notesDir: string; focusMinutes: number; breakMinutes: number;
    /** Cài đặt theo tính năng (src/main/settings-fragments/<ns>.ts). */
    features: Record<string, Record<string, unknown>>;
    onboarded: boolean; theme: string; assistantProvider: "cli" | "api"; voiceLang: "vi" | "en"; voiceHotkey: string; speak: boolean; ttsReady?: boolean; assistantWeb: boolean; bargeIn?: boolean;
    glass: boolean; glassBlur: number; glassTint: number; glassShine: number; artTint: boolean;
    openOnHover: boolean; passThrough: boolean; motion: "system" | "reduced" | "full"; tabOrder: string[]; hiddenTabs: string[];
  };
  layout: IslandLayout;
  desktop: { running: boolean | null };
  /** Kết quả của trọng tài (đã tính trong main). */
  arb: import("./activity").ArbiterResult;
  /** Hồ sơ ngữ cảnh hiện tại (M4); thiếu khi module tắt. */
  profile?: import("./profile-types").ProfileSnapshot;
  moduleInfo: Record<string, ModuleInfo>;
  /** Giới hạn dùng của gói (5 giờ/tuần), từ status line. */
  usage: import("./usage").UsageInfo[];
  /** Kệ tạm (Shelf). */
  shelf: ShelfItem[];
  /** Dữ liệu riêng của từng module cho tab bung. */
  data: Record<string, unknown>;
  now: number;
}
