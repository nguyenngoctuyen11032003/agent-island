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
  /** Hook Stop của Claude Code kèm danh sách việc nền còn chạy (đã quan sát: `background_tasks`). Có mảng (kể cả rỗng) = nguồn sự thật để đối chiếu subagent. */
  backgroundTasks?: BackgroundTask[];
  /** Id việc nền vừa được báo là đã kết thúc (prompt `<task-notification>` có status kết thúc, hoặc TaskStop chạy được). */
  finishedTasks?: string[];
  /** Chỉ hook Stop của agent chính: tin nhắn cuối đang HỎI/ĐỀ NGHỊ bước tiếp (câu trích ngắn đã che bí mật; không giữ cả tin). Thiếu = không hỏi hoặc chưa biết. */
  followUp?: import("./notify-class").FollowUp;
  /** Sự kiện do hệ thống chèn (UserPromptSubmit là `<task-notification>` của tác vụ nền), không phải người dùng gõ: không chứng tỏ người dùng đã trả lời gì. */
  synthetic?: boolean;
  /** PostToolUseFailure `is_interrupt`: công cụ bị người dùng cắt ngang (Esc). Claude Code không bắn Stop cho lượt bị ngắt. */
  interrupted?: boolean;
  /** Thông báo xin quyền do island tổng hợp từ hook PermissionRequest: vắng `agentId` nghĩa là CHÍNH agent chính xin, không phải "không rõ ai". */
  agentKnown?: boolean;
  /** Sự kiện do island SUY ĐOÁN (quét tiến trình, im lặng quá lâu), không phải hook báo: phiên bị kết thúc kiểu này còn được sống lại. */
  inferred?: boolean;
}

/** Một việc nền còn chạy do hook Stop báo (chỉ giữ trường đã quan sát, đã rút gọn). */
export interface BackgroundTask {
  id: string;
  type?: string;
  status?: string;
  description?: string;
  agentType?: string;
}

/** Việc nền không phải subagent (shell, workflow, monitor, tác vụ MCP, phiên đám mây) mà hook Stop gần nhất báo còn chạy. */
export interface BackgroundWork {
  id: string;
  type: string;
  description?: string;
  /** Lần ĐẦU thấy trong danh sách: các Stop sau không đặt lại, để tính hạn. */
  since: number;
  /** Quá hạn: không tính nữa, nhưng vẫn nhớ để Stop sau liệt kê lại cũng không sống lại. */
  expired?: true;
}

/** Vì sao một agent cần người dùng (suy từ yêu cầu quyền, thông báo, AskUserQuestion, ExitPlanMode). */
export type WaitReason = "permission" | "question" | "plan" | "input";

export interface HostInfo {
  entrypoint?: string;
  termProgram?: string;
  wtSession?: boolean;
  vscode?: boolean;
  /** `CLAUDE_CODE_SESSION_ATTENDED`: true = có người tương tác (terminal/VS Code), false = chạy nền (`claude -p`, kể cả do phiên khác sinh ra). Thiếu = không rõ. */
  attended?: boolean;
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
  /** Mục thuộc subagent nào (subagent_start/stop): để đóng đúng mục khi nhiều subagent chạy song song. */
  agentId?: string;
  /** Mục prompt / xong lượt do island tự dựng từ sổ phiên: hook thật tới muộn thì thay nó, không nhân đôi. */
  inferred?: boolean;
}

/** Vì sao một subagent không còn "đang chạy": stop = có SubagentStop; reconciled = hook Stop báo không còn trong việc nền;
 *  orphan = phiên kết thúc/ngắt khi nó còn mở; expired = im lặng quá lâu (mất SubagentStop). */
export type SubagentEnd = "stop" | "reconciled" | "orphan" | "expired";

export interface Subagent {
  id: string;
  type?: string;
  startedAt: number;
  endedAt?: number;
  /** Sự kiện cuối cùng của chính subagent này (tool, chờ…); thiếu = chỉ biết lúc bắt đầu. */
  lastEventAt?: number;
  /** Việc đang làm (tool đang mở). */
  currentAction?: string;
  /** Số tool đang mở trong subagent. */
  openTools?: number;
  toolCalls?: number;
  /** Mô tả việc (từ `background_tasks` của hook Stop). */
  description?: string;
  /** Tool cuối cùng đã kết thúc có lỗi không (suy ra: dùng để gắn "thất bại" khi nó dừng ngay sau đó). */
  lastToolFailed?: boolean;
  /** Đang chờ người dùng (thông báo/quyền gắn đúng agent_id). */
  waiting?: { reason: WaitReason; since: number; message?: string };
  endReason?: SubagentEnd;
  /** true = dựng lại từ tool/Stop/quyền vì mất SubagentStart. */
  inferred?: boolean;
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
  /** Lý do đang chờ người dùng và từ khi nào; `waitingAgentId` có khi thông báo đến từ một subagent. */
  waitingReason?: WaitReason;
  waitingSince?: number;
  waitingAgentId?: string;
  /** Công cụ (tool_use_id) đang mở mà thông báo chờ nói tới: xong hết chúng là hết chờ. */
  waitingTools?: string[];
  /** Agent CHÍNH cũng đang chờ bạn trong lúc các trường waiting* ở trên mô tả một agent phụ: trả lời agent phụ xong thì quay về đây. */
  mainWaiting?: { reason?: WaitReason; since?: number; message?: string; tools?: string[] };
  /** Yêu cầu quyền trong broker mà lần chờ này mô tả (chỉ có nghĩa trong lần chạy app hiện tại). */
  waitingPerm?: number;
  /** Agent chính dừng mà tin cuối đang hỏi/đề nghị bước tiếp: cần bạn làm tiếp. Xóa khi bạn trả lời (prompt), ngắt, agent tiếp tục làm việc hoặc phiên kết thúc. */
  followUp?: { at: number; kind: import("./notify-class").FollowUpKind; excerpt: string };
  /** Lượt vừa rồi kết thúc bằng lỗi (StopFailure); xóa khi có prompt mới. */
  failure?: { at: number; message?: string };
  startedAt: number;
  lastEventAt: number;
  turnStartedAt?: number;
  endedAt?: number;
  /** "probe" = kết thúc do island suy đoán (PID không còn, im lặng quá lâu, nạp lại sau khi tắt app): sự kiện mới hơn chứng tỏ phiên còn sống. Thiếu = SessionEnd thật. */
  endedBy?: "probe";
  /** Lúc island thật sự dò thấy PID đã chết, khi khác `endedAt` (nạp lại sau khi tắt app ghi `endedAt` là sự kiện cuối). */
  probedAt?: number;
  /** Lần cuối phiên có dấu hiệu BẮT ĐẦU làm việc (mở phiên, prompt, công cụ của agent chính): SessionEnd cũ hơn mốc này là của lần chạy trước. */
  aliveAt?: number;
  /** PID ghi được không phải tiến trình agent (đã "chết" mà phiên vẫn gửi sự kiện): thôi dùng PID để kết luận. */
  pidSuspect?: boolean;
  doneAt?: number;
  timeline: TimelineItem[];
  subagents: Subagent[];
  /** Việc nền còn chạy sau lượt của agent chính: còn thì phiên chưa "xong". */
  background?: BackgroundWork[];
  /** Đầu lượt đã để lại việc nền: lượt tổng kết sau đó thường rất ngắn, ngưỡng "việc dài" của tiếng xong tính từ đây. Lưu cùng phiên để khởi động lại không mất. */
  jobStartedAt?: number;
  stats: SessionStats;
  host?: HostInfo;
  /** Chuỗi khóa (ts|type|tool) đã xử lý gần đây, để loại sự kiện trùng. */
  seen: string[];
  /** true nếu người dùng ẩn dòng này; bỏ khi có lượt mới, khi cần bạn, hoặc khi bạn bấm hiện lại. */
  hidden?: boolean;
  /** Phiên đám mây: mốc bắt đầu lượt gần nhất đã thấy trong đệm của app Claude (giờ máy chủ; dòng không ghi thì là giờ cập nhật), để nhận ra lượt MỚI khi trạng thái vẫn "đang chạy" và lượt CŨ khi phiên sống lại. */
  cloudTurnAt?: number;
  /** Phiên đám mây: mốc trả lời xong gần nhất đã báo "xong" (đọc lại đệm, mở lại island không báo lần hai). */
  cloudSettledAt?: number;
  /** Phiên đám mây: "đang chạy" hiện chỉ suy từ tin nhắn trong đệm (danh sách không báo). */
  cloudPending?: boolean;
  /** Agent của phiên (M6); thiếu = suy từ `source`. */
  agent?: import("./agent-types").AgentId;
  /** Nhãn môi trường từ xa (M6). */
  envLabel?: string;
}

export const MAX_TIMELINE = 200;
export const MAX_SEEN = 64;
/** Số subagent ĐÃ XONG giữ lại mỗi phiên: không để mảng lớn dần vô hạn khi một phiên sinh hàng nghìn subagent. */
export const MAX_SUBAGENTS_DONE = 200;
export const HISTORY_MS = 24 * 60 * 60 * 1000;

/** Phiên gửi sang renderer (bỏ trường nội bộ `seen`). */
export type SessionView = Omit<Session, "seen"> & { displayName: string; /** Thông báo "chờ bạn" của phiên đã được nhấp (đã xem, chưa quyết): tắt chuông/nhấp nháy, vẫn còn chờ. */ noticeSeen?: true; /** Lần cuối người dùng xem phiên này (mở chi tiết, nhảy tới cửa sổ, nhấp thông báo): kết quả/câu hỏi xong trước mốc này là đã xem. */ seenAt?: number; /** % đầy của cửa sổ context (từ status line). */ context?: number; /** Hẹn nhắc lại (ms): tới mốc này thông báo/chuông của phiên đang Cần bạn mới hiện lại. Chỉ trong RAM (main). */ snoozedUntil?: number; /** Nhánh git của thư mục làm việc (đọc nhẹ, có cache); thiếu = không biết/không phải repo. */ branch?: string; /** true = phiên đã xong/ẩn bị cắt gọn trong ảnh chụp (không có dòng thời gian/subagent): lấy chi tiết qua `agentx:detail` (core/session-slim.ts). */ slim?: true; /** true = phiên đang chạy mà dòng thời gian trong ảnh chụp chỉ là phần đuôi: màn chi tiết lấy 60 mục qua `agentx:detail`. */ partial?: true };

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
  /** Yêu cầu đến từ một subagent (hook PermissionRequest mang `agent_id`/`agent_type`, đã quan sát); thiếu = agent chính. */
  agentId?: string;
  agentType?: string;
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

export interface IslandLayout { marginTop: number; floating: boolean; notchWidth: number; /** Island đứng đầu/giữa/cuối cửa sổ theo căn lề đã chọn (mặc định giữa). */ contentAlign?: "start" | "center" | "end" }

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
    onboarded: boolean; theme: string; assistantProvider: "cli" | "api"; voiceLang: "vi" | "en"; voiceHotkey: string; speak: boolean; ttsReady?: boolean; ttsRaw?: boolean; assistantWeb: boolean; bargeIn?: boolean;
    glass: boolean; glassBlur: number; glassTint: number; glassShine: number; artTint: boolean;
    openOnHover: boolean; passThrough: boolean; motion: "system" | "reduced" | "full"; tabOrder: string[]; hiddenTabs: string[]; pinnedTabs: string[];
  };
  layout: IslandLayout;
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
