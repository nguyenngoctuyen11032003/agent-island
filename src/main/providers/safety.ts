import type { ProviderId } from "../../core/provider-types";
import { claudeArgs } from "./claude-cli";
import { codexArgs } from "./codex-cli";

/**
 * Quyền hạn THỰC SỰ của CLI mà trợ lý gọi, suy ra từ chính danh sách đối số sẽ truyền (claudeArgs / codexArgs) — không phải
 * từ một bảng mô tả riêng — để Cài đặt hiển thị đúng "sandbox đang có hiệu lực" và để test chặn cờ nới quyền.
 * Cờ đối chiếu bằng `claude --help` (2.1.348) và `codex exec --help` (0.166.0), `codex features list`.
 */
export interface ProviderSafety {
  /**
   * "read-only": không có đường nào sửa/chạy gì trên máy (Claude không công cụ; Codex sandbox read-only, không shell).
   * "restricted": chỉ một số công cụ hạn chế (tra web: có thể gửi truy vấn ra ngoài).
   * "unknown": không xác minh được hoặc phát hiện cờ nới quyền — xem `violations`.
   */
  sandbox: "read-only" | "restricted" | "unknown";
  /** Công cụ mô hình có thể gọi (rỗng = không có). */
  tools: string[];
  webSearch: boolean;
  /** Mô tả ngắn cho người dùng (tiếng Việt). */
  note: string;
  /** Lý do cụ thể nếu có cờ nới quyền; [] khi an toàn. */
  violations: string[];
}

/** Cờ không bao giờ được xuất hiện, bất kể giá trị. */
const FORBIDDEN_FLAGS = new Set([
  "--dangerously-skip-permissions", "--allow-dangerously-skip-permissions", "--dangerously-bypass-approvals-and-sandbox", "--dangerously-bypass-hook-trust",
  "--yolo", "--full-auto", "--approve-for-me", "--add-dir", "--mcp-config", "--plugin-dir", "--plugin-url", "--worktree", "-w", "--agents", "--settings", "--chrome", "--cloud", "--bg", "--background",
]);
/** Cờ nhận giá trị: giá trị KHÔNG được coi là cờ (model, thư mục… có thể là chuỗi bất kỳ). */
const VALUE_FLAGS = new Set(["-C", "--cd", "-m", "--model", "--effort", "--output-format", "--system-prompt", "--color", "--disable", "--enable", "-i", "--image", "--output-schema", "-o", "--output-last-message"]);
/** Khóa -c của Codex mà trợ lý được phép đặt (bảng trắng). */
const CODEX_KEYS: Record<string, (v: string) => boolean> = {
  approval_policy: (v) => v === "never",
  web_search: (v) => v === "disabled" || v === "live" || v === "cached",
  model_reasoning_effort: () => true,
};
const WRITE_TOOLS = new Set(["Bash", "Edit", "Write", "NotebookEdit", "Task", "Agent", "PowerShell", "MultiEdit", "KillShell", "BashOutput"]);
const WEB_TOOLS = new Set(["WebSearch", "WebFetch"]);

const unq = (v: string) => v.replace(/^"(.*)"$/s, "$1");
const list = (v: string | undefined) => (v ?? "").split(/[,\s]+/).filter(Boolean);

/** Liệt kê lý do một danh sách đối số nới quyền (rỗng = an toàn). Không đọc phần giá trị của cờ như cờ. */
export function unsafeReasons(args: readonly string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const raw = args[i]!;
    const eq = raw.startsWith("--") ? raw.indexOf("=") : -1;
    const flag = eq > 0 ? raw.slice(0, eq) : raw;
    const hasNext = eq <= 0 && i + 1 < args.length;
    const val = eq > 0 ? raw.slice(eq + 1) : args[i + 1];
    if (FORBIDDEN_FLAGS.has(flag)) out.push(`cờ bị cấm ${flag}`);
    else if (flag === "--permission-mode") { if (val !== "plan") out.push(`--permission-mode ${val ?? ""}`); if (hasNext) i++; }
    else if (flag === "-s" || flag === "--sandbox") { if (val !== "read-only") out.push(`sandbox ${val ?? ""} (chỉ read-only được phép)`); if (hasNext) i++; }
    else if (flag === "--tools") {
      const t = list(val);
      if (val === undefined || t.includes("default") || t.some((x) => !WEB_TOOLS.has(x))) out.push(`--tools ${val ?? ""} (chỉ "" hoặc WebSearch/WebFetch được phép)`);
      if (hasNext) i++;
    } else if (flag === "--allowedTools" || flag === "--allowed-tools") {
      const bad = list(val).filter((x) => !WEB_TOOLS.has(x));
      if (bad.length) out.push(`--allowedTools ${bad.join(",")}`);
      if (hasNext) i++;
    } else if (flag === "--disallowedTools" || flag === "--disallowed-tools") { if (hasNext) i++; }
    else if (flag === "-c" || flag === "--config") {
      const kv = unq(val ?? "");
      const j = kv.indexOf("=");
      const key = j < 0 ? kv : kv.slice(0, j).trim();
      const v = j < 0 ? "" : unq(kv.slice(j + 1).trim());
      const ok = CODEX_KEYS[key];
      if (!ok) out.push(`-c ${key} (khóa cấu hình không nằm trong danh sách cho phép)`);
      else if (!ok(v)) out.push(`-c ${key}=${v}`);
      if (hasNext) i++;
    } else if (VALUE_FLAGS.has(flag) && hasNext) i++;
  }
  return out;
}

/** Đối số thật theo từng provider (cwd/system chỉ là giá trị mẫu: không ảnh hưởng quyền). */
function realArgs(id: ProviderId, web: boolean): string[] {
  return id === "claude" ? claudeArgs({ system: "", web }) : codexArgs({ web, cwd: "neutral" });
}

function valueAfter(args: readonly string[], flag: string): string | undefined {
  const i = args.indexOf(flag);
  return i < 0 ? undefined : args[i + 1];
}
function configValue(args: readonly string[], key: string): string | undefined {
  for (let i = 0; i < args.length - 1; i++) {
    if (args[i] !== "-c" && args[i] !== "--config") continue;
    const kv = args[i + 1]!;
    if (kv.startsWith(`${key}=`)) return unq(kv.slice(key.length + 1));
  }
  return undefined;
}
const disabled = (args: readonly string[]) => { const s = new Set<string>(); args.forEach((a, i) => { if (a === "--disable" && args[i + 1]) s.add(args[i + 1]!); }); return s; };

/**
 * Mô tả quyền hạn của provider từ đối số thật. `opts.web` = người dùng bật tra web (mặc định tắt).
 * `opts.args`: chỉ để kiểm thử/chẩn đoán một danh sách đối số bất kỳ.
 */
export function describeProviderSafety(id: ProviderId, opts: { web?: boolean; args?: readonly string[] } = {}): ProviderSafety {
  const args = opts.args ?? realArgs(id, !!opts.web);
  // Bỏ giá trị của --system-prompt (nội dung lời nhắc, không phải cờ) trước khi kiểm.
  const flat = args.filter((_, i) => !(i > 0 && args[i - 1] === "--system-prompt"));
  const violations = unsafeReasons(flat);

  if (id === "claude") {
    const toolsRaw = valueAfter(args, "--tools");
    const tools = toolsRaw === undefined ? ["(mặc định: toàn bộ công cụ)"] : list(toolsRaw);
    const web = tools.some((t) => WEB_TOOLS.has(t));
    const writable = toolsRaw === undefined || tools.some((t) => !WEB_TOOLS.has(t) && (WRITE_TOOLS.has(t) || t === "default"));
    const sandbox: ProviderSafety["sandbox"] = violations.length || writable ? "unknown" : tools.length === 0 ? "read-only" : "restricted";
    return {
      sandbox, tools, webSearch: web, violations,
      note: sandbox === "unknown"
        ? "Không xác minh được: danh sách công cụ của Claude có thể cho phép ghi hoặc chạy lệnh."
        : tools.length === 0
          ? "Claude chạy với --tools \"\" (không công cụ nào), không MCP, không lệnh gạch chéo, không lưu phiên; công cụ ghi/chạy lệnh còn bị cấm tường minh (--disallowedTools)."
          : "Claude chỉ được dùng tra web (WebSearch, WebFetch); không đọc/ghi tệp, không chạy lệnh. Truy vấn web có thể mang thông tin từ câu hỏi ra ngoài.",
    };
  }

  const sandboxFlag = valueAfter(args, "-s") ?? valueAfter(args, "--sandbox");
  const approval = configValue(args, "approval_policy");
  const web = configValue(args, "web_search");
  const off = disabled(args);
  const shell = !(off.has("shell_tool") && off.has("unified_exec"));
  const tools = shell ? ["shell (sandbox read-only: đọc được tệp trên máy, không ghi, không mạng)"] : [];
  const ro = sandboxFlag === "read-only" && approval === "never" && violations.length === 0;
  const webOn = web === "live" || web === "cached";
  const sandbox: ProviderSafety["sandbox"] = !ro ? "unknown" : webOn ? "restricted" : "read-only";
  return {
    sandbox, tools, webSearch: webOn, violations,
    note: !ro
      ? "Không xác minh được sandbox của Codex: thiếu -s read-only hoặc approval_policy=\"never\", hoặc có cờ nới quyền."
      : `Codex chạy -s read-only, approval_policy="never" (lệnh cần quyền ghi bị chặn, không hỏi), không nạp cấu hình/plugin/hook/MCP của bạn, thư mục trung lập, không lưu phiên.${shell ? " Công cụ shell còn bật: có thể ĐỌC tệp trên máy." : " Công cụ shell đã tắt: mô hình chỉ trả lời văn bản."}${webOn ? " Tra web đang bật: truy vấn có thể mang thông tin ra ngoài." : ""}`,
  };
}
