import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { StringDecoder } from "node:string_decoder";
import { detectFollowUp, TAIL_CHARS } from "../core/notify-class";
import { shorten } from "../core/redact";
import type { AgentEvent, Session } from "../core/types";
import { unpaste } from "./hooks";

/** Thống kê đọc từ transcript JSONL. Chỉ đọc, đọc tăng dần theo offset. TODO: định dạng có thể đổi theo phiên bản Claude Code. */
export interface TranscriptStats {
  tokens: number;
  /** Tên phiên: tên bạn tự đặt (/rename, "custom-title") nếu có, không thì tên Claude tự đặt ("ai-title", cập nhật theo phiên). */
  title?: string;
  /** Lần cuối người dùng ngắt lượt (Esc / từ chối công cụ ở terminal): Claude Code và Codex không bắn hook Stop cho lượt này. */
  interruptedAt?: number;
  /** Lượt cuối đã kết thúc bình thường lúc này (chưa có gì sau đó), kèm phần đuôi câu trả lời (chỉ trong bộ nhớ). */
  turnEndAt?: number;
  turnEndText?: string;
  /** Prompt cuối do CHÍNH người dùng gửi (đã bỏ khối do IDE/hệ thống chèn, cắt ngắn; chỉ trong bộ nhớ, chưa che bí mật). */
  prompt?: { at: number; text: string };
  /** Lần cuối một thông báo tác vụ nền mở lượt mới. */
  noticeAt?: number;
  /** Lần cuối agent chính ghi câu trả lời (chỉ kèm khi đã thấy prompt hoặc thông báo). */
  replyAt?: number;
}

interface Cursor {
  offset: number;
  carry: string;
  /** Giữ byte lẻ của ký tự nhiều byte bị cắt ở ranh giới khối đọc. */
  utf8: StringDecoder;
  tokens: number;
  /** Token đã cộng của từng tin nhắn API: một tin ghi nhiều dòng và số token lớn dần tới dòng cuối. */
  counted: Map<string, number>;
  title?: string;
  customTitle?: string;
  interruptedAt?: number;
  turnEndAt?: number;
  turnEndText?: string;
  prompt?: { at: number; text: string };
  noticeAt?: number;
  replyAt?: number;
}
const freshCursor = (): Cursor => ({ offset: 0, carry: "", utf8: new StringDecoder("utf8"), tokens: 0, counted: new Map() });

/** Mỗi lần `read` chỉ xử lý tối đa chừng này byte mới (transcript hàng trăm MB không được chặn luồng chính); lần quét sau đọc tiếp. */
export const READ_BUDGET_BYTES = 8 << 20;

export class TranscriptReader {
  private cursors = new Map<string, Cursor>();

  read(path: string, opts: { maxBytes?: number } = {}): TranscriptStats | null {
    const it = this.chunks(path, opts);
    let r = it.next();
    while (!r.done) r = it.next();
    return r.value;
  }

  /** Như `read` nhưng nhường vòng lặp sự kiện giữa các khối 1 MB (lần đọc đầu của transcript lớn không làm đơ tiến trình chính). */
  async readAsync(path: string, opts: { maxBytes?: number } = {}): Promise<TranscriptStats | null> {
    const it = this.chunks(path, opts);
    let r = it.next();
    while (!r.done) { await new Promise<void>((res) => setImmediate(res)); r = it.next(); }
    return r.value;
  }

  private *chunks(path: string, opts: { maxBytes?: number }): Generator<void, TranscriptStats | null> {
    let fd: number;
    try { fd = openSync(path, "r"); } catch { return null; }
    try {
      const size = fstatSync(fd).size;
      let c = this.cursors.get(path);
      if (!c || size < c.offset) { c = { ...freshCursor(), title: c?.title, customTitle: c?.customTitle }; this.cursors.set(path, c); } // tệp bị ghi lại: đếm lại từ đầu
      let budget = opts.maxBytes ?? READ_BUDGET_BYTES;
      while (c.offset < size && budget > 0) {
        const len = Math.min(1 << 20, size - c.offset, budget);
        budget -= len;
        const buf = Buffer.alloc(len);
        readSync(fd, buf, 0, len, c.offset);
        c.offset += len;
        const text = c.carry + c.utf8.write(buf);
        const lines = text.split("\n");
        c.carry = lines.pop() ?? "";
        for (const line of lines) parseLine(line, c);
        if (c.offset < size) yield;
      }
      const title = c.customTitle ?? c.title;
      if (c.offset < size) return { tokens: c.tokens, ...(title ? { title } : {}) }; // còn phần chưa đọc: dấu "đã dừng" ở nửa đầu có thể đã cũ
      return {
        tokens: c.tokens, ...(title ? { title } : {}), ...(c.interruptedAt !== undefined ? { interruptedAt: c.interruptedAt } : {}),
        ...(c.turnEndAt !== undefined ? { turnEndAt: c.turnEndAt, ...(c.turnEndText ? { turnEndText: c.turnEndText } : {}) } : {}),
        ...(c.prompt ? { prompt: c.prompt } : {}), ...(c.noticeAt !== undefined ? { noticeAt: c.noticeAt } : {}),
        ...((c.prompt || c.noticeAt !== undefined) && c.replyAt !== undefined ? { replyAt: c.replyAt } : {}),
      };
    } catch {
      return null;
    } finally {
      closeSync(fd);
    }
  }

  forget(path: string) { this.cursors.delete(path); }
  /** Giữ con trỏ của đúng các transcript còn dùng; bỏ phần còn lại (phiên đã kết thúc/bị xóa). */
  retain(paths: ReadonlySet<string>) { for (const p of [...this.cursors.keys()]) if (!paths.has(p)) this.cursors.delete(p); }
  size(): number { return this.cursors.size; }
}

const INTERRUPTED = "[Request interrupted by user";
const MARKS = ['"usage"', '"ai-title"', '"custom-title"', INTERRUPTED, '"turn_aborted"', '"task_complete"', '"turn_complete"'];
const timeOf = (o: any): number | undefined => { const t = typeof o?.timestamp === "string" ? Date.parse(o.timestamp) : NaN; return Number.isFinite(t) ? t : undefined; };
const textOf = (content: unknown): string => (typeof content === "string" ? content : Array.isArray(content) ? content.map((b) => (b?.type === "text" && typeof b.text === "string" ? b.text : "")).filter(Boolean).join("\n") : "");

/** Thẻ do IDE/hệ thống chèn quanh chữ người dùng gõ. */
const INJECTED = /<(system-reminder|ide_opened_file|ide_selection)>[\s\S]*?<\/\1>/g;
/** Lệnh gạch chéo, lệnh shell cục bộ, thông báo nền: bản ghi `user` nhưng không phải việc người dùng giao. */
const NOT_TYPED = /^(<(task-notification|command-|local-command-|bash-)|Caveat:)/;
const PROMPT_MAX = 2000;

/** Chữ người dùng gửi trong một bản ghi `user`; undefined = bản ghi của công cụ / hệ thống. Chỉ ảnh thì trả chuỗi rỗng. */
function typedText(o: any): string | undefined {
  if (o.isMeta === true || o.isCompactSummary === true || o.isVisibleInTranscriptOnly === true || o.toolUseResult !== undefined) return undefined;
  if (o.origin?.kind && o.origin.kind !== "human") return undefined;
  const content = o.message?.content;
  const blocks: any[] = Array.isArray(content) ? content : [];
  if (blocks.some((b) => b?.type === "tool_result")) return undefined;
  const text = textOf(content).replace(INJECTED, " ").trim();
  if (!text) return blocks.some((b) => b?.type === "image" || b?.type === "document") ? "" : undefined;
  // Bỏ khối dán TRƯỚC khi cắt: khối dài đứng đầu sẽ đẩy mất câu người dùng gõ.
  return NOT_TYPED.test(text) ? undefined : unpaste(text).slice(0, PROMPT_MAX);
}

/** Lượt mới bắt đầu: dấu "lượt đã xong" của lượt trước hết hiệu lực. */
function newTurn(c: Cursor) { c.turnEndAt = undefined; c.turnEndText = undefined; }

function parseLine(line: string, c: Cursor) {
  // Bản ghi `user` không phải kết quả công cụ (những dòng đó có thể rất lớn) cũng cần đọc: prompt và thông báo nền.
  if (!MARKS.some((m) => line.includes(m)) && !(line.includes('"type":"user"') && !line.includes('"tool_use_id"'))) return; // tránh parse thừa
  let o: any;
  try { o = JSON.parse(line); } catch { return; }
  if (o?.type === "ai-title" && typeof o.aiTitle === "string" && o.aiTitle.trim()) c.title = o.aiTitle.trim().slice(0, 80);
  if (o?.type === "custom-title" && typeof o.customTitle === "string") c.customTitle = o.customTitle.trim().slice(0, 80) || undefined;
  if (o?.type === "user" && o.isSidechain !== true) {
    const at = timeOf(o);
    const head = textOf(o.message?.content).trimStart();
    if (head.startsWith(INTERRUPTED)) { c.interruptedAt = at ?? c.interruptedAt; c.turnEndAt = undefined; }
    else if (at !== undefined && (o.origin?.kind === "task-notification" || head.startsWith("<task-notification>"))) { c.noticeAt = at; newTurn(c); }
    else if (at !== undefined) { const text = typedText(o); if (text !== undefined) { c.prompt = { at, text }; newTurn(c); } }
  }
  // Codex (rollout): lượt bị ngắt / lượt xong.
  if (o?.type === "event_msg" && o.payload?.type === "turn_aborted") { c.interruptedAt = timeOf(o) ?? c.interruptedAt; c.turnEndAt = undefined; }
  if (o?.type === "event_msg" && (o.payload?.type === "task_complete" || o.payload?.type === "turn_complete")) { c.turnEndAt = timeOf(o); c.turnEndText = typeof o.payload.last_agent_message === "string" ? o.payload.last_agent_message.slice(-TAIL_CHARS) : undefined; }
  if (o?.type === "assistant" && o.message?.usage) {
    if (o.isSidechain !== true && o.message.model !== "<synthetic>") {
      const ended = o.message.stop_reason === "end_turn";
      c.turnEndAt = ended ? timeOf(o) : undefined;
      c.turnEndText = ended ? textOf(o.message.content).slice(-TAIL_CHARS) || undefined : undefined;
      c.replyAt = timeOf(o) ?? c.replyAt;
    }
    const id: string = o.message.id ?? o.uuid ?? "";
    const u = o.message.usage;
    const n = (u.input_tokens ?? 0) + (u.output_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
    // Một message API xuất hiện ở nhiều dòng (mỗi content block): chỉ cộng phần TĂNG so với dòng trước của chính nó.
    const old = id ? c.counted.get(id) ?? 0 : 0;
    if (n > old) { c.tokens += n - old; if (id) c.counted.set(id, n); }
  }
}

/** Đợi ngần này sau khi transcript ghi lượt đã xong rồi mới kết luận hook Stop bị mất (Stop có thể còn trên đường hoặc nằm trong spool, đọc lại mỗi 20 s). */
export const LOST_STOP_GRACE_MS = 45_000;
/**
 * Sổ còn báo bận mà transcript chính lẫn agent phụ đã im ngần này: cái giữ sổ bận là việc không viết gì (lệnh nền như dev server), lượt đã xong.
 * Dài vì agent phụ đang chạy một công cụ lâu cũng không ghi gì.
 */
export const BUSY_STOP_GRACE_MS = 5 * 60_000;
/** Mốc trong transcript và mốc của hook (lúc tiến trình hook khởi động) lệch nhau chừng này là bình thường. */
const HINT_SLACK_MS = 2000;

/**
 * Hook không báo hết mọi cách một lượt dừng: Esc và từ chối công cụ ở terminal không có Stop; Stop cũng có thể mất. Đối chiếu với transcript
 * để phiên không kẹt "đang chạy"/"cần bạn". Trả sự kiện còn thiếu, hoặc null khi không CHẮC (có việc mới hơn, island đang giữ yêu cầu quyền…).
 * `busy`: sổ phiên của Claude Code còn báo bận (agent phụ / workflow nền còn làm) thì chưa kết "xong", trừ khi `activityAt` (lần ghi
 * mới nhất của transcript và agent phụ) đã quá BUSY_STOP_GRACE_MS và không còn agent phụ / việc nền nào đang mở.
 */
export function turnHint(s: Session, t: TranscriptStats, now: number, busy = false, activityAt?: number): AgentEvent | null {
  if (s.state !== "running" && s.state !== "waiting" && s.state !== "stale") return null;
  if (s.waitingPerm !== undefined || s.waitingAgentId) return null;
  const start = s.turnStartedAt ?? s.startedAt;
  let last = start;
  let open = false;
  for (const i of s.timeline) {
    if (i.depth !== 0 || (i.kind !== "tool" && i.kind !== "prompt")) continue;
    last = Math.max(last, i.ts, i.open ? 0 : i.endTs ?? 0);
    // Agent chính chỉ kết lượt khi mọi công cụ đã trả về: mục mở từ TRƯỚC đó là công cụ bị từ chối ở terminal (không có hook nào đóng nó).
    if (i.open && !(t.turnEndAt !== undefined && i.ts <= t.turnEndAt)) open = true;
  }
  const base = { sessionId: s.id, source: s.source, inferred: true as const };
  if (t.interruptedAt !== undefined && t.interruptedAt >= start && t.interruptedAt >= last - HINT_SLACK_MS) {
    return { ...base, type: "interrupt", ts: Math.max(t.interruptedAt, s.lastEventAt) };
  }
  const working = busy && (activityAt === undefined || t.turnEndAt === undefined || now - Math.max(activityAt, t.turnEndAt) < BUSY_STOP_GRACE_MS
    || !!s.subagents?.some((x) => !x.endedAt) || !!s.background?.some((x) => !x.expired));
  if (!working && t.turnEndAt !== undefined && s.state !== "waiting" && !open && t.turnEndAt >= start && t.turnEndAt >= last - HINT_SLACK_MS && now - t.turnEndAt >= LOST_STOP_GRACE_MS) {
    const f = detectFollowUp(t.turnEndText);
    return { ...base, type: "turn_stop", ts: Math.max(t.turnEndAt, s.lastEventAt), ...(t.turnEndText ? { message: shorten(t.turnEndText, 120) } : {}), ...(f ? { followUp: f } : {}) };
  }
  return null;
}
