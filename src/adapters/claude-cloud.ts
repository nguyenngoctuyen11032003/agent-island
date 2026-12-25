import { existsSync, readdirSync, readFileSync, statSync, watch, type FSWatcher } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { deserialize } from "node:v8";
import type { AgentEvent, AgentState } from "../core/types";

/**
 * Phiên ĐÁM MÂY của app Claude desktop (chạy trên máy chủ Anthropic): không có hook, transcript hay tiến trình nào trên máy.
 * Nguồn duy nhất cục bộ là bộ nhớ đệm của chính app (IndexedDB của claude.ai): danh sách hội thoại (`live_status`,
 * `last_settled_at`) và tin nhắn của hội thoại đang mở (`hub_transcript`: chỉ đọc người gửi, mốc giờ và `stop_reason`).
 * Định dạng này KHÔNG được công bố: mọi chỗ không hiểu được đều trả null ("không biết"), không bao giờ đoán.
 * Chỉ lấy đúng các trường của `CloudSession`; tệp còn chứa thông tin tài khoản, không đọc ra, không ghi log, không gửi đi.
 */

export interface CloudSession {
  /** `cloud-<uuid hội thoại>`. */
  id: string;
  name: string;
  status: "running" | "waiting" | "idle";
  /** Lúc lượt đang chạy bắt đầu (thiếu = lúc cập nhật gần nhất). */
  startedAt: number;
  /** `startedAt` chỉ là giờ cập nhật gần nhất (app không ghi lúc lượt bắt đầu): không dùng để nhận ra lượt mới. */
  startGuessed?: boolean;
  updatedAt: number;
  /** Lần cuối app nhận được dòng này từ máy chủ: trạng thái "đang chạy" quá cũ thì không tin. */
  seenAt: number;
  /** Lúc app tải danh sách chứa dòng này (0 = không rõ): nhỏ hơn lúc app mở = dữ liệu của lần chạy trước. */
  fetchedAt: number;
  /** Có kết quả bạn chưa xem. */
  unread: boolean;
  /** "Đang chạy/chờ" trong đệm đã quá cũ để tin: liệt kê là đang nghỉ, không suy ra "đã xong". */
  unknown?: boolean;
  /** Lúc câu trả lời gần nhất xong (thiếu = không rõ). */
  settledAt?: number;
  /** Lúc bạn gửi câu hỏi của lượt đó (chỉ khi đệm có tin nhắn của hội thoại). */
  askedAt?: number;
  /** "Đang chạy" suy từ tin nhắn chưa có trả lời xong: chỉ tin trong `CLOUD_PENDING_MS`. */
  pending?: boolean;
  /** Mã phiên làm việc trên đám mây (`cse_…`); rỗng = chat thường. */
  ref: string;
  /** Thư mục trên máy đã nối vào phiên (nếu có). */
  cwd?: string;
}

/** Không kiểm được app còn mở (macOS), và danh sách Cowork (app chỉ tải khi cần): cũ hơn mức này thì không tin. */
export const CLOUD_STALE_MS = 20 * 60_000;
/** App đang mở: danh sách hội thoại được app cập nhật, chỉ bỏ "đang chạy/chờ" khi quá lâu không thấy gì. */
export const CLOUD_BUSY_MAX_MS = 6 * 3600_000;
/** Phiên đám mây đang nghỉ được liệt kê nếu vừa hoạt động trong khoảng này… */
export const CLOUD_RECENT_MS = 24 * 3600_000;
/** …hoặc còn kết quả chưa xem, nhưng không quá mức này (phiên chưa xem từ nhiều tháng trước không phải việc đang làm). */
export const CLOUD_UNREAD_MS = 7 * CLOUD_RECENT_MS;
/** Chat vừa trả lời xong ở lại danh sách với "xong" chừng này, kể cả đã đọc; cũ hơn là lịch sử. */
export const CLOUD_DONE_MS = 30 * 60_000;
/** Câu hỏi chưa có trả lời xong mà tin nhắn im quá mức này: không còn tin là đang chạy. */
export const CLOUD_PENDING_MS = 5 * 60_000;
/** `last_settled_at` của danh sách lệch vài giây so với tin trả lời: trong khoảng này là cùng một lượt. */
const SAME_TURN_MS = 30_000;
const MAX_BLOB = 8 * 1024 * 1024;

const safeDir = (p: string): string[] => { try { return readdirSync(p); } catch { return []; } };

/** Thư mục dữ liệu của app Claude (bản MSIX trên Windows để ở Claude-Data\<gói>). */
export function cloudRoots(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string[] {
  const out: string[] = [];
  if (platform === "win32") {
    const local = env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local");
    const data = join(local, "Claude-Data");
    for (const d of safeDir(data)) out.push(join(data, d));
    out.push(join(env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "Claude"));
  } else if (platform === "darwin") {
    out.push(join(homedir(), "Library", "Application Support", "Claude"));
  }
  return out.filter((p) => existsSync(join(p, "IndexedDB")));
}

/** Giải nén Snappy (dạng khối). Dữ liệu hỏng thì ném. */
export function snappyUncompress(src: Buffer): Buffer {
  let i = 0, len = 0, shift = 0;
  for (;;) {
    const b = src[i++];
    if (b === undefined || shift > 28) throw new Error("snappy: độ dài hỏng");
    len += (b & 0x7f) * 2 ** shift;
    if (!(b & 0x80)) break;
    shift += 7;
  }
  if (len > 4 * MAX_BLOB) throw new Error("snappy: quá lớn");
  const out = Buffer.alloc(len);
  let o = 0;
  while (i < src.length) {
    const tag = src[i++]!;
    const type = tag & 3;
    let n: number;
    if (type === 0) {
      n = tag >> 2;
      if (n >= 60) { const bytes = n - 59; n = src.readUIntLE(i, bytes); i += bytes; }
      n += 1;
      if (i + n > src.length || o + n > len) throw new Error("snappy: tràn");
      src.copy(out, o, i, i + n);
      i += n; o += n;
      continue;
    }
    let off: number;
    if (type === 1) { n = ((tag >> 2) & 7) + 4; off = ((tag >> 5) << 8) | src[i++]!; }
    else if (type === 2) { n = (tag >> 2) + 1; off = src.readUInt16LE(i); i += 2; }
    else { n = (tag >> 2) + 1; off = src.readUInt32LE(i); i += 4; }
    if (!off || off > o || o + n > len) throw new Error("snappy: tham chiếu hỏng");
    for (let k = 0; k < n; k++, o++) out[o] = out[o - off]!;
  }
  if (o !== len) throw new Error("snappy: thiếu");
  return out;
}

/** Giá trị IndexedDB lưu ngoài (blob): [0xFF 0x11 0x02 + snappy] hoặc thô; bên trong là đầu Blink rồi V8. null = không đọc được. */
export function decodeIdbValue(raw: Buffer): unknown {
  try {
    const buf = raw[0] === 0xff && raw[1] === 0x11 && raw[2] === 0x02 ? snappyUncompress(raw.subarray(3)) : raw;
    for (let i = 0; i < 32 && i < buf.length - 1; i++) {
      const ver = buf[i + 1]!;
      if (buf[i] !== 0xff || ver < 13 || ver > 20) continue;
      const part = Buffer.from(buf.subarray(i));
      if (ver > 15) part[1] = 15; // Chromium mới hơn Node ghi số bản cao hơn; phần dùng ở đây không đổi
      try { return deserialize(part); } catch { /* không phải đầu V8 */ }
    }
  } catch { /* hỏng/đang ghi */ }
  return null;
}

type Row = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const time = (v: unknown): number => Date.parse(str(v)) || 0;

const statusOf = (v: unknown): CloudSession["status"] => {
  const s = str(v).toLowerCase();
  if (s === "running") return "running";
  return /requires|action|waiting|input|approval|blocked/.test(s) ? "waiting" : "idle";
};

const ref = (id: string): string => id.replace(/^[a-z]+_/, "");
const folderOf = (v: unknown): string | undefined => {
  const first = Array.isArray(v) ? v[0] : undefined;
  const p = typeof first === "string" ? first : str((first as Row | undefined)?.path);
  return /^([A-Za-z]:[\\/]|\/(Users|home)\/)/.test(p) ? p : undefined;
};

/** Dòng trong danh sách hội thoại (tab Chat). Chat thường (không có phiên làm việc) chỉ nhận từ đúng truy vấn danh sách. */
function chatRow(r: Row, fetchedAt: number, inList: boolean): CloudSession | null {
  const ws = str(r.workspace_session_id);
  if ((!ws && !inList) || r.is_archived === true) return null;
  const updatedAt = time(r.updated_at);
  const settledAt = time(r.last_settled_at);
  return {
    id: `cloud-${str(r.uuid)}`, name: str(r.name).slice(0, 120),
    // `needs_input` là tín hiệu "đang chờ bạn" của chính app, đứng trên `live_status`.
    status: r.needs_input === true ? "waiting" : statusOf(r.live_status),
    startedAt: time(r.live_status_started_at) || updatedAt, updatedAt, seenAt: Math.max(fetchedAt, updatedAt), fetchedAt,
    ...(time(r.live_status_started_at) ? {} : { startGuessed: true }),
    unread: settledAt > time(r.last_read_at), ref: ws, ...(settledAt ? { settledAt } : {}),
  };
}

/** Lượt cuối của một hội thoại theo tin nhắn trong đệm. */
interface Turn { askedAt?: number; lastAt: number; pending: boolean; fetchedAt: number }

/** Chỉ ba kiểu kết thúc chắc chắn là "đã trả lời xong"; thiếu `stop_reason` = chưa xong; kiểu khác = không rõ (null). */
function lastTurn(data: unknown, fetchedAt: number): Turn | null {
  const list = (data as { messages?: unknown } | undefined)?.messages;
  if (!Array.isArray(list) || !list.length) return null;
  const last = list[list.length - 1] as Row;
  const sender = str(last.sender);
  const stop = str(last.stop_reason);
  const lastAt = time(last.updated_at) || time(last.created_at);
  const pending = sender === "human" || (sender === "assistant" && !stop);
  if (!lastAt || (!pending && !(sender === "assistant" && /^(end_turn|stop_sequence|max_tokens)$/.test(stop)))) return null;
  const asked = [...list].reverse().find((m) => (m as Row)?.sender === "human") as Row | undefined;
  const askedAt = time(asked?.created_at);
  return { lastAt, pending, fetchedAt, ...(askedAt ? { askedAt } : {}) };
}

/** Ghép lượt cuối (tin nhắn) vào dòng danh sách của cùng hội thoại. */
function withTurn(r: CloudSession, t: Turn): CloudSession {
  const listed = r.settledAt ?? 0;
  const seen = { fetchedAt: Math.max(r.fetchedAt, t.fetchedAt), seenAt: Math.max(r.seenAt, t.fetchedAt, t.lastAt) };
  if (t.pending) {
    // Danh sách báo đã lắng SAU tin cuối: lượt đó đã xong hoặc bị dừng.
    if (r.status === "waiting" || listed > t.lastAt + 2000) return r;
    const { startGuessed, ...row } = r;
    const startedAt = r.status === "running" && !startGuessed ? r.startedAt : t.askedAt ?? t.lastAt;
    // Danh sách đã tự báo "đang chạy" thì không phải suy đoán: lượt dài không bị hạn `CLOUD_PENDING_MS` cắt.
    const guess = r.status === "running" ? {} : { pending: true };
    return { ...row, ...seen, ...guess, status: "running", startedAt, updatedAt: Math.max(r.updatedAt, t.lastAt) };
  }
  const settledAt = Math.max(listed, t.lastAt);
  return {
    ...r, ...seen, settledAt, updatedAt: Math.max(r.updatedAt, t.lastAt),
    ...(t.askedAt && settledAt - t.lastAt <= SAME_TURN_MS ? { askedAt: t.askedAt } : {}),
  };
}

/** Dòng trong danh sách phiên Cowork chạy trên đám mây. */
function coworkRow(r: Row, fetchedAt: number): CloudSession | null {
  if (r.isArchived === true) return null;
  const id = str(r.sessionId);
  const updatedAt = Number(r.lastActivityAt) || Number(r.createdAt) || 0;
  const status = r.needsInput === true || r.needs_input === true ? "waiting" : r.isRunning === true ? "running" : statusOf(r.liveStatus);
  return {
    id: `cloud-cowork-${id}`, name: str(r.title).slice(0, 120), status,
    startedAt: updatedAt, startGuessed: true, updatedAt, seenAt: Math.max(fetchedAt, updatedAt), fetchedAt,
    unread: r.unread === true, ref: id, cwd: folderOf(r.userSelectedFolders),
  };
}

/** Rút các phiên đám mây từ giá trị đã giải mã. null = giá trị này không chứa danh sách phiên nào. */
export function cloudRows(value: unknown): CloudSession[] | null {
  const byId = new Map<string, CloudSession>();
  let isList = false;
  const add = (row: CloudSession | null) => {
    if (!row) return;
    const old = byId.get(row.id);
    const newer = !old || row.updatedAt > old.updatedAt || (row.updatedAt === old.updatedAt && (row.seenAt > old.seenAt || (row.seenAt === old.seenAt && row.status !== "idle")));
    if (newer) byId.set(row.id, row);
  };
  const walk = (x: unknown, depth: number, fetchedAt: number, seen: Set<unknown>, inList: boolean) => {
    if (!x || typeof x !== "object" || seen.has(x) || depth > 12) return;
    seen.add(x);
    if (x instanceof Map || x instanceof Set) { for (const v of x.values()) walk(v, depth + 1, fetchedAt, seen, inList); return; }
    if (!Array.isArray(x)) {
      const r = x as Row;
      // Dòng vừa tạo (app tự thêm trước khi máy chủ trả về) chưa có `platform`, chỉ có các mốc giờ.
      if (typeof r.uuid === "string" && typeof r.name === "string" && "updated_at" in r && ("platform" in r || (inList && "last_settled_at" in r))) {
        isList = true;
        add(chatRow(r, fetchedAt, inList));
      } else if (typeof r.sessionId === "string" && typeof r.title === "string" && ("isRunning" in r || "liveStatus" in r)) {
        isList = true;
        add(coworkRow(r, fetchedAt));
      }
    }
    for (const v of Object.values(x)) walk(v, depth + 1, fetchedAt, seen, inList);
  };
  const turns = new Map<string, Turn>();
  const queries = (value as { clientState?: { queries?: unknown } } | null)?.clientState?.queries;
  if (Array.isArray(queries)) {
    // Mỗi truy vấn có giờ tải riêng: tệp vừa ghi không có nghĩa mọi danh sách trong đó đều mới.
    for (const q of queries as Row[]) {
      const state = q?.state as { data?: unknown; dataUpdatedAt?: unknown } | undefined;
      const key = Array.isArray(q?.queryKey) ? q.queryKey : [];
      const at = Number(state?.dataUpdatedAt) || 0;
      if (key[0] === "hub_transcript") {
        const t = lastTurn(state?.data, at);
        if (t) turns.set(`cloud-${str((key[2] as Row | undefined)?.uuid)}`, t);
        continue; // nội dung trò chuyện: không duyệt tìm dòng phiên trong đó
      }
      const inList = key[0] === "chat_conversation_list";
      if (inList) isList = true;
      walk(state?.data, 0, at, new Set(), inList);
    }
  } else walk(value, 0, 0, new Set(), false);
  if (!isList) return null;
  for (const [id, t] of turns) { const r = byId.get(id); if (r) byId.set(id, withTurn(r, t)); }
  // Phiên Cowork đã nằm trong danh sách hội thoại thì không đếm hai lần.
  const chats = new Set([...byId.values()].filter((r) => !r.id.startsWith("cloud-cowork-")).map((r) => ref(r.ref)));
  return [...byId.values()].filter((r) => !r.id.startsWith("cloud-cowork-") || !chats.has(ref(r.ref)));
}

/** `remote-session-spaces.json`: phiên `session_<x>` ↔ thư mục; danh sách hội thoại gọi cùng phiên là `cse_<x>`. */
export function sessionFolders(root: string): Map<string, string> {
  const out = new Map<string, string>();
  const base = join(root, "local-agent-mode-sessions");
  for (const acct of safeDir(base)) for (const org of safeDir(join(base, acct))) {
    try {
      const j = JSON.parse(readFileSync(join(base, acct, org, "remote-session-spaces.json"), "utf8")) as { entries?: unknown };
      for (const e of Array.isArray(j.entries) ? (j.entries as Row[]) : []) {
        const folder = Array.isArray(e.folders) ? str(e.folders[0]) : "";
        if (folder) out.set(ref(str(e.sessionId)), folder);
      }
    } catch { /* chưa có */ }
  }
  return out;
}

const parsed = new Map<string, { mtime: number; size: number; rows: CloudSession[] | null }>();

const blobDir = (root: string): string => join(root, "IndexedDB", "https_claude.ai_0.indexeddb.blob");

function blobFiles(root: string): { path: string; mtime: number; size: number }[] {
  const base = blobDir(root);
  const out: { path: string; mtime: number; size: number }[] = [];
  for (const db of safeDir(base)) for (const dir of safeDir(join(base, db))) for (const f of safeDir(join(base, db, dir))) {
    const path = join(base, db, dir, f);
    try { const s = statSync(path); if (s.isFile() && s.size <= MAX_BLOB) out.push({ path, mtime: s.mtimeMs, size: s.size }); } catch { /* vừa bị dọn */ }
  }
  return out.sort((a, b) => b.mtime - a.mtime);
}

/**
 * "Đang chạy/chờ" chỉ đáng tin khi dòng đó được tải trong lần chạy này của app và chưa quá cũ; không thì đánh dấu không rõ.
 * Danh sách Cowork ít được tải lại: "đang chạy" hết tin nhanh, nhưng câu hỏi đang chờ bạn thì không tự biến mất.
 */
function trusted(r: CloudSession, openedAt: number, now: number): CloudSession {
  if (r.status === "idle") return r;
  if (r.pending && now - r.updatedAt > CLOUD_PENDING_MS) return { ...r, status: "idle", unknown: true };
  const limit = r.status === "running" && r.id.startsWith("cloud-cowork-") ? CLOUD_STALE_MS : CLOUD_BUSY_MAX_MS;
  const old = (openedAt && r.fetchedAt && r.fetchedAt < openedAt - 5000) || now - r.seenAt > limit;
  return old ? { ...r, status: "idle", unknown: true } : r;
}

/** null = không biết (app đóng, đệm cũ, định dạng lạ). [] = biết chắc không có phiên đám mây nào. */
export function readCloudSessions(now = Date.now(), roots: string[] = cloudRoots(), platform: NodeJS.Platform = process.platform): CloudSession[] | null {
  const live = new Set<string>();
  let result: CloudSession[] | null = null;
  for (const root of roots) {
    let openedAt = 0;
    // Windows: Chromium giữ tệp `lockfile` suốt lúc app chạy và xóa khi thoát.
    if (platform === "win32") {
      try { openedAt = statSync(join(root, "lockfile")).mtimeMs; } catch { continue; }
    }
    for (const f of blobFiles(root)) {
      // Đệm của LẦN CHẠY TRƯỚC (cũ hơn lúc app mở). Không kiểm được app còn mở thì đệm lâu không ghi cũng không tin.
      if (f.mtime < openedAt - 5000 || (!openedAt && now - f.mtime > CLOUD_STALE_MS)) break;
      live.add(f.path);
      let hit = parsed.get(f.path);
      if (!hit || hit.mtime !== f.mtime || hit.size !== f.size) {
        let rows: CloudSession[] | null = null;
        try { rows = cloudRows(decodeIdbValue(readFileSync(f.path))); } catch { /* đang ghi */ }
        hit = { mtime: f.mtime, size: f.size, rows };
        parsed.set(f.path, hit);
      }
      if (!hit.rows) continue;
      const folders = sessionFolders(root);
      result = [...(result ?? []), ...hit.rows.map((r) => ({ ...trusted(r, openedAt, now), cwd: folders.get(ref(r.ref)) ?? r.cwd }))];
      break; // danh sách mới nhất của gói này
    }
  }
  for (const k of parsed.keys()) if (!live.has(k)) parsed.delete(k);
  return result;
}

/** Gộp các lần ghi liên tiếp: đọc lại nhiều nhất một lần mỗi ngần này. */
const WATCH_DEBOUNCE_MS = 700;

/** Đọc đệm chạy đồng bộ trên tiến trình chính: nghỉ ít nhất ngần này lần thời gian lần đọc trước (đệm lớn thì đọc thưa lại). */
const WATCH_COST_FACTOR = 10;

/**
 * Báo khi đệm của app Claude đổi (sự kiện của hệ điều hành: không tốn CPU lúc đứng yên). Lượt quét định kỳ vẫn là đường dự phòng.
 * `refresh` gắn theo dõi cho thư mục mới xuất hiện (app Claude cài/mở sau island).
 */
export function watchCloudCache(onChange: () => void, roots: () => string[] = cloudRoots): { refresh(): void; close(): void } {
  const watchers = new Map<string, FSWatcher>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let gap = WATCH_DEBOUNCE_MS;
  const run = () => {
    timer = undefined;
    const from = performance.now();
    onChange();
    gap = Math.max(WATCH_DEBOUNCE_MS, (performance.now() - from) * WATCH_COST_FACTOR);
  };
  const fire = () => { timer ??= setTimeout(run, gap); };
  const drop = (dir: string) => { watchers.get(dir)?.close(); watchers.delete(dir); };
  return {
    refresh() {
      for (const dir of roots().map(blobDir)) {
        if (watchers.has(dir) || !existsSync(dir)) continue;
        try {
          const w = watch(dir, { recursive: true, persistent: false }, fire);
          w.on("error", () => drop(dir));
          watchers.set(dir, w);
        } catch { /* không theo dõi được: còn lượt quét định kỳ */ }
      }
    },
    close() {
      clearTimeout(timer); timer = undefined;
      for (const dir of [...watchers.keys()]) drop(dir);
    },
  };
}

/** Phiên đang nghỉ chỉ cần dời mốc thỉnh thoảng (đủ để không bị dọn sau 48 giờ), không làm xáo thứ tự mỗi lượt quét. */
const IDLE_TOUCH_MS = 3600_000;

/** Dòng phụ trên thẻ phiên: tên đã là tiêu đề, không lặp lại. */
const CLOUD_TASK = "Đám mây";

export interface KnownSession { state: AgentState; lastEventAt: number; cloudTurnAt?: number; cloudSettledAt?: number; cloudPending?: boolean; doneAt?: number }

export interface CloudPlan {
  events: AgentEvent[];
  /** Phiên đang chạy/chờ: giữ cho không bị coi là im lặng quá lâu. */
  touch: string[];
  titles: { id: string; title: string }[];
  /** Mốc lượt đang chạy vừa thấy lần đầu (dòng không ghi lúc bắt đầu: giờ cập nhật): lưu lại (`cloudTurnAt`) để lượt quét sau so. */
  turns: { id: string; startedAt: number }[];
  /** Mốc trả lời xong đã báo "xong": lưu lại (`cloudSettledAt`) để đọc lại đệm không báo lần hai. */
  settled: { id: string; at: number }[];
  /** "Đang chạy" đang suy từ tin nhắn hay không: lưu lại (`cloudPending`) để khi mất tin nhắn không báo "xong" nhầm. */
  pending: { id: string; pending: boolean }[];
}

/** Vắng mặt phải kéo dài chừng này mới kết thúc phiên: đệm đang được ghi có thể đọc hụt vài lần liền. */
const MISSING_MS = 15_000;

/**
 * Đổi "ảnh chụp" phiên đám mây thành sự kiện cho reducer. `missing` (giữ giữa các lượt) nhớ lúc đầu tiên một phiên vắng mặt.
 * Không biết (rows = null) hoặc phiên biến mất: kết thúc ÊM (suy đoán, sống lại được), không báo "xong" khi không chắc.
 */
export function planCloud(rows: CloudSession[] | null, known: ReadonlyMap<string, KnownSession>, missing: Map<string, number>, now: number): CloudPlan {
  const out: CloudPlan = { events: [], touch: [], titles: [], turns: [], settled: [], pending: [] };
  const active = (s: KnownSession) => s.state === "running" || s.state === "waiting" || s.state === "stale";
  const base = (id: string, ts: number) => ({ sessionId: id, source: "desktop" as const, ts });
  const present = new Set((rows ?? []).map((r) => r.id));
  for (const [id, s] of known) {
    if (!id.startsWith("cloud-") || s.state === "ended" || present.has(id)) continue;
    const since = missing.get(id);
    if (since === undefined) missing.set(id, now);
    else if (now - since >= MISSING_MS) { out.events.push({ ...base(id, Math.max(now, s.lastEventAt + 1)), type: "session_end", inferred: true }); missing.delete(id); }
  }
  for (const r of rows ?? []) {
    missing.delete(r.id);
    const s = known.get(r.id);
    const gone = !s || s.state === "ended";
    // Mốc phải sau sự kiện gần nhất, nếu không reducer coi là đến sai thứ tự và bỏ qua.
    const at = (ts: number) => (s && ts <= s.lastEventAt ? Math.max(now, s.lastEventAt + 1) : Math.min(ts, now));
    if (r.status === "idle") {
      const age = now - r.updatedAt;
      const settled = r.unknown ? 0 : r.settledAt ?? 0;
      const recent = settled > 0 && now - settled < CLOUD_DONE_MS;
      const justDone = s?.state === "done" && s.doneAt !== undefined && now - s.doneAt < CLOUD_DONE_MS;
      // Vừa xong thì hiện dù đã đọc; đã đọc và xong từ lâu là lịch sử, không phải một agent đang mở.
      const listed = recent || justDone || (r.unread && age < CLOUD_UNREAD_MS);
      const marked = s?.cloudSettledAt;
      // Câu trả lời chưa từng báo: mốc lệch vài giây là cùng lượt, trừ khi câu hỏi được gửi sau mốc đã báo.
      const fresher = recent && (marked === undefined || settled > marked + SAME_TURN_MS || (settled > marked && (r.askedAt ?? 0) > marked));
      // Vừa báo "xong" rồi mốc lắng của chính câu đó mới về: không phải lượt nữa, chỉ ghi nhận mốc.
      const echo = fresher && s?.state === "done" && s.doneAt !== undefined && settled <= s.doneAt + SAME_TURN_MS && (r.askedAt ?? 0) <= s.doneAt;
      if (echo) out.settled.push({ id: r.id, at: settled });
      const unreported = fresher && !echo;
      // Chạy chỉ biết qua tin nhắn mà tin nhắn biến mất: dòng danh sách "nghỉ" chưa phải bằng chứng đã trả lời xong.
      const unproven = !!s && active(s) && s.cloudPending === true && !r.unknown && settled <= (s.cloudTurnAt ?? 0);
      const lost = unproven && now - s.lastEventAt > CLOUD_PENDING_MS;
      if (unproven && !lost) { out.titles.push({ id: r.id, title: r.name }); continue; }
      const end = () => out.events.push({ ...base(r.id, Math.max(now, (s?.lastEventAt ?? 0) + 1)), type: "session_end", inferred: true });
      if (s && active(s) && (r.unknown || lost)) {
        // Không còn biết nó chạy hay đã xong: đưa về nghỉ, không báo "xong".
        end();
        if (listed) out.events.push({ ...base(r.id, Math.max(now, s.lastEventAt + 1) + 1), type: "session_start", cwd: r.cwd });
      } else if (s && active(s)) {
        out.events.push({ ...base(r.id, at(r.updatedAt)), type: "turn_stop" });
        out.touch.push(r.id);
        if (settled) out.settled.push({ id: r.id, at: settled });
      } else if (unreported) {
        // Xong mà chưa từng thấy đang chạy: dựng đủ một lượt để hiện "xong". Không biết lúc hỏi thì lượt dài 1 ms (không reo).
        const after = s ? s.lastEventAt + 1 : 0;
        const asked = r.askedAt !== undefined && r.askedAt < settled ? r.askedAt : settled - 1;
        const start = Math.min(now, Math.max(asked, after));
        const stop = Math.min(now, Math.max(settled, start + 1));
        if (gone) out.events.push({ ...base(r.id, start), type: "session_start", cwd: r.cwd });
        out.events.push({ ...base(r.id, start), type: "prompt", cwd: r.cwd, message: CLOUD_TASK });
        out.events.push({ ...base(r.id, stop), type: "turn_stop" });
        out.settled.push({ id: r.id, at: settled });
      } else if (!gone && !listed) {
        end(); // hết hạn liệt kê: không đợi kho tự dọn sau 48 giờ
      } else if (gone && listed) {
        // Đang nghỉ: hiện trong danh sách nhưng không kêu, không báo "xong" cho việc đã xong từ trước.
        out.events.push({ ...base(r.id, at(r.updatedAt)), type: "session_start", cwd: r.cwd });
        out.touch.push(r.id);
      } else if (!gone && listed && now - s.lastEventAt > IDLE_TOUCH_MS) out.touch.push(r.id);
      if (!gone || listed) out.titles.push({ id: r.id, title: r.name });
      continue;
    }
    // Bản đệm cũ hơn (đọc lúc tệp mới đang ghi) còn thấy câu hỏi của lượt đã báo xong: bỏ qua.
    if (r.pending && s?.cloudSettledAt !== undefined && s.cloudSettledAt >= r.startedAt) continue;
    const startTs = at(r.startedAt);
    if (gone) out.events.push({ ...base(r.id, startTs), type: "session_start", cwd: r.cwd });
    const wasRunning = s && (s.state === "running" || s.state === "stale");
    // Hai lượt liền nhau giữa hai lần app tải danh sách: trạng thái vẫn "đang chạy", chỉ mốc bắt đầu đổi.
    // Mốc suy đoán (giờ cập nhật) chỉ dùng để nhận ra "không có gì đổi", không bao giờ để báo lượt mới khi vẫn đang chạy.
    const turn = r.status === "running" ? r.startedAt : undefined;
    const seen = s?.cloudTurnAt;
    const newTurn = !r.startGuessed && turn !== undefined && seen !== undefined && turn > seen;
    const sameTurn = turn !== undefined && seen !== undefined && turn <= seen;
    if (turn !== undefined && !sameTurn) out.turns.push({ id: r.id, startedAt: turn });
    if (!!r.pending !== !!s?.cloudPending) out.pending.push({ id: r.id, pending: !!r.pending });
    if (gone || (!wasRunning && s.state !== "waiting") || (s.state === "waiting" && r.status === "running") || newTurn) {
      // Vẫn lượt đã thấy (vd. app đóng rồi mở lại): đưa về "đang chạy" nhưng không phải việc mới, phiên đã ẩn vẫn ẩn.
      out.events.push({ ...base(r.id, gone ? startTs + 1 : at(r.startedAt)), type: "prompt", cwd: r.cwd, message: CLOUD_TASK, ...(sameTurn ? { synthetic: true } : {}) });
    }
    if (r.status === "waiting" && s?.state !== "waiting") {
      out.events.push({ ...base(r.id, (gone ? startTs : at(r.updatedAt)) + 2), type: "notification", notificationType: "agent_needs_input", message: "Đang chờ bạn trong app Claude" });
    }
    out.touch.push(r.id);
    out.titles.push({ id: r.id, title: r.name });
  }
  return out;
}
