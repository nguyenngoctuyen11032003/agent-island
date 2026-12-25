import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { deserialize } from "node:v8";
import type { AgentEvent, AgentState } from "../core/types";

/**
 * Phiên ĐÁM MÂY của app Claude desktop (chạy trên máy chủ Anthropic): không có hook, transcript hay tiến trình nào trên máy.
 * Nguồn duy nhất cục bộ là bộ nhớ đệm danh sách hội thoại của chính app (IndexedDB của claude.ai), có `live_status`.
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
  /** Mã phiên làm việc trên đám mây (`cse_…`). */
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

/** Dòng trong danh sách hội thoại (tab Chat) có phiên làm việc đám mây. */
function chatRow(r: Row, fetchedAt: number): CloudSession | null {
  const ws = str(r.workspace_session_id);
  if (!ws || r.is_archived === true) return null;
  const updatedAt = time(r.updated_at);
  return {
    id: `cloud-${str(r.uuid)}`, name: str(r.name).slice(0, 120),
    // `needs_input` là tín hiệu "đang chờ bạn" của chính app, đứng trên `live_status`.
    status: r.needs_input === true ? "waiting" : statusOf(r.live_status),
    startedAt: time(r.live_status_started_at) || updatedAt, updatedAt, seenAt: Math.max(fetchedAt, updatedAt), fetchedAt,
    ...(time(r.live_status_started_at) ? {} : { startGuessed: true }),
    unread: time(r.last_settled_at) > time(r.last_read_at), ref: ws,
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
  const walk = (x: unknown, depth: number, fetchedAt: number, seen: Set<unknown>) => {
    if (!x || typeof x !== "object" || seen.has(x) || depth > 12) return;
    seen.add(x);
    if (x instanceof Map || x instanceof Set) { for (const v of x.values()) walk(v, depth + 1, fetchedAt, seen); return; }
    if (!Array.isArray(x)) {
      const r = x as Row;
      if (typeof r.uuid === "string" && typeof r.name === "string" && "updated_at" in r && "platform" in r) {
        isList = true;
        add(chatRow(r, fetchedAt));
      } else if (typeof r.sessionId === "string" && typeof r.title === "string" && ("isRunning" in r || "liveStatus" in r)) {
        isList = true;
        add(coworkRow(r, fetchedAt));
      }
    }
    for (const v of Object.values(x)) walk(v, depth + 1, fetchedAt, seen);
  };
  const queries = (value as { clientState?: { queries?: unknown } } | null)?.clientState?.queries;
  if (Array.isArray(queries)) {
    // Mỗi truy vấn có giờ tải riêng: tệp vừa ghi không có nghĩa mọi danh sách trong đó đều mới.
    for (const q of queries as Row[]) {
      const state = q?.state as { data?: unknown; dataUpdatedAt?: unknown } | undefined;
      if (JSON.stringify(q?.queryKey ?? "").includes("chat_conversation_list")) isList = true;
      walk(state?.data, 0, Number(state?.dataUpdatedAt) || 0, new Set());
    }
  } else walk(value, 0, 0, new Set());
  if (!isList) return null;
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

const parsed = new Map<string, { mtime: number; rows: CloudSession[] | null }>();

function blobFiles(root: string): { path: string; mtime: number; size: number }[] {
  const base = join(root, "IndexedDB", "https_claude.ai_0.indexeddb.blob");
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
      if (!hit || hit.mtime !== f.mtime) {
        let rows: CloudSession[] | null = null;
        try { rows = cloudRows(decodeIdbValue(readFileSync(f.path))); } catch { /* đang ghi */ }
        hit = { mtime: f.mtime, rows };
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

export interface KnownSession { state: AgentState; lastEventAt: number }

export interface CloudPlan {
  events: AgentEvent[];
  /** Phiên còn trong danh sách: giữ mốc "còn sống" để không bị coi là im lặng quá lâu hay bị dọn. */
  touch: string[];
  titles: { id: string; title: string }[];
}

/** Phiên đang nghỉ chỉ cần dời mốc thỉnh thoảng (đủ để không bị dọn sau 48 giờ), không làm xáo thứ tự mỗi lượt quét. */
const IDLE_TOUCH_MS = 3600_000;

/** Dòng phụ trên thẻ phiên: tên đã là tiêu đề, không lặp lại. */
const CLOUD_TASK = "Đám mây";

export interface KnownSession { state: AgentState; lastEventAt: number; cloudTurnAt?: number }

export interface CloudPlan {
  events: AgentEvent[];
  /** Phiên đang chạy/chờ: giữ cho không bị coi là im lặng quá lâu. */
  touch: string[];
  titles: { id: string; title: string }[];
  /** Mốc lượt đang chạy vừa thấy lần đầu (dòng không ghi lúc bắt đầu: giờ cập nhật): lưu lại (`cloudTurnAt`) để lượt quét sau so. */
  turns: { id: string; startedAt: number }[];
}

/**
 * Đổi "ảnh chụp" phiên đám mây thành sự kiện cho reducer. `missing` (giữ giữa các lượt) đếm số lượt một phiên đang chạy vắng mặt.
 * Không biết (rows = null) hoặc phiên biến mất: kết thúc ÊM (suy đoán, sống lại được), không báo "xong" khi không chắc.
 */
export function planCloud(rows: CloudSession[] | null, known: ReadonlyMap<string, KnownSession>, missing: Map<string, number>, now: number): CloudPlan {
  const out: CloudPlan = { events: [], touch: [], titles: [], turns: [] };
  const active = (s: KnownSession) => s.state === "running" || s.state === "waiting" || s.state === "stale";
  const base = (id: string, ts: number) => ({ sessionId: id, source: "desktop" as const, ts });
  const present = new Set((rows ?? []).map((r) => r.id));
  for (const [id, s] of known) {
    if (!id.startsWith("cloud-") || s.state === "ended" || present.has(id)) continue;
    const n = (missing.get(id) ?? 0) + 1;
    missing.set(id, n);
    if (n >= 2) { out.events.push({ ...base(id, Math.max(now, s.lastEventAt + 1)), type: "session_end", inferred: true }); missing.delete(id); }
  }
  for (const r of rows ?? []) {
    missing.delete(r.id);
    const s = known.get(r.id);
    const gone = !s || s.state === "ended";
    // Mốc phải sau sự kiện gần nhất, nếu không reducer coi là đến sai thứ tự và bỏ qua.
    const at = (ts: number) => (s && ts <= s.lastEventAt ? Math.max(now, s.lastEventAt + 1) : Math.min(ts, now));
    if (r.status === "idle") {
      const age = now - r.updatedAt;
      // Cuộc trò chuyện đã xong và đã đọc là lịch sử, không phải một agent đang mở.
      const listed = r.unread && age < CLOUD_UNREAD_MS;
      const end = () => out.events.push({ ...base(r.id, Math.max(now, (s?.lastEventAt ?? 0) + 1)), type: "session_end", inferred: true });
      if (s && active(s) && r.unknown) {
        // Không còn biết nó chạy hay đã xong: đưa về nghỉ, không báo "xong".
        end();
        if (listed) out.events.push({ ...base(r.id, Math.max(now, s.lastEventAt + 1) + 1), type: "session_start", cwd: r.cwd });
      } else if (s && active(s)) {
        out.events.push({ ...base(r.id, at(r.updatedAt)), type: "turn_stop" });
        out.touch.push(r.id);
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
