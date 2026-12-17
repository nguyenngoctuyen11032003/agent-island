import { redact, shorten } from "./redact";
import { classifyToolDanger } from "./danger";
import { ruleToolAllowed } from "./perm-rules";

/** Một dòng thay đổi: "-" bị xóa, "+" được thêm, " " ngữ cảnh. */
export interface DiffLine { kind: "-" | "+" | " "; text: string }

export interface QuestionOption { label: string; description?: string }
export interface Question { question: string; header?: string; multiSelect: boolean; options: QuestionOption[] }

/** Phần mở rộng của một yêu cầu quyền: đủ để quyết định mà không cần mở terminal. */
export interface PermissionExtras {
  danger: boolean;
  /** Lệnh đầy đủ / URL / kế hoạch (đã che bí mật). */
  detail: string;
  diff?: DiffLine[];
  added?: number;
  removed?: number;
  questions?: Question[];
  /**
   * M6: island ĐỀ NGHỊ tạo quy tắc "Luôn cho phép" (do island quản lý, xem core/perm-rules.ts). true khi KHÔNG nguy hiểm, không có câu hỏi,
   * không bị cắt, không phải ExitPlanMode/AskUserQuestion và công cụ được phép có quy tắc; không phụ thuộc agent có `permission_suggestions` hay không.
   */
  always: boolean;
  /** Thứ bước này mở được: đường dẫn file, URL. */
  link?: string;
  /** Lệnh Bash/PowerShell bị cắt (quá 400 ký tự): UI nên buộc duyệt ở terminal. */
  truncated?: boolean;
  /** Phân loại nguy hiểm chi tiết (M6, do core/danger.ts `classifyDanger`). */
  dangerInfo?: import("./agent-types").DangerReport;
}

export const MAX_DIFF_LINES = 40;
const MAX_LINE = 200;

const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const cut = (t: string, max: number) => (t.length <= max ? t : t.slice(0, max - 1) + "…");
// Che rồi mới cắt: cắt trước có thể chặt đôi một khóa khiến mẫu không còn khớp.
const line = (kind: DiffLine["kind"], text: string): DiffLine => ({ kind, text: cut(redact(text.replace(/\s+$/, "").replace(/\t/g, "    ")), MAX_LINE) });
/** Che cả khối nhiều dòng một lần (khóa PEM trải nhiều dòng sẽ không bị che nếu xét từng dòng riêng), rồi tách lại. */
export const redactLines = (ls: string[]): string[] => (ls.length === 0 ? ls : redact(ls.join("\n")).split("\n"));
const splitLines = (t: string) => (t === "" ? [] : t.replace(/\r\n/g, "\n").split("\n"));

/** Phần khác nhau của một phép thay thế, kèm một dòng ngữ cảnh mỗi phía (như diff trong editor). */
export function diffLines(oldText: string, newText: string): DiffLine[] {
  const a = splitLines(oldText);
  const b = splitLines(newText);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  const maxEnd = Math.min(a.length, b.length) - start;
  while (end < maxEnd && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const removed = a.slice(start, a.length - end);
  const added = b.slice(start, b.length - end);
  if (removed.length === 0 && added.length === 0) return [];
  const out: DiffLine[] = [];
  if (start > 0) out.push(line(" ", a[start - 1]!));
  for (const l of redactLines(removed)) out.push(line("-", l));
  for (const l of redactLines(added)) out.push(line("+", l));
  if (end > 0) out.push(line(" ", a[a.length - end]!));
  return out;
}

function bounded(lines: DiffLine[]): DiffLine[] | undefined {
  if (lines.length === 0) return undefined;
  if (lines.length <= MAX_DIFF_LINES) return lines;
  return [...lines.slice(0, MAX_DIFF_LINES - 1), { kind: " ", text: "…" }];
}

const count = (d: DiffLine[], k: "+" | "-") => d.filter((l) => l.kind === k).length;

/** Câu hỏi của AskUserQuestion, đã cắt cho island. null nếu island không hiển thị đủ được (khi đó trả về terminal). */
export function questionsOf(input: Record<string, unknown>): Question[] | null {
  const list = Array.isArray(input.questions) ? input.questions : null;
  if (!list || list.length === 0) return null;
  const out: Question[] = [];
  for (const raw of list.slice(0, 4)) {
    const q = obj(raw);
    const question = str(q.question)?.trim();
    const opts = Array.isArray(q.options) ? q.options.slice(0, 6) : [];
    const options: QuestionOption[] = [];
    for (const o of opts) {
      const label = str(obj(o).label)?.trim();
      if (!label) return null;
      const description = str(obj(o).description)?.trim();
      options.push({ label: cut(redact(label), 80), ...(description ? { description: cut(redact(description), 140) } : {}) });
    }
    if (!question || options.length === 0) return null;
    const header = str(q.header)?.trim();
    out.push({ question: cut(redact(question), 300), ...(header ? { header: cut(redact(header), 30) } : {}), multiSelect: q.multiSelect === true, options });
  }
  return out.length === Math.min(list.length, 4) ? out : null;
}

/** Đọc payload PermissionRequest của hook và rút ra những gì cần hiển thị. */
export function permissionExtras(payload: Record<string, unknown>): PermissionExtras {
  const tool = str(payload.tool_name) ?? "?";
  const input = obj(payload.tool_input);
  const file = str(input.file_path) ?? str(input.notebook_path);
  const cwd = str(payload.cwd);
  const x: PermissionExtras = { danger: false, detail: "", always: false };

  switch (tool) {
    case "Bash":
    case "PowerShell": {
      const cmd = str(input.command) ?? "";
      x.detail = shorten(cmd.replace(/[ \t]+/g, " "), 400);
      if (redact(cmd.replace(/\s+/g, " ").trim()).length > 400) x.truncated = true;
      break;
    }
    case "WebFetch": {
      x.detail = shorten(str(input.url) ?? "", 200);
      x.link = str(input.url) ? redact(str(input.url)!) : undefined; // URL mang token: mở bản đã che còn hơn để lộ ra tooltip/log
      break;
    }
    case "WebSearch":
      x.detail = shorten(str(input.query) ?? "", 200);
      break;
    case "Edit": {
      const d = diffLines(str(input.old_string) ?? "", str(input.new_string) ?? "");
      x.added = count(d, "+"); x.removed = count(d, "-"); x.diff = bounded(d);
      x.detail = file ? shorten(file, 200) : "";
      x.link = file;
      break;
    }
    case "MultiEdit": {
      const edits = Array.isArray(input.edits) ? input.edits : [];
      const all: DiffLine[] = [];
      edits.forEach((e, i) => {
        if (i > 0) all.push({ kind: " ", text: "…" });
        all.push(...diffLines(str(obj(e).old_string) ?? "", str(obj(e).new_string) ?? ""));
      });
      x.added = count(all, "+"); x.removed = count(all, "-"); x.diff = bounded(all);
      x.detail = file ? shorten(file, 200) : "";
      x.link = file;
      break;
    }
    case "Write": {
      const content = str(input.content) ?? "";
      const ls = splitLines(content);
      x.added = ls.length;
      x.diff = bounded(redactLines(ls).map((l) => line("+", l)));
      x.detail = file ? shorten(file, 200) : "";
      x.link = file;
      break;
    }
    case "ExitPlanMode":
      x.detail = redact(cut((str(input.plan) ?? "").trim(), 1500));
      break;
    case "AskUserQuestion":
      x.questions = questionsOf(input) ?? undefined;
      break;
    default:
      x.detail = shorten(str(input.command) ?? file ?? str(input.url) ?? str(input.pattern) ?? str(input.query) ?? "", 400);
      if (file) x.link = file;
  }
  // Phân loại nguy hiểm theo nhóm (kể cả công cụ không phải shell: ghi ra ngoài dự án, đọc bí mật). `danger` luôn bằng `dangerInfo.dangerous`.
  x.dangerInfo = classifyToolDanger(tool, input, cwd);
  x.danger = x.dangerInfo.dangerous;
  x.always = !x.danger && !x.questions && !Array.isArray(input.questions) && !x.truncated && tool !== "ExitPlanMode" && tool !== "AskUserQuestion" && ruleToolAllowed(tool);
  return x;
}

export type Pick = number[] | string;

/** Lựa chọn có trả lời đúng các câu hỏi không: mỗi câu một lựa chọn (hoặc ≥1 khi multiSelect), trong phạm vi, hoặc văn bản tự gõ. */
export function validPicks(questions: Question[], picked: unknown): picked is Pick[] {
  if (!Array.isArray(picked) || picked.length !== questions.length) return false;
  return questions.every((q, i) => {
    const p = picked[i];
    if (typeof p === "string") return p.trim().length > 0 && p.length <= 2000;
    if (!Array.isArray(p) || !p.every((n) => Number.isInteger(n) && n >= 0 && n < q.options.length)) return false;
    if (new Set(p).size !== p.length) return false;
    return q.multiSelect ? p.length >= 1 : p.length === 1;
  });
}

export type Decision = "allow" | "deny" | "terminal";
export interface DecideOptions {
  picked?: Pick[];
  /** Cũ: đính kèm `permission_suggestions` của Claude Code. M6: KHÔNG còn tác dụng (quy tắc do island quản lý qua `alwaysChoice`; không ghi gì vào cấu hình của Claude). */
  always?: boolean;
  /** M6: "Luôn cho phép" có phạm vi + hạn dùng; chỉ hợp lệ khi yêu cầu không nguy hiểm. */
  alwaysChoice?: import("./agent-types").AlwaysChoice;
  /** Ai quyết (nhật ký). Mặc định "island". */
  by?: "island" | "phone";
}

/**
 * JSON trả cho hook PermissionRequest của Claude Code. "{}" = không quyết định, để terminal tự hỏi.
 * - M6: allow KHÔNG còn đính `updatedPermissions` của Claude khi `always` — quy tắc "luôn cho phép" do island quản lý (thu hồi/hết hạn được),
 *   người dùng không bị ghi quy tắc vĩnh viễn vào cấu hình của agent mà không hay biết.
 * - câu hỏi: dựng lại `answers` từ nội dung câu hỏi gốc để luôn khớp; lỗi bất kỳ => trả về terminal.
 */
export function decisionOutput(decision: Decision, payload: Record<string, unknown>, opts: DecideOptions = {}, source: "claude" | "codex" = "claude"): string {
  if (decision === "terminal") return "{}";
  const wrap = (d: Record<string, unknown>) => JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: d } });
  const input = obj(payload.tool_input);
  const asked = Array.isArray(input.questions);
  if (decision === "deny") {
    return wrap({ behavior: "deny", message: asked ? "Người dùng không trả lời từ Agent Island." : "Người dùng đã từ chối từ Agent Island." });
  }
  const out: Record<string, unknown> = { behavior: "allow" };
  if (source === "claude" && opts.picked) {
    const qs = Array.isArray(input.questions) ? (input.questions as unknown[]) : null;
    if (!qs) return "{}";
    const answers: Record<string, unknown> = {};
    for (let i = 0; i < qs.length; i++) {
      const q = obj(qs[i]);
      const text = str(q.question);
      const p = opts.picked[i];
      if (!text || p === undefined) return "{}";
      if (typeof p === "string") { answers[text] = p; continue; }
      const options = Array.isArray(q.options) ? q.options : [];
      const labels: string[] = [];
      for (const idx of p) {
        const label = str(obj(options[idx]).label);
        if (label === undefined) return "{}";
        labels.push(label);
      }
      if (labels.length === 0) return "{}";
      answers[text] = q.multiSelect === true ? labels : labels[0];
    }
    out.updatedInput = { ...input, answers };
  }
  return wrap(out);
}
